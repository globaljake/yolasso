// The relay with D1 played by node:sqlite (running the real migration) and Apple played by a pretend fetch that checks the
// provider token's signature with the public half of a key made here.
//   node --test test/
import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker, { LIMITS } from '../src/index.js';
import { forgetToken, providerToken, pkcs8 } from '../src/apns.js';

// D1's prepare / bind / first / run / all, on SQLite.
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../migrations/0001_devices.sql', import.meta.url), 'utf8'));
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

function limiter(limit) {
  const n = new Map();
  return { limit: async ({ key }) => { const c = n.get(key) ?? 0; if (c >= limit) return { success: false }; n.set(key, c + 1); return { success: true }; } };
}

const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const der = Buffer.from(await crypto.subtle.exportKey('pkcs8', keys.privateKey)).toString('base64');
const P8 = `-----BEGIN PRIVATE KEY-----\n${der.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;

let env, apple, logs;
const TOKEN = 'ab'.repeat(32), TOKEN2 = 'cd'.repeat(32);

beforeEach(() => {
  forgetToken();
  env = { DB: d1(), SEND_LIMIT: limiter(30), REGISTER_LIMIT: limiter(10), APNS_KEY_P8: P8, APNS_KEY_ID: 'KEYID12345', APNS_TEAM_ID: 'TEAMID1234', APNS_TOPICS: 'app.yolasso.phone, app.yolasso.phone.dev' };
  apple = { calls: [], answer: () => new Response(null, { status: 200 }) };
  globalThis.fetch = async (url, init) => { apple.calls.push({ url, init, body: JSON.parse(init.body) }); return apple.answer(apple.calls.length); };
  logs = [];
  console.log = (...a) => logs.push(a.join(' '));
});

const call = (path, body, { method = 'POST', type = 'application/json', raw } = {}) =>
  worker.fetch(new Request(`https://push.example${path}`, { method, headers: { 'content-type': type, 'cf-connecting-ip': '192.0.2.1' }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) }), env);
const register = async (token = TOKEN, e = 'production', more = {}) => (await (await call('/register', { token, env: e, ...more })).json()).secret;
const note = (secret, more = {}) => ({ secret, kind: 'ask', title: 'api-server', body: 'Keep the old cookie for a week?', terminal: 't3', computer: 'mac', ...more });

async function verifyJwt(jwt) {
  const [h, c, s] = jwt.split('.');
  const dec = (x) => Buffer.from(x.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, keys.publicKey, dec(s), new TextEncoder().encode(`${h}.${c}`));
  return { ok, head: JSON.parse(dec(h)), claims: JSON.parse(dec(c)) };
}

test('register gives a 256-bit secret and stores only its hash', async () => {
  const secret = await register();
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  const rows = env.DB.raw.prepare('SELECT * FROM devices').all();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token, TOKEN);
  assert.notEqual(rows[0].id, secret);
  assert.match(rows[0].id, /^[0-9a-f]{64}$/);
  assert.notEqual(await register(TOKEN2), secret, 'each phone its own');
});

test('register turns away bad tokens, envs and secrets', async () => {
  for (const b of [{}, { token: 'xyz', env: 'production' }, { token: TOKEN, env: 'dev' }, { token: TOKEN, env: 'sandbox', secret: 'short' }, { token: TOKEN, env: 'sandbox', topic: 'com.other.app' }]) {
    assert.equal((await call('/register', b)).status, 400, JSON.stringify(b));
  }
  assert.equal((await call('/register', null, { raw: 'not json' })).status, 400);
  assert.equal((await call('/register', { token: TOKEN, env: 'sandbox' }, { type: 'text/plain' })).status, 415);
});

test('re-registering with the secret keeps it and moves it to the new token; one entry per token', async () => {
  const secret = await register(TOKEN, 'sandbox');
  assert.equal(await register(TOKEN2, 'production', { secret }), secret);
  let rows = env.DB.raw.prepare('SELECT token, env FROM devices').all();
  assert.deepEqual(rows.map((r) => [r.token, r.env]), [[TOKEN2, 'production']]);
  // a reinstall: same token, no secret: the old entry goes
  const again = await register(TOKEN2);
  assert.notEqual(again, secret);
  rows = env.DB.raw.prepare('SELECT token FROM devices').all();
  assert.equal(rows.length, 1);
  assert.equal((await call('/send', note(secret))).status, 404, 'the old secret no longer sends');
  // an unknown secret on register: a new entry, not an error
  const unknown = 'A'.repeat(43);
  assert.notEqual(await register(TOKEN, 'sandbox', { secret: unknown }), unknown);
});

