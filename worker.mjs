import { youtubeVideo } from './public/video.mjs';

const OWNER = 'RegeleTransilvaniei';
const COOKIE = '__Host-2gc';
const TTL = 8 * 60 * 60;
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const digest = async value => hex(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
const now = () => Math.floor(Date.now() / 1000);
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const text = (value, max) => typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= max;
const password = value => typeof value === 'string' && value.length >= 16 && value.length <= 128;
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const json = (data, status = 200, headers = {}) => Response.json(data, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers }
});
const cookie = (value, age) => `${COOKIE}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Strict`;

async function hashPassword(value, salt, pepper) {
  if (typeof pepper !== 'string' || !/^[a-f0-9]{64}$/.test(pepper)) {
    fail(503, 'Administrator authentication setup is incomplete.');
  }
  // The separate 256-bit secret protects D1 hashes independently of the
  // PBKDF2 work factor, which must fit the Workers Free CPU budget.
  const hmac = await crypto.subtle.importKey('raw', encoder.encode(pepper),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const keyedPassword = await crypto.subtle.sign('HMAC', hmac, encoder.encode(value));
  const key = await crypto.subtle.importKey('raw', keyedPassword, 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', iterations: 12000, salt: encoder.encode(salt)
  }, key, 256));
}

function equal(a, b) {
  let difference = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

async function body(request, max) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') fail(415, 'Expected JSON.');
  if (!request.body) fail(400, 'Missing request body.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let raw = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > max) {
      await reader.cancel();
      fail(413, 'The request exceeds the list storage limit.');
    }
    raw += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(raw + decoder.decode()); }
  catch { fail(400, 'Invalid JSON.'); }
}

function cleanRankings(data, before, owner) {
  if (!Array.isArray(data?.users) || !Array.isArray(data?.levels)) fail(400, 'Invalid list.');
  const ids = new Set();
  const names = new Set();
  const existingUsers = new Map(before.users.map(user => [user.id, user]));
  const uniqueID = id => {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || ids.has(id)) fail(400, 'Invalid record ID.');
    ids.add(id);
    return id;
  };
  const users = data.users.map(({ id, name, color, pfp }) => {
    uniqueID(id);
    if (!text(name, 80) || names.has(name.toLowerCase())) fail(400, 'Use unique player names up to 80 characters.');
    names.add(name.toLowerCase());
    if (color !== '' && !/^#[0-9a-f]{6}$/i.test(color)) fail(400, 'Invalid username color.');
    if (pfp !== '' && (typeof pfp !== 'string' || pfp.length > 18000 || !/^data:image\/jpeg;base64,[a-z0-9+/]+=*$/i.test(pfp))) {
      fail(400, 'Invalid profile picture.');
    }
    const previous = existingUsers.get(id);
    if (!owner && (color !== (previous?.color ?? '') || pfp !== (previous?.pfp ?? ''))) fail(403, 'Only the owner can change player appearance.');
    return { id, name, color, pfp };
  });
  const playerIds = new Set(ids);
  const player = id => id === '' || playerIds.has(id);
  const levelIds = new Set();
  const existingLevels = new Map(before.levels.map(level => [level.id, level]));
  const levels = data.levels.map(({ id, name, pts, gd, yt, showcase, frame, cr, ver, vd, w }) => {
    if (!text(name, 120) || !Number.isFinite(pts) || pts < 0 || pts > 1e9) fail(400, 'Invalid level name or points.');
    if (typeof gd !== 'string' || !/^[1-9]\d{0,15}$/.test(gd) || levelIds.has(gd)) fail(400, 'Enter a unique numerical Geometry Dash level ID.');
    levelIds.add(gd);
    if (!player(cr) || !player(ver) || !Array.isArray(w) || w.some(id => id === '' || !player(id)) || (vd !== '' && !date(vd))) fail(400, 'Invalid creator, verifier, completion or date.');
    uniqueID(id);
    const videos = [yt, showcase, frame].map(youtubeVideo);
    if (videos.some(video => !video) || new Set(videos).size !== 3) {
      fail(400, 'Enter three different YouTube video links for the completion, showcase and frame counter.');
    }
    const previous = existingLevels.get(id);
    return { id, name, pts, gd, yt: videos[0], showcase: videos[1], frame: videos[2], cr, ver, vd, w: [...new Set(w)], ad: previous?.ad, by: previous?.by };
  });
  return { users, levels };
}

