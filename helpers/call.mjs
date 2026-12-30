// Live calls ("Go live" on the phone): you talk hands-free and the phone shares its screen, as JPEG frames from its broadcast
// extension (POST /call/frame, server.mjs). Each thing you say still goes to the agent through POST /send, with `call`; this
// keeps what goes with it:
//   the frames      the last RING_MS of them, in a folder of their own in the temp folder (yolasso-call-<id>/), at most
//                   RING_BYTES (oldest out first). Only one frame is ever in memory, as it comes in.
//   kept frames     the ones an agent saw: looked at (look / watch, the MCP tools in mcp.mjs) or sent along with your words
//                   (the newest, when it changed). Copied into the attachments folder at once (files.add, as live-<HHMMSS>.jpg),
//                   so the ring can't lose them, and the 30-day clean applies. All days' kept frames together: KEPT_BYTES at
//                   most, oldest out first, and only ones listed in calls.json (never another file).
//   the transcript  what you said and the agent's replies: [{who: you | agent, text, at}].
// When a call ends its folder goes, and it's written down in calls.json (YOLASSO_DATA), for 30 days: the phone shows it in the
// conversation as one card (/talk?calls=1, fold).
// A call ends when you end it, when another starts, or on its own: HARD_MS after it began; GONE_MS without a word from the phone
// (a status poll, a frame or a message: it died); IDLE_MS without a message (the phone asks "Still there?" before that).
// Under LOW_DISK free, frames are turned away (507) and not saved.
//
// Shape: small pure functions (the ring, sampling, when to end, the card, folding) and a thin effectful shell.
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import * as files from './files.mjs';

const run = promisify(execFile);
const MB = 1024 * 1024;
export const LIMITS = {
  frameBytes: 3 * MB, ringMs: 10 * 60e3, ringBytes: 300 * MB, keptBytes: 1024 * MB, lowDisk: 2048 * MB,
  hardMs: 2 * 3600e3, goneMs: 3 * 60e3, idleMs: 12 * 60e3, sharingMs: 4000, attachMs: 60e3, days: 30, every: 5000,
};
// What an agent gets: by default the short side at most SHORT pixels (a phone screen ~392 × 850: about 430 image tokens, not
// 1,500 to 4,000); with detail, up to DETAIL (a phone frame at its own size, or a band of it). SIDE: the long side at most.
export const SHORT = 392, DETAIL = 784, SIDE = 1568, THUMB = 252;

// ---- pure ------------------------------------------------------------------------------------------------------

