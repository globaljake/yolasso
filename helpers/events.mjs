// Pushes what changes to the phone, so an agent that needs you shows there within a second of asking.
//   GET or POST /events   server-sent events, each a line of JSON (POST too: the iPhone app's streams are POSTs):
//     {type:'hello'}                              connected; then how each agent is now, as status events
//     {type:'status', terminal, status, since}    an agent's status, or its `since`, changed: the same two as /herd has
//     {type:'ask', terminal, at}                  a Claude Code asked a question (AskUserQuestion), at `at` (ms)
//     {type:'beat'}                               every 15 s: a quiet connection stays open, and the phone knows it's alive
//   Inside this server only (listen: push.mjs), not on the streams:
//     {type:'turn', terminal, at}                 a Claude Code's turn ended (a turn_duration line in its chat), whatever its
//                                                 status says: with a helper or a script still running in the background it
//                                                 stays working after its turn, so its status alone never says it answered
//   GET /events?wait=25&after=<seq>   one long poll, for a page that can't stream: {seq, events} at the first change after
//     `after`, or after `wait` seconds (25 at most) with none. Without `after`, or too far behind: how each agent is now, at once.
// While somebody listens: the terminal list every 5 s (Rex's every 15 s; Herdr's shells only every 30 s: they're no agent);
// the chats of this computer's Claude Codes that are working or blocked watched (fs.watch, or a look every 500 ms where that
// can't), only what's new read, at once, for a question; while a tool call there still waits a second later, its terminal is
// asked again (a permission prompt shows only in its status). Claude Code's session notes are watched, so one that starts
// or stops is looked at soon. Another machine's Claude Code is read again only now and then, or when its terminal changes.
// Sent to from Yo Lasso (the phone or the Mac: bridge.mjs writes it down in talked.json, watched here): that agent is working at
// once, before its terminal or note says so, until its note or terminal changes after that, its turn ends, or 20 s go by
// with neither; meanwhile it's looked at every second (that one only), so a turn of a few seconds shows too (2026-12-26).
// Nobody listening (no phone, and no phone to send notifications to: push.mjs): nothing runs.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as herdr from './herdr.mjs';
import * as rex from './rex.mjs';
import { appOf, statusOf, TAIL } from './chats.mjs';
import { claudeIn, stateWith } from './agents.mjs';
import { askingNow, answeredIn, unanswered } from './prompts.mjs';
import { getTerminal, machineOf, inRex } from './terminals.mjs';
import { placeFor } from './places.mjs';
import { talked } from './history.mjs';

const run = promisify(execFile), LIST = 5000, REX = 15000, ALL = 6, FAR = 15000, AGAIN = 1000, NOTED = 600, ALL_AGAIN = 2000, LINGER = 30000, KEEP = 200, WAIT = 25;
const HOPE = 20000, HOPE_LOOK = 1000, SENT = 15000, TYPED = 5000;      // TYPED: how long before it's written down your words can reach it
const BEAT = +process.env.YOLASSO_EVENTS_BEAT || 15000, POLL = process.env.YOLASSO_EVENTS_POLL === '1';      // for the checks: a quick beat; the 500 ms look instead of fs.watch

const clients = new Set();      // (event) => void, one per open stream, and listen's
const inside = new Set();       // listen's only: they hear `turn` too
const known = new Map();        // terminal -> {t, tAt: when t was read, status, since, ask: its id, at, file, c: claudeIn's, far: when last read there}
const watched = new Map();      // chat file -> {stop, terminals: Set}
const later = new Map();        // terminal -> the timer of its look again
const busy = new Map();         // terminal -> true while its chat is read, 'again' when it changed meanwhile
const hopes = new Map();        // terminal -> when you sent it something from Yo Lasso: working until it says otherwise
const chats = new Map();        // chat file -> {size, ask, open, end: when a turn's end was read}: read up to `size` (whole lines), so only what's new is read
let running = false, warm = false, ready = Promise.resolve(), tick = null, refreshing = null, round = 0, rexAt = 0, rexList = [], notes = null, allAt = 0, allTimer = null, sends = null, sentAt = 0;
let seq = 0, base = 0, ring = [], leases = 0;
const waiting = new Set();

