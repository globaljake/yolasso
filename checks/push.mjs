// Checks notifications on the phone (helpers/push.mjs) all the way to Apple: this computer's side, sending to the real relay
// code (relay/src/index.js, run here with node:sqlite for its database), which sends to a pretend Apple. What's sent and when:
// a question once, a permission prompt once, each new bubble in a Yo Lasso conversation once (a reply to what you said, or
// what the agent says later on its own), nothing for an agent's turn that made no bubble, none while the phone shows that
// agent (but sent while it shows another, or said so too long ago), questions not sent to a phone that's open, the short
// words when you asked for them, and a phone Apple no longer knows forgotten on both sides.
//   node checks/push.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import relay from '../relay/src/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.YOLASSO_PUSH_WAIT = '50';      // read when push.mjs loads
process.env.YOLASSO_PUSH_LOOKS = '0,30';
process.env.YOLASSO_PUSH_HOLD = '60';
process.env.YOLASSO_PUSH_OLD = '50';
process.env.YOLASSO_PUSH_SEEN_WAIT = '30';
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
// Each agent's bubbles in your Yo Lasso conversation, as server.mjs gives them (talk: the phone's own rules). t2 has none.
const conv = { t1: [], t2: [], t4: [], t3: [{ text: 'An old answer, from before Yo Lasso started.', at: Date.now() - 60000 }] };
// t1's prompt, as prompts.mjs reads it (null: none read).
let prompt = null;
const about = async (t) => ({ name: { t1: 'api-server', t2: 'notes', t3: 'web' }[t] ?? '', question: t === 't1' ? 'Keep the old cookie for a week?' : '', ...(t === 't1' && { prompt }) });
const bubbles = async (t) => conv[t] ?? [];
let clock = Date.now() + 1000;
const bubble = (t, text) => conv[t].push({ text, at: ++clock });
const turn = async (t) => { await say({ type: 'status', terminal: t, status: 'working', since: clock }); await say({ type: 'status', terminal: t, status: 'done', since: clock + 1 }); await sleep(10); };
push.init(DIR, { about, bubbles, send: toRelay, events });

assert.equal(listener, null, 'no phone: nothing listens');
assert.deepEqual(push.target('iphone-1'), { target: false, questions: true, replies: true, full: true });
assert.equal(push.setTarget({ phone: '../x', secret })[0], 400);
assert.equal(push.setTarget({ phone: 'iphone-1', secret: 'short' })[0], 400);
assert.equal(push.setTarget({ phone: 'iphone-1', secret, relay: 'http://push.example' })[0], 400, 'https only');
assert.equal(push.setTarget({ phone: 'iphone-1', replies: true })[0], 404, 'flags need a target first');
assert.deepEqual(push.setTarget({ phone: 'iphone-1', secret, relay: 'https://push.example', computer: 'https://mac.example.ts.net' }), [200, { ok: true, target: true, questions: true, replies: true, full: true }]);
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
assert.deepEqual(apple[0].body, { aps: { alert: { title: 'api-server', body: 'Keep the old cookie for a week?' }, sound: 'default', 'thread-id': 't1', category: 'yl.ask', 'mutable-content': 1 }, yolasso: { kind: 'ask', terminal: 't1', computer: 'https://mac.example.ts.net', sender: 'api-server' } });

// A permission prompt (blocked, no ask event): once, after a moment.
apple = [];
await say({ type: 'status', terminal: 't2', status: 'working', since: 1 });
await say({ type: 'status', terminal: 't2', status: 'blocked', since: 2 });
await sleep(80);
assert.equal(apple.length, 1);
assert.deepEqual(apple[0].body.aps.alert, { title: 'notes needs you', body: '' });