// The ring, newest last: [{at, size}] -> {keep, drop}. Older than ringMs goes, then the oldest until it's under ringBytes.
// The newest always stays.
export const trimRing = (frames, now, { ringMs, ringBytes }) => {
  const young = frames.filter((f, i) => now - f.at <= ringMs || i === frames.length - 1);
  let bytes = young.reduce((n, f) => n + f.size, 0), from = 0;
  while (bytes > ringBytes && from < young.length - 1) bytes -= young[from++].size;
  const keep = young.slice(from); return { keep, drop: frames.filter((f) => !keep.includes(f)) };
};
// `count` frames spread evenly over the ones since `from` (all of them when there are fewer), oldest first.
export const sample = (frames, from, count) => {
  const all = frames.filter((f) => f.at >= from); if (all.length <= count) return all; if (count <= 1) return all.slice(-1);
  return [...new Set(Array.from({ length: count }, (_, i) => Math.round((i * (all.length - 1)) / (count - 1))))].map((i) => all[i]);
};
// Why a call should end now, or ''.
// Never idle while the agent still works on something you said (`c.open`: its /send streams still going), or worked lately.
export const overWhy = (c, now, { hardMs, goneMs, idleMs }) => (now - c.start >= hardMs ? 'hard-stop' : now - c.seen >= goneMs ? 'phone-gone' : !(c.open > 0) && now - Math.max(c.said, c.worked ?? 0) >= idleMs ? 'idle' : '');
// May the agent asking (`asker`: the Claude Code conversation that started its MCP server, mcp.mjs sessionOf) see the call
// with `agent` (claudeIn of the call's terminal: {id, was?})? Only the call's own agent, or when either can't be told (another
// kind of agent, an older Claude Code with no notes). Pure.
export const sameAgent = (asker, agent) => !asker || !agent?.id || asker === agent.id || (agent.was ?? []).includes(asker);
// Each of the agent's words once per call, however many followers see them (the bridge of each message, and the call's own:
// watch-call.mjs). `told`: the ids said so far. -> true when this one is new (or has no id). Pure apart from adding to `told`.
export const once = (told, id) => { if (!id) return true; if (told.has(id)) return false; told.add(id); if (told.size > 4000) told.delete(told.values().next().value); return true; };
// Kept frames, oldest first: [{size}] -> {keep, drop} so the rest are under `most` bytes.
export const capKept = (saved, most) => {
  let bytes = saved.reduce((n, f) => n + f.size, 0), from = 0;
  while (bytes > most && from < saved.length) bytes -= saved[from++].size;
  return { keep: saved.slice(from), drop: saved.slice(0, from) };
};
// A frame's name as an attachment: live-<HHMMSS>.jpg, in this computer's time.
export const liveName = (at) => { const d = new Date(at); return `live-${[d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join('')}.jpg`; };
// A JPEG's size in pixels, from its header: {w, h}, or null when it isn't one it can read.
export const jpegSize = (b) => {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null; const m = b[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if ((m >= 0xc0 && m <= 0xcf) && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
};
// A finished call -> its card in the conversation (/talk?calls=1). `fileOf`: an attachment id -> the file as the phone gets it,
// or null when it's gone (those are left out).
export const cardOf = (c, fileOf = (id) => ({ id })) => ({
  kind: 'call', text: `Live call · ${Math.max(1, Math.round(c.seconds / 60))} min`, at: c.start,
  call: { id: c.id, seconds: c.seconds, ...(c.saw && { saw: c.saw }), frames: c.frames.flatMap((f) => { const m = fileOf(f.id); return m ? [{ ...m, t: f.t }] : []; }), lines: c.lines.map(({ who, text }) => ({ who, text })) },
});
// The conversation with finished calls folded in: what was said during a call ([start, end + SLACK]) is in its card, so it goes;
// each card goes where its call began. Only calls that end after the first line shown here, so an old call doesn't come back at
// the top. Lines without `at` stay where they are. `calls`: [{start, end, card}].
export const SLACK = 5000;
export const fold = (items, calls) => {
  const first = Math.min(...items.filter((i) => i.at > 0).map((i) => i.at)); if (!calls.length || first === Infinity) return items;
  const shown = calls.filter((c) => c.end >= first).sort((a, b) => a.start - b.start), out = [];
  const during = (i) => i.at > 0 && shown.findIndex((c) => i.at >= c.start && i.at <= c.end + SLACK);
  let next = 0;
  for (const i of items) {
    const k = during(i), upTo = k >= 0 && k !== false ? k + 1 : 0;      // a card goes where its first line was
    while (next < shown.length && (next < upTo || (i.at > 0 && shown[next].start <= i.at))) out.push(shown[next++].card);
    if (upTo) continue;
    out.push(i);
  }
  return [...out, ...shown.slice(next).map((c) => c.card)];
};
// What's written down of a call when it ends.
const summaryOf = (c) => ({ id: c.id, terminal: c.terminal, name: c.name, start: c.start, end: c.end, seconds: Math.round((c.end - c.start) / 1000), endedWhy: c.endedWhy, frames: c.kept.map(({ id, t }) => ({ id, t })), saw: [...(c.saw ?? [])], lines: c.lines });

// ---- the screen, in words (Round 3) -----------------------------------------------------------------------------

// What the screen reader (the Mac's Vision, Sources/YoLasso/See.swift) read -> whether it's a screen no one else should see:
// a password or code being typed, a card number, an IBAN, a bank balance. Then the frame is never kept or seen. Pure.
const SECRET = /\b(passwords?|passcode|passwort|mot de passe|contraseña|one[- ]time (?:pass)?code|verification code|security code|cvv|cvc|social security|ssn|seed phrase|recovery phrase|private key)\b/i;
const BANKING = /\b(available balance|account balance|current balance|routing number|account number|sort code|iban)\b/i;
const luhn = (d) => { let sum = 0; for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; } return sum % 10 === 0; };
export const sensitive = (lines = []) => {
  const all = lines.map((l) => l.text ?? l).join('\n');
  if (SECRET.test(all) || BANKING.test(all)) return true;
  for (const m of all.matchAll(/(?<![\d])(?:\d[ -]?){12,18}\d(?![\d])/g)) { const d = m[0].replace(/\D/g, ''); if (d.length >= 13 && d.length <= 19 && luhn(d)) return true; }
  return /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/.test(all);
};
// A frame's words -> its note in the call's timeline: the words read top to bottom, a few hundred characters at most, and what
// Vision says it is. Pure.
export const noteOf = (r) => {
  const text = (r?.lines ?? []).filter((l) => l.text?.trim()).sort((a, b) => a.y - b.y || a.x - b.x).map((l) => l.text.trim()).join(' · ').replace(/\s+/g, ' ').slice(0, 400);
  return { text, labels: (r?.labels ?? []).slice(0, 3) };
};
const words = (s) => String(s ?? '').toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
// How alike two notes are, 0…1 (the words they share). A new note goes in the timeline only when the screen says something new.
export const alike = (a, b) => { const x = new Set(words(a)), y = new Set(words(b)); if (!x.size && !y.size) return 1; let n = 0; for (const w of x) if (y.has(w)) n++; return n / Math.max(x.size, y.size); };
// Words that mean "look at this": then the frame goes along (the sharpest of the last few seconds), else only its note.
export const POINTING = /\b(this|that|these|those|here|there|look|looking|see|seeing|screen|showing|show|watch|it says|says)\b/i;
// recall: what was said and seen in the call that best matches `query`, newest first among equals. items: [{at, kind: you |
// agent | seen, text}]. Pure.
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'is', 'was', 'it', 'that', 'this', 'what', 'from', 'earlier', 'before', 'about', 'with', 'for', 'i', 'you', 'we', 'my', 'me', 'did', 'do', 'there']);
export const recallIn = (items, query, most = 6) => {
  const q = [...new Set(words(query).filter((w) => !STOP.has(w)))]; if (!q.length) return items.slice(-most);
  return items.map((i, n) => { const w = new Set(words(i.text)); return { i, n, score: q.filter((x) => w.has(x) || [...w].some((y) => y.length > 3 && x.length > 3 && (y.startsWith(x) || x.startsWith(y)))).length }; })
    .filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.n - a.n).slice(0, most).map((x) => x.i);
};
// How an agent's picture is made smaller: the long side for a short side of `short` (never bigger than it is). Pure.
export const fit = ({ w, h }, short = SHORT, long = SIDE) => { const k = Math.min(1, short / Math.min(w, h), long / Math.max(w, h)); return { w: Math.round(w * k), h: Math.round(h * k) }; };

