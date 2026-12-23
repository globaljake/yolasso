// Checks notifications on the phone (helpers/push.mjs) all the way to Apple: this computer's side, sending to the real relay
// code (relay/src/index.js, run here with node:sqlite for its database), which sends to a pretend Apple. What's sent and when:
// a question once, a permission prompt once, a reply from an agent you talked to (and then no done), done only if asked
// for, nothing to a phone that's open, the short words when you asked for them, and a phone Apple no longer knows
// forgotten on both sides.
//   node checks/push.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import relay from '../relay/src/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.YOLASSO_PUSH_WAIT = '50';      // read when push.mjs loads
const push = await import('../helpers/push.mjs');

// The relay's database, its key, and Apple.
const db = new DatabaseSync(':memory:');
db.exec(fs.readFileSync(new URL('../relay/migrations/0001_devices.sql', import.meta.url), 'utf8'));
const D1 = { prepare: (sql) => { let a = []; const st = { bind: (...x) => { a = x; return st; }, first: async () => db.prepare(sql).get(...a) ?? null, run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }) }; return st; } };
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const P8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
const env = { DB: D1, APNS_KEY_P8: P8, APNS_KEY_ID: 'KEYID12345', APNS_TEAM_ID: 'TEAMID1234', APNS_TOPICS: 'app.yolasso.phone' };
let apple = [], appleSays = () => new Response(null, { status: 200 });
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => { apple.push({ url: String(url), body: JSON.parse(init.body) }); return appleSays(); };      // the relay's fetch: Apple
const toRelay = (url, init) => { assert.ok(url.startsWith('https://push.example/')); return relay.fetch(new Request(url, init), env); };
console.log = () => {};      // the relay's own log lines