// Messages. A turn that made no bubble (work typed in its terminal, a [lasso: nothing new]): nothing. An old bubble,
// from before this started: nothing.
apple = [];
await turn('t2'); await turn('t3');
assert.equal(apple.length, 0, 'no new bubble: nothing');
// A reply to what you said: "<agent>: <its words>", once.
bubble('t3', 'Moved the cookie check into the API, and the tests pass.');
await turn('t3');
assert.equal(apple.length, 1, 'one bubble, one notification');
assert.deepEqual(apple[0].body, { aps: { alert: { title: 'web', body: 'Moved the cookie check into the API, and the tests pass.' }, sound: 'default', 'thread-id': 't3', category: 'yl.message', 'mutable-content': 1 }, yolasso: { kind: 'reply', terminal: 't3', computer: 'https://mac.example.ts.net', sender: 'web' } });
await turn('t3');
assert.equal(apple.length, 1, 'the same bubble: once');
// Its words written down a moment after its status says done: still sent, once.
await say({ type: 'status', terminal: 't3', status: 'working', since: 1 });
await say({ type: 'status', terminal: 't3', status: 'idle', since: 2 });
bubble('t3', 'The build finished: all green.');
await sleep(60);
assert.equal(apple.length, 2, 'looked at again');
assert.equal(apple[1].body.aps.alert.body, 'The build finished: all green.');
// Two bubbles since: each, oldest first. Long words are cut to about 150 characters.
bubble('t3', 'First.'); bubble('t3', 'word '.repeat(80));
await turn('t3');
assert.equal(apple.length, 4, 'each bubble');
assert.equal(apple[2].body.aps.alert.body, 'First.');
assert.ok(apple[3].body.aps.alert.body.length <= 150 && apple[3].body.aps.alert.body.endsWith('…'));
// Its turn ended but its status stays working (a helper or a build still runs in the background; 2026-12-28): the turn
// end (events.mjs `turn`) sends it, and the status going idle much later sends nothing again.
apple = [];
await say({ type: 'status', terminal: 't3', status: 'working', since: 10 });
bubble('t3', "I've got a helper looking into it now.");
await say({ type: 'turn', terminal: 't3', at: clock }); await sleep(10);
assert.equal(apple.length, 1, 'turn ended while still working: sent');
assert.equal(apple[0].body.aps.alert.body, "I've got a helper looking into it now.");
// ...and its next turn (the helper finished: a turn it started on its own), with its status still working all along.
bubble('t3', 'The digits change is live.');
await say({ type: 'turn', terminal: 't3', at: clock }); await sleep(10);
assert.equal(apple.length, 2, 'a turn it started on its own: sent');
await say({ type: 'status', terminal: 't3', status: 'idle', since: 11 }); await sleep(40);
assert.equal(apple.length, 2, 'idle later: nothing new to send');
// Already working when this started (no `working` heard before): idle still sends.
bubble('t2', 'Done with the notes.');
await say({ type: 'status', terminal: 't2', status: 'idle', since: 12 }); await sleep(10);
assert.equal(apple.length, 3, 'idle with no working before it: sent');
assert.equal(apple[2].body.aps.alert.title, 'notes');
// In a live call (call.mjs, `quiet`): its replies are spoken there, so none push, then or after the call.
apple = []; let inCall = 't3';
push.init(DIR, { about, bubbles, send: toRelay, events, quiet: (t) => t === inCall });
bubble('t3', 'Heard on the call.'); await turn('t3'); assert.equal(apple.length, 0, 'in a call: nothing');
inCall = ''; await turn('t3'); assert.equal(apple.length, 0, 'not later either');
bubble('t3', 'After the call.'); await turn('t3'); assert.equal(apple.length, 1, 'after the call: as before');
// A restart (an update of Yo Lasso): what was told is kept in push.json, so not sent again; an answer from a moment before
// it started (the agent answered, then the update restarted this) is sent at its next turn.
apple = [];
conv.t4.push({ text: 'Answered right before the restart.', at: Date.now() - 5000 });
assert.ok(JSON.parse(fs.readFileSync(path.join(DIR, 'push.json'), 'utf8')).told.t3 > 0, 'told: kept');
push.init(DIR, { about, bubbles, send: toRelay, events });
await turn('t3'); await turn('t2');
assert.equal(apple.length, 0, 'after a restart: told ones not again');
await turn('t4');
assert.equal(apple.length, 1, 'from a moment before the restart: sent');
assert.deepEqual(apple[0].body.aps.alert, { title: 'An agent', body: 'Answered right before the restart.' });
// The app in front, showing that agent: held, and dropped once it says again (its beat) that it's still there: seen. Not
// sent later either. Showing another agent: sent.
apple = []; streams = 1;
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
bubble('t3', 'Looking now.'); await turn('t3');
assert.equal(apple.length, 0, 'in front, on that agent: no push');
await sleep(100);
assert.equal(apple.length, 0, 'held past the hold, nothing said since: still held');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });      // its next beat
await sleep(20);
assert.equal(apple.length, 0, 'still there, said so since: seen, dropped');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't1' });
await turn('t3'); await sleep(100);
assert.equal(apple.length, 0, 'seen there: not sent later');
bubble('t3', 'Another one.'); await turn('t3');
assert.equal(apple.length, 1, 'in front, on another agent: sent');
// A reply comes while the app shows that agent, and you leave it a moment later (here: false, within the hold): sent.
apple = [];
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
bubble('t3', 'Nice, so notifications are working now.'); await turn('t3');
assert.equal(apple.length, 0, 'in front, on that agent: held');
await sleep(20);
push.setTarget({ phone: 'iphone-1', here: false }); await sleep(20);
assert.equal(apple.length, 1, 'left the app within the hold: sent');
assert.equal(apple[0].body.aps.alert.body, 'Nice, so notifications are working now.');
await sleep(100);
assert.equal(apple.length, 1, 'once');
await turn('t3');
assert.equal(apple.length, 1, 'told: not again at the next turn');
// ...and leaving without saying so: sent once what it said goes stale.
apple = [];
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
bubble('t3', 'Gone quietly?'); await turn('t3');
assert.equal(apple.length, 0);
streams = 0; await sleep(100); streams = 1;
assert.equal(apple.length, 1, 'its stream gone by the end of the hold: sent');
// ...and staying in front on that agent through the hold, saying so with its beats: not sent.
apple = [];
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
bubble('t3', 'Watching this one.'); await turn('t3');
await sleep(30); push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
await sleep(80); push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' }); await sleep(20);
assert.equal(apple.length, 0, 'stayed on that agent: not sent');
push.setTarget({ phone: 'iphone-1', here: false }); await sleep(20);
assert.equal(apple.length, 0, 'seen: leaving later sends nothing');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't1' });
bubble('t3', 'Another one, again.'); await turn('t3');
assert.equal(apple.length, 1, 'in front, on another agent: sent');
// It said so more than 45 s ago (gone without saying): sent. Then here: false.
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
const realNow = Date.now; Date.now = () => realNow() + push.HERE_FOR + 1000;
bubble('t3', 'Still there?'); clock = Date.now(); await turn('t3');
Date.now = realNow;
assert.equal(apple.length, 2, 'said so too long ago: sent');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
push.setTarget({ phone: 'iphone-1', here: false });
bubble('t3', 'Gone to the background.'); await turn('t3');
assert.equal(apple.length, 3, 'in the background: sent');
// here: true without showing (the app's own word, as it comes to the front): which agent isn't known, so sent.
push.setTarget({ phone: 'iphone-1', here: true });
bubble('t3', 'Back.'); await turn('t3');
assert.equal(apple.length, 4);
push.setTarget({ phone: 'iphone-1', here: false });
// Seen on screen, or not (2026-12-28). An app too old to say `seen`: leaving right as a message comes (within OLD) sends
// it; leaving later, after looking at it a while, doesn't.
apple = [];
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
bubble('t3', 'Came as you left.'); await turn('t3');
push.setTarget({ phone: 'iphone-1', here: false }); await sleep(10);
assert.equal(apple.length, 1, 'older app, left at once: sent');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3' });
bubble('t3', 'You read this one.'); await turn('t3');
await sleep(80); push.setTarget({ phone: 'iphone-1', here: false }); await sleep(80);
assert.equal(apple.length, 1, 'older app, left a while after: looking at it, not sent');
// An app that says `seen`: what it drew is never sent; what it didn't, always.
const seenOf = (t) => ({ terminal: t, at: conv[t].at(-1).at });
apple = [];
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3', seen: null });
bubble('t3', 'On screen, then you left.'); await turn('t3');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3', seen: seenOf('t3') });
push.setTarget({ phone: 'iphone-1', here: false }); await sleep(80);
assert.equal(apple.length, 0, 'seen, then left: not sent');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3', seen: seenOf('t3') });
bubble('t3', 'Its here: false came first.'); await turn('t3');
push.setTarget({ phone: 'iphone-1', here: false }); await sleep(5);
push.setTarget({ phone: 'iphone-1', seen: seenOf('t3') }); await sleep(80);
assert.equal(apple.length, 0, 'seen, said just after here: false: not sent');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3', seen: seenOf('t3') });
bubble('t3', 'Not drawn yet as you left.'); await turn('t3');
push.setTarget({ phone: 'iphone-1', here: false }); await sleep(5);
assert.equal(apple.length, 0, 'waits a moment for its seen');
await sleep(60);
assert.equal(apple.length, 1, 'left at once, no seen: sent');
assert.equal(apple[0].body.aps.alert.body, 'Not drawn yet as you left.');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3', seen: seenOf('t3') });
bubble('t3', 'Never drawn.'); await turn('t3');
await sleep(80); push.setTarget({ phone: 'iphone-1', here: false }); await sleep(60);
assert.equal(apple.length, 2, 'left later, no seen (it never drew it): sent');
// Drawn before this looked at it (the phone asks for the chat on its own): not held, not sent, also once you've left.
apple = [];
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3', seen: seenOf('t3') });
bubble('t3', 'Drawn first.');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3', seen: seenOf('t3') });
push.setTarget({ phone: 'iphone-1', here: false });
await turn('t3'); await sleep(80);
assert.equal(apple.length, 0, 'seen before this looked, then left: not sent');
// Seen in one agent's chat says nothing for another's; another agent on screen: that one's bubble sent.
push.setTarget({ phone: 'iphone-1', here: true, showing: 't3', seen: seenOf('t3') });
bubble('t3', 'Then you went to another agent.'); await turn('t3');
push.setTarget({ phone: 'iphone-1', here: true, showing: 't1', seen: null }); await sleep(60);
assert.equal(apple.length, 1, 'another agent on screen, not seen: sent');
push.setTarget({ phone: 'iphone-1', here: false });
// Messages off: none. The words themselves off: "<agent> sent a message".
apple = [];
push.setTarget({ phone: 'iphone-1', replies: false });
assert.equal(push.target('iphone-1').replies, false);
bubble('t3', 'Quiet.'); await turn('t3');
assert.equal(apple.length, 0);
push.setTarget({ phone: 'iphone-1', replies: true, full: false });
bubble('t3', 'Private words.'); await turn('t3');
assert.deepEqual(apple[0].body.aps.alert, { title: 'web sent a message', body: '' });
assert.equal(apple[0].body.yolasso.sender, 'web', 'who sent it: with the words off too');
push.setTarget({ phone: 'iphone-1', full: true });
assert.deepEqual(await push.newest('t3'), conv.t3.at(-1));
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
// It said it was open, long ago, and never that it went away, while another stream (the Mac's own chat) is open: sent.
push.setTarget({ phone: 'iphone-1', here: true });
Date.now = () => realNow() + push.HERE_FOR + 1000;
await say({ type: 'ask', terminal: 't1', at: 203 });
Date.now = realNow; await sleep(20);
assert.equal(apple.length, 3, 'said it was open too long ago: sent');
push.setTarget({ phone: 'iphone-1', here: false });
// In the background with the Mac's chat open (a stream, but the phone said it went away): a message is sent too.
bubble('t3', 'For your phone.'); await turn('t3');
assert.equal(apple.length, 4);
assert.equal(apple[3].body.aps.alert.body, 'For your phone.');