function emit(ev) {
  if (ev.type === 'turn') { for (const c of [...inside]) { try { c(ev); } catch {} } return; }      // not for the phones
  seq++; ring.push({ seq, ev }); if (ring.length > KEEP) ring = ring.slice(-KEEP);
  for (const c of [...clients]) { try { c(ev); } catch {} }
  for (const w of [...waiting]) w();
}
const snapshot = () => [...known].map(([terminal, k]) => ({ type: 'status', terminal, status: k.status ?? '', since: k.since ?? 0 }));

// ---- starting and stopping -----------------------------------------------------------------------------------------

function start() {
  if (running) return; running = true; warm = false; base = seq; rexAt = 0; round = 0;
  ready = refresh().catch(() => {}).then(() => { warm = true; });
  tick = setInterval(() => refresh().catch(() => {}), LIST);
  watchNotes(); watchSends();
}
function stop() {
  running = false; warm = false; clearInterval(tick); clearTimeout(allTimer); allTimer = null;
  for (const w of watched.values()) w.stop(); watched.clear();
  for (const t of later.values()) clearTimeout(t); later.clear();
  notes?.(); notes = null; sends?.(); sends = null; known.clear(); chats.clear(); busy.clear(); hopes.clear(); rexList = [];
}
const maybeStop = () => { if (!clients.size && !leases) stop(); };
export const stopAll = () => { clients.clear(); inside.clear(); leases = 0; for (const w of [...waiting]) w(); stop(); };
// Inside this server (push.mjs): what the phones hear, and the looking kept running as it is for a phone. -> stop listening
export function listen(fn) { clients.add(fn); inside.add(fn); start(); return () => { clients.delete(fn); inside.delete(fn); maybeStop(); }; }
// How many phones have a stream open now (not counting listen's).
let streaming = 0; export const streams = () => streaming;

// ---- looking ---------------------------------------------------------------------------------------------------------

// Herdr's terminals: every one every sixth time; otherwise not those whose program is a shell (`hc ls` says), as asking
// about each one is most of what this costs. -> {list, all: every terminal was asked about}
const SHELL = /^-?(zsh|bash|sh|fish|dash|ksh|tcsh|csh|nu|pwsh|xonsh|elvish)$/;
async function herdrAgents() {
  if (round++ % ALL === 0) return { list: await herdr.list(), all: true };
  const out = await run('hc', ['ls', '--json'], { maxBuffer: 1e7, timeout: 8000 }).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  const { terminals = [] } = out ? JSON.parse(out.stdout) : {};
  return { list: (await Promise.all(terminals.filter((t) => t.state === 'live' && !SHELL.test(t.agent ?? '')).map((t) => herdr.get(t.address).catch(() => null)))).filter(Boolean), all: false };
}
// Every terminal again: Herdr's each time, Rex's every third.
function refresh() {
  return (refreshing ??= (async () => {
    try {
      const at = Date.now(), withRex = at - rexAt >= REX;
      const [h, r] = await Promise.allSettled([herdrAgents(), withRex ? rex.list() : Promise.resolve(null)]);
      if (!running || h.status === 'rejected') return;      // keep what's known
      if (withRex) { rexAt = at; rexList = r.status === 'fulfilled' ? r.value : rexList; }
      const herd = h.value.list.filter(appOf), rx = rexList.filter(appOf), here = new Set([...herd, ...rx].map((t) => t.address));
      // gone: with every terminal asked about (Rex's, with a fresh list)
      for (const [a] of [...known]) if (!here.has(a) && (inRex(a) ? withRex : h.value.all)) forget(a);
      // Rex's are looked at only with a fresh list: an old one would undo what a look in between found.
      await Promise.all([...herd, ...(withRex ? rx : [])].map((t) => look(t, at).catch(() => {})));
    } finally { refreshing = null; }
  })());
}
function forget(a) {
  const k = known.get(a); known.delete(a); clearTimeout(later.get(a)); later.delete(a);
  if (k?.file) { unwatch(a, k.file); if (![...known.values()].some((x) => x.file === k.file)) chats.delete(k.file); }
}

