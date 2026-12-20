#!/usr/bin/env node
// Sends your words to an agent in a Herdr terminal, then streams what it does.
//
//   node bridge.mjs <terminal> <words> [--speak]
//
// Prints one JSON object per line on stdout:
//   sent | queued | thinking | tool {text} | text {text} | done | error {text}
//
// --speak asks for an answer that sounds good read aloud.
// If the agent is mid-task, the words wait in its queue and are answered after the current turn. Claude Code's chat is
// followed here; everyone else's through chats.mjs.
//
// Shape: small pure functions (message building, matching, transcript line -> events) and a thin effectful shell
// (hc calls, file tailing, stdout).
import { spawn, execFileSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ALOUD, appOf, appName, statusOf, chatsOf, readChat, getTerminal } from './chats.mjs';

const HC = 'hc';
const CLAUDE = path.join(os.homedir(), '.claude');
const MAX_MS = 15 * 60 * 1000;          // give up following a turn after this long
const START_FALLBACK_MS = 20 * 1000;    // if our message is never seen in the transcript, follow anyway

// ---- pure ------------------------------------------------------------------------------------------------------

// With our skill installed (helpers/skill): "/lasso-converse <words>". Without it the request goes along with the words.
export const buildMessage = ({ words, speak, skill }) => (!speak ? words : skill ? `/lasso-converse ${words}` : `${words}\n\n${ALOUD}`);

// Letters and digits only, lower case: survives JSON escaping, XML wrapping (<command-args>) and smart quotes.
export const normalize = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
export const needleFor = (words) => normalize(words).slice(0, 32);

// Is this transcript entry the user's message we sent?
export const isOurMessage = (entry, needle) =>
  !!needle &&
  (entry.type === 'user' || entry.type === 'attachment') &&
  !entry.toolUseResult &&
  normalize(JSON.stringify(entry.message ?? entry.attachment ?? '')).includes(needle);

export const isUnknown = (e) => e.type === 'system' && /Unknown (command|skill): \/?lasso-converse\b/.test(typeof e.content === 'string' ? e.content : JSON.stringify(e.content ?? ''));

// What Herdr says when it can't deliver -> words for a person.
export const whyNot = (err, code) => {
  let e = {}; try { e = JSON.parse(err).error ?? {}; } catch {}
  return e.kind === 'blocked' ? 'This agent is waiting for your answer. Look at its terminal first, then try again.' : `Couldn't send that: ${e.message ?? (err.trim() || `exit ${code}`)}`;
};

const toolLabel = (name, input = {}) => {
  const detail = input.description || input.query || input.file_path || input.skill || input.pattern || '';
  return detail ? `${name}: ${detail}` : name;
};

// One transcript entry -> zero or more UI events. `seen` holds tool-use ids already reported.
export function eventsFor(entry, seen) {
  if (entry.isSidechain) return [];
  if (entry.type === 'assistant') {
    return (entry.message?.content || []).flatMap((b) => {
      if (b.type === 'thinking') return [{ ev: 'thinking' }];
      if (b.type === 'text' && b.text?.trim()) return [{ ev: 'text', text: b.text }];
      if (b.type === 'tool_use' && !seen.has(b.id)) { seen.add(b.id); return [{ ev: 'tool', text: toolLabel(b.name, b.input) }]; }
      return [];
    });
  }
  if (entry.type === 'call-started' && !seen.has(entry.toolUseId)) {
    seen.add(entry.toolUseId);
    return [{ ev: 'tool', text: toolLabel(entry.name, entry.input) }];
  }
  if (entry.type === 'system' && entry.subtype === 'turn_duration') return [{ ev: 'done' }];
  return [];
}

// ---- effects ---------------------------------------------------------------------------------------------------

const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const fail = (msg) => { emit({ ev: 'error', text: msg }); process.exit(1); };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const sessionOf = (pid) => readJson(path.join(CLAUDE, 'sessions', `${pid}.json`));
const isBusy = (pid) => sessionOf(pid)?.status === 'busy';

// Terminal -> Claude Code pid -> session -> transcript file.
function locate(terminal) {
  let info;
  try { info = JSON.parse(execFileSync(HC, ['get', terminal, '--json'], { encoding: 'utf8' })); }
  catch { return { err: `hc get ${terminal} failed` }; }
  const pid = info?.foreground?.pid;
  if (!pid) return { err: 'no program running in that terminal' };
  const sess = sessionOf(pid);
  if (!sess) return { err: 'not a Claude Code session' };
  const file = fs.readdirSync(path.join(CLAUDE, 'projects'))
    .map((d) => path.join(CLAUDE, 'projects', d, `${sess.sessionId}.jsonl`))
    .find((f) => fs.existsSync(f));
  return file ? { pid, file } : { err: 'transcript not found' };
}

// Only our own skill counts, not someone's command with the same name.
const hasSkill = () => { try { return /herd-lasso/.test(fs.readFileSync(path.join(CLAUDE, 'skills', 'lasso-converse', 'SKILL.md'), 'utf8')); } catch { return false; } };

function send(terminal, text) {
  return new Promise((resolve) => {
    const p = spawn(HC, ['send', terminal, text], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('exit', (code) => resolve(code === 0 ? null : whyNot(err, code)));
  });
}

// Follow the transcript from `offset`; call onEntry for each complete JSON line. Returns a stop function.
function tail(file, offset, onEntry) {
  const decoder = new StringDecoder('utf8');
  let pos = offset, buf = '';
  const timer = setInterval(() => {
    let size;
    try { size = fs.statSync(file).size; } catch { return; }
    if (size <= pos) return;
    const chunk = Buffer.alloc(size - pos);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, chunk, 0, chunk.length, pos); } finally { fs.closeSync(fd); }
    pos = size;
    const lines = (buf + decoder.write(chunk)).split('\n');
    buf = lines.pop();
    for (const l of lines) {
      if (!l.trim()) continue;
      try { onEntry(JSON.parse(l)); } catch {}
    }
  }, 150);
  return () => clearInterval(timer);
}

