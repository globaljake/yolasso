// Notifications on your phone when the app is closed: a question (always, unless you turned it off), a reply from an agent
// you talked to (unless you turned it off) and, if you asked for it, any agent that's done. They go through the push relay (relay/ in this repository: it holds Apple's key, this computer
// never does). Each phone registers with the relay itself and gets a secret back; it gives this computer that secret here
// (POST /push-target), and this computer sends with it. Kept in push.json beside the key, readable by you only:
//   {phones: {<phone id>: {secret, relay, computer, questions, replies, done, full, at}}}
// While any phone has a target, events.mjs keeps looking (as it does while a phone is watching), so a question is seen
// with nobody watching. Nothing goes to a phone that is in front of you: it said it's open (here) and an /events stream is
// still open. A question is sent once (by its terminal and time); a permission prompt (blocked, with no question) once each
// time it stops; a done (working to done or idle) at most once a minute per agent.
// A reply and a done are the same event (an agent's turn ended), told one way only: an agent you talked to in the last hour
// (from the phone or the Mac: history.mjs) is a reply, "<agent>: <what it said>", if replies are on; any other agent, or
// with replies off, is a done, if that's on. The same words twice from one agent (a status that flickers) go once.
// Each phone gets one or the other for an event, never both.
//   GET  /push-target?phone=        what this computer has for that phone: {target, questions, replies, done, full}
//   POST /push-target {phone, secret?, relay?, computer?, questions?, replies?, done?, full?, here?}   secret null: forget it
//   POST /push-test {phone}         one test notification: {ok, status, why}
import fs from 'node:fs';
import path from 'node:path';
import * as live from './events.mjs';

export const RELAY = 'https://push.yolasso.app';
const PHONE = /^[\w.-]{1,64}$/, SECRET = /^[A-Za-z0-9_-]{43}$/, RELAY_URL = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/i;
export const TALKED = 3600e3;      // talked to within this long: its turn ending is a reply
const DONE_GAP = 60000, REPLY_GAP = 5000, SAME_GAP = 120000, SEEN = 200, TITLE = 120, BODY = 300, REPLY = 150, BLOCKED_WAIT = +process.env.YOLASSO_PUSH_WAIT || 1500;

let file = null, phones = {}, stopListening = null, sender = (url, init) => fetch(url, init), events = live;
const here = new Map();             // phone -> true while it says it's open
const seen = new Set();             // asks already sent: `${terminal} ${at}`
const was = new Map();              // terminal -> its last status
const doneAt = new Map();           // terminal -> when its last done went
const asked = new Set();            // terminals told about while they're blocked
const replied = new Map();          // terminal -> {at, said}: its last reply told
let describe = async () => ({ name: '', question: '', said: '' }), talkedAt = () => 0;

const save = () => { if (!file) return; fs.writeFileSync(file + '.new', JSON.stringify({ phones }), { mode: 0o600 }); fs.renameSync(file + '.new', file); };

// `dir`: where the key is. `about(terminal, kind)`: {name, question, said: its last reply} for the words, `talked(terminal)`:
// when you last talked to it (ms, 0 never); server.mjs gives both. Checks give their own `send` (fetch) and `events` ({listen, streams}).
export function init(dir, { about, talked, send, events: ev } = {}) {
  stop(); events = ev ?? live;
  file = path.join(dir, 'push.json');
  try { phones = JSON.parse(fs.readFileSync(file, 'utf8')).phones ?? {}; } catch { phones = {}; }
  for (const [id, p] of Object.entries(phones)) if (!PHONE.test(id) || !SECRET.test(p?.secret ?? '')) delete phones[id];
  if (about) describe = about;
  if (talked) talkedAt = talked;
  if (send) sender = send;
  keep();
}
export function stop() { stopListening?.(); stopListening = null; here.clear(); seen.clear(); was.clear(); doneAt.clear(); asked.clear(); replied.clear(); }

// Looking runs while there's anyone to tell.
function keep() {
  const want = Object.keys(phones).length > 0;
  if (want && !stopListening) stopListening = events.listen((ev) => { heard(ev).catch(() => {}); });
  if (!want && stopListening) { stopListening(); stopListening = null; }
}

export const target = (phone) => {
  const p = phones[phone];
  return { target: !!p, questions: p?.questions ?? true, replies: p?.replies ?? true, done: p?.done ?? false, full: p?.full ?? true };
};

// POST /push-target. -> [code, body]
export function setTarget(m) {
  if (!PHONE.test(m?.phone ?? '')) return [400, { ok: false, why: 'which phone?' }];
  const id = m.phone, p = phones[id];
  if (typeof m.here === 'boolean') here.set(id, m.here);
  if (m.secret === null) { delete phones[id]; save(); keep(); return [200, { ok: true, ...target(id) }]; }
  if (m.secret !== undefined && !SECRET.test(String(m.secret))) return [400, { ok: false, why: 'secret' }];
  if (m.relay !== undefined && !RELAY_URL.test(String(m.relay))) return [400, { ok: false, why: 'relay' }];
  if (!p && m.secret === undefined) return typeof m.here === 'boolean' ? [200, { ok: true, ...target(id) }] : [404, { ok: false, why: 'no target yet' }];
  const flag = (k, d) => (typeof m[k] === 'boolean' ? m[k] : p?.[k] ?? d);
  phones[id] = { secret: m.secret ?? p.secret, relay: m.relay ?? p?.relay ?? RELAY, computer: String(m.computer ?? p?.computer ?? '').slice(0, 200),
    questions: flag('questions', true), replies: flag('replies', true), done: flag('done', false), full: flag('full', true), at: Date.now() };
  save(); keep();
  return [200, { ok: true, ...target(id) }];
}