// One terminal, `t` as read at `at`: how it is now, and what changed is told.
async function look(t, at = Date.now()) {
  const a = t.address, k = known.get(a);
  if (k && k.tAt > at) return;      // something newer is known already
  let st;
  if (appOf(t) !== 'claude-code') st = { status: statusOf(t), since: t.status_ms };
  else if (machineOf(a) && !hopes.has(a) && k?.far && Date.now() - k.far < FAR && statusOf(k.t) === statusOf(t) && k.t.status_ms === t.status_ms) st = { status: k.status, since: k.since, ask: k.ask, at: k.at, file: k.file, c: k.c, far: k.far, waits: k.waits, end: k.end };
  else st = await claudeState(t);
  if (!running || (known.get(a)?.tAt ?? 0) > at) return;
  set(a, { ...st, t, tAt: at });
}
// A Claude Code's state as /herd has it (agents.mjs, lastOf): from its note, its terminal and its chat.
async function claudeState(t) {
  let c = null; try { c = await claudeIn(t); } catch {}
  if (!c) return { status: statusOf(t), since: t.status_ms };
  const r = c.file ? await chatNow(t.address, c.file).catch(() => null) : null, ask = unanswered(r?.ask, answeredIn(t.address));
  return { ...stateWith(t, c, ask), ask: ask?.id ?? null, at: ask?.at ?? 0, waits: !!r?.open.size, end: r?.end ?? 0, file: c.file, c, far: machineOf(t.address) ? Date.now() : 0 };
}
// Pure: chat lines -> the tool calls still waiting for their result: `open` (a Set of ids) with these lines' calls and
// results. A turn that ended leaves none (one that was stopped may never get its result).
export const toolsOpen = (lines, open = new Set()) => {
  for (const l of lines) {
    if (l.includes('"turn_duration"')) { open.clear(); continue; }
    if (!l.includes('"tool_')) continue;
    let e; try { e = JSON.parse(l); } catch { continue; }
    const c = e.message?.content; if (e.isSidechain || !Array.isArray(c)) continue;
    for (const b of c) { if (e.type === 'assistant' && b.type === 'tool_use') open.add(b.id); if (e.type === 'user' && b.type === 'tool_result') open.delete(b.tool_use_id); }
  }
  while (open.size > 50) open.delete(open.values().next().value);
  return open;
};
// A chat now: {ask: the question it's stopped on (askingNow), open: its tool calls still waiting}, from its end (as much
// as /herd reads). Here only what was written since the last time is read: with no question before and none in that,
// there's none now; only while one is open is the end read again whole.
async function chatNow(a, file) {
  const p = placeFor(a), whole = async (most) => { const { buf, start } = await p.tail(file, 0, most), end = buf.lastIndexOf(10) + 1; return { text: buf.subarray(0, end).toString('utf8'), size: start + end }; };
  if (machineOf(a)) { const { text } = await whole(128 * 1024); return { ask: askingNow(text), open: toolsOpen(text.split('\n')), end: endedAt(text) }; }
  const { size } = await fs.promises.stat(file), was = chats.get(file);
  if (was && size === was.size) return was;
  let r;
  if (!was || size < was.size || size - was.size > TAIL) { const { text, size } = await whole(TAIL); r = { size, ask: askingNow(text), open: toolsOpen(text.split('\n')), end: endedAt(text) }; }
  else {
    const { buf, start } = await p.tail(file, was.size, TAIL), end = buf.lastIndexOf(10) + 1, more = buf.subarray(0, end).toString('utf8');
    if (!end) return was;      // half a line so far
    r = { size: start + end, end: more.includes('"turn_duration"') ? Date.now() : was.end ?? 0, open: toolsOpen(more.split('\n'), new Set(was.open)), ask: was.ask ? askingNow((await whole(TAIL)).text) : more.includes('"AskUserQuestion"') ? askingNow(more) : null };
  }
  chats.delete(file); chats.set(file, r); if (chats.size > 64) chats.delete(chats.keys().next().value);
  return r;
}
// Pure: a chat's end -> when its last turn ended (its turn_duration line's timestamp), 0 if none is there.
export const endedAt = (text) => {
  const i = text.lastIndexOf('"turn_duration"'); if (i < 0) return 0;
  const from = text.lastIndexOf('\n', i) + 1, to = text.indexOf('\n', i);
  try { return Date.parse(JSON.parse(text.slice(from, to < 0 ? undefined : to)).timestamp) || 0; } catch { return 0; }
};
// Pure: sent to at `hope` (ms), and how it is now (st: {status, t, c, end}) at `now` -> whether it's still taken as working:
// nothing has said otherwise since. Its terminal's status changed, its note changed or has our words (promptedAt), or a turn
// ended: what they say now stands. Never longer than HOPE.
export const hoping = (hope, st, now = Date.now()) => now - hope < HOPE && !((st.t?.status_ms ?? 0) > hope || (st.c?.statusAt ?? 0) > hope || st.c?.promptedAt > hope - TYPED || (st.end ?? 0) > hope);
// Pure: st, with what the send means for it.
export const hoped = (hope, st, now = Date.now()) => (hope && hoping(hope, st, now) && !['working', 'blocked'].includes(st.status) ? { ...st, status: 'working', since: hope } : st);
function set(a, st) {
  const h = hopes.get(a); if (h && !hoping(h, st)) hopes.delete(a);
  st = hoped(hopes.get(a), st);
  const k = known.get(a), ended = Math.max(st.end ?? 0, k?.end ?? 0);      // a chat that couldn't be read this time keeps the last end
  if (st.end !== undefined || k?.end) st = { ...st, end: ended };
  known.set(a, { ...st, watching: k?.watching });
  if (k ? k.status !== st.status || k.since !== st.since : warm) emit({ type: 'status', terminal: a, status: st.status ?? '', since: st.since ?? 0 });
  if (st.ask && st.ask !== k?.ask && (k || warm)) emit({ type: 'ask', terminal: a, at: st.at || st.since || Date.now() });
  if (k && ended > (k.end ?? 0)) emit({ type: 'turn', terminal: a, at: ended });      // a turn ended since the last look
  const want = !machineOf(a) && st.file && ['working', 'blocked'].includes(st.status) ? st.file : null, had = k?.watching;
  if (want !== had) { if (had) unwatch(a, had); if (want) watch(a, want); known.get(a).watching = want; }
  if (hopes.has(a)) again(a, HOPE_LOOK);      // only the one just sent to: until it says so itself
}

