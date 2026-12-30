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
import { attachedIn } from './files.mjs';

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
// The short way, for an agent that doesn't have our skill as a command: the rules that matter most, and where the rest are.
export const ALOUD = "(Your reply will be read aloud: answer first in 40 words at most, plain spoken words, no markdown, code or links. Reply within seconds: start anything longer in the background and say so. To switch agents, change voices or list agents, end with a [lasso: ...] tag, as ~/.agents/skills/yolasso-converse/SKILL.md explains.)";
export const NOTE = /\(Your reply will be read aloud:[^)]*\)/g;
// The note that goes with what you say in a live call (bridge.mjs --live, call.mjs), after your words and files. Not something you
// said either, so it's never shown.
export const LIVE_NOTE = "(Live call: they're talking hands-free and may be showing their phone screen or camera; a small frame is attached when they point at something or it changed a lot, else a note says what it shows. Keep replies short, they're spoken. Use the yolasso MCP tools look / watch / listen / recall to see more.)";
// What happened in the call since its last message, from the phone (POST /send `note`): one line in the same brackets, after
// LIVE_NOTE, so it's never shown either. `cut`: what they heard of your last reply before cutting it off; `cancelled`: they
// said stop and Esc was pressed; `added`: these words came while you worked on their last message; `screen`: what their
// screen says now (call.mjs screenNow); `seeing`: it's a camera they're showing, not the screen (camera-front, camera-back),
// or nothing (voice). Pure.
export const liveNote = (n = {}) => {
  const q = (s) => String(s ?? '').replace(/[()"\n\r]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const parts = [];
  if (n.cancelled) parts.push('They said stop while you worked: Esc was pressed and that request is cancelled, unless they ask again');
  if (typeof n.cut === 'string') parts.push(q(n.cut) ? `Your last reply was cut off after: '${q(n.cut)}'. They didn't hear the rest` : "They cut your last reply off before hearing any of it");
  if (n.continues) parts.push("They weren't done: this finishes what they were saying in their last message, before you answered it");
  else if (n.added) parts.push('They added this while you were still working on their last message');
  const cam = { 'camera-front': 'front camera', 'camera-back': 'back camera' }[n.seeing];
  if (cam && !q(n.screen)) parts.push(`They're showing you their ${cam}`);
  if (q(n.screen)) parts.push(cam ? `Their ${cam} shows, read by the app: ${q(n.screen)}` : `On their screen now, read by the app: ${q(n.screen)}`);
  return parts.length ? `(Live call: ${parts.join('. ')}.)` : '';
};
export const LIVE = /\s*\(Live call: [^()]*\)/g;
// An agent changes the app for you by ending its reply with tags: [lasso: agent calendar], [lasso: voice Miles]. That works
// in any agent on any machine, since it's only words. A tag itself is never shown or read out. These are all it can ask for.
// [lasso: agents] asks for the list of agents: the app sends it as a message of its own, which isn't something you said.
export const FROM_APP = 'From the Yo Lasso app, not from the user.';
export const isFromApp = (s) => s.replace(/^\s*<pasted_content[^>]*>/, '').trimStart().startsWith(FROM_APP);      // Claude Code marks long messages like that
// The phone's answer to [lasso: location], as the app sends it (bridge.mjs locationFor): "(Location: 123 Main St, … · within 20 m
// · 1:52 PM)", or "(Location: not shared)". Pure: what the app sent -> its line for the chat, {kind: 'location', text: "Location:
// …"}, or {kind: 'app'} for anything else from the app (the list of agents), which isn't shown.
export const LOCATION = /^\(Location: ([^)\n]{1,300})\)/;
export const fromApp = (s) => {
  const said = s.replace(/^\s*<pasted_content[^>]*>/, '').trimStart().slice(FROM_APP.length).trimStart().match(LOCATION);
  return said ? { kind: 'location', text: `Location: ${said[1].trim()}` } : { kind: 'app', text: '' };
};
// Now and then an agent starts with it instead. Not when the sentence goes on ("[lasso: agents] lists them"), and one that ends
// a list is an example: both are about the tag.
const TAGS = /^(?:\s*\[[Ll]asso:[^\]\n]+\])+(?!\s*(?:[a-z,.;:)]|\[[Ll]asso:))\s*|(?<!(?:^|\n)[ \t]*(?:[-*•>]|\d+\.)[ \t]*)(?:\s*\[[Ll]asso:[^\]\n]+\])+\s*$/g;
// Talk back was called conversation until 0.6: older skills still say that, and the phone page and the Mac app get it by that name.
// [lasso: location] asks the phone where they are (bridge.mjs); [lasso: location on] / off is the phone's setting for that.
export const tagsIn = (s) => [...(s.match(TAGS) ?? []).join('').matchAll(/\[lasso:\s*(agents|agent|voice|conversation|talk[ -]?back|updates|location)\b([^\]]*)\]/gi)].map((m) => ({ what: m[1].toLowerCase().replace(/^talk.*/, 'conversation'), to: m[2].trim() })).filter((t) => t.to || t.what === 'agents' || t.what === 'location');
export const unmark = (s) => s.replace(TAGS, '');
// When a line of a chat was written: {at: ms}, or nothing when it doesn't say. Every agent here writes an ISO `timestamp`.
export const atOf = (e) => { const at = Date.parse(e?.timestamp ?? ''); return at > 0 ? { at } : {}; };
const item = (kind, text, id) => (text?.trim() || kind === 'end' ? [{ kind, text: text?.trim() ?? '', id }] : []);
const texts = (c) => (typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join('\n')).replace(NOTE, '');
// lasso-converse: its name until 2026-12-19, in older chats. start-yolasso-converse: Claude Code's whole skill, with the first thing
// you say in a chat (bridge.mjs); there yolasso-converse is a short reminder of it after that.
const SKILL = /^\s*(<command-message>[\s\S]*)?(<command-name>)?\/?(?:(start-)?(yo)?lasso-converse|yolasso-live)\b/;
// Our command as an agent writes it down -> only the words you said, or null. As typed ("$yolasso-converse Hi" in COMMANDS), or
// with the skill's text put in, which has our mark: Qwen's <skill-args>, Kimi's "ARGUMENTS:", Pi's </skill>, our command files'
// "What they said:" (server/page.mjs commands).
const TYPED = /^\s*(?:\$|\/skill:|\/)(?:(?:start-)?(?:yo)?lasso[-:]converse|yolasso-live)(?:\s+|$)/;
export const wordsOf = (s) => {
  if (TYPED.test(s)) return s.replace(TYPED, '').trim();
  if (!s.includes('-lasso; the app replaces this file')) return null;
  const m = s.match(/<skill-args>([\s\S]*?)<\/skill-args>/) ?? s.match(/\n\n(?:What they said|ARGUMENTS): ([\s\S]*)$/) ?? s.match(/<\/skill>\s*([\s\S]*)$/);
  return m ? m[1].trim() : null;
};
// A slash command you sent Claude Code (/compact, /clear, a skill like /tldr), as its chat writes it down:
// <command-name>/tldr</command-name> with <command-message> and <command-args> -> {kind: 'command', name, args, text}, or null.
// Not our own skill: what you say through it stays your words. `name` has no "/"; `text` is the line as typed, for the pages.
const OURS = /^(?:(?:start-)?(?:yo)?lasso-converse|yolasso-live)$/;
export const commandOf = (s) => {
  const name = typeof s === 'string' ? s.match(/<command-name>\s*\/?([^<\s]+)\s*<\/command-name>/)?.[1] : null;
  if (!name || OURS.test(name)) return null;
  const args = (s.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] ?? '').trim();
  return { kind: 'command', name, args, text: `/${name}${args ? ' ' + args : ''}` };
};
export const isAloud = (s) => s.search(NOTE) >= 0 || SKILL.test(s) || wordsOf(s) !== null;
// Something you said. `aloud`: through Yo Lasso. `files`: what you sent with it, from the "(Attached: …)" line, which isn't shown.
const raw = (c) => (typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? '').join('\n'));
// Said in a live call (bridge.mjs --live): its note, or the live skill's command. The phone groups those as one call.
export const isLive = (s) => s.search(LIVE) >= 0 || /^\s*(?:<command-message>[\s\S]*?)?(?:<command-name>)?\/yolasso-live\b/.test(s) || s.includes('Base directory for this skill: ') && /[\\/]yolasso-live\s*\n/.test(s);
const you = (c) => {
  const live = isLive(raw(c)) ? { live: true } : {}, r = raw(c).replace(LIVE, ''); if (isFromApp(r)) return [fromApp(r)];
  const { text: s, files } = attachedIn(r), words = wordsOf(s), sent = files.length ? { files } : {};
  if (words !== null) return [{ kind: 'you', text: words || (files.length ? '' : 'Catch me up'), aloud: true, ...sent, ...live }];
  const text = s.replace(NOTE, '').trim(); return text || files.length ? [{ kind: 'you', text, ...(isAloud(r) && { aloud: true }), ...sent, ...live }] : [];
};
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
// an answer that may still change, as its turn isn't over. `at`: when it was said (ms), when the chat says; an answer's is
// when its last words came.
// `lines` (the phone asks for them): two more kinds of line, where they happened. {kind: 'answer', text, question}: a
// question it asked (AskUserQuestion) and what you picked, wherever you answered it. {kind: 'outside', text, more, from, to,
// turns, messages: yours and its answers there, summary?}: one line for each stretch of turns typed straight into its terminal, not through Yo Lasso, with what you
// asked there and what it last said (`outsideOf`). `summary`: Claude Code's own recap ({kind: 'recap'}, agents.mjs linesOf)
// written in that stretch, or after it and before your next words through Yo Lasso; the latest one.
export const conversation = (items, whole, lines = false) => {
  const out = []; let open = false, last = null, answered = false, aside = null, recapped = null, live = false;
  for (const i of items) {
    const at = i.at > 0 ? { at: i.at } : {};
    if (i.kind === 'command') { open = false; last = null; answered = false; aside = null; out.push({ kind: 'command', name: i.name, args: i.args, text: i.text, ...at }); }      // a line of its own, not something said
    else if (i.kind === 'answer') { if (lines) { out.push({ kind: 'answer', text: i.text, question: i.question ?? '', ...at }); if (open && !answered) last = null; } }      // its words after the question come after the line
    else if (i.kind === 'you') {
      open = !!i.aloud; last = null; answered = false;
      if (open) { aside = recapped = null; live = !!i.live; out.push({ kind: 'you', text: i.text, ...(i.files && { files: i.files }), ...(live && { live }), ...at }); }
      else if (lines && !/^\s*(\[Request interrupted|This session is being continued)/.test(i.text)) {
        if (!aside) out.push(recapped = aside = { kind: 'outside', turns: [], ...(i.at > 0 && { from: i.at }) });
        aside.turns.push({ you: i.text || (i.files?.length ? 'Sent files' : ''), say: '' }); if (i.at > 0) aside.to = i.at;
      }
    }
    else if (i.kind === 'recap') { if (lines && recapped && i.text) recapped.summary = i.text; }
    else if (i.kind === 'app') { answered = false; last = out.at(-1)?.kind === 'say' ? out.at(-1) : null; }      // it looked something up: the answer is still to come
    else if (i.kind === 'location') { answered = false; last = null; out.push({ kind: 'location', text: i.text, ...at }); }      // the phone said where you are: a line, then the answer
    else if (i.kind === 'end' && last) { if (answered) out.push(last); answered = true; last = null; }
    else if (i.kind === 'say' && open) {
      const text = unmark(i.text);
      if (answered) last = { kind: 'say', text, late: true, id: i.id, ...(live && { live }), ...at };
      else if (last) Object.assign(last, { text }, at);
      else out.push(last = { kind: 'say', text, ...(live && { live }), ...at });
    }
    else if (i.kind === 'say' && aside?.turns.length) { aside.turns.at(-1).say = unmark(i.text); if (i.at > 0) aside.to = i.at; }
  }
  return out.map((i) => (i.kind === 'outside' ? outsideOf(i) : i)).filter((i) => (i.text || i.files?.length) && !(whole && i === last && !answered));
};
// Pure: a stretch of turns typed in the terminal -> its line: `text`, what you asked there in a few words; `more`, each turn
// in a line or two (what you asked, then the first sentence of what it last said). Cheap: no model, only the words.
const first = (s) => (s ?? '').split('\n').map((l) => l.trim()).find(Boolean) ?? '';
const cut = (s, n) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const sentence = (s) => first(s).replace(/^[#>*\-\s]+/, '').match(/^.*?[.!?](?=\s|$)/)?.[0] ?? first(s).replace(/^[#>*\-\s]+/, '');
export const outsideOf = ({ turns, from, to, summary }) => {
  const asked = turns.map((t) => cut(first(t.you), 48)).filter(Boolean);
  const text = asked.length <= 2 ? asked.join('; ') : `${asked[0]}; ${asked[1]} and ${asked.length - 2} more`;
  const more = turns.slice(-4).flatMap((t) => [`You: ${cut(first(t.you), 90)}`, ...(t.say ? [`→ ${cut(sentence(t.say), 120)}`] : [])]);
  return { kind: 'outside', text: cut(text, 110), more: turns.length > 4 ? [`…and ${turns.length - 4} turns before`, ...more] : more, turns: turns.length, messages: turns.length + turns.filter((t) => t.say).length, ...(summary && { summary }), ...(from && { from, at: from }), ...((to ?? from) && { to: to ?? from }) };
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
  return { at: Math.max(at, ...all.map((m) => m.t)), items: all.flatMap((m) => READ.opencode(m).map((i) => ({ ...i, ...(m.data.time?.created > 0 && { at: m.data.time.created }) }))) };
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
// How each agent runs our skill as a command: what goes before your words, and the file of ours (in the home folder) it needs,
// put there by the app (Voice.swift teach) or on another computer by server/page.mjs teach. Gemini and OpenCode get a command
// file with the skill in it: Gemini asks your OK before it uses a skill, and OpenCode 2 has no command for one. Gemini's is
// yolasso:converse, since a command with the skill's own name would clash with it there. `live`: it sees new files while it runs;
// the others read them when they start. Claude Code is in bridge.mjs.
const SHARED = '.agents/skills/yolasso-converse/SKILL.md';
export const COMMANDS = {
  codex: { command: '$yolasso-converse', file: SHARED, live: true },
  'qwen-code': { command: '/yolasso-converse', file: SHARED, live: true },
  kimi: { command: '/skill:yolasso-converse', file: SHARED, live: true },
  pi: { command: '/skill:yolasso-converse', file: SHARED },
  omp: { command: '/skill:yolasso-converse', file: SHARED },
  gemini: { command: '/yolasso:converse', file: '.gemini/commands/yolasso/converse.toml' },
  opencode: { command: '/yolasso-converse', file: '.config/opencode/commands/yolasso-converse.md' },
};
COMMANDS['kimi-code'] = COMMANDS.kimi;
// Whether this agent has our command: the file is there and ours, and it was there when the agent started (or it sees new ones).
export async function knowsSkill(t) {
  const c = COMMANDS[appOf(t)]; if (!c) return false;
  const p = placeFor(t.address), file = path.join(await p.home(), c.file), f = (await p.recent(path.dirname(file), 0, path.basename(file))).find((x) => x.file === file);
  return !!f && f.head.includes('-lasso; the app replaces this file') && (c.live || f.touched < await p.began(programOf(t).pid));
}
// What's new in a chat after `from`.
export const TAIL = 512 * 1024;
// An id for an item from where it is in its chat's file: `<chat>@<byte offset of its line>:<its place in the line>`. Pure.
export const placeId = (chat, offset, k) => `${chat.id ?? ''}@${offset}:${k}`;
export async function readChat(chat, from = 0, most = TAIL) {
  if (chat.app === 'opencode') return openCodeRead(chat.id, from);
  const { buf, start } = await placeFor(chat.at).tail(chat.file, from, most), end = buf.lastIndexOf(10) + 1;                 // only whole lines
  // an item with no id of its own (a Codex message without one) gets its place in the file: the same each time it's read
  let off = start;
  return { at: start + end, items: buf.subarray(0, end).toString('utf8').split('\n').flatMap((l) => { const here = off; off += Buffer.byteLength(l) + 1; try { const e = JSON.parse(l); return READ[chat.app](e).map((i, k) => ({ ...i, ...(!i.id && (i.kind === 'say' || i.kind === 'do') && { id: placeId(chat, here, k) }), ...atOf(e) })); } catch { return []; } }) };
}