// A phone that's open in front of you: it said so, and it's still listening.
const looking = (id) => here.get(id) === true && events.streams() > 0;
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

async function deliver(id, note) {
  const p = phones[id]; if (!p) return { ok: false, status: 0, why: 'no target' };
  let res;
  try {
    res = await sender(`${p.relay}/send`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ secret: p.secret, ...note, ...(p.computer && { computer: p.computer }) }) });
  } catch { return { ok: false, status: 0, why: "Couldn't reach the push service." }; }
  // Gone at the relay (Apple said the phone's token is dead, or it was unregistered): this computer forgets it too.
  if (res.status === 410 || res.status === 404) { if (phones[id]?.secret === p.secret) { delete phones[id]; save(); keep(); } }
  let body = {}; try { body = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, why: res.ok ? '' : body.reason || body.error || `push service said ${res.status}` };
}

// A question, or another wait for you (a permission prompt: only its status says so), once per time it stops for you.
async function needs(terminal, kind) {
  const wants = Object.keys(phones).filter((id) => phones[id].questions && !looking(id));
  asked.add(terminal);
  if (!wants.length) return;
  const { name, question } = await describe(terminal, kind).catch(() => ({ name: '', question: '' })), who = name || 'An agent';
  for (const id of wants) await deliver(id, phones[id].full && question ? { kind: 'ask', title: cut(who, TITLE), body: cut(question, BODY), terminal } : { kind: 'ask', title: cut(`${who} needs you`, TITLE), body: '', terminal });
}

// An agent's turn ended: for each phone not looking, a reply (an agent you talked to lately, replies on) or a done (done on),
// never both. Each kind has its own gap: a done once a minute per agent; a reply 5 s apart at least, and the same words
// from one agent not again within 2 minutes.
async function finished(terminal) {
  const now = Date.now(), lately = now - (talkedAt(terminal) || 0) < TALKED, how = {};
  for (const id of Object.keys(phones)) {
    if (looking(id)) continue;
    const p = phones[id];
    if (lately && (p.replies ?? true)) how[id] = 'reply'; else if (p.done) how[id] = 'done';
  }
  const want = (k) => Object.keys(how).filter((id) => how[id] === k);
  if (!want('reply').length && !want('done').length) return;
  const words = await describe(terminal, want('reply').length ? 'reply' : 'done').catch(() => ({ name: '', said: '' })), who = words.name || 'An agent';
  const said = String(words.said ?? '').replace(/\s+/g, ' ').trim(), last = replied.get(terminal), doneOk = now - (doneAt.get(terminal) ?? 0) >= DONE_GAP;
  if (want('reply').length && !(last && (now - last.at < REPLY_GAP || (said && last.said === said && now - last.at < SAME_GAP)))) {
    replied.set(terminal, { at: now, said });
    for (const id of want('reply')) await deliver(id, phones[id].full && said ? { kind: 'reply', title: cut(who, TITLE), body: cut(said, REPLY), terminal } : { kind: 'reply', title: cut(`${who} replied`, TITLE), body: '', terminal });
  }
  if (want('done').length && doneOk) {
    doneAt.set(terminal, now);
    for (const id of want('done')) await deliver(id, phones[id].full ? { kind: 'done', title: cut(who, TITLE), body: 'Done.', terminal } : { kind: 'done', title: cut(`${who} is done`, TITLE), body: '', terminal });
  }
}

// What happened -> who gets told, and what.
async function heard(ev) {
  if (ev.type === 'status') {
    const before = was.get(ev.terminal); was.set(ev.terminal, ev.status);
    if (ev.status !== 'blocked') asked.delete(ev.terminal);
    // Blocked with no question told yet: a moment for its ask event (which has the words), then this.
    if (ev.status === 'blocked' && before !== undefined && before !== 'blocked') {
      setTimeout(() => { if (was.get(ev.terminal) === 'blocked' && !asked.has(ev.terminal)) needs(ev.terminal, 'blocked').catch(() => {}); }, BLOCKED_WAIT).unref?.();
      return;
    }
    if (before !== 'working' || !['done', 'idle'].includes(ev.status)) return;
    await finished(ev.terminal);
  }
  if (ev.type === 'ask') {
    const key = `${ev.terminal} ${ev.at}`; if (seen.has(key)) return;
    seen.add(key); if (seen.size > SEEN) seen.delete(seen.values().next().value);
    await needs(ev.terminal, 'ask');
  }
}

// POST /push-test.
export async function test(phone, from = 'Yo Lasso') {
  if (!phones[phone]) return { ok: false, status: 404, why: 'This computer has no notifications set up for that phone.' };
  return deliver(phone, { kind: 'test', title: cut(from, TITLE), body: 'This is a test notification. Tap it to open Yo Lasso.' });
}