// Sent to from Yo Lasso just now: working at once (`hoped`), and looked at again at once and every second until it says so.
export function sent(a, at = Date.now()) {
  if (!running || Date.now() - at > SENT) return;
  hopes.set(a, at); const k = known.get(a);
  if (k) set(a, k);
  getTerminal(a).then((t) => look(t, Date.now())).catch(() => {});
}

// Answered from the phone (prompts.mjs answerIn): looked at again at once, so every phone hears it's over now (its question
// isn't counted anymore: markAnswered), not when its chat and note are written.
export function answered(a) {
  if (!running || !known.has(a)) return;
  const at = Date.now(); getTerminal(a).then((t) => look(t, at)).catch(() => {});
}

// ---- watching --------------------------------------------------------------------------------------------------------

// Calls `changed` when the file changes: fs.watch, or a look every 500 ms where that fails. -> stop()
function follow(file, changed, gone) {
  if (!POLL) {
    try { const w = fs.watch(file, { persistent: false }, changed); w.on('error', () => { w.close(); gone(); }); return () => w.close(); } catch {}
  }
  const l = (now, before) => { if (now.size !== before.size || now.mtimeMs !== before.mtimeMs) changed(); };
  fs.watchFile(file, { interval: 500, persistent: false }, l); return () => fs.unwatchFile(file, l);
}
function watch(a, file) {
  let w = watched.get(file);
  if (!w) {
    w = { terminals: new Set() };
    w.stop = follow(file, () => { for (const x of w.terminals) quick(x); }, () => { watched.delete(file); for (const x of w.terminals) if (known.get(x)) known.get(x).watching = null; });
    watched.set(file, w);
  }
  w.terminals.add(a);
}
function unwatch(a, file) {
  const w = watched.get(file); if (!w) return;
  w.terminals.delete(a); if (!w.terminals.size) { w.stop(); watched.delete(file); }
}
// Its chat changed: read for a question at once (one read at a time; a change meanwhile reads again), then the terminal again soon.
async function quick(a) {
  if (busy.has(a)) return void busy.set(a, 'again');
  try {
    do {
      busy.set(a, true);
      const k = known.get(a); if (!k?.file || !k.c) break;
      const r = await chatNow(a, k.file).catch(() => null), ask = unanswered(r?.ask, answeredIn(a));
      // A parked job's question ended: its note (which says what it does now) is read again, not the one from while it asked.
      // So is one whose note said it waits (a permission prompt): what it says now, not the one from while it asked.
      const c = (k.c.parked && k.ask && !ask) || /wait|permission/i.test(k.c.status ?? '') ? await claudeIn(k.t).catch(() => k.c) : k.c, n = known.get(a);
      if (!running || !n || n.file !== k.file || !r) break;
      set(a, { ...n, ...stateWith(n.t, c ?? n.c, ask), c: c ?? n.c, ask: ask?.id ?? null, at: ask?.at ?? 0, waits: !!r.open.size, end: r.end ?? 0 });
    } while (busy.get(a) === 'again');
  } finally { busy.delete(a); }
  if (known.get(a)?.waits) again(a, AGAIN, true);
}
// The terminal itself again in a moment, for what only its status says. One waiting at a time. `waits`: only if a tool
// call is still waiting then (most are done within the second, and the look isn't needed).
function again(a, ms, waits = false) {
  if (later.has(a) || !running) return;
  later.set(a, setTimeout(async () => {
    later.delete(a); if (!running || !known.has(a) || (waits && !known.get(a).waits)) return;
    const at = Date.now(); try { await look(await getTerminal(a), at); } catch {}
  }, ms));
}
// Who you talked to (history.mjs's talked.json, beside the key): bridge.mjs writes it as your words go out, from the phone and
// from the Mac. Its folder is watched (the file is replaced each time), and what's newer than the last one read is `sent`.
function watchSends() {
  const data = process.env.YOLASSO_DATA; if (!data) return;
  sentAt = Date.now();
  const read = () => { const lines = talked().filter((l) => l.at > sentAt); for (const l of lines) sent(l.terminal, l.at); sentAt = Math.max(sentAt, ...lines.map((l) => l.at)); };
  try {
    const w = fs.watch(data, { persistent: false }, (e, name) => { if (String(name ?? '') === 'talked.json') read(); });
    w.on('error', () => w.close()); sends = () => w.close();
  } catch {}
}
// Claude Code's session notes (<pid>.json): its terminal soon, or everything when it's not one known by its pid.
function watchNotes() {
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'), 'sessions');
  const all = () => {
    if (allTimer) return;
    allTimer = setTimeout(() => { allTimer = null; allAt = Date.now(); refresh().catch(() => {}); }, Math.max(0, ALL_AGAIN - (Date.now() - allAt)));
  };
  try {
    const w = fs.watch(dir, { persistent: false }, (e, name) => {
      const pid = +String(name ?? '').match(/^(\d+)\.json$/)?.[1]; if (!pid) return;
      const mine = [...known].filter(([a, k]) => !machineOf(a) && k.t?.foreground?.pid === pid);
      if (mine.length) for (const [a] of mine) again(a, NOTED); else all();
    });
    w.on('error', () => w.close()); notes = () => w.close();
  } catch {}
}