// ---- effects ---------------------------------------------------------------------------------------------------

let L = LIMITS, base = os.tmpdir(), data = '.', free = null, timer = null;
const calls = new Map();      // id -> a call this server started: {id, terminal, name, start, dir, ring, kept, lines, seen, said, active, …}
let record = { calls: [], frames: [] };      // calls.json: finished calls, and every kept frame {id, file, size, at}
const RECORD = () => path.join(data, 'calls.json');
const save = () => { try { const f = RECORD(); fs.writeFileSync(f + '.new', JSON.stringify(record), { mode: 0o600 }); fs.renameSync(f + '.new', f); } catch {} };
const room = () => { if (free) return free(); try { const s = fs.statfsSync(base); return s.bavail * s.bsize; } catch { return Infinity; } };
export const lowDisk = () => room() < L.lowDisk;

// When the server starts: `dataDir` holds calls.json; `opts` can change LIMITS, the temp folder (`tmp`) and how free room is
// measured (`free`), for checks. Folders a server before this one left in the temp folder go (only this user's).
export function init(dataDir, opts = {}) {
  const { tmp, free: f, ...limits } = opts; L = { ...LIMITS, ...limits }; base = tmp ?? os.tmpdir(); data = dataDir; free = f ?? null;
  stopAll();
  try { for (const d of fs.readdirSync(base)) if (/^yolasso-call-/.test(d)) { const p = path.join(base, d); try { if (fs.statSync(p).uid === process.getuid?.()) fs.rmSync(p, { recursive: true, force: true }); } catch {} } } catch {}
  try { record = JSON.parse(fs.readFileSync(RECORD(), 'utf8')); } catch { record = { calls: [], frames: [] }; }
  const since = Date.now() - L.days * 86400e3;
  record = { calls: (record.calls ?? []).filter((c) => c.end > since), frames: (record.frames ?? []).filter((f) => fs.existsSync(f.file)) }; save();
  timer = setInterval(() => tick(), L.every); timer.unref();
}
export function stopAll() { clearInterval(timer); timer = null; for (const c of calls.values()) if (c.active) fs.rmSync(c.dir, { recursive: true, force: true }); calls.clear(); }
export function tick(now = Date.now()) { for (const c of [...calls.values()]) { const why = c.active && overWhy(c, now, L); if (why) end(c.id, why); } }