// Only the agent's name, when you asked for that.
apple = [];
push.setTarget({ phone: 'iphone-1', full: false, questions: true });
assert.deepEqual(push.target('iphone-1'), { target: true, questions: true, replies: true, full: false });
await say({ type: 'ask', terminal: 't1', at: 300 });
assert.deepEqual(apple[0].body.aps.alert, { title: 'api-server needs you', body: '' });
prompt = { kind: 'choice', id: 'abcdef012345', questions: [{ question: 'Which?', many: false, options: [{ label: 'One' }, { label: 'Two' }] }] };
await say({ type: 'ask', terminal: 't1', at: 299 }); await sleep(50);
assert.deepEqual(apple[1].body.yolasso, { kind: 'ask', terminal: 't1', computer: 'https://mac.example.ts.net', sender: 'api-server' }, 'words off: no answers either');
prompt = null;
// Questions off: none.
push.setTarget({ phone: 'iphone-1', questions: false });
await say({ type: 'ask', terminal: 't1', at: 301 });
assert.equal(apple.length, 2);

// Answers from the notification (full words only): one question you pick one answer for. Its picks are its places among
// the options, the "type your own" row left out; 4 at most; labels squashed and cut to 40.
const opt = (label, more) => ({ label, description: '', ...more });
const one = (kind, options, more) => ({ kind, id: '0123456789ab', questions: [{ header: '', question: 'Go?', many: false, options, ...more }] });
assert.deepEqual(push.answersFor(one('choice', [opt('Red'), opt('Type something.', { other: true }), opt('  Blue\n  sky '), opt('x'.repeat(60))])),
  { id: '0123456789ab', choices: [{ pick: 1, label: 'Red' }, { pick: 3, label: 'Blue sky' }, { pick: 4, label: 'x'.repeat(39) + '…' }], text: true });
