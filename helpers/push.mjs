// Notifications on your phone when the app isn't in front of you, as Messages does: every message an agent sends you in
// a Yo Lasso conversation (a bubble the phone's chat would show: its answer to what you said, or what it says later on its
// own, e.g. when a helper finished), and a question (or another wait for you). Both on unless you turned them off. They go
// through the push relay (relay/ in this repository: it holds Apple's key, this computer never does). Each phone registers
// with the relay itself and gets a secret back; it gives this computer that secret here (POST /push-target), and this
// computer sends with it. Kept in push.json beside the key, readable by you only:
//   {phones: {<phone id>: {secret, relay, computer, questions, replies: messages, full, at}}, told: {<terminal>: at}}
// While any phone has a target, events.mjs keeps looking (as it does while a phone is watching), so nothing is missed
// with nobody watching. A question is sent once (by its terminal and time); a permission prompt (blocked, with no question)
// once each time it stops; nothing for either while the phone is open (it said so, here, and an /events stream is open).
// A message: when an agent's turn ends (events.mjs `turn`: its chat says so, though its status may stay working while a
// helper or a script of its runs in the background; or its status goes done or idle), its conversation (agents.mjs talk,
// the phone's own rules: no bubble for [lasso: nothing new], your reactions or the system lines) is looked at for bubbles
// newer than the last one told; each goes, oldest first (the last few), "<agent>: <its words>". Each bubble once, also
// across restarts (`told`, kept in push.json); after a restart with nothing kept for that agent, from a moment before it.
// None while the phone is in front showing that agent: the app says where it is (here, and which agent it shows, again
// with every /events beat while it's open), and says when it goes to the background (here: false, at once); what it said
// counts for HERE_FOR only, so a phone that went away without saying so gets its messages. Held, not dropped (`hold`):
// what decides it is whether you saw it on screen.
//   - Seen: the app says so itself (`seen` {terminal, at}: the newest of that agent's bubbles it has drawn in the open
//     chat, in front of you, sent as soon as it draws one and with every beat). A bubble at or before that `at` is
//     never sent: held ones are dropped at once, and later looks skip it too, also when you left before this looked.
//   - Left (here: false, or another agent on screen) with no `seen` for it: an app that says `seen` (it said `seen` in
//     the last HERE_FOR) didn't draw it, so it's sent, after SEEN_WAIT, as the app's `seen` and the app's here: false go
//     separately (the web view and iOS) and can come in either order. An app too old to say `seen` (before 2026-12-28):
//     sent only when you left within OLD of it coming (you were leaving as it came); later, you were looking at it, so
//     dropped.
//   - Still there after HOLD, and it said so again since (its beat): seen, dropped. Gone quiet (what it said is too old,
//     or its stream is gone): sent.
// (Through 0.8.24 a reply on screen was dropped at once: one that came as you left was never sent. 0.8.25 held it for 8 s
// and sent it on any leaving in that time, also one you'd read. 2026-12-28.) The Mac's own chat open says
// nothing for the phone: sent. Another agent on screen: sent (the app shows its own banner then, and iOS keeps the
// notification quiet). Activity that isn't a bubble (a turn typed in its terminal) sends nothing.
// (Until 0.8.24 only a status going from working to done or idle sent: an agent with a helper or a build running in the
// background stays working after it answers, and one already working when this started had no `working` before, so
// none of its answers were sent. 2026-12-28.)
//   GET  /push-target?phone=        what this computer has for that phone: {target, questions, replies, full}
//   POST /push-target {phone, secret?, relay?, computer?, questions?, replies?, full?, here?, showing?, seen?, live?}   secret null: forget it;
//                     seen {terminal, at} or null: what the app has drawn on screen (null: nothing yet, but it says `seen`);
//                     live {terminal, on}: the phone has a Live Activity for that agent (or not): live.mjs
//   POST /push-test {phone}         one test notification: {ok, status, why}
import fs from 'node:fs';
import path from 'node:path';
import * as live from './events.mjs';
import * as activities from './live.mjs';