export const newest = () => [...calls.values()].findLast((c) => c.active) ?? null;
export const isActive = (id) => !!calls.get(id)?.active;
export const keptCount = (id) => calls.get(id)?.kept.length ?? 0;      // for the checks
export const terminalOf = (id) => calls.get(id)?.terminal ?? '';
// That agent is in a live call now: its replies are spoken there, so they don't push (push.mjs).
export const inCall = (terminal) => newest()?.terminal === terminal;
const alive = (c) => { c.seen = Date.now(); };

export function start({ terminal = '', name = '' } = {}) {
  for (const c of calls.values()) if (c.active) end(c.id, 'replaced');
  const id = files.newId(), dir = path.join(base, `yolasso-call-${id}`), now = Date.now();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  calls.set(id, { id, terminal: String(terminal).slice(0, 200), name: String(name).slice(0, 200), start: now, dir, ring: [], kept: [], lines: [], seen: now, said: now, worked: 0, open: 0, told: new Set(), attached: 0, lastFrameAt: 0, active: true });
  for (const [k, c] of calls) if (!c.active && calls.size > 20) calls.delete(k);      // ended ones stay a while, for status and end
  return id;
}

// One frame, to the newest call: {code, ok, saved?, why?}. The same picture again (an unchanged screen) isn't saved twice: the
// one there is marked as still on screen (`seen`).
// `o`: {sharp: how sharp the phone found it, note: what it says (noteOf), raw: the hash of the picture as it came, before a
// banner was blacked out}.
export function frame(buf, o = {}) {
  const c = newest(); if (!c) return { code: 409, ok: false, why: 'no-call' };
  if (lowDisk()) return { code: 507, ok: false, why: 'low-disk' };
  const now = Date.now(), hash = o.raw ?? crypto.createHash('sha1').update(buf).digest('hex'), last = c.ring.at(-1); alive(c); c.lastFrameAt = now;
  if (last && last.hash === hash && sourceOf(last.source) === sourceOf(o.source)) { last.seen = now; return { code: 200, ok: true, saved: false }; }
  const at = Math.max(now, (last?.at ?? 0) + 1), file = path.join(c.dir, `${at}.jpg`);
  try { fs.writeFileSync(file, buf, { mode: 0o600 }); } catch { fs.rmSync(file, { force: true }); return { code: 507, ok: false, why: 'low-disk' }; }      // no half a picture left outside the ring
  const source = sourceOf(o.source);
  (c.saw ??= new Set()).add(source === 'screen' ? 'screen' : 'camera');      // the card says what the call showed
  c.ring.push({ at, seen: now, size: buf.length, hash, file, ...(source !== 'screen' && { source }), ...(o.sharp > 0 && { sharp: +o.sharp }), ...(o.note && { note: o.note }) });
  // the timeline (recall): a note when the screen says something new (a camera's, marked as such)
  if (o.note && (o.note.text || o.note.labels?.length)) {
    const prev = (c.notes ??= []).at(-1), said = (source === 'screen' ? '' : `[${sourceWords(source).replace('their ', '')}] `) + [o.note.text, ...(o.note.labels ?? [])].join(' ');
    if (!prev || alike(prev.text, said) < 0.6) { c.notes.push({ at, t: Math.max(0, Math.round((at - c.start) / 1000)), text: said.slice(0, 500), frame: at }); if (c.notes.length > 600) c.notes.shift(); }
  }
  const { keep, drop } = trimRing(c.ring, now, L); c.ring = keep;
  for (const f of drop) fs.rmSync(f.file, { force: true });
  return { code: 200, ok: true, saved: true };
}