// The phone registers with the relay, as the app does, and gets its secret.
const reg = await relay.fetch(new Request('https://push.example/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: 'ab'.repeat(32), env: 'sandbox' }) }), env);
const { secret } = await reg.json();
assert.match(secret, /^[\w-]{43}$/);

// This computer, with a pretend events.mjs.
let listener = null, streams = 0;
const events = { listen: (fn) => { listener = fn; return () => { listener = null; }; }, streams: () => streams };
const say = async (ev) => { listener?.(ev); await sleep(5); };
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-push-'));
let said = { t3: 'Moved the cookie check into the API, and the tests pass.' }, talkedTo = {};
const about = async (t, kind) => ({ name: { t1: 'api-server', t2: 'notes', t3: 'web' }[t] ?? '', question: t === 't1' ? 'Keep the old cookie for a week?' : '', ...(kind === 'reply' && { said: said[t] ?? '' }) });
const talked = (t) => talkedTo[t] ?? 0;
push.init(DIR, { about, talked, send: toRelay, events });

assert.equal(listener, null, 'no phone: nothing listens');
assert.deepEqual(push.target('iphone-1'), { target: false, questions: true, replies: true, done: false, full: true });
assert.equal(push.setTarget({ phone: '../x', secret })[0], 400);
assert.equal(push.setTarget({ phone: 'iphone-1', secret: 'short' })[0], 400);
assert.equal(push.setTarget({ phone: 'iphone-1', secret, relay: 'http://push.example' })[0], 400, 'https only');
assert.equal(push.setTarget({ phone: 'iphone-1', done: true })[0], 404, 'flags need a target first');
assert.deepEqual(push.setTarget({ phone: 'iphone-1', secret, relay: 'https://push.example', computer: 'https://mac.example.ts.net' }), [200, { ok: true, target: true, questions: true, replies: true, done: false, full: true }]);
assert.ok(listener, 'a phone to tell: it listens');
assert.equal(fs.statSync(path.join(DIR, 'push.json')).mode & 0o777, 0o600);
assert.equal(JSON.parse(fs.readFileSync(path.join(DIR, 'push.json'), 'utf8')).phones['iphone-1'].secret, secret);

// A question: once, with its words, to the phone's token at Apple's sandbox.
await say({ type: 'status', terminal: 't1', status: 'working', since: 1 });
await say({ type: 'status', terminal: 't1', status: 'blocked', since: 2 });
await say({ type: 'ask', terminal: 't1', at: 100 });
await say({ type: 'ask', terminal: 't1', at: 100 });
await sleep(80);
assert.equal(apple.length, 1, 'once: the ask, and not again for its blocked status');
assert.equal(apple[0].url, `https://api.sandbox.push.apple.com/3/device/${'ab'.repeat(32)}`);
assert.deepEqual(apple[0].body, { aps: { alert: { title: 'api-server', body: 'Keep the old cookie for a week?' }, sound: 'default', 'thread-id': 't1' }, yolasso: { kind: 'ask', terminal: 't1', computer: 'https://mac.example.ts.net' } });

// A permission prompt (blocked, no ask event): once, after a moment.
apple = [];
await say({ type: 'status', terminal: 't2', status: 'working', since: 1 });
await say({ type: 'status', terminal: 't2', status: 'blocked', since: 2 });
await sleep(80);
assert.equal(apple.length, 1);
assert.deepEqual(apple[0].body.aps.alert, { title: 'notes needs you', body: '' });

// Done: not unless asked for; then once a minute at most.
apple = [];
await say({ type: 'status', terminal: 't1', status: 'working', since: 3 });
await say({ type: 'status', terminal: 't1', status: 'done', since: 4 });
assert.equal(apple.length, 0);
push.setTarget({ phone: 'iphone-1', done: true });
await say({ type: 'status', terminal: 't1', status: 'working', since: 5 });
await say({ type: 'status', terminal: 't1', status: 'idle', since: 6 });
await say({ type: 'status', terminal: 't1', status: 'working', since: 7 });
await say({ type: 'status', terminal: 't1', status: 'done', since: 8 });
assert.equal(apple.length, 1);
assert.equal(apple[0].body.yolasso.kind, 'done');

// A reply: an agent you talked to lately finished. "<agent>: <what it said>", and not also a done (done is on here).
apple = [];
talkedTo.t3 = Date.now() - 60000;
await say({ type: 'status', terminal: 't3', status: 'working', since: 1 });
await say({ type: 'status', terminal: 't3', status: 'done', since: 2 });
await sleep(20);
assert.equal(apple.length, 1, 'one event, one notification');
assert.deepEqual(apple[0].body, { aps: { alert: { title: 'web', body: 'Moved the cookie check into the API, and the tests pass.' }, sound: 'default', 'thread-id': 't3' }, yolasso: { kind: 'reply', terminal: 't3', computer: 'https://mac.example.ts.net' } });
// A status that flickers: the same words again soon aren't sent again; new words after 5 s are.
await say({ type: 'status', terminal: 't3', status: 'working', since: 3 });
await say({ type: 'status', terminal: 't3', status: 'idle', since: 4 });
assert.equal(apple.length, 1, 'same reply: once');
// Long replies are cut to about 150 characters.
said.t3 = 'word '.repeat(80);
const realNow = Date.now; Date.now = () => realNow() + 6000;
await say({ type: 'status', terminal: 't3', status: 'working', since: 5 });
await say({ type: 'status', terminal: 't3', status: 'done', since: 6 });
Date.now = realNow;
assert.equal(apple.length, 2);
assert.ok(apple[1].body.aps.alert.body.length <= 150 && apple[1].body.aps.alert.body.endsWith('…'));
// Talked to more than an hour ago: a done, not a reply.
apple = [];
talkedTo.t3 = Date.now() - 2 * 3600e3; Date.now = () => realNow() + 70000;
await say({ type: 'status', terminal: 't3', status: 'working', since: 7 });
await say({ type: 'status', terminal: 't3', status: 'done', since: 8 });
Date.now = realNow;
assert.equal(apple.length, 1);
assert.equal(apple[0].body.yolasso.kind, 'done');
// Replies off: an agent you talked to is a done (done is on).
apple = []; talkedTo.t3 = Date.now(); said.t3 = 'Something new.';
push.setTarget({ phone: 'iphone-1', replies: false });
assert.equal(push.target('iphone-1').replies, false);
Date.now = () => realNow() + 140000;
await say({ type: 'status', terminal: 't3', status: 'working', since: 9 });
await say({ type: 'status', terminal: 't3', status: 'done', since: 10 });
Date.now = realNow;
assert.equal(apple.length, 1);
assert.equal(apple[0].body.yolasso.kind, 'done');
push.setTarget({ phone: 'iphone-1', replies: true, done: false });
// Done off, replies on: an agent you didn't talk to says nothing.
apple = [];
await say({ type: 'status', terminal: 't2', status: 'working', since: 11 });
await say({ type: 'status', terminal: 't2', status: 'done', since: 12 });
assert.equal(apple.length, 0);
// The question itself off: "<agent> replied", no words.
push.setTarget({ phone: 'iphone-1', full: false });
said.t3 = 'Private words.'; Date.now = () => realNow() + 200000;
await say({ type: 'status', terminal: 't3', status: 'working', since: 13 });
await say({ type: 'status', terminal: 't3', status: 'done', since: 14 });
Date.now = realNow;
assert.deepEqual(apple[0].body.aps.alert, { title: 'web replied', body: '' });
// Open in front of you: nothing (the app's own banner shows it).
apple = []; push.setTarget({ phone: 'iphone-1', full: true, done: true, here: true }); streams = 1; said.t3 = 'Looking now.';
Date.now = () => realNow() + 300000;
await say({ type: 'status', terminal: 't3', status: 'working', since: 15 });
await say({ type: 'status', terminal: 't3', status: 'done', since: 16 });
Date.now = realNow;
assert.equal(apple.length, 0, 'open: no push');
push.setTarget({ phone: 'iphone-1', here: false }); streams = 0;

// The phone is open in front of you (it said so, and it's streaming): nothing. Gone to the background: again.
apple = [];
push.setTarget({ phone: 'iphone-1', here: true }); streams = 1;
await say({ type: 'ask', terminal: 't1', at: 200 });
assert.equal(apple.length, 0, 'open: nothing');
streams = 0;
await say({ type: 'ask', terminal: 't1', at: 201 });
assert.equal(apple.length, 1, 'said it was open, but its stream is gone: sent');
streams = 1; push.setTarget({ phone: 'iphone-1', here: false });
await say({ type: 'ask', terminal: 't1', at: 202 });
assert.equal(apple.length, 2, 'in the background: sent');

// Only the agent's name, when you asked for that.
apple = [];
push.setTarget({ phone: 'iphone-1', full: false, questions: true });
assert.deepEqual(push.target('iphone-1'), { target: true, questions: true, replies: true, done: true, full: false });
await say({ type: 'ask', terminal: 't1', at: 300 });
assert.deepEqual(apple[0].body.aps.alert, { title: 'api-server needs you', body: '' });
// Questions off: none.
push.setTarget({ phone: 'iphone-1', questions: false });
await say({ type: 'ask', terminal: 't1', at: 301 });
assert.equal(apple.length, 1);

// The test, through the relay.
apple = [];
assert.deepEqual(await push.test('iphone-1', 'Mac'), { ok: true, status: 200, why: '' });
assert.equal(apple[0].body.yolasso.kind, 'test');
assert.equal((await push.test('iphone-2')).status, 404);

// Apple says the token is dead: the relay drops it, and this computer forgets the phone and stops listening.
appleSays = () => Response.json({ reason: 'BadDeviceToken' }, { status: 400 });
const r = await push.test('iphone-1');
assert.equal(r.status, 410);
assert.equal(push.target('iphone-1').target, false);
assert.equal(listener, null);
assert.equal(db.prepare('SELECT count(*) n FROM devices').get().n, 0);

// Kept across restarts; forgotten with secret null.
appleSays = () => new Response(null, { status: 200 });
push.setTarget({ phone: 'iphone-3', secret, relay: 'https://push.example' });
push.init(DIR, { about, talked, send: toRelay, events });
assert.equal(push.target('iphone-3').target, true);
assert.ok(listener);
push.setTarget({ phone: 'iphone-3', secret: null });
assert.equal(push.target('iphone-3').target, false);
assert.equal(listener, null);
// A relay that can't be reached: said so, nothing thrown.
push.setTarget({ phone: 'iphone-4', secret, relay: 'https://push.example' });
push.init(DIR, { about, send: async () => { throw new Error('offline'); }, events });
assert.deepEqual(await push.test('iphone-4'), { ok: false, status: 0, why: "Couldn't reach the push service." });

push.stop(); globalThis.fetch = realFetch; fs.rmSync(DIR, { recursive: true });
process.stdout.write('ok\n');