// ---- the routes --------------------------------------------------------------------------------------------------------

// GET/POST /events: a stream, or with ?wait= one long poll.
export async function route(q, res, req) {
  req.resume();      // a POST's body says nothing
  if (q('wait')) {
    const wait = Math.min(WAIT, Math.max(0, +q('wait') || 0)) * 1000, after = q('after') === '' ? NaN : +q('after');
    const r = await poll(after, wait, res);
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(r));
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  res.socket?.setKeepAlive(true, 15000);
  let open = true; streaming++; const write = (ev) => { if (open) res.write(`data: ${JSON.stringify(ev)}\n\n`); };
  const beat = setInterval(() => write({ type: 'beat' }), BEAT);
  const leave = () => { if (!open) return; open = false; streaming--; clearInterval(beat); clients.delete(write); maybeStop(); };
  res.on('close', leave); res.on('error', leave);
  write({ type: 'hello' });
  // How each is now, then what changes. Changes that come before the first list is in are in it.
  start(); await ready; if (!open) return;
  for (const ev of snapshot()) write(ev);
  clients.add(write);
}
async function poll(after, wait, res) {
  leases++; start();
  try {
    await ready;
    const fresh = () => ring.filter((e) => e.seq > after).map((e) => e.ev);
    if (!(after >= base && after <= seq && (!ring.length || after >= ring[0].seq - 1))) return { seq, events: snapshot() };
    if (!fresh().length && wait) {
      await new Promise((ok) => {
        const done = () => { clearTimeout(t); waiting.delete(done); res.off('close', done); ok(); }, t = setTimeout(done, wait);
        waiting.add(done); res.on('close', done);
      });
    }
    return { seq, events: fresh() };
  } finally { setTimeout(() => { leases = Math.max(0, leases - 1); maybeStop(); }, LINGER).unref(); }
}