// The screen reader (YOLASSO_SEE --see, Sources/YoLasso/See.swift): one at a time, one JSON line each way. null when there's
// none (Linux, an older app) or it fails: then frames are kept as they come, with no notes.
let seer = null, seerQueue = Promise.resolve();
export const setSeer = (f) => { seer = f; };      // for the checks: (file, out) -> a promise of what See.swift answers
function seeProcess() {
  const exe = process.env.YOLASSO_SEE; if (!exe || !fs.existsSync(exe)) return null;
  let child = null, buf = '', waiting = [];
  const startIt = () => {
    child = spawn(exe, ['--see'], { stdio: ['pipe', 'pipe', 'ignore'] }); buf = '';
    child.stdout.setEncoding('utf8').on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); let r = null; try { r = JSON.parse(l); } catch {} waiting.shift()?.(r); } });
    child.on('exit', () => { child = null; for (const w of waiting.splice(0)) w(null); });
    child.on('error', () => {}); child.stdin.on('error', () => {});
  };
  return (file, out) => new Promise((ok) => {
    if (!child) startIt();
    const t = setTimeout(() => { const i = waiting.indexOf(done); if (i >= 0) waiting.splice(i, 1); child?.kill(); ok(null); }, 10000);
    const done = (r) => { clearTimeout(t); ok(r); }; waiting.push(done);
    child.stdin.write(JSON.stringify({ file, out }) + '\n');
  });
}
// A frame from the phone, read and cleaned first: a screen with a password, a card number or a balance on it is never kept
// (the timeline says "[redacted: sensitive screen]"); a notification banner is blacked out before it's kept. Then frame().
// `sharp`: from the phone (x-frame-sharpness).
// `source`: screen, camera-front or camera-back (sourceOf). A camera's picture is read too (a card held up is still a card),
// but nothing in it is blacked out: there are no notification banners in a camera's view.
export async function frameIn(buf, { sharp = 0, source = 'screen' } = {}) {
  const c = newest(); if (!c) return frame(buf);
  source = sourceOf(source);
  const raw = crypto.createHash('sha1').update(buf).digest('hex'), last = c.ring.at(-1);
  if (last && last.hash === raw) return frame(buf, { raw, source });      // the same picture: nothing to read again
  const see = seer ?? (seer = seeProcess() ?? false);
  if (!see) return frame(buf, { raw, sharp, source });
  const go = seerQueue.then(async () => {
    const tmp = path.join(c.dir, `in-${crypto.randomBytes(4).toString('hex')}.jpg`), out = tmp.replace(/\.jpg$/, '-clean.jpg');
    try {
      fs.writeFileSync(tmp, buf, { mode: 0o600 });
      const r = await see(tmp, out);
      if (r?.ok && sensitive(r.lines)) {
        c.lastFrameAt = Date.now(); alive(c);
        if ((c.notes ??= []).at(-1)?.text !== REDACTED) c.notes.push({ at: Date.now(), t: Math.max(0, Math.round((Date.now() - c.start) / 1000)), text: REDACTED });
        return { code: 200, ok: true, saved: false, redacted: 'sensitive' };
      }
      const clean = source === 'screen' && r?.redacted && fs.existsSync(out) ? fs.readFileSync(out) : buf;
      return frame(clean, { raw, sharp, source, ...(r?.ok && { note: noteOf(r) }) });
    } finally { fs.rmSync(tmp, { force: true }); fs.rmSync(out, { force: true }); }
  });
  seerQueue = go.catch(() => {});
  return go;
}
export const REDACTED = '[redacted: sensitive screen]';
// Where a frame came from (the phone's x-frame-source, iPhone build 36 on): its screen, or its front or back camera. Anything
// else (an older phone) is the screen. Pure.
const SOURCES = new Set(['screen', 'camera-front', 'camera-back']);
export const sourceOf = (s) => (SOURCES.has(s) ? s : 'screen');
// A source in words: "their screen", "their back camera". Pure.
export const sourceWords = (s) => ({ 'camera-front': 'their front camera', 'camera-back': 'their back camera' })[s] ?? 'their screen';

