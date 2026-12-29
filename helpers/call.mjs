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
import { execFile } from 'node:child_process';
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
export const SIDE = 1024;      // what an agent gets: the long side at most this many pixels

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
  call: { id: c.id, seconds: c.seconds, frames: c.frames.flatMap((f) => { const m = fileOf(f.id); return m ? [{ ...m, t: f.t }] : []; }), lines: c.lines.map(({ who, text }) => ({ who, text })) },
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
const summaryOf = (c) => ({ id: c.id, terminal: c.terminal, name: c.name, start: c.start, end: c.end, seconds: Math.round((c.end - c.start) / 1000), endedWhy: c.endedWhy, frames: c.kept.map(({ id, t }) => ({ id, t })), lines: c.lines });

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
export function frame(buf) {
  const c = newest(); if (!c) return { code: 409, ok: false, why: 'no-call' };
  if (lowDisk()) return { code: 507, ok: false, why: 'low-disk' };
  const now = Date.now(), hash = crypto.createHash('sha1').update(buf).digest('hex'), last = c.ring.at(-1); alive(c); c.lastFrameAt = now;
  if (last && last.hash === hash) { last.seen = now; return { code: 200, ok: true, saved: false }; }
  const at = Math.max(now, (last?.at ?? 0) + 1), file = path.join(c.dir, `${at}.jpg`);
  try { fs.writeFileSync(file, buf, { mode: 0o600 }); } catch { return { code: 507, ok: false, why: 'low-disk' }; }
  c.ring.push({ at, seen: now, size: buf.length, hash, file });
  const { keep, drop } = trimRing(c.ring, now, L); c.ring = keep;
  for (const f of drop) fs.rmSync(f.file, { force: true });
  return { code: 200, ok: true, saved: true };
}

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
async function keep(c, f) {
  if (f.kept) return f.kept;
  const m = await files.add(f.file, liveName(f.at)); f.kept = m.id;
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
export async function attachFor(id) {
  const c = calls.get(id), f = c?.active && c.ring.at(-1);
  if (!f || f.at <= c.attached || Date.now() - f.seen > L.attachMs) return null;
  c.attached = f.at; return keep(c, f);
}

// A picture for an agent: the long side at most SIDE pixels (sips on a Mac; ImageMagick or ffmpeg elsewhere; else as it is).
const has = (cmd) => run('/bin/sh', ['-c', 'command -v "$1"', 'sh', cmd]).then(() => true, () => false);
export async function small(file) {
  const b = fs.readFileSync(file), size = jpegSize(b); if (size && Math.max(size.w, size.h) <= SIDE) return b;
  const dir = fs.mkdtempSync(path.join(base, 'yolasso-call-small-')), out = path.join(dir, 'small.jpg');
  try {
    if (process.platform === 'darwin') await run('/usr/bin/sips', ['-Z', String(SIDE), file, '--out', out], { timeout: 15000 });
    else if (await has('magick')) await run('magick', [file, '-resize', `${SIDE}x${SIDE}>`, out], { timeout: 15000 });
    else if (await has('convert')) await run('convert', [file, '-resize', `${SIDE}x${SIDE}>`, out], { timeout: 15000 });
    else if (await has('ffmpeg')) await run('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale='if(gt(iw,ih),min(${SIDE},iw),-2)':'if(gt(iw,ih),-2,min(${SIDE},ih))'`, '-q:v', '3', '-y', out], { timeout: 15000 });
    return fs.existsSync(out) ? fs.readFileSync(out) : b;
  } catch { return b; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// For the MCP tools. null: no live call. look -> {jpeg, at, seen} (no jpeg yet: nothing shared so far). Both keep what they show.
export async function look() {
  const c = newest(); if (!c) return null; const f = c.ring.at(-1); if (!f) return { at: 0 };
  const jpeg = await small(f.file); await keep(c, f); return { jpeg, at: f.at, seen: f.seen };
}
export async function watch(seconds = 10, count = 4) {
  const c = newest(); if (!c) return null; const s = Math.min(600, Math.max(1, +seconds || 10)), n = Math.min(8, Math.max(1, Math.round(+count) || 4)), out = [];
  for (const f of sample(c.ring, Date.now() - s * 1000, n)) { const jpeg = await small(f.file); await keep(c, f); out.push({ t: Math.max(0, Math.round((f.at - c.start) / 1000)), at: f.at, jpeg }); }
  return out;
}
export const listen = () => { const c = newest(); return c ? c.lines : null; };
// Finished calls with this agent, for /talk?calls=1.
export const finished = (terminal) => record.calls.filter((c) => c.terminal === terminal);
export const kept = () => record.frames;