async function login(request, env) {
  const input = await body(request, 4096);
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const value = input?.password;
  if (!text(name, 80) || !password(value)) fail(401, 'Incorrect name or password.');
  const db = env.DB;
  const window = Math.floor(now() / 900);
  const ip = await digest(request.headers.get('CF-Connecting-IP') || 'local');
  const { attempts } = await db.prepare(`INSERT INTO login_limits VALUES (?, ?, 1)
    ON CONFLICT(ip) DO UPDATE SET attempts = CASE WHEN window = excluded.window THEN attempts + 1 ELSE 1 END,
    window = excluded.window RETURNING attempts`).bind(ip, window).first();
  if (attempts > 12) fail(429, 'Too many attempts. Try again in 15 minutes.');
  let admin = await db.prepare('SELECT * FROM admins WHERE name = ?').bind(name).first();
  let calculated;
  if (!admin && name.toLowerCase() === OWNER.toLowerCase() && password(env.OWNER_SETUP_PASSWORD)
      && equal(await digest(value), await digest(env.OWNER_SETUP_PASSWORD))) {
    const salt = random();
    const hash = await hashPassword(value, salt, env.AUTH_PEPPER);
    await db.prepare('INSERT OR IGNORE INTO admins VALUES (?, 1, ?, ?)').bind(OWNER, salt, hash).run();
    admin = await db.prepare('SELECT * FROM admins WHERE name = ?').bind(name).first();
    if (admin?.salt === salt) calculated = hash;
  }
  calculated ??= await hashPassword(value, admin?.salt ?? '0'.repeat(64), env.AUTH_PEPPER);
  if (!admin || !equal(calculated, admin.hash)) fail(401, 'Incorrect name or password.');
  const token = random();
  const expires = now() + TTL;
  const [, , created] = await db.batch([
    db.prepare('DELETE FROM login_limits WHERE window < ?').bind(window - 1),
    db.prepare('DELETE FROM sessions WHERE expires <= ?').bind(now()),
    db.prepare('INSERT INTO sessions SELECT ?, name, ? FROM admins WHERE name = ? AND hash = ?')
      .bind(await digest(token), expires, admin.name, admin.hash)
  ]);
  if (!created.meta.changes) fail(401, 'Incorrect name or password.');
  return json({ name: admin.name, owner: !!admin.owner }, 200, { 'Set-Cookie': cookie(token, TTL) });
}