// A finished call, from this run or calls.json.
const done = (id) => record.calls.find((c) => c.id === id) ?? null;
export function status(id) {
  const c = id ? calls.get(id) : newest(), low = lowDisk();
  if (!c) { const d = id && done(id); return d ? { ok: true, active: false, lowDisk: low, frames: 0, sharing: false, lastFrameAt: 0, endedWhy: d.endedWhy } : { ok: false, active: false, lowDisk: low, frames: 0, sharing: false, lastFrameAt: 0, why: 'no-call' }; }
  if (c.active) alive(c);
  return { ok: true, active: c.active, lowDisk: low, frames: c.ring.length, sharing: c.active && Date.now() - c.lastFrameAt < L.sharingMs, lastFrameAt: c.lastFrameAt, ...(!c.active && { endedWhy: c.endedWhy }) };
}

// Ends it: its folder goes, its kept frames stay. The same summary again for one that has ended. null: no such call.
export function end(id, why = 'ended') {
  const c = calls.get(id); if (!c) return done(id);
  if (!c.active) return c.summary;
  c.active = false; c.end = Date.now(); c.endedWhy = why; c.ring = [];
  fs.rmSync(c.dir, { recursive: true, force: true });
  c.summary = summaryOf(c); record.calls.push(c.summary); save();
  return c.summary;
}

// A frame an agent sees: into the attachments folder, once. -> its attachment id.
// It's kept small (SHORT): what the agent reads when it opens the attachment, and what the call's card shows.
// Kept once, however many look at it at the same time (`f.keeping`).
function keep(c, f) { return (f.keeping ??= keepOnce(c, f).catch((e) => { f.keeping = null; throw e; })); }
async function keepOnce(c, f) {
  if (f.kept) return f.kept;
  const tmp = path.join(c.dir, `keep-${f.at}.jpg`); let from = f.file;
  try { const b = await small(f.file); if (b.length !== f.size) { fs.writeFileSync(tmp, b, { mode: 0o600 }); from = tmp; } } catch {}
  const m = await files.add(from, liveName(f.at)).finally(() => fs.rmSync(tmp, { force: true })); f.kept = m.id;
  c.kept.push({ id: m.id, at: f.at, t: Math.max(0, Math.round((f.at - c.start) / 1000)) });
  record.frames.push({ id: m.id, file: m.file, size: m.size, at: f.at });
  const { keep: left, drop } = capKept(record.frames, L.keptBytes);
  for (const d of drop) { fs.rmSync(d.file, { force: true }); fs.rmSync(path.join(path.dirname(d.file), `${d.id}.json`), { force: true }); }
  if (drop.length) {      // and from the calls that kept them
    const gone = new Set(drop.map((d) => d.id)), out = (l) => l.filter((k) => !gone.has(k.id));
    for (const x of calls.values()) x.kept = out(x.kept); for (const x of record.calls) x.frames = out(x.frames);
  }
  record.frames = left; save();
  return m.id;
}

