// Every kind of agent you can run, and where each one keeps its chat, so you can hear and watch its replies. Claude Code
// has more to show (its own agents and scripts) and is read in agents.mjs and bridge.mjs. An agent that isn't listed here
// still works: it gets your words, and you read its answer on its screen.
//
// A reader turns one line of an agent's file into items: {kind: you | say | do | out | end, text, id}.
// A chat is {app, id, file} and is read from a place (`at`) on: bytes in a file, or a time in OpenCode's database.
import os from 'node:os';
import path from 'node:path';
import { placeFor } from './places.mjs';
import { machineOf, terminals } from './terminals.mjs';

const HOME = os.homedir();
export const NAMES = { 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'OpenCode', gemini: 'Gemini', pi: 'Pi', omp: 'omp', 'qwen-code': 'Qwen Code' };
const PROGRAMS = { claude: 'claude-code', codex: 'codex', opencode: 'opencode', gemini: 'gemini', pi: 'pi', omp: 'omp', qwen: 'qwen-code' };

// ---- pure ------------------------------------------------------------------------------------------------------

// What runs in a terminal (one `hc get`): the name it reports, else the program. '' for something that isn't an agent.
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
export const ALOUD = "(Your reply will be read aloud: answer first, plain spoken words, 40 words at most, no markdown, code, paths or links. Only when they want to open something, end with its full web address on a last line of its own: that's shown to tap, not read aloud, and doesn't count as words. They hear nothing until your turn ends, so end it within seconds: anything that takes longer than about five seconds, like a slow command, tests or research, never do in this turn. Start it in the background, as a background agent with all it needs to know or a background command, say what you started, and end your turn without waiting. Only if you can't run things in the background, do it yourself first. The usual rules about asking first still apply. When it finishes, tell them the result in the same short way, or reply only [lasso: nothing new] if you already did. You can also change the Yo Lasso app they're talking through, but only when they ask: say you're doing it and end your reply with a tag, which the app reads and acts on. To talk to another agent, meaning another session in that app and not one of your own: [lasso: agent the name they said], [lasso: agent previous] for the one they talked to before you, as in \"go back\" or \"the last one I was talking to\": only the app knows who, so say no name, and do it each time they ask, [lasso: agent latest] for the one that itself did something last, whoever they talked to, or [lasso: agent needs me] for one waiting on them, with a computer or workspace added if they named one. Don't look for it or doubt it, the app knows them all. If they ask which agents there are, how they're doing, who they talked to earlier, or for one by what it works on: reply with only [lasso: agents], and the app sends you the list to answer from. To change the voice: [lasso: voice Zoey here] for you alone, [lasso: voice Zoey everywhere] for all agents, [lasso: voice Zoey for calendar] for another one, with the name default to go back to the default voice. If they didn't say whose voice, don't change it yet: ask in one short question, just for me or for everyone? Voices: women Delia, Zoey, Marlowe, and Maeve who is British, men Easton and Miles, also Harper and Juniper, and any other they name. Other tags: [lasso: talk back off] to stop reading answers aloud, or on; [lasso: updates on] to hear \"still working on it\" during long waits, or off.)";
export const NOTE = /\(Your reply will be read aloud:[^)]*\)/g;
// An agent changes the app for you by ending its reply with tags: [lasso: agent calendar], [lasso: voice Miles]. That works
// in any agent on any machine, since it's only words. A tag itself is never shown or read out. These are all it can ask for.
// [lasso: agents] asks for the list of agents: the app sends it as a message of its own, which isn't something you said.
export const FROM_APP = 'From the Yo Lasso app, not from the user.';
export const isFromApp = (s) => s.replace(/^\s*<pasted_content[^>]*>/, '').trimStart().startsWith(FROM_APP);      // Claude Code marks long messages like that
// Now and then an agent starts with it instead. Not when the sentence goes on ("[lasso: agents] lists them"), and one that ends
// a list is an example: both are about the tag.
const TAGS = /^(?:\s*\[[Ll]asso:[^\]\n]+\])+(?!\s*(?:[a-z,.;:)]|\[[Ll]asso:))\s*|(?<!(?:^|\n)[ \t]*(?:[-*•>]|\d+\.)[ \t]*)(?:\s*\[[Ll]asso:[^\]\n]+\])+\s*$/g;
// Talk back was called conversation until 0.6: older skills still say that, and the phone page and the Mac app get it by that name.
export const tagsIn = (s) => [...(s.match(TAGS) ?? []).join('').matchAll(/\[lasso:\s*(agents|agent|voice|conversation|talk[ -]?back|updates)\b([^\]]*)\]/gi)].map((m) => ({ what: m[1].toLowerCase().replace(/^talk.*/, 'conversation'), to: m[2].trim() })).filter((t) => t.to || t.what === 'agents');
export const unmark = (s) => s.replace(TAGS, '');
const item = (kind, text, id) => (text?.trim() || kind === 'end' ? [{ kind, text: text?.trim() ?? '', id }] : []);
const texts = (c) => (typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join('\n')).replace(NOTE, '');
const SKILL = /^\s*(<command-message>[\s\S]*)?(<command-name>)?\/?(yo)?lasso-converse\b/;      // lasso-converse: its name until 2026-12-19, in older chats
export const isAloud = (s) => s.search(NOTE) >= 0 || SKILL.test(s);
// Something you said. `aloud`: through Yo Lasso.
const raw = (c) => (typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join('\n'));
const you = (c) => isFromApp(raw(c)) ? [{ kind: 'app', text: '' }] : item('you', texts(c)).map((i) => (isAloud(raw(c)) ? { ...i, aloud: true } : i));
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
  // Oh My Pi, which grew out of Pi. A skill you call is a line of its own, with what you said after its name.
  omp(e) {
    if (e.type !== 'custom_message' || e.customType !== 'skill-prompt') return READ.pi(e);
    const { name, args = '' } = e.details ?? {};
    return name === 'yolasso-converse' && !isFromApp(args) ? [{ kind: 'you', text: args.trim() || 'Catch me up', aloud: true }] : you(args || name);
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

// A chat's items -> the conversation you had with it: what you said through Yo Lasso, each with its final answer, and
// what it told you later in turns of its own, e.g. when a helper finished (`late`, once that turn is over). `whole`: without
// an answer that may still change, as its turn isn't over.
export const conversation = (items, whole) => {
  const out = []; let open = false, last = null, answered = false;
  for (const i of items) {
    if (i.kind === 'you') { open = !!i.aloud; last = null; answered = false; if (open) out.push({ kind: 'you', text: i.text }); }
    else if (i.kind === 'app') { answered = false; last = out.at(-1)?.kind === 'say' ? out.at(-1) : null; }      // it looked something up: the answer is still to come
    else if (i.kind === 'end' && last) { if (answered) out.push(last); answered = true; last = null; }
    else if (i.kind === 'say' && open) {
      const text = unmark(i.text);
      if (answered) last = { kind: 'say', text, late: true, id: i.id };
      else if (last) last.text = text;
      else out.push(last = { kind: 'say', text });
    }
  }
  return out.filter((i) => i.text && !(whole && i === last && !answered));
};

// ---- effects ---------------------------------------------------------------------------------------------------

const programOf = (t) => ({ pid: t.foreground?.pid ?? t.pid, cwd: t.foreground?.cwd ?? t.cwd });

// Each looks in its own folder: (place, its home folder, cwd, start, pid) -> files.
const FILES = {
  codex: async (p, home, cwd, start) => (await p.recent(path.join(p.env('CODEX_HOME') ?? path.join(home, '.codex'), 'sessions'), start, '.jsonl'))
    .filter(({ head: h }) => h.includes(`"cwd":${JSON.stringify(cwd)}`) && !/"(thread_)?source":(\{"?subagent|"subagent)/.test(h)),
  async gemini(p, home, cwd, start) {
    const dir = path.join(p.env('GEMINI_CLI_HOME') ?? home, '.gemini'), slug = parse(await p.read(path.join(dir, 'projects.json')) ?? '')?.projects?.[cwd];
    return slug ? p.recent(path.join(dir, 'tmp', slug, 'chats'), start, '.jsonl') : [];
  },
  pi: (p, home, cwd, start) => p.recent(path.join(p.env('PI_CODING_AGENT_DIR') ?? path.join(home, '.pi/agent'), 'sessions', `--${cwd.replace(/^\//, '').replace(/[/:]/g, '-')}--`), start, '.jsonl'),
  // omp has moved its folders around, so go by the folder each chat says it's in. A helper's chat is one folder deeper.
  async omp(p, home, cwd, start) {
    const dir = path.join(p.env('PI_CODING_AGENT_DIR') ?? path.join(home, '.omp/agent'), 'sessions');
    return (await p.recent(dir, start, '.jsonl')).filter((f) => path.relative(dir, f.file).split(path.sep).length === 2 && f.head.includes(`"cwd":${JSON.stringify(cwd)}`));
  },
  // Qwen notes which process has which chat.
  async 'qwen-code'(p, home, cwd, start, pid) {
    const dir = path.join(home, '.qwen/projects'), notes = (await p.recent(dir, start, '.runtime.json')).filter((n) => parse(n.head).pid === pid).map((n) => n.file.replace(/\.runtime\.json$/, '.jsonl'));
    return notes.length ? (await p.recent(dir, start, '.jsonl')).filter((f) => notes.includes(f.file)) : [];
  },
};

// OpenCode keeps everything in one database, which can only be read on this computer. `use` gets it and whether it's version 2's layout.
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

// The chats a terminal's agent may be writing to: [{app, id, file, at, title, began, touched}]. `at`: the terminal, for where it is.
export async function chatsOf(t) {
  const app = appOf(t), { pid, cwd } = programOf(t), p = placeFor(t.address), start = (await p.began(pid)) - 5000;
  if (app === 'opencode') return machineOf(t.address) ? [] : (await openCodeChats(cwd, start).catch(() => [])).map((c) => ({ app, ...c }));
  if (!FILES[app]) return [];
  return (await FILES[app](p, await p.home(), cwd, start, pid)).map((f) => (
    { app, id: path.basename(f.file, '.jsonl'), file: f.file, size: f.size, at: t.address, began: Date.parse(f.head.match(/"(?:startTime|timestamp)":"([^"]+)"/)?.[1]) || f.born, touched: f.touched }));
}
// The one it's in now, or null before its first message. `others`: every terminal, when the caller has them already.
export async function chatOf(t, others) {
  const all = await chatsOf(t); if (all.length < 2) return all[0] ?? null;
  const named = t.status?.title && all.filter((c) => c.title === t.status.title); if (named?.length === 1) return named[0];
  const { pid, cwd } = programOf(t), peers = (others ?? await terminals()).filter((o) => appOf(o) === appOf(t) && programOf(o).cwd === cwd && machineOf(o.address) === machineOf(t.address));
  return likeliest(all, await placeFor(t.address).began(pid), peers.length < 2);
}
// omp runs our skill as a command, if the skill was there when omp started. (Claude Code says so in its chat: bridge.mjs.)
export async function knowsSkill(t) {
  if (appOf(t) !== 'omp') return false;
  const p = placeFor(t.address), [f] = await p.recent(path.join(await p.home(), '.agents/skills/yolasso-converse'), 0, 'SKILL.md');
  return !!f && f.head.includes('-lasso; the app replaces this file') && f.touched < await p.began(programOf(t).pid);
}
// What's new in a chat after `from`.
export const TAIL = 512 * 1024;
export async function readChat(chat, from = 0, most = TAIL) {
  if (chat.app === 'opencode') return openCodeRead(chat.id, from);
  const { buf, start } = await placeFor(chat.at).tail(chat.file, from, most), end = buf.lastIndexOf(10) + 1;                 // only whole lines
  return { at: start + end, items: buf.subarray(0, end).toString('utf8').split('\n').flatMap((l) => { try { return READ[chat.app](JSON.parse(l)); } catch { return []; } }) };
}