test('send: the right host, headers, payload and a valid ES256 provider token', async () => {
  const secret = await register(TOKEN, 'sandbox');
  const r = await call('/send', note(secret));
  assert.equal(r.status, 200);
  const [c] = apple.calls;
  assert.equal(c.url, `https://api.sandbox.push.apple.com/3/device/${TOKEN}`);
  assert.equal(c.init.headers['apns-topic'], 'app.yolasso.phone');
  assert.equal(c.init.headers['apns-push-type'], 'alert');
  assert.equal(c.init.headers['apns-priority'], '10');
  assert.deepEqual(c.body, { aps: { alert: { title: 'api-server', body: 'Keep the old cookie for a week?' }, sound: 'default', 'thread-id': 't3', category: 'yl.ask', 'mutable-content': 1 }, yolasso: { kind: 'ask', terminal: 't3', computer: 'mac' } });
  const { ok, head, claims } = await verifyJwt(c.init.headers.authorization.replace(/^bearer /, ''));
  assert.ok(ok, 'signature verifies');
  assert.deepEqual(head, { alg: 'ES256', kid: 'KEYID12345' });
  assert.equal(claims.iss, 'TEAMID1234');
  assert.ok(Math.abs(claims.iat - Date.now() / 1000) < 5);

  // A reply: the same kind of notification, its kind passed on for the phone.
  await call('/send', note(secret, { kind: 'reply', title: 'notes', body: 'Moved the cookie check to the API.' }));
  assert.deepEqual(apple.calls.at(-1).body, { aps: { alert: { title: 'notes', body: 'Moved the cookie check to the API.' }, sound: 'default', 'thread-id': 't3', category: 'yl.message', 'mutable-content': 1 }, yolasso: { kind: 'reply', terminal: 't3', computer: 'mac' } });
  // Who said it, and an ask's answers: passed on for the phone's buttons, and nothing else that came along.
  await call('/send', note(secret, { kind: 'reply', title: 'notes', body: 'Hi.', sender: 'notes' }));
  assert.deepEqual(apple.calls.at(-1).body.yolasso, { kind: 'reply', terminal: 't3', computer: 'mac', sender: 'notes' });
  const choices = [{ pick: 1, label: 'Yes' }, { pick: 3, label: 'No' }];
  await call('/send', note(secret, { sender: 'api-server', id: '0123456789ab', choices: choices.map((c) => ({ ...c, extra: 'x' })), text: true }));
  assert.deepEqual(apple.calls.at(-1).body.yolasso, { kind: 'ask', terminal: 't3', computer: 'mac', sender: 'api-server', id: '0123456789ab', choices, text: true });
  // A test or done: no category, nothing for the extension to rewrite.
  await call('/send', note(secret, { kind: 'test', title: 'Mac' }));
  assert.deepEqual(apple.calls.at(-1).body.aps, { alert: { title: 'Mac', body: 'Keep the old cookie for a week?' }, sound: 'default', 'thread-id': 't3' });
  apple.calls.splice(1);

  const prod = await register(TOKEN2, 'production');
  await call('/send', note(prod));
  assert.equal(apple.calls[1].url, `https://api.push.apple.com/3/device/${TOKEN2}`);

  // Yo Lasso Dev: its own topic
  const dev = await register('ef'.repeat(32), 'sandbox', { topic: 'app.yolasso.phone.dev' });
  await call('/send', note(dev));
  assert.equal(apple.calls[2].init.headers['apns-topic'], 'app.yolasso.phone.dev');
});