export const RELAY = 'https://push.yolasso.app';
const PHONE = /^[\w.-]{1,64}$/, SECRET = /^[A-Za-z0-9_-]{43}$/, RELAY_URL = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/i;
export const HERE_FOR = 35000;      // what the app said about where it is counts this long (it says it again every 15 s)
// A message for the agent the phone shows is held this long, not dropped: you may be leaving the app as it comes (ms).
export const HOLD = +process.env.YOLASSO_PUSH_HOLD || 8000;
// An app too old to say `seen` that leaves within this of a message coming wasn't looking at it yet: sent (ms).
export const OLD = +process.env.YOLASSO_PUSH_OLD || 2000;
// Left, with no `seen` for it yet: its `seen` may still be on its way, so waited for this long before sending (ms).
export const SEEN_WAIT = +process.env.YOLASSO_PUSH_SEEN_WAIT || 1000;
const FRESH = 15 * 60e3, GRACE = 30e3, MANY = 3, TOLD = 200, SEEN = 200, TITLE = 120, BODY = 300, REPLY = 150, BLOCKED_WAIT = +process.env.YOLASSO_PUSH_WAIT || 1500;
// A turn's end can come before its words are in its chat: looked at again after these (ms).
const LOOKS = (process.env.YOLASSO_PUSH_LOOKS ?? '0,1500,4000,10000').split(',').map(Number);

let file = null, phones = {}, stopListening = null, sender = (url, init) => fetch(url, init), events = live;
const here = new Map();             // phone -> {on: it said it's open, at: when it said so, showing: the agent on screen}
const seen = new Set();             // asks already sent: `${terminal} ${at}`
const was = new Map();              // terminal -> its last status
const asked = new Set();            // terminals told about while they're blocked
const told = new Map();             // terminal -> `at` of its newest bubble told, or held for a phone showing it (`held`)
const held = new Map();             // `${phone} ${terminal}` -> {since, until, news, left, timer}: messages held while it showed that agent
const saw = new Map();              // `${phone} ${terminal}` -> `at` of the newest bubble the app said it drew on screen
const sees = new Map();             // phone -> when it last said `seen` (an app that says it: no `seen` means not seen)
let describe = async () => ({ name: '', question: '' }), bubblesOf = async () => [], promptOf = async () => null, quietFor = () => false, startedAt = Date.now();

const save = () => { if (!file) return; fs.writeFileSync(file + '.new', JSON.stringify({ phones, told: Object.fromEntries(told) }), { mode: 0o600 }); fs.renameSync(file + '.new', file); };

