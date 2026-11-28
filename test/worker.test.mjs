import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const origin = 'https://2gc.example';
const owner = 'RegeleTransilvaniei';

test('D1 rankings, administrator permissions, and persistent history', async t => {
  const storage = await mkdtemp(join(tmpdir(), '2gc-d1-test-'));
  const ownerPassword = randomUUID();
  const administratorPassword = randomUUID();
  const pepper = randomBytes(32).toString('hex');
  const createWorker = setup => new Miniflare(convertV4MiniflareOptions({
    resourcePersistencePath: storage,
    workers: [{
      name: '2gc',
      modules: ['worker.mjs', 'public/video.mjs'].map(path => ({ type: 'ESModule', path })),
      compatibilityDate: '2026-11-01',
      d1Databases: { DB: '2gc-test' },
      bindings: { AUTH_PEPPER: pepper, ...(setup ? { OWNER_SETUP_PASSWORD: ownerPassword } : {}) }
    }]
  }));
  let worker = createWorker(true);
  t.after(async () => {
    await worker.dispose();
    await rm(storage, { recursive: true, force: true });
  });
  const db = await worker.getD1Database('DB');
  const schema = await readFile('migrations/0001_initial.sql', 'utf8');
  // D1 prepare accepts one statement, including a complete trigger definition.
  const [tables, trigger] = schema.split('CREATE TRIGGER');
  await db.batch([
    ...tables.split(';').map(statement => statement.trim()).filter(Boolean).map(statement => db.prepare(statement)),
    db.prepare('CREATE TRIGGER' + trigger)
  ]);

  async function request(path, status, { method = 'GET', value, cookie, site = origin } = {}) {
    const response = await worker.dispatchFetch(origin + '/api/' + path, {
      method,
      headers: { Origin: site, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(value)
    });
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    return { data, headers: response.headers };
  }
  async function login(name, password, status = 200) {
    const { headers } = await request('login', status, { method: 'POST', value: { name, password } });
    const token = headers.get('Set-Cookie');
    if (status !== 200) return assert.equal(token, null);
    assert.match(token, /Path=\/; Max-Age=28800; Secure; HttpOnly; SameSite=Strict/);
    return token.split(';')[0];
  }
  const write = (cookie, value, status = 200, site) => request('list', status, { method: 'PUT', cookie, value, site });
  const admins = (cookie, method, value, status = 200) => request('admins', status, { method, cookie, value });

  assert.deepEqual((await request('list', 200)).data.levels, []);
  await login(owner, randomUUID(), 401);
  const ownerCookie = await login(owner, ownerPassword);
  assert.deepEqual((await admins(ownerCookie, 'GET')).data, [{ name: owner, owner: 1 }]);
  await admins(ownerCookie, 'POST', { name: 'Test moderator', password: administratorPassword, owner: 1 });
  const moderator = await login('test moderator', administratorPassword);
  assert.equal((await request('session', 200, { cookie: moderator })).data.owner, 0);
  await admins(moderator, 'POST', { name: 'Another admin', password: randomUUID() }, 403);
  await admins(moderator, 'PATCH', { name: owner, password: randomUUID() }, 403);
  await admins(moderator, 'DELETE', { name: owner }, 403);
  await admins(ownerCookie, 'DELETE', { name: owner }, 404);
  await request('backup', 403, { cookie: moderator });

  const player = { id: randomUUID(), name: 'Test player', color: '', pfp: '' };
  const completer = { ...player, id: randomUUID(), name: 'Test completer' };
  const level = {
    id: randomUUID(), gd: '12345678', name: 'Test level', pts: 30, cr: player.id, ver: player.id, vd: '2026-01-01',
    yt: 'https://youtu.be/abcdefghijk', showcase: 'https://www.youtube.com/watch?v=12345678901',
    frame: 'https://www.youtube.com/shorts/ABCDEFGHIJK', w: [player.id, completer.id, completer.id]
  };
  const extra = { ...level, id: randomUUID(), gd: '12345679', name: 'Test extended', pts: 0, w: [] };
  const update = { revision: 0, users: [player, completer], levels: [level, extra] };
  await write(null, update, 401);
  await write(moderator, update, 403, 'https://another.example');
  for (const key of ['yt', 'showcase', 'frame']) {
    await write(moderator, { ...update, levels: [{ ...level, [key]: '' }] }, 400);
  }
  await write(moderator, { ...update, levels: [{ ...level, yt: 'https://youtube.com.example/watch?v=abcdefghijk' }] }, 400);
  await write(moderator, { ...update, levels: [{ ...level, gd: 'abc' }] }, 400);
  await write(moderator, { ...update, levels: [{ ...level, frame: level.yt }] }, 400);
  await write(moderator, { ...update, users: [{ ...player, color: '#abc123' }, completer] }, 403);
  const created = (await write(moderator, update)).data;
  assert.equal(created.levels[0].yt, 'https://www.youtube.com/watch?v=abcdefghijk');
  assert.equal(created.levels[0].frame, 'https://www.youtube.com/watch?v=ABCDEFGHIJK');
  assert.equal(created.levels[0].by, 'Test moderator');
  assert.deepEqual(created.levels[0].w, [player.id, completer.id]);
  await write(ownerCookie, update, 409);
  const edited = (await write(ownerCookie, {
    ...created, users: [{ ...player, color: '#abc123', pfp: 'data:image/jpeg;base64,AAAA' }, completer],
    levels: [{ ...created.levels[0], pts: 45, gd: '12345680' }, extra]
  })).data;
  const oldDay = '2000-01-01';
  await db.prepare("INSERT INTO history SELECT ?, data FROM history WHERE day = date('now')").bind(oldDay).run();
  await write(ownerCookie, { ...edited, levels: [extra] });
  assert.deepEqual((await request('history?day=1999-01-01', 200)).data, null);
  const old = (await request('history?day=2000-01-02', 200)).data;
  assert.equal(old.day, oldDay);
  assert.deepEqual(old.levels.map(level => level.pts), [45, 0]);
  assert.deepEqual(old.levels[0].w, [player.id, completer.id]);
  assert.equal(old.levels[0].ver, player.id);

  const backup = await request('backup', 200, { cookie: ownerCookie });
  assert.match(backup.headers.get('Content-Disposition'), /attachment/);
  assert.equal(backup.data.current.levels.length, 1);
  assert.equal(backup.data.history[oldDay].levels[0].pts, 45);
  assert.equal(backup.data.current.users[0].color, '#abc123');
  assert.equal(backup.data.current.users[0].pfp, 'data:image/jpeg;base64,AAAA');
  assert.doesNotMatch(JSON.stringify(backup.data), /password|salt|hash/i);

  await worker.dispose();
  worker = createWorker(false);
  const current = (await request('list', 200)).data;
  assert.equal(current.levels[0].gd, extra.gd);
  assert.deepEqual((await request('history?day=2000-01-02', 200)).data, old);
  assert.equal((await request('session', 200, { cookie: ownerCookie })).data.name, owner);
  const changed = randomUUID();
  await admins(ownerCookie, 'PATCH', { name: 'Test moderator', password: changed });
  assert.equal((await request('session', 200, { cookie: moderator })).data, null);
  await login('Test moderator', administratorPassword, 401);
  const newModerator = await login('Test moderator', changed);
  await admins(ownerCookie, 'DELETE', { name: 'Test moderator' });
  await write(newModerator, current, 401);
  await request('logout', 200, { method: 'POST', cookie: ownerCookie });
  assert.equal((await request('session', 200, { cookie: ownerCookie })).data, null);
  assert.ok(await login(owner, ownerPassword));
});
