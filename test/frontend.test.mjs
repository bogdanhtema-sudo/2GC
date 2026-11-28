import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { parseHTML } from 'linkedom';

test('expanded level, copy, video links, and rankings', async t => {
  const { document, Event } = parseHTML(await readFile('public/index.html', 'utf8'));
  const player = { id: randomUUID(), name: 'Test player', color: '#123456' };
  const level = {
    id: randomUUID(), gd: '123456789', name: 'Test level', pts: 25,
    cr: player.id, ver: player.id, w: [player.id],
    yt: 'https://www.youtube.com/watch?v=abcdefghijk',
    showcase: 'https://www.youtube.com/watch?v=12345678901',
    frame: 'https://www.youtube.com/watch?v=ABCDEFGHIJK'
  };
  const extra = { ...level, id: randomUUID(), gd: '100000002', name: 'Test extended', pts: 0 };
  const list = { users: [player], levels: [extra, level], admins: [], revision: 1 };
  let copied;
  let theme;
  t.mock.method(globalThis, 'fetch', async path => Response.json(
    path === '/api/list' ? list
      : path === '/api/session' ? null
      : { ...list, day: '2026-01-01' }
  ));
  t.mock.method(globalThis, 'setInterval', () => {});
  t.mock.method(globalThis, 'setTimeout', () => {});
  for (const [key, value] of Object.entries({
    document,
    localStorage: { getItem: () => theme, setItem: (_, value) => { theme = value; } },
    navigator: { clipboard: { writeText: async text => { copied = text; } } }
  })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
  }

  await import('../public/app.mjs');
  await setImmediate();
  const find = selector => document.querySelector(selector);
  const click = selector => find(selector).dispatchEvent(new Event('click', { bubbles: true }));
  assert.match(find('#main').textContent, /Test level.*Extended list.*Test extended/);
  click('.toggle');
  assert.equal(find('.toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(find('.level-id').textContent, level.gd);
  assert.deepEqual([...document.querySelectorAll('.dt a')].map(link => [
    link.textContent, link.getAttribute('href'), link.getAttribute('target')
  ]), [
    ['Completion video', level.yt, '_blank'],
    ['Showcase', level.showcase, '_blank'],
    ['Frame counter', level.frame, '_blank']
  ]);
  click('[data-a=copy]');
  await setImmediate();
  assert.equal(copied, level.gd);
  click('[data-v=players]');
  assert.match(find('#main').textContent, /Test player25 pts/);
  click('[data-v=past]');
  await setImmediate();
  assert.match(find('#pb').textContent, /2026-01-01.*Extended list.*Test player25 pts/);
  click('[data-a=th]');
  assert.equal(document.documentElement.dataset.theme, 'light');
  click('[data-a=adm]');
  assert.deepEqual([...document.querySelectorAll('#md input')].map(input => input.getAttribute('aria-label')), ['Name', 'Password']);
});
