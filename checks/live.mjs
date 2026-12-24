// Checks Live Activities (helpers/live.mjs, through push.mjs) all the way to Apple: this computer sending to the real relay
// code (relay/src/index.js + live.js, node:sqlite for its database), which sends liveactivity pushes to a pretend Apple.
// Working, a question with its choices (and an alert), the reply, the end after it lingers; nothing for agents the phone
// doesn't follow; a push-to-start when the activity is gone; an activity the relay doesn't have is dropped here.
//   node checks/live.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import relay from '../relay/src/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.YOLASSO_PUSH_WAIT = '50';
process.env.YOLASSO_PUSH_LOOKS = '0,30';
process.env.YOLASSO_LIVE_LINGER = '80';
const push = await import('../helpers/push.mjs');
const { oneTap } = await import('../helpers/live.mjs');

const db = new DatabaseSync(':memory:');
for (const f of ['0001_devices.sql', '0002_live.sql']) db.exec(fs.readFileSync(new URL(`../relay/migrations/${f}`, import.meta.url), 'utf8'));
const D1 = { prepare: (sql) => { let a = []; const st = { bind: (...x) => { a = x; return st; }, first: async () => db.prepare(sql).get(...a) ?? null, run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...a).changes) } }) }; return st; } };
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const P8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
const env = { DB: D1, APNS_KEY_P8: P8, APNS_KEY_ID: 'KEYID12345', APNS_TEAM_ID: 'TEAMID1234', APNS_TOPICS: 'app.yolasso.phone' };
let apple = [];
globalThis.fetch = async (url, init) => { apple.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) }); return new Response(null, { status: 200 }); };
const toRelay = (url, init) => relay.fetch(new Request(url, init), env);
const phoneToRelay = async (p, body) => (await relay.fetch(new Request(`https://push.example${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env));
console.log = () => {};

const { secret } = await (await phoneToRelay('/register', { token: 'ab'.repeat(32), env: 'sandbox' })).json();
const MAC = 'https://mac.example.ts.net', UPDATE = 'ef'.repeat(32), START = 'cd'.repeat(32);

let listener = null;
const events = { listen: (fn) => { listener = fn; return () => { listener = null; }; }, streams: () => 0 };
const say = async (ev) => { listener?.(ev); await sleep(20); };
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-live-'));
const conv = { t1: [] };
const PROMPT = { terminal: 't1', kind: 'choice', id: 'a1b2c3d4e5f6', questions: [{ question: 'Take the long at 21,480?', many: false, options: [{ label: 'Take it' }, { label: 'Skip' }, { label: 'Type something else', other: true }] }] };
push.init(DIR, { about: async () => ({ name: 'trading', question: '' }), bubbles: async (t) => conv[t] ?? [], prompt: async () => PROMPT, send: toRelay, events });
push.setTarget({ phone: 'iphone-1', secret, relay: 'https://push.example', computer: MAC, questions: false, replies: false });
const live = () => apple.filter((c) => c.headers['apns-push-type'] === 'liveactivity');

// Not followed: nothing.
await say({ type: 'status', terminal: 't1', status: 'working' });
assert.equal(live().length, 0, 'no activity, nothing sent');
await say({ type: 'status', terminal: 't1', status: 'done' });

// The phone starts an activity: its token to the relay, and this computer told.
assert.equal((await phoneToRelay('/live-token', { secret, kind: 'update', token: UPDATE, computer: MAC, terminal: 't1' })).status, 200);
assert.equal(push.setTarget({ phone: 'iphone-1', live: { terminal: 't1', on: true } })[0], 200);
assert.equal(push.setTarget({ phone: 'iphone-2', live: { terminal: 't1', on: true } })[0], 404, 'a phone with no target');
assert.equal(push.setTarget({ phone: 'iphone-1', questions: true })[0], 200);
assert.ok(JSON.parse(fs.readFileSync(path.join(DIR, 'push.json'), 'utf8')).phones['iphone-1'].live.t1, 'kept across other changes');

await say({ type: 'status', terminal: 't1', status: 'working' });
let [w] = live();
assert.ok(w.url.endsWith(`/3/device/${UPDATE}`));
assert.equal(w.headers['apns-topic'], 'app.yolasso.phone.push-type.liveactivity');
assert.equal(w.body.aps['content-state'].state, 'working');

await say({ type: 'status', terminal: 't1', status: 'blocked' });
await say({ type: 'ask', terminal: 't1', at: 1 });
const asks = live().filter((c) => c.body.aps['content-state'].state === 'needs');
assert.equal(asks.length, 1, 'the question once');
assert.deepEqual(asks[0].body.aps['content-state'].choices, ['Take it', 'Skip']);
assert.equal(asks[0].body.aps['content-state'].prompt, 'a1b2c3d4e5f6');
assert.equal(asks[0].body.aps.alert.title, 'trading');

await say({ type: 'status', terminal: 't1', status: 'working' });
conv.t1.push({ text: 'Took it. Stop at 21,452.', at: Date.now() });
await say({ type: 'status', terminal: 't1', status: 'done' });
await sleep(60);
const replied = live().at(-1).body.aps;
assert.equal(replied.event, 'update');
assert.deepEqual([replied['content-state'].state, replied['content-state'].text], ['replied', 'Took it. Stop at 21,452.']);
await sleep(120);
assert.equal(live().at(-1).body.aps.event, 'end', 'it ends after lingering');
assert.ok(live().at(-1).body.aps['dismissal-date'] > Date.now() / 1000);

// The phone's activity is gone at the relay, and it has a push-to-start token: a question starts one.
await phoneToRelay('/live-token', { secret, kind: 'update', token: null, computer: MAC, terminal: 't1' });
await phoneToRelay('/live-token', { secret, kind: 'start', token: START });
apple = [];
await say({ type: 'status', terminal: 't1', status: 'working' });
assert.equal(live().length, 0, 'no update token, and working never starts one');
assert.ok(push.target('iphone-1').target);
// working got a 404 {none}: no longer followed. Follow again, then a question.
assert.equal(JSON.parse(fs.readFileSync(path.join(DIR, 'push.json'), 'utf8')).phones['iphone-1'].live.t1, undefined, 'dropped when the relay has none');
push.setTarget({ phone: 'iphone-1', live: { terminal: 't1', on: true } });
await say({ type: 'status', terminal: 't1', status: 'blocked' });
const started = live().at(-1);
assert.ok(started.url.endsWith(`/3/device/${START}`));
assert.equal(started.body.aps.event, 'start');
assert.deepEqual(started.body.aps.attributes, { origin: MAC, terminal: 't1', name: 'trading', machine: '' });

// One tap only for a single pick.
assert.deepEqual(oneTap({ ...PROMPT, questions: [{ ...PROMPT.questions[0], many: true }] }), {});
assert.deepEqual(oneTap({ kind: 'permission', id: '0123456789ab', questions: [{ options: [{ label: 'Yes' }, { label: 'No' }] }] }), { prompt: '0123456789ab', choices: ['Yes', 'No'] });

push.stop();
console.info('live: ok');