assert.deepEqual(push.answersFor(one('choice', [opt('A'), opt('B')])), { id: '0123456789ab', choices: [{ pick: 1, label: 'A' }, { pick: 2, label: 'B' }] }, 'no own row: no text');
assert.deepEqual(push.answersFor(one('permission', [opt('Yes'), opt("Yes, and don't ask again"), opt('No', { no: true })])),
  { id: '0123456789ab', choices: [{ pick: 1, label: 'Yes' }, { pick: 2, label: "Yes, and don't ask again" }, { pick: 3, label: 'No' }], text: true }, 'a permission: text always');
assert.deepEqual(push.answersFor(one('trust', [opt('Yes, proceed'), opt('No, exit')])).text, undefined, 'trust: no typing');
assert.deepEqual(push.answersFor(one('choice', 'abcdef'.split('').map((l) => opt(l)))).choices.map((c) => c.pick), [1, 2, 3, 4], '4 at most');
assert.deepEqual(push.answersFor(one('choice', [opt('Type something.', { other: true })])), { id: '0123456789ab', text: true }, 'only its own row: text, no choices');
assert.deepEqual(push.answersFor(one('permission', [])), { id: '0123456789ab', text: true });
for (const p of [one('choice', [opt('A')], { many: true }), { ...one('multi', [opt('A')]) }, { ...one('choice', [opt('A')]), questions: [one('choice', [opt('A')]).questions[0], one('choice', [opt('B')]).questions[0]] },
  one('unknown', [opt('A')]), { kind: 'none' }, null, { ...one('choice', [opt('A')]), id: 'nope' }, one('choice', [opt('Own', { other: true })], { many: true })])
  assert.deepEqual(push.answersFor(p), {}, JSON.stringify(p));
// ...sent with the ask when the words are on, through the relay to the phone.
apple = [];
push.setTarget({ phone: 'iphone-1', full: true, questions: true });
prompt = one('choice', [opt('Keep it'), opt('Drop it'), opt('Type something.', { other: true })]);
await say({ type: 'ask', terminal: 't1', at: 400 }); await sleep(50);
assert.deepEqual(apple[0].body.yolasso, { kind: 'ask', terminal: 't1', computer: 'https://mac.example.ts.net', sender: 'api-server', id: '0123456789ab', choices: [{ pick: 1, label: 'Keep it' }, { pick: 2, label: 'Drop it' }], text: true });
assert.equal(apple[0].body.aps.category, 'yl.ask');
prompt = { kind: 'multi', id: '0123456789ab', questions: [] };
await say({ type: 'ask', terminal: 't1', at: 401 }); await sleep(50);
assert.deepEqual(apple[1].body.yolasso, { kind: 'ask', terminal: 't1', computer: 'https://mac.example.ts.net', sender: 'api-server' }, 'several questions: just the words');
prompt = null;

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
push.init(DIR, { about, bubbles, send: toRelay, events });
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