// You said something in the call (POST /send with `call`).
export function heard(id, words) {
  const c = calls.get(id); if (!c?.active) return false;
  c.said = c.seen = Date.now(); if (words) c.lines.push({ who: 'you', text: String(words).slice(0, 4000), at: Date.now() });
  return true;
}
// A /send of this call started (+1) or ended (-1): while any is open the call doesn't end for being idle.
export function sending(id, n) { const c = calls.get(id); if (!c) return; c.open = Math.max(0, (c.open ?? 0) + n); c.worked = c.seen = Date.now(); }
// The agent did something on the call (a tool, its own turn): it's not idle.
export function busy(id) { const c = calls.get(id); if (c?.active) c.worked = Date.now(); }
// Should this text, with this id, be said on the call? Once per id (`once`). false for a call that isn't on.
export function tell(id, textId) { const c = calls.get(id); return !!c && once(c.told ??= new Set(), textId); }
// The agent's reply. One that comes just after the call ended still goes in its transcript.
export function replied(id, text) {
  const c = calls.get(id); if (!c || !text?.trim()) return; c.worked = Date.now();
  (c.active ? c.lines : c.summary.lines).push({ who: 'agent', text: String(text).slice(0, 4000), at: Date.now() }); if (!c.active) save();
}
// The newest frame, to go with your words: when it's newer than the last one sent along and still on screen in the last
// attachMs. -> its attachment id, or null.
// The frame to go with your words, when it should, as its own small picture (SHORT): when you point at something ("this",
// "look": POINTING), the sharpest of the last few seconds; otherwise only when the screen changed a lot and there's little to
// say about it in words (its note is thin). Never one that was sent before, or that left the screen more than attachMs ago.
// -> its attachment id, or null. Without `words` (an older caller): the newest, when it changed, as before.
export async function attachFor(id, words) {
  const c = calls.get(id); if (!c?.active) return null;
  const now = Date.now(), fresh = c.ring.filter((f) => f.at > c.attached && now - f.seen <= L.attachMs);
  if (!fresh.length) return null;
  let f = fresh.at(-1);
  if (typeof words === 'string') {
    if (POINTING.test(words)) { const recent = fresh.filter((x) => x.at >= now - 4000); if (recent.some((x) => x.sharp > 0)) f = recent.reduce((a, b) => ((b.sharp ?? 0) >= (a.sharp ?? 0) ? b : a)); }
    else if ((f.note?.text ?? '').length >= 40) return null;      // the words on it say enough: the note goes instead
  }
  c.attached = f.at; return keep(c, f);
}
// What's on the screen now, in words, for the note that goes with your words (chats.mjs liveNote `screen`). '' when nothing
// is known.
export const screenNow = (id) => { const c = calls.get(id), f = c?.active && c.ring.at(-1); return f?.note ? [f.note.text, f.note.labels?.length ? `(${f.note.labels.join(', ')})` : ''].filter(Boolean).join(' ').slice(0, 300) : ''; };

