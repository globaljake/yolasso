// Live Activities through the relay (src/live.js): tokens from the phone, updates from the Mac, as liveactivity pushes.
//   node --test test/
import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from '../src/index.js';
import { forgetToken } from '../src/apns.js';
import { contentState, aps } from '../src/live.js';

function d1() {
  const db = new DatabaseSync(':memory:');
  for (const f of ['0001_devices.sql', '0002_live.sql']) db.exec(fs.readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  const prepare = (sql) => {
    let args = [];
    const st = { bind: (...a) => { args = a; return st; },
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; } };
    return st;
  };
  return { prepare, raw: db };
}
const limiter = (limit) => { const n = new Map(); return { limit: async ({ key }) => { const c = n.get(key) ?? 0; if (c >= limit) return { success: false }; n.set(key, c + 1); return { success: true }; } }; };

const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');
const P8 = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
const TOKEN = 'ab'.repeat(32), START = 'cd'.repeat(32), UPDATE = 'ef'.repeat(32);
let env, apple;

beforeEach(() => {
  forgetToken();
  env = { DB: d1(), SEND_LIMIT: limiter(30), REGISTER_LIMIT: limiter(10), APNS_KEY_P8: P8, APNS_KEY_ID: 'KEYID12345', APNS_TEAM_ID: 'TEAMID1234', APNS_TOPICS: 'app.yolasso.phone,app.yolasso.phone.dev' };
  apple = { calls: [], answer: () => new Response(null, { status: 200 }) };
  globalThis.fetch = async (url, init) => { apple.calls.push({ url, init, body: JSON.parse(init.body) }); return apple.answer(apple.calls.length); };
  console.log = () => {};
});

const call = (path, body) => worker.fetch(new Request(`https://push.example${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.1' }, body: JSON.stringify(body) }), env);
const register = async () => (await (await call('/register', { token: TOKEN, env: 'sandbox', topic: 'app.yolasso.phone.dev' })).json()).secret;
const update = (secret, more = {}) => ({ secret, computer: 'https://mac.ts.net', terminal: 't1', event: 'update', state: { state: 'needs', text: 'Take it?', prompt: 'a1b2c3d4e5f6', choices: ['Take it', 'Skip'] }, ...more });

test('an activity token, then an update goes to it as a liveactivity push', async () => {
  const secret = await register();
  assert.equal((await call('/live-token', { secret, kind: 'update', token: UPDATE, computer: 'https://mac.ts.net', terminal: 't1' })).status, 200);
  const r = await call('/live', update(secret, { alert: { title: 'trading', body: 'Take it?' } }));
  assert.equal(r.status, 200);
  const [c] = apple.calls;
  assert.match(c.url, new RegExp(`api\\.sandbox\\.push\\.apple\\.com/3/device/${UPDATE}$`));
  assert.equal(c.init.headers['apns-push-type'], 'liveactivity');
  assert.equal(c.init.headers['apns-topic'], 'app.yolasso.phone.dev.push-type.liveactivity');
  assert.equal(c.init.headers['apns-priority'], '10');
  assert.equal(c.body.aps.event, 'update');
  assert.deepEqual(c.body.aps['content-state'].choices, ['Take it', 'Skip']);
  assert.equal(c.body.aps['content-state'].prompt, 'a1b2c3d4e5f6');
  assert.equal(c.body.aps.alert.title, 'trading');
});

test('no activity: 404, unless it may start one with the push-to-start token', async () => {
  const secret = await register();
  assert.equal((await call('/live', update(secret))).status, 404);
  await call('/live-token', { secret, kind: 'start', token: START });
  assert.equal((await call('/live', update(secret))).status, 404, 'no start asked for');
  const r = await call('/live', update(secret, { start: { name: 'trading', machine: 'Mac' } }));
  assert.deepEqual(await r.json(), { ok: true, started: true });
  const b = apple.calls.at(-1).body.aps;
  assert.match(apple.calls.at(-1).url, new RegExp(`${START}$`));
  assert.equal(b.event, 'start');
  assert.equal(b['attributes-type'], 'AgentActivityAttributes');
  assert.deepEqual(b.attributes, { origin: 'https://mac.ts.net', terminal: 't1', name: 'trading', machine: 'Mac' });
  assert.equal(b.alert.title, 'trading');
});

test('end with a dismissal date; a working update is low priority', async () => {
  const secret = await register();
  await call('/live-token', { secret, kind: 'update', token: UPDATE, computer: 'https://mac.ts.net', terminal: 't1' });
  await call('/live', update(secret, { state: { state: 'working', since: 100 } }));
  assert.equal(apple.calls[0].init.headers['apns-priority'], '5');
  await call('/live', update(secret, { event: 'end', state: { state: 'replied', text: 'Done.' }, dismissal: 2000000000 }));
  assert.equal(apple.calls[1].body.aps.event, 'end');
  assert.equal(apple.calls[1].body.aps['dismissal-date'], 2000000000);
});

test('a dead activity token is dropped; forgetting a token works', async () => {
  const secret = await register();
  await call('/live-token', { secret, kind: 'update', token: UPDATE, computer: 'https://mac.ts.net', terminal: 't1' });
  apple.answer = () => new Response(JSON.stringify({ reason: 'BadDeviceToken' }), { status: 400 });
  assert.equal((await call('/live', update(secret))).status, 410);
  assert.equal(env.DB.raw.prepare('SELECT COUNT(*) n FROM live_tokens').get().n, 0);
  apple.answer = () => new Response(null, { status: 200 });
  await call('/live-token', { secret, kind: 'update', token: UPDATE, computer: 'https://mac.ts.net', terminal: 't1' });
  await call('/live-token', { secret, kind: 'update', token: null, computer: 'https://mac.ts.net', terminal: 't1' });
  assert.equal((await call('/live', update(secret))).status, 404);
});

test('bad requests are turned away', async () => {
  const secret = await register();
  assert.equal((await call('/live-token', { secret: 'x', kind: 'start', token: START })).status, 400);
  assert.equal((await call('/live-token', { secret, kind: 'other', token: START })).status, 400);
  assert.equal((await call('/live-token', { secret, kind: 'update', token: UPDATE })).status, 400);
  assert.equal((await call('/live-token', { secret: 'A'.repeat(43), kind: 'start', token: START })).status, 404);
  assert.equal((await call('/live', update(secret, { state: { state: 'dancing' } }))).status, 400);
  assert.equal((await call('/live', update(secret, { event: 'start' }))).status, 400);
});

test('the content-state keeps only what the app knows, trimmed', () => {
  const s = contentState({ state: 'needs', text: 'x'.repeat(900), choices: ['a', 2, 'b'.repeat(90), 'c', 'd', 'e'], prompt: 'nothex!', evil: 1 });
  assert.equal(s.text.length, 400);
  assert.deepEqual(s.choices.map((c) => c.length), [1, 40, 1, 1]);
  assert.equal(s.prompt, '');
  assert.equal(s.evil, undefined);
  assert.equal(aps({ event: 'update', state: s }, 5000).aps.timestamp, 5);
});