test('the provider token is reused for 50 minutes, then made again', async () => {
  const t0 = Date.now();
  const a = await providerToken(env, t0), b = await providerToken(env, t0 + 49 * 60e3), c = await providerToken(env, t0 + 51 * 60e3);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('the key works with or without its PEM lines, and with escaped newlines', async () => {
  const body = P8.replace(/-----[^-]+-----/g, '').replace(/\s/g, '');
  assert.deepEqual(pkcs8(body), pkcs8(P8));
  assert.deepEqual(pkcs8(P8.replace(/\n/g, '\\n')), pkcs8(P8));
});

test('send checks sizes and fields', async () => {
  const secret = await register();
  const bad = [
    { kind: 'spam' }, { title: '' }, { title: 'x'.repeat(LIMITS.title + 1) }, { body: 'x'.repeat(LIMITS.body + 1) },
    { terminal: 'x'.repeat(LIMITS.terminal + 1) }, { computer: 5 }, { secret: 'nope' },
    { sender: 5 }, { sender: 'x'.repeat(LIMITS.sender + 1) }, { id: 'xyz' }, { id: '0123456789AB' }, { id: 12 }, { text: 'yes' },
    { choices: 'Yes' }, { choices: [{ pick: 1, label: 'a' }, { pick: 2, label: 'b' }, { pick: 3, label: 'c' }, { pick: 4, label: 'd' }, { pick: 5, label: 'e' }] },
    { choices: [{ pick: 0, label: 'a' }] }, { choices: [{ pick: 21, label: 'a' }] }, { choices: [{ pick: 1.5, label: 'a' }] }, { choices: [{ pick: '1', label: 'a' }] },
    { choices: [{ pick: 1, label: '' }] }, { choices: [{ pick: 1, label: ' ' }] }, { choices: [{ pick: 1, label: 'x'.repeat(LIMITS.label + 1) }] }, { choices: [null] },
  ];
  for (const b of bad) assert.equal((await call('/send', note(secret, b))).status, 400, JSON.stringify(b));
  assert.equal((await call('/send', null, { raw: JSON.stringify(note(secret, { pad: 'x'.repeat(5000) })) })).status, 413);
  assert.equal((await call('/send', note('B'.repeat(43)))).status, 404);
  assert.equal(apple.calls.length, 0);
});

test('send is rate limited per secret', async () => {
  const secret = await register(), other = await register(TOKEN2);
  for (let i = 0; i < 30; i++) assert.equal((await call('/send', note(secret))).status, 200);
  assert.equal((await call('/send', note(secret))).status, 429);
  assert.equal((await call('/send', note(other))).status, 200, 'another phone is not held up');
});

test('register is rate limited per address', async () => {
  for (let i = 0; i < 10; i++) await register(TOKEN);
  assert.equal((await call('/register', { token: TOKEN, env: 'sandbox' })).status, 429);
});

test('a dead token (410, BadDeviceToken) is dropped and the Mac told', async () => {
  for (const [status, reason] of [[410, 'Unregistered'], [400, 'BadDeviceToken'], [400, 'DeviceTokenNotForTopic']]) {
    const secret = await register();
    apple.answer = () => Response.json({ reason }, { status });
    const r = await call('/send', note(secret));
    assert.equal(r.status, 410, reason);
    assert.deepEqual(await r.json(), { gone: true, reason });
    assert.equal(env.DB.raw.prepare('SELECT count(*) n FROM devices').get().n, 0);
  }
});

test('other Apple errors are passed on and keep the token', async () => {
  const secret = await register();
  apple.answer = () => Response.json({ reason: 'TooManyRequests' }, { status: 429 });
  const r = await call('/send', note(secret));
  assert.equal(r.status, 502);
  assert.equal((await r.json()).reason, 'TooManyRequests');
  assert.equal(env.DB.raw.prepare('SELECT count(*) n FROM devices').get().n, 1);
});

test('an expired provider token is made again and the send retried once', async () => {
  const secret = await register();
  apple.answer = (n) => (n === 1 ? Response.json({ reason: 'ExpiredProviderToken' }, { status: 403 }) : new Response(null, { status: 200 }));
  assert.equal((await call('/send', note(secret))).status, 200);
  assert.equal(apple.calls.length, 2);
  apple.calls = [];
  apple.answer = () => Response.json({ reason: 'InvalidProviderToken' }, { status: 403 });
  assert.equal((await call('/send', note(secret))).status, 502, 'no retry loop');
  assert.equal(apple.calls.length, 2);
});

test('unregister forgets the phone', async () => {
  const secret = await register();
  assert.equal((await call('/unregister', { secret })).status, 200);
  assert.equal((await call('/send', note(secret))).status, 404);
});

test('nothing a notification says, nor any token or secret, is logged', async () => {
  const secret = await register();
  apple.answer = () => Response.json({ reason: 'BadDeviceToken' }, { status: 400 });
  await call('/send', note(secret, { title: 'TITLE-MARK', body: 'BODY-MARK' }));
  const all = logs.join('\n');
  assert.ok(logs.length > 0);
  for (const s of ['TITLE-MARK', 'BODY-MARK', secret, TOKEN, 't3']) assert.ok(!all.includes(s), s);
});

test('routes and methods', async () => {
  assert.equal((await call('/', undefined, { method: 'GET' })).status, 200);
  assert.equal((await call('/send', undefined, { method: 'GET' })).status, 405);
  assert.equal((await call('/nope', {})).status, 404);
});