// `dir`: where the key is. `about(terminal, kind)`: {name, question, prompt: {kind, id, questions} for an ask} for the words; `bubbles(terminal)`: the agent's bubbles
// in your Yo Lasso conversation with it, oldest first, [{text, at}] ([] when there's none); server.mjs gives both. Bubbles
// from before this started are old. Checks give their own `send` (fetch) and `events` ({listen, streams}). `quiet(terminal)`:
// true while that agent is in a live call (call.mjs): its replies are spoken there, so they don't push (and don't later).
export function init(dir, { about, bubbles, prompt, send, events: ev, quiet } = {}) {
  stop(); events = ev ?? live;
  file = path.join(dir, 'push.json');
  let kept = {}; try { kept = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  phones = kept.phones ?? {};
  for (const [t, at] of Object.entries(kept.told ?? {})) if (typeof at === 'number' && t.length <= 300) told.set(t, at);
  for (const [id, p] of Object.entries(phones)) if (!PHONE.test(id) || !SECRET.test(p?.secret ?? '')) delete phones[id];
  if (about) describe = about;
  if (bubbles) bubblesOf = bubbles;
  if (prompt) promptOf = prompt;
  if (quiet) quietFor = quiet;
  startedAt = Date.now();
  if (send) sender = send;
  keep();
}
export function stop() { stopListening?.(); stopListening = null; activities.reset(); for (const h of held.values()) clearTimeout(h.timer); held.clear(); saw.clear(); sees.clear(); here.clear(); seen.clear(); was.clear(); asked.clear(); told.clear(); }

// Looking runs while there's anyone to tell.
function keep() {
  const want = Object.keys(phones).length > 0;
  if (want && !stopListening) stopListening = events.listen((ev) => { heard(ev).catch(() => {}); });
  if (!want && stopListening) { stopListening(); stopListening = null; }
}

export const target = (phone) => {
  const p = phones[phone];
  return { target: !!p, questions: p?.questions ?? true, replies: p?.replies ?? true, full: p?.full ?? true };
};

// POST /push-target. -> [code, body]
export function setTarget(m) {
  if (!PHONE.test(m?.phone ?? '')) return [400, { ok: false, why: 'which phone?' }];
  const id = m.phone, p = phones[id];
  if (m.seen !== undefined) {
    sees.set(id, Date.now());
    const s = m.seen, key = `${id} ${s?.terminal}`;
    if (typeof s?.terminal === 'string' && s.terminal && s.terminal.length <= 300 && Number.isFinite(s.at) && s.at > (saw.get(key) ?? 0)) {
      saw.delete(key); saw.set(key, s.at); if (saw.size > TOLD) saw.delete(saw.keys().next().value);
    }
  }
  if (typeof m.here === 'boolean') {
    here.set(id, { on: m.here, at: Date.now(), showing: !m.here ? null : typeof m.showing === 'string' ? m.showing.slice(0, 300) : here.get(id)?.showing ?? null });
  }
  // Seen: dropped. Gone to the background, or another agent: left (`settle`).
  if (typeof m.here === 'boolean' || m.seen !== undefined)
    for (const [key, h] of held) if (h.phone === id) settle(key, m.here === false || (typeof m.showing === 'string' && m.showing !== h.terminal));
  if (m.secret === null) { delete phones[id]; save(); keep(); return [200, { ok: true, ...target(id) }]; }
  // A Live Activity on the phone for this agent (live.mjs), started or gone.
  if (m.live !== undefined) {
    if (!p) return [404, { ok: false, why: 'no target yet' }];
    const t = m.live?.terminal; if (typeof t !== 'string' || !t || t.length > 300) return [400, { ok: false, why: 'which terminal?' }];
    const following = { ...(p.live ?? {}) }; if (m.live.on) following[t] = Date.now(); else delete following[t];
    phones[id] = { ...p, live: following }; save();
    return [200, { ok: true, ...target(id) }];
  }
  if (m.secret !== undefined && !SECRET.test(String(m.secret))) return [400, { ok: false, why: 'secret' }];
  if (m.relay !== undefined && !RELAY_URL.test(String(m.relay))) return [400, { ok: false, why: 'relay' }];
  if (!p && m.secret === undefined) return typeof m.here === 'boolean' ? [200, { ok: true, ...target(id) }] : [404, { ok: false, why: 'no target yet' }];
  const flag = (k, d) => (typeof m[k] === 'boolean' ? m[k] : p?.[k] ?? d);
  phones[id] = { secret: m.secret ?? p.secret, relay: m.relay ?? p?.relay ?? RELAY, computer: String(m.computer ?? p?.computer ?? '').slice(0, 200),
    questions: flag('questions', true), replies: flag('replies', true), full: flag('full', true), at: Date.now(), ...(p?.live && { live: p.live }) };
  save(); keep();
  return [200, { ok: true, ...target(id) }];
}

// A phone that's open in front of you: it said so, and it's still listening.
// What it said counts for HERE_FOR (it says it again with every beat while it's open).
const looking = (id) => { const h = here.get(id); return h?.on === true && Date.now() - h.at < HERE_FOR && events.streams() > 0; };
// ...and showing this agent.
const showing = (id, terminal) => looking(id) && here.get(id).showing === terminal;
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

// What the phone can answer right from the notification, for a prompt (prompts.mjs) with one question you pick one answer
// for: {id, choices: up to 4 [{pick, label}] (pick: its place among the options, 1-based; the "type your own" row left out),
// text: true when you can type one (a permission's "no, do this instead", or a choice's own row)}; {} when there's nothing.
const CHOICES = 4, LABEL = 40;
export function answersFor(p) {
  const q = p?.questions;
  if (!/^[0-9a-f]{12}$/.test(p?.id ?? '') || !['permission', 'choice', 'trust'].includes(p.kind) || !Array.isArray(q) || q.length !== 1 || q[0]?.many) return {};
  const opts = Array.isArray(q[0]?.options) ? q[0].options : [];
  const choices = opts.map((o, i) => ({ o, pick: i + 1, label: String(o?.label ?? '').replace(/\s+/g, ' ').trim() }))
    .filter((x) => !x.o?.other && x.label && x.pick <= 20).slice(0, CHOICES).map(({ pick, label }) => ({ pick, label: cut(label, LABEL) }));
  const text = p.kind === 'permission' || (p.kind === 'choice' && opts.some((o) => o?.other));
  return choices.length || text ? { id: p.id, ...(choices.length && { choices }), ...(text && { text: true }) } : {};
}

// A question, or another wait for you (a permission prompt: only its status says so), once per time it stops for you.
async function needs(terminal, kind) {
  const wants = Object.keys(phones).filter((id) => phones[id].questions && !looking(id));
  asked.add(terminal);
  if (!wants.length) return;
  const { name, question, prompt } = await describe(terminal, kind).catch(() => ({ name: '', question: '' })), who = name || 'An agent', by = cut(who, TITLE);
  for (const id of wants) await deliver(id, phones[id].full && question ? { kind: 'ask', title: cut(who, TITLE), body: cut(question, BODY), terminal, sender: by, ...answersFor(prompt) } : { kind: 'ask', title: cut(`${who} needs you`, TITLE), body: '', terminal, sender: by });
}

// An agent's turn ended: its bubbles since the last one told, if any, to each phone that wants messages and isn't
// showing that agent. Looked at again a few times, as its words can be written down after its status says it's done.
async function finished(terminal) {
  for (const ms of LOOKS) {
    if (ms) await new Promise((r) => setTimeout(r, ms).unref?.());
    if (!Object.values(phones).some((p) => p.replies ?? true)) return;
    if (await tell(terminal)) return;
  }
}
// No await between reading `told` and setting it: two looks at once never send a bubble twice.
async function tell(terminal) {
  const list = await bubblesOf(terminal).catch(() => []), floor = Math.max(told.get(terminal) ?? startedAt - GRACE, Date.now() - FRESH);
  const news = list.filter((x) => x?.at > floor && String(x.text ?? '').trim()).slice(-MANY);
  if (!news.length) return false;
  told.delete(terminal); told.set(terminal, news.at(-1).at); if (told.size > TOLD) told.delete(told.keys().next().value);
  save();
  if (quietFor(terminal)) return true;      // in a live call: heard there
  // Each phone: what it hasn't said it saw. On screen there now: held. Not: sent.
  const wants = [];
  for (const id of Object.keys(phones).filter((id) => phones[id].replies ?? true)) {
    const mine = unseen(id, terminal, news);
    if (!mine.length) continue;
    if (showing(id, terminal)) hold(id, terminal, mine); else wants.push([id, mine]);
  }
  if (!wants.length) return true;
  const { name } = await describe(terminal, 'reply').catch(() => ({ name: '' })), who = name || 'An agent';
  for (const [id, mine] of wants) for (const b of mine) await deliver(id, replyNote(id, terminal, who, b.text));
  return true;
}
const replyNote = (id, terminal, who, text) => {
  const said = String(text).replace(/\s+/g, ' ').trim();
  return (phones[id]?.full ?? true) ? { kind: 'reply', title: cut(who, TITLE), body: cut(said, REPLY), terminal, sender: cut(who, TITLE) } : { kind: 'reply', title: cut(`${who} sent a message`, TITLE), body: '', terminal, sender: cut(who, TITLE) };
};
// The bubbles the phone hasn't said it saw on screen.
const unseen = (id, terminal, news) => news.filter((b) => b.at > (saw.get(`${id} ${terminal}`) ?? 0));
// The phone says `seen` (said so lately): no `seen` for a bubble means it wasn't drawn.
const saysSeen = (id) => Date.now() - (sees.get(id) ?? -Infinity) < HERE_FOR;
// Held, not dropped: the phone showed that agent as its message came (the rules: at the top). `since`: when the newest
// came. Only in memory: a restart while one is held loses it (its `told` is already set, so no repeat at the next look).
function hold(id, terminal, news) {
  const key = `${id} ${terminal}`, h = held.get(key) ?? { phone: id, terminal, news: [] };
  h.since = Date.now(); h.until = h.since + HOLD; h.left = 0;      // seen by a beat means: said so again after the newest one came
  for (const b of news) if (!h.news.some((x) => x.at === b.at)) h.news.push(b);
  held.set(key, h); later(key, h, HOLD);
}
function later(key, h, ms) { clearTimeout(h.timer); h.timer = setTimeout(() => settle(key), Math.max(0, ms)); h.timer.unref?.(); }
const drop = (key) => { clearTimeout(held.get(key)?.timer); held.delete(key); };
// Looked at again: when its timer ends, when the phone says where it is or what it saw (`left`: it went to the background,
// or to another agent).
function settle(key, left = false) {
  const h = held.get(key); if (!h) return;
  h.news = unseen(h.phone, h.terminal, h.news);
  if (!h.news.length) return drop(key);                                // it said it saw them
  if (!h.left && left) {
    h.left = Date.now();
    if (saysSeen(h.phone)) return later(key, h, SEEN_WAIT);            // its `seen` may still be on its way
    if (h.left - h.since >= OLD) return drop(key);                     // an older app, in front on it a while: seen
  }
  if (h.left) { if (Date.now() < h.left + SEEN_WAIT && saysSeen(h.phone)) return; }      // its timer sends it
  else if (showing(h.phone, h.terminal)) {
    if (Date.now() < h.until) return;                                  // still in the hold: its timer looks again
    if (here.get(h.phone).at >= h.since) return drop(key);             // still there, said so since: seen
    return later(key, h, here.get(h.phone).at + HERE_FOR - Date.now() + 10);      // nothing said since: its next beat, or stale
  }
  drop(key);
  if (!(phones[h.phone]?.replies ?? true) || quietFor(h.terminal)) return;
  (async () => {
    const { name } = await describe(h.terminal, 'reply').catch(() => ({ name: '' })), who = name || 'An agent';
    for (const b of h.news.slice(-MANY)) await deliver(h.phone, replyNote(h.phone, h.terminal, who, b.text));
  })().catch(() => {});
}
// The newest bubble in a conversation, for the app's own banner (GET /last): {text, at} or null.
export async function newest(terminal) { return (await bubblesOf(terminal).catch(() => [])).filter((x) => x?.at > 0 && String(x.text ?? '').trim()).at(-1) ?? null; }

// What happened -> who gets told, and what.
async function heard(ev) {
  activities.heard(ev, liveCtx).catch(() => {});
  if (ev.type === 'status') {
    const before = was.get(ev.terminal); was.set(ev.terminal, ev.status);
    if (ev.status !== 'blocked') asked.delete(ev.terminal);
    // Blocked with no question told yet: a moment for its ask event (which has the words), then this.
    if (ev.status === 'blocked' && before !== undefined && before !== 'blocked') {
      setTimeout(() => { if (was.get(ev.terminal) === 'blocked' && !asked.has(ev.terminal)) needs(ev.terminal, 'blocked').catch(() => {}); }, BLOCKED_WAIT).unref?.();
      return;
    }
    // Into done or idle (from working, blocked, or unknown: it was already working when this started).
    if (before === ev.status || !['done', 'idle'].includes(ev.status)) return;
    await finished(ev.terminal);
  }
  if (ev.type === 'turn') await finished(ev.terminal);
  if (ev.type === 'ask') {
    const key = `${ev.terminal} ${ev.at}`; if (seen.has(key)) return;
    seen.add(key); if (seen.size > SEEN) seen.delete(seen.values().next().value);
    await needs(ev.terminal, 'ask');
  }
}

// What live.mjs needs from here: the phones, and a way to stop following an activity the relay no longer has.
const liveCtx = {
  phones: () => phones,
  forget: (id, t) => { const p = phones[id]; if (!p?.live?.[t]) return; const { [t]: _, ...rest } = p.live; phones[id] = { ...p, live: rest }; save(); },
  send: (url, init) => sender(url, init), about: (t, k) => describe(t, k), bubbles: (t) => bubblesOf(t), prompt: (t) => promptOf(t),
};

// POST /push-test.
export async function test(phone, from = 'Yo Lasso') {
  if (!phones[phone]) return { ok: false, status: 404, why: 'This computer has no notifications set up for that phone.' };
  return deliver(phone, { kind: 'test', title: cut(from, TITLE), body: 'This is a test notification. Tap it to open Yo Lasso.' });
}