// A picture for an agent: the short side at most `short` pixels (SHORT, about 430 tokens for a phone screen), or with `band`
// (top | middle | bottom) a DETAIL-tall band of it at up to DETAIL wide. sips on a Mac; ImageMagick or ffmpeg elsewhere;
// else as it is.
const has = (cmd) => run('/bin/sh', ['-c', 'command -v "$1"', 'sh', cmd]).then(() => true, () => false);
export async function small(file, { short = SHORT, band = '' } = {}) {
  const b = fs.readFileSync(file), size = jpegSize(b); if (!size) return b;
  const want = fit(size, short);
  let crop = null;
  if (['top', 'middle', 'bottom'].includes(band)) {
    const k = Math.min(1, DETAIL / Math.min(size.w, size.h)), w = Math.round(size.w * k), h = Math.round(size.h * k), ch = Math.min(h, DETAIL);
    crop = { w, h, ch, y: band === 'top' ? 0 : band === 'bottom' ? h - ch : Math.round((h - ch) / 2) };
    if (ch >= h && w === size.w) crop = null;
  }
  if (!crop && want.w === size.w && want.h === size.h) return b;
  const dir = fs.mkdtempSync(path.join(base, 'yolasso-call-small-')), mid = path.join(dir, 'mid.jpg'), out = path.join(dir, 'small.jpg');
  try {
    if (crop) {
      if (process.platform === 'darwin') { await run('/usr/bin/sips', ['-z', String(crop.h), String(crop.w), file, '--out', mid], { timeout: 15000 }); await run('/usr/bin/sips', ['-c', String(crop.ch), String(crop.w), '--cropOffset', String(Math.max(0, Math.min(crop.y, crop.h - crop.ch - 1))), '0', mid, '--out', out], { timeout: 15000 }); }      // sips crops nothing when the crop reaches the bottom edge: a pixel up
      else if (await has('magick')) await run('magick', [file, '-resize', `${crop.w}x${crop.h}!`, '-crop', `${crop.w}x${crop.ch}+0+${crop.y}`, '+repage', out], { timeout: 15000 });
      else if (await has('convert')) await run('convert', [file, '-resize', `${crop.w}x${crop.h}!`, '-crop', `${crop.w}x${crop.ch}+0+${crop.y}`, '+repage', out], { timeout: 15000 });
      else if (await has('ffmpeg')) await run('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${crop.w}:${crop.h},crop=${crop.w}:${crop.ch}:0:${crop.y}`, '-q:v', '3', '-y', out], { timeout: 15000 });
    } else {
      const long = Math.max(want.w, want.h);
      if (process.platform === 'darwin') await run('/usr/bin/sips', ['-Z', String(long), file, '--out', out], { timeout: 15000 });
      else if (await has('magick')) await run('magick', [file, '-resize', `${want.w}x${want.h}`, out], { timeout: 15000 });
      else if (await has('convert')) await run('convert', [file, '-resize', `${want.w}x${want.h}`, out], { timeout: 15000 });
      else if (await has('ffmpeg')) await run('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${want.w}:${want.h}`, '-q:v', '3', '-y', out], { timeout: 15000 });
    }
    return fs.existsSync(out) ? fs.readFileSync(out) : b;
  } catch { return b; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// For the MCP tools. null: no live call. look -> {jpeg, at, seen, note} (no jpeg yet: nothing shared so far). `detail`: 'high'
// for the frame at up to DETAIL on its short side (small text), `band` to crop to the top, middle or bottom. They keep what they show.
export async function look({ detail = 'low', band = '' } = {}) {
  const c = newest(); if (!c) return null; const f = c.ring.at(-1); if (!f) return { at: 0 };
  const jpeg = await small(f.file, band ? { band } : { short: detail === 'high' ? DETAIL : SHORT }); await keep(c, f); return { jpeg, at: f.at, seen: f.seen, note: f.note?.text ?? '', source: sourceOf(f.source) };
}
// watch: what changed over the last `seconds`, as the timeline's notes in that time and `count` (3 by default) small frames.
export async function watch(seconds = 10, count = 3) {
  const c = newest(); if (!c) return null; const s = Math.min(600, Math.max(1, +seconds || 10)), n = Math.min(8, Math.max(1, Math.round(+count) || 3)), out = [], from = Date.now() - s * 1000;
  for (const f of sample(c.ring, from, n)) { const jpeg = await small(f.file, { short: THUMB }); await keep(c, f); out.push({ t: Math.max(0, Math.round((f.at - c.start) / 1000)), at: f.at, jpeg, note: f.note?.text ?? '', source: sourceOf(f.source) }); }
  out.notes = (c.notes ?? []).filter((x) => x.at >= from).map(({ t, text }) => ({ t, text }));
  return out;
}
// recall: what was said and seen in this call that matches `query` (recallIn), oldest first, with the picture of the best
// matching screen when it's still in the last 10 minutes. null: no call.
export async function recall(query) {
  const c = newest(); if (!c) return null;
  const items = [...c.lines.map((l) => ({ at: l.at, kind: l.who, text: l.text })), ...(c.notes ?? []).map((n) => ({ at: n.at, kind: 'seen', text: n.text, frame: n.frame }))].sort((a, b) => a.at - b.at);
  const found = recallIn(items, query), best = found.find((i) => i.kind === 'seen' && i.text !== REDACTED), f = best && c.ring.find((x) => x.at === best.frame);
  const jpeg = f ? await small(f.file) : null; if (f) await keep(c, f);
  return { items: found.sort((a, b) => a.at - b.at).map((i) => ({ t: Math.max(0, Math.round((i.at - c.start) / 1000)), kind: i.kind, text: i.text })), ...(jpeg && { jpeg, at: f.at }) };
}
export const listen = () => { const c = newest(); return c ? c.lines : null; };
// Finished calls with this agent, for /talk?calls=1.
export const finished = (terminal) => record.calls.filter((c) => c.terminal === terminal);
export const kept = () => record.frames;
