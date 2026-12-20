// Every kind of agent Herdr can run, and where each one keeps its chat, so you can hear and watch its replies. Claude Code
// has more to show (its own agents and scripts) and is read in agents.mjs and bridge.mjs. An agent that isn't listed here
// still works: it gets your words, and you read its answer on its screen.
//
// A reader turns one line of an agent's file into items: {kind: you | say | do | out | end, text, id}.
// A chat is {app, id, file} and is read from a place (`at`) on: bytes in a file, or a time in OpenCode's database.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const run = promisify(execFile), HOME = os.homedir(), TAIL = 512 * 1024;
export const NAMES = { 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini', pi: 'Pi', 'qwen-code': 'Qwen Code' };
const PROGRAMS = { claude: 'claude-code', codex: 'codex', opencode: 'opencode', gemini: 'gemini', pi: 'pi', qwen: 'qwen-code' };

// ---- pure ------------------------------------------------------------------------------------------------------

// What runs in a terminal (one `hc get`): the name it tells Herdr, else the program. '' for something that isn't an agent.
export const appOf = (t) => t.status?.app || (t.foreground?.argv ?? []).slice(0, 2).map((a) => PROGRAMS[path.basename(a).replace(/\.[cm]?js$/, '')]).find(Boolean) || '';
export const appName = (app) => NAMES[app] ?? app;
// Gemini says how it's doing only in its window title.
export const statusOf = (t) => t.status?.state ?? (appOf(t) !== 'gemini' ? undefined : { '◇': 'idle', '✋': 'blocked', '✦': 'working', '⏲': 'working' }[(t.title ?? '').trim()[0]]);
// Titles that say what the chat is about; the others only repeat the program or the folder.
export const titleOf = (t) => {
  const s = (t.title ?? '').trim(), app = appOf(t);
  return app === 'claude-code' ? s : app === 'opencode' ? s.match(/^OC \| (.+)/)?.[1] ?? '' : app === 'codex' ? s.match(/^(.+) \| [^|]+$/)?.[1] ?? '' : '';
};

// The request that goes along with spoken words, for agents without our skill. Not something you said, so it isn't shown.
export const ALOUD = '(Your reply will be read aloud: answer first, plain spoken words, 40 words at most, no markdown, code, paths or links.)';
const item = (kind, text, id) => (text?.trim() || kind === 'end' ? [{ kind, text: text?.trim() ?? '', id }] : []);
const texts = (c) => (typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join('\n')).replace(ALOUD, '');
const SKILL = /^\s*(<command-message>[\s\S]*)?(<command-name>)?\/?lasso-converse\b/;
export const isAloud = (s) => s.includes(ALOUD) || SKILL.test(s);
// Something you said. `aloud`: in conversation mode.
const raw = (c) => (typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join('\n'));
const you = (c) => item('you', texts(c)).map((i) => (isAloud(raw(c)) ? { ...i, aloud: true } : i));
const parse = (s) => { try { return JSON.parse(s); } catch { return {}; } };
// A tool and what it was asked: "shell: List the files", then the command.
const tool = (name, i = {}, id) => item('do', [name + (i.description ? ': ' + i.description : ''), i.command ?? i.cmd ?? i.file_path ?? i.filePath ?? i.path ?? i.pattern ?? i.query ?? i.url ?? i.prompt ?? ''].map((x) => (Array.isArray(x) ? x.join(' ') : String(x))).filter(Boolean).join('\n'), id);

export const READ = {
  codex({ type, payload: p }) {
    if (type === 'event_msg') return ['task_complete', 'turn_aborted'].includes(p?.type) ? item('end', '', p.turn_id) : [];
    if (type !== 'response_item') return [];
    if (p.type === 'message' && p.role === 'user') return /^\s*(<|# AGENTS\.md)/.test(texts(p.content)) ? [] : you(p.content);      // the rest is context it adds itself
    if (p.type === 'message' && p.role === 'assistant') return item('say', texts(p.content), p.id);
    if (p.type === 'function_call') return tool(p.name, parse(p.arguments), p.call_id);
    if (p.type === 'custom_tool_call') return tool(p.name, { command: p.input }, p.call_id);
    if (/_call_output$/.test(p.type)) return item('out', texts(p.output).replace(/^Chunk ID:[\s\S]*?\nOutput:\n/, ''));
    return [];
  },
  pi({ type, id, message: m }) {
    if (type !== 'message') return [];
    if (m.role === 'user') return you(m.content);
    if (m.role === 'toolResult') return item('out', texts(m.content));
    if (m.role !== 'assistant') return [];
    const all = (m.content ?? []).flatMap((b, i) => (b.type === 'text' ? item('say', b.text, id + i) : b.type === 'toolCall' ? tool(b.name, b.arguments, b.id) : []));
    return ['stop', 'length', 'aborted'].includes(m.stopReason) ? [...all, ...item('end', '', id)] : all;         // after an error it tries again
  },
  // Gemini writes a record again each time it changes: first its words, then its tools as they go.
  gemini({ type, id, content, toolCalls }) {
    if (type === 'user') return you(content);
    if (type !== 'gemini') return [];
    return toolCalls?.length ? toolCalls.flatMap((c) => (['success', 'error', 'cancelled'].includes(c.status) ? tool(c.name, c.args, c.id) : [])) : item('say', texts(content), id);
  },
  'qwen-code'({ type, uuid, message: m }) {
    const parts = m?.parts ?? [];
    if (type === 'user') return you(parts);
    if (type === 'tool_result') return parts.flatMap((p) => item('out', String(p.functionResponse?.response?.output ?? '')));
    if (type !== 'assistant') return [];
    return parts.flatMap((p, i) => (p.functionCall ? tool(p.functionCall.name, p.functionCall.args, p.functionCall.id) : p.thought ? [] : item('say', p.text, uuid + i)));
  },
  // One message from the database with its parts, version 1 or 2.
  opencode({ id, type, data, parts }) {
    if (type === 'idle') return item('end', '', id);
    if (type === 'user') return you(data.text ?? parts.filter((p) => p.type === 'text' && !p.synthetic));
    if (type !== 'assistant') return [];
    const all = parts.flatMap((p, i) => (p.type === 'text' ? item('say', p.text, id + i) : p.type === 'tool' ? tool(p.name ?? p.tool, p.state?.input, p.callID ?? p.id) : []));
    return data.error || (data.finish && data.finish !== 'tool-calls') ? [...all, ...item('end', '', id)] : all;
  },
};

// Of the chats that could be this terminal's, the likeliest. `alone`: no other agent of this kind works in that folder, so
// the newest is it. Otherwise the one that began when the program did.
export const likeliest = (chats, start, alone) => [...chats].sort((a, b) => (alone ? b.touched - a.touched : Math.abs(a.began - start) - Math.abs(b.began - start)))[0] ?? null;

// A chat's items -> the conversation you had with it: what you said in conversation mode, each with its final answer.
export const conversation = (items) => {
  const out = []; let open = false, said = false;
  for (const i of items) {
    if (i.kind === 'you') { open = !!i.aloud; said = false; if (open) out.push({ kind: 'you', text: i.text }); }
    else if (i.kind === 'end' && said) open = false;
    else if (i.kind === 'say' && open) { if (said) out.pop(); out.push({ kind: 'say', text: i.text }); said = true; }
  }
  return out;
};

// ---- effects ---------------------------------------------------------------------------------------------------

export const getTerminal = async (t) => JSON.parse((await run('hc', ['get', t, '--json'])).stdout);
const ls = (d, o) => fs.promises.readdir(d, o).catch(() => []);
const json = async (f) => { try { return JSON.parse(await fs.promises.readFile(f, 'utf8')); } catch { return null; } };
const placeOf = (t) => ({ pid: t.foreground?.pid ?? t.pid, cwd: t.foreground?.cwd ?? t.cwd });
async function startOf(pid) {
  const m = (await run('ps', ['-o', 'etime=', '-p', String(pid)]).catch(() => ({ stdout: '' }))).stdout.trim().match(/^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/);
  return m ? Date.now() - 1000 * (+(m[1] ?? 0) * 86400 + +(m[2] ?? 0) * 3600 + +m[3] * 60 + +m[4]) : 0;
}
// The end of a file, from `from` on but never more than its last `most` bytes.
export async function readEnd(file, from = 0, most = TAIL) {
  const fh = await fs.promises.open(file);
  try {
    const { size } = await fh.stat(), start = Math.max(0, Math.min(from, size), size - most), buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    return { buf, start };
  } finally { await fh.close(); }
}
async function head(file) { const fh = await fs.promises.open(file), b = Buffer.alloc(4096); try { return b.toString('utf8', 0, (await fh.read(b, 0, 4096, 0)).bytesRead); } finally { await fh.close(); } }

const FILES = {
  async codex(cwd) {
    const dir = path.join(process.env.CODEX_HOME ?? path.join(HOME, '.codex'), 'sessions');
    return { files: (await ls(dir, { recursive: true })).map((f) => path.join(dir, f)), ours: (h) => h.includes(`"cwd":${JSON.stringify(cwd)}`) && !/"(thread_)?source":(\{"?subagent|"subagent)/.test(h) };
  },
  async gemini(cwd) {
    const dir = path.join(process.env.GEMINI_CLI_HOME ?? HOME, '.gemini'), chats = path.join(dir, 'tmp', (await json(path.join(dir, 'projects.json')))?.projects?.[cwd] ?? '-', 'chats');
    return { files: (await ls(chats)).map((f) => path.join(chats, f)) };
  },
  async pi(cwd) {
    const dir = path.join(process.env.PI_CODING_AGENT_DIR ?? path.join(HOME, '.pi/agent'), 'sessions', `--${cwd.replace(/^\//, '').replace(/[/:]/g, '-')}--`);
    return { files: (await ls(dir)).map((f) => path.join(dir, f)) };
  },
  // Qwen notes which process has which chat.
  async 'qwen-code'(cwd, pid) {
    const dir = path.join(HOME, '.qwen/projects'), notes = (await ls(dir, { recursive: true })).filter((f) => f.endsWith('.runtime.json')).map((f) => path.join(dir, f));
    const all = await Promise.all(notes.map(async (f) => ((await json(f))?.pid === pid ? f.replace(/\.runtime\.json$/, '.jsonl') : null)));
    return { files: all.filter(Boolean) };
  },
};

// OpenCode keeps everything in one database. `use` gets it and whether it's version 2's layout.
async function openCode(use) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(process.env.OPENCODE_DB ?? path.join(process.env.XDG_DATA_HOME ?? path.join(HOME, '.local/share'), 'opencode/opencode.db'), { readOnly: true, timeout: 2000 });
  try { return use(db, !!db.prepare("select 1 from sqlite_master where name = 'session_v2'").get()); } finally { db.close(); }
}
const openCodeChats = (cwd, start) => openCode((db, two) =>
  db.prepare(`select id, title, time_created began, time_updated touched from ${two ? 'session_v2' : 'session'} where directory = ? and parent_id is null and time_updated > ? order by time_updated desc limit 20`).all(cwd, start));
const openCodeRead = (id, at) => openCode((db, two) => {
  const rows = db.prepare(two ? 'select id, type, time_updated t, data from session_message where session_id = ? order by seq desc limit 80' : 'select id, time_updated t, data from message where session_id = ? order by time_created desc limit 80').all(id);
  const parts = db.prepare(two ? 'select time_updated t, data from session_part where message_id = ? order by ordinal' : 'select time_updated t, data from part where message_id = ? order by id');
  const all = rows.reverse().map((r) => { const data = JSON.parse(r.data), ps = parts.all(r.id); return { id: r.id, type: r.type ?? data.role, data, parts: ps.map((p) => JSON.parse(p.data)), t: Math.max(r.t, ...ps.map((p) => p.t)) }; })
    .filter((m) => m.t > at && (m.type === 'assistant' ? m.data.time?.completed : m.type !== 'user' || m.data.text || m.parts.length));       // only when it's whole
  return { at: Math.max(at, ...all.map((m) => m.t)), items: all.flatMap(READ.opencode) };
});

// The chats a terminal's agent may be writing to: [{app, id, file, title, began, touched}].
export async function chatsOf(t) {
  const app = appOf(t), { pid, cwd } = placeOf(t), start = (await startOf(pid)) - 5000;
  if (app === 'opencode') return (await openCodeChats(cwd, start).catch(() => [])).map((c) => ({ app, ...c }));
  if (!FILES[app]) return [];
  const { files, ours } = await FILES[app](cwd, pid);
  const all = await Promise.all(files.filter((f) => f.endsWith('.jsonl')).map(async (file) => {
    try {
      const s = await fs.promises.stat(file); if (s.mtimeMs < start) return null;
      const h = await head(file); if (ours && !ours(h)) return null;
      return { app, id: path.basename(file, '.jsonl'), file, began: Date.parse(h.match(/"(?:startTime|timestamp)":"([^"]+)"/)?.[1]) || s.birthtimeMs, touched: s.mtimeMs };
    } catch { return null; }
  }));
  return all.filter(Boolean);
}
// The one it's in now, or null before its first message. `others`: every terminal, when the caller has them already.
export async function chatOf(t, others) {
  const all = await chatsOf(t); if (all.length < 2) return all[0] ?? null;
  const named = t.status?.title && all.filter((c) => c.title === t.status.title); if (named?.length === 1) return named[0];
  const { pid, cwd } = placeOf(t), peers = (others ?? await terminals()).filter((o) => appOf(o) === appOf(t) && placeOf(o).cwd === cwd);
  return likeliest(all, await startOf(pid), peers.length < 2);
}
// What's new in a chat after `at`.
export async function readChat(chat, at = 0, most = TAIL) {
  if (chat.app === 'opencode') return openCodeRead(chat.id, at);
  const { buf, start } = await readEnd(chat.file, at, most), end = buf.lastIndexOf(10) + 1;                 // only whole lines
  return { at: start + end, items: buf.subarray(0, end).toString('utf8').split('\n').flatMap((l) => { try { return READ[chat.app](JSON.parse(l)); } catch { return []; } }) };
}
// Every terminal that's running on this computer.
export async function terminals() {
  const { terminals: all = [] } = JSON.parse((await run('hc', ['ls', '--json'], { maxBuffer: 1e7 })).stdout);
  return (await Promise.all(all.filter((t) => t.state === 'live' && !t.address.includes('/')).map((t) => getTerminal(t.address).catch(() => null)))).filter(Boolean);
}