async function api(request, env) {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method;
  const db = env.DB;
  if (method !== 'GET' && request.headers.get('Origin') !== url.origin) fail(403, 'Invalid request origin.');
  // Branch previews show the layout without access to live rankings or accounts.
  if (env.READ_ONLY_PREVIEW === 'true') {
    if (method !== 'GET') fail(403, 'This is a read-only preview.');
    if (pathname === '/api/list') return json({ users: [], levels: [], admins: [], revision: 0 });
    if (pathname === '/api/session' || pathname === '/api/history') return json(null);
    fail(404, 'Page not found.');
  }
  if (pathname === '/api/login' && method === 'POST') return login(request, env);
  if (pathname === '/api/list' && method === 'GET') {
    const state = await db.prepare('SELECT revision, data FROM rankings WHERE id = 1').first();
    const admins = (await db.prepare('SELECT name FROM admins ORDER BY name').all()).results.map(row => row.name);
    return json({ ...JSON.parse(state.data), revision: state.revision, admins: [...new Set([OWNER, ...admins])] });
  }
  if (pathname === '/api/history' && method === 'GET') {
    const day = url.searchParams.get('day');
    if (!date(day)) fail(400, 'Choose a valid date.');
    const entry = await db.prepare('SELECT day, data FROM history WHERE day <= ? ORDER BY day DESC LIMIT 1').bind(day).first();
    return json(entry ? { day: entry.day, ...JSON.parse(entry.data) } : null);
  }

  const token = request.headers.get('Cookie')?.match(/(?:^|; )__Host-2gc=([a-f0-9]{64})(?:;|$)/)?.[1];
  const sessionKey = token ? await digest(token) : '';
  const session = token && await db.prepare(`SELECT admins.name, owner FROM sessions
    JOIN admins USING(name) WHERE token = ? AND expires > ?`).bind(sessionKey, now()).first();
  if (pathname === '/api/session' && method === 'GET') return json(session || null);
  if (!session) fail(401, 'Please log in again.');
  if (pathname === '/api/logout' && method === 'POST') {
    await db.prepare('DELETE FROM sessions WHERE token = ?').bind(sessionKey).run();
    return json({}, 200, { 'Set-Cookie': cookie('', 0) });
  }
  const active = 'EXISTS (SELECT 1 FROM sessions WHERE token = ? AND expires > ?)';
  if (pathname === '/api/list' && method === 'PUT') {
    const input = await body(request, 1_500_000);
    const state = await db.prepare('SELECT revision, data FROM rankings WHERE id = 1').first();
    if (input?.revision !== state.revision) fail(409, 'Another update was saved. The list has been refreshed. Apply your edit again.');
    if (!input.users?.every?.(entry => entry && typeof entry === 'object') ||
        !input.levels?.every?.(entry => entry && typeof entry === 'object')) fail(400, 'Invalid list.');
    const data = cleanRankings(input, JSON.parse(state.data), session.owner);
    for (const level of data.levels) {
      level.ad ??= new Date().toISOString().slice(0, 10);
      level.by ??= session.name;
    }
    const stored = JSON.stringify(data);
    if (encoder.encode(stored).length > 1_450_000) fail(413, 'The list storage limit has been reached.');
    const result = await db.prepare(`UPDATE rankings SET revision = revision + 1, data = ?
      WHERE id = 1 AND revision = ? AND ${active}`).bind(stored, state.revision, sessionKey, now()).run();
    if (!result.meta.changes) fail(409, 'The list or session changed. Refresh and try again.');
    return json({ ...data, revision: state.revision + 1 });
  }
  if (!session.owner) fail(403, 'Only the owner can manage administrator accounts or export a backup.');
  if (pathname === '/api/backup' && method === 'GET') {
    const [state, history] = await db.batch([
      db.prepare('SELECT data FROM rankings WHERE id = 1'), db.prepare('SELECT day, data FROM history ORDER BY day')
    ]);
    return json({
      version: 1,
      current: JSON.parse(state.results[0].data),
      history: Object.fromEntries(history.results.map(row => [row.day, JSON.parse(row.data)]))
    }, 200, { 'Content-Disposition': 'attachment; filename="2gc-backup.json"' });
  }
  if (pathname === '/api/admins' && method === 'GET') {
    return json((await db.prepare('SELECT name, owner FROM admins ORDER BY owner DESC, name').all()).results);
  }
  if (pathname === '/api/admins' && ['POST', 'PATCH', 'DELETE'].includes(method)) {
    const input = await body(request, 4096);
    const name = input?.name?.trim?.();
    if (!text(name, 80)) fail(400, 'Enter an administrator name up to 80 characters.');
    if (method === 'DELETE') {
      const deleted = await db.prepare(`DELETE FROM admins WHERE name = ? AND owner = 0 AND ${active}`)
        .bind(name, sessionKey, now()).run();
      if (!deleted.meta.changes) fail(404, 'Administrator could not be removed.');
      return json({});
    }
    if (!password(input.password)) fail(400, 'Use a password between 16 and 128 characters.');
    const salt = random();
    const hash = await hashPassword(input.password, salt, env.AUTH_PEPPER);
    if (method === 'POST') {
      const added = await db.prepare(`INSERT OR IGNORE INTO admins SELECT ?, 0, ?, ? WHERE ${active}`)
        .bind(name, salt, hash, sessionKey, now()).run();
      if (!added.meta.changes) fail(409, 'That name is already in use or your session expired.');
    } else {
      const [changed] = await db.batch([
        db.prepare(`UPDATE admins SET salt = ?, hash = ? WHERE name = ? AND ${active}`)
          .bind(salt, hash, name, sessionKey, now()),
        db.prepare(`DELETE FROM sessions WHERE name = ? AND EXISTS
          (SELECT 1 FROM admins WHERE name = ? AND salt = ?)`).bind(name, name, salt)
      ]);
      if (!changed.meta.changes) fail(404, 'Administrator password could not be changed.');
    }
    return json({});
  }
  fail(404, 'Page not found.');
}

export default {
  async fetch(request, env) {
    if (!new URL(request.url).pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try { return await api(request, env); }
    catch (error) {
      if (!error.status) console.error('API failure', error.message);
      return json({ error: error.status ? error.message : 'The server could not complete the request.' }, error.status || 500);
    }
  }
};