// Any agent but Claude Code. We don't know which chat is this terminal's until our words show up in one, so look in all that
// could be; then pass on what comes after, until it says it's done or Herdr says it stopped working.
async function followOther(t, words) {
  const t0 = Date.now(), name = appName(appOf(t)), needle = needleFor(words), busy = statusOf(t) === 'working';
  const from = new Map(await Promise.all((await chatsOf(t)).map(async (c) => [c.id, c.file ? fs.statSync(c.file).size : c.touched])));
  const err = await send(t.address, buildMessage({ words, speak: process.argv.includes('--speak') }));
  if (err) fail(err);
  emit({ ev: 'sent' }); if (busy) emit({ ev: 'queued' });
  const seen = new Set(), done = () => { emit({ ev: 'done' }); process.exit(0); };
  let chat = null, at = 0, worked = false, said = false, asked = false, quiet = 0, found = 0;
  for (; Date.now() - t0 < MAX_MS; await sleep(300)) {
    const now = await getTerminal(t.address).catch(() => null); if (!now || now.state !== 'live') fail('that agent is gone');
    const state = statusOf(now); worked ||= state === 'working'; let items = [];
    if (chat) ({ at, items } = await readChat(chat, at));
    else for (const c of await chatsOf(now)) {
      const r = await readChat(c, from.get(c.id) ?? 0), i = r.items.findIndex((x) => x.kind === 'you' && normalize(x.text).includes(needle));
      if (i >= 0) { chat = c; at = r.at; items = r.items.slice(i + 1); found = Date.now(); emit({ ev: 'thinking' }); break; }
    }
    for (const x of items) {
      if (x.kind === 'end') done();
      if (!['say', 'do'].includes(x.kind) || seen.has(x.id)) continue;
      seen.add(x.id); said ||= x.kind === 'say'; emit(x.kind === 'say' ? { ev: 'text', text: x.text } : { ev: 'tool', text: x.text.split('\n').slice(0, x.text.split('\n')[0].includes(': ') ? 1 : 2).join(': ') });
    }
    if (state === 'blocked' && !asked) { asked = true; emit({ ev: 'text', text: `${name} needs your OK. Look at its terminal.` }); }
    if (state === 'working') asked = false;
    if (state === 'error') fail(`${name} stopped with an error. Look at its terminal.`);
    // No longer working, and nothing more being written: that was it. (A status can be a moment behind the chat.)
    const over = (chat || (!busy && Date.now() - t0 > 4000)) && state !== 'working' && state !== 'blocked' && !items.length && (worked || said || Date.now() - (found || t0) > 10000);
    quiet = over ? quiet || Date.now() : 0;
    // Without a status: OpenCode writes down when it's done, so wait for that; Gemini doesn't, so a long silence has to do.
    if (quiet && Date.now() - quiet > (state ? 1200 : appOf(t) === 'opencode' ? MAX_MS : 20000)) {
      if (!said) emit({ ev: 'text', text: `${name} is done. Its answer is in its terminal.` });
      done();
    }
  }
  done();
}

async function main() {
  const args = process.argv.slice(2);
  const speak = args.includes('--speak');
  const [terminal, words] = args.filter((a) => a !== '--speak');
  if (!terminal || !words) fail('usage: bridge.mjs <terminal> <words> [--speak]');

  const t = await getTerminal(terminal).catch(() => null);
  if (t && appOf(t) && appOf(t) !== 'claude-code') return followOther(t, words);
  let loc = locate(terminal);
  const busy = !loc.err && isBusy(loc.pid);
  let offset = 0;
  if (!loc.err) { try { offset = fs.statSync(loc.file).size; } catch {} }

  const skill = speak && hasSkill();
  const err = await send(terminal, buildMessage({ words, speak, skill }));
  if (err) fail(err);
  emit({ ev: 'sent' });
  // A new agent has no transcript until its first message: look again for a few seconds, reading it from the start.
  for (const until = Date.now() + 6000; loc.err && Date.now() < until;) { await sleep(250); loc = locate(terminal); }
  if (loc.err) { emit({ ev: 'error', text: `sent, but can't show the reply: ${loc.err}` }); process.exit(0); }
  if (busy) emit({ ev: 'queued' });

  // Show only what comes after our message reaches the agent.
  const needle = needleFor(words);
  const seen = new Set();
  const t0 = Date.now();
  let started = false, again = false;
  const stop = tail(loc.file, offset, (entry) => {
    // An agent that was running before the skill was added may not know it yet, and drops the message: send it the plain way.
    if (skill && !again && isUnknown(entry)) { again = true; send(terminal, buildMessage({ words, speak, skill: false })).then((e) => { if (e) fail(e); }); return; }
    if (!started) {
      // A queued message can wait a long time behind the current turn: no fallback then, wait for our words.
      if (!isOurMessage(entry, needle) && (busy || Date.now() - t0 < START_FALLBACK_MS)) return;
      started = true;
      if (isOurMessage(entry, needle)) return;
    }
    for (const e of eventsFor(entry, seen)) {
      emit(e);
      if (e.ev === 'done') { stop(); process.exit(0); }
    }
  });
  setTimeout(() => { stop(); emit({ ev: 'done' }); process.exit(0); }, MAX_MS);
}

if (import.meta.main) main();
