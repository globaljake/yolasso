#!/usr/bin/env node
// The agents in this computer's Herdr and Rex, their other machines included, as JSON: [{terminal, name, app, machine, space, status, since, active, last, chat, hello}] and `via` for Rex's. Claude Code's chats are read here,
// everyone else's in chats.mjs.
// One source for the bar and the phone page. In Herdr a name is a label on the terminal:
//   hc label t1p voice.name="Trading"     (voice.name= removes it)
// In Rex it's the name you gave the pane. Without one: the name it was started with, then its conversation title, then its folder.
import path from 'node:path';
import { NOTE, LIVE, isLive, FROM_APP, isFromApp, fromApp, unmark, isAloud, commandOf, conversation, appOf, appName, statusOf, titleOf, chatOf, readChat, atOf, TAIL } from './chats.mjs';
import { placeFor } from './places.mjs';
import { terminals, getTerminal, machineOf, spaces } from './terminals.mjs';
import { seen } from './voices.mjs';
import { attachedIn } from './files.mjs';
import { askingNow, answeredIn, unanswered, settled } from './prompts.mjs';
const short = (s, n = 32) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// Pure: the end of a transcript -> the last thing the agent said, or the question it's waiting on. Plain text, shortened.
export const lastSaid = (text, n = 400) => {
  for (const line of text.split('\n').reverse()) {
    let e; try { e = JSON.parse(line); } catch { continue; }          // the first line is usually cut in half
    if (e.type !== 'assistant' || e.isSidechain) continue;
    for (const b of [...(e.message?.content || [])].reverse()) {
      const said = b.type === 'text' ? b.text : b.name === 'AskUserQuestion' ? b.input?.questions?.[0]?.question : '';
      if (said?.trim()) return short(unmark(said).replace(/```[\s\S]*?(```|$)/g, ' ').replace(/[*`#|]/g, '').replace(/\s+/g, ' ').trim(), n);
    }
  }
  return '';
};
// Pure: the end of a transcript -> when the agent last did or said something (ms), 0 if it isn't there.
export const lastAt = (text) => { const l = text.split('\n').findLast((l) => l.includes('"type":"assistant"') && !l.includes('"isSidechain":true') && /^\{.*\}$/.test(l)); return l ? Date.parse(JSON.parse(l).timestamp) || 0 : 0; };
// A terminal's Claude Code: its chat's file and when it started.
const found = new Map(), later = new Map();      // session -> its file; session -> {at, to: the chats it went on in}
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
// Pure: a folder -> the name Claude Code gives its chats' folder: every character but letters and digits becomes "-".
export const folderName = (cwd) => cwd.replace(/[^A-Za-z0-9]/g, '-');
// The newest chat right in `folder` (not its subagents' folders), or null.
const newestChat = async (p, folder) => (await p.recent(folder, 0, '.jsonl')).filter((f) => path.dirname(f.file) === folder).sort((a, b) => b.touched - a.touched)[0]?.file ?? null;
// Pure: the start of a chat's file -> the chats it carries on from. Claude Code goes on in a new file after a compaction, a fork or
// --resume, and its first lines say which: {"type":"derived-from","sessions":[{"id":<the old one>,"via":"compact"|"fork"|"resume"}]}.
// A compaction within the same file names the file itself, which doesn't count.
export const derivedFrom = (head, self = '') => {
  const ids = new Set();
  for (const l of String(head).split('\n')) {
    if (!l.includes('"derived-from"')) continue;
    let e; try { e = JSON.parse(l); } catch { continue; }
    if (e.type === 'derived-from') for (const s of e.sessions ?? []) if (s?.id && s.id !== self && s.id !== e.sessionId) ids.add(s.id);
  }
  return [...ids];
};
// Pure: a chat ({id, touched}), the chat files in its folder ([{file, touched, born, head}]) and the ids other Claude Codes are in
// now -> the newest chat it carries on in, following each step ([{id, file}], the last is where it is now; [] if it hasn't moved).
// One another Claude is in is theirs (a fork opened elsewhere), and so is one begun while this one was still being written to.
export const carriedOn = (from, files, others = new Set()) => {
  const out = [], id = (f) => f.file.split(/[\\/]/).pop().replace(/\.jsonl$/, '');
  for (let at = from, i = 0; i < 8; i++) {
    const next = files.filter((f) => id(f) !== at.id && !others.has(id(f)) && derivedFrom(f.head, id(f)).includes(at.id) && !(at.touched > (f.born || f.touched) + 60e3))
      .sort((a, b) => b.touched - a.touched)[0];
    if (!next || out.some((o) => o.id === id(next))) break;
    out.push({ id: id(next), file: next.file }); at = { id: id(next), touched: next.touched };
  }
  return out;
};
export async function claudeIn(t) {
  const p = placeFor(t.address), dir = p.env('CLAUDE_CONFIG_DIR') ?? path.join(await p.home(), '.claude'), cwd = t.foreground?.cwd ?? t.cwd;
  let note = parse(await p.read(path.join(dir, 'sessions', `${t.foreground?.pid}.json`))), all;
  const notes = async () => (all ??= (await p.recent(path.join(dir, 'sessions'), 0, '.json')).map((f) => parse(f.head)).filter((s) => s?.sessionId));
  if (!note && appOf(t) === 'claude-code') {
    // Started through a wrapper (a script, an alias, caffeinate…), the terminal's program isn't Claude itself, so no note has its
    // pid: take the note of a program it started. Failing that, the one Claude session in this folder; with two we can't tell.
    const list = await notes(), mine = list.length && t.foreground?.pid ? new Set(await p.under(t.foreground.pid)) : new Set(), here = list.filter((s) => s.cwd === cwd);
    note = list.find((s) => mine.has(s.pid)) ?? (here.length === 1 ? here[0] : null);
    // An older Claude Code writes no notes at all: its newest chat in this folder.
    if (!note && cwd && !here.length) { const f = await newestChat(p, path.join(dir, 'projects', folderName(cwd))); if (f) return { id: path.basename(f, '.jsonl'), file: f, startedAt: 0 }; }
  }
  if (!note) return null;
  // Parked: the terminal's Claude handed its conversation to one of Claude Code's background jobs, which goes on in a chat of its
  // own while its note still names the old one. The job's note says which.
  // Its status is the job's too: the terminal's own Claude only shows the job, and says it's idle.
  const was = []; let parked = false;
  if (note.parkedJobId) {
    const job = (await notes()).find((s) => s.pid !== note.pid && (s.jobId === note.parkedJobId || s.sessionId.startsWith(note.parkedJobId)));
    if (job) { parked = true; if (job.sessionId !== note.sessionId) was.push(note.sessionId); note = { ...job, startedAt: job.startedAt ?? note.startedAt }; }
  }
  let { sessionId, startedAt = 0, status, statusUpdatedAt, promptedAt } = note, key = machineOf(t.address) + '/' + sessionId;
  if (!found.has(key)) { const f = (await p.recent(path.join(dir, 'projects'), 0, `${sessionId}.jsonl`))[0]?.file; if (f) found.set(key, f); }
  let file = found.get(key);
  // It may have gone on in a new file (a compaction, a fork, --resume) that its note doesn't name yet: follow it there. Looked up
  // now and then, as that reads the start of each chat in the folder written since it started.
  if (file) {
    const look = later.get(key);
    if (!look || Date.now() - look.at > (machineOf(t.address) ? 10000 : 4000)) {
      const folder = path.dirname(file), chats = (await p.recent(folder, Math.max(0, startedAt - 60e3), '.jsonl')).filter((f) => path.dirname(f.file) === folder);
      const others = new Set((await notes()).filter((s) => s.pid !== note.pid && s.sessionId !== sessionId).map((s) => s.sessionId));
      const me = chats.find((f) => f.file === file);
      later.set(key, { at: Date.now(), to: carriedOn({ id: sessionId, touched: me?.touched ?? 0 }, chats, others) });
      if (later.size > 64) later.delete(later.keys().next().value);
    }
    const to = later.get(key).to;
    if (to.length) { was.push(sessionId, ...to.slice(0, -1).map((c) => c.id)); ({ id: sessionId, file } = to.at(-1)); }
  }
  return { id: sessionId, file, startedAt, status, statusAt: statusUpdatedAt || 0, ...(promptedAt && { promptedAt }), ...(parked && { parked }), ...(was.length && { was }) };
}
// Pure: a Claude Code's status, from what Rex or Herdr says (`shown`), its note (claudeIn) and whether its chat says it's stopped on
// a question (askingNow). A question it hasn't had an answer to means it needs you, whatever the terminal says. Parked, the
// terminal's status is about the Claude that only shows the job: the job's own note says busy or idle. Another word there
// (waiting on you) is taken as needing you, and without a word the terminal's status stands.
// Not parked, its note saying it waits (2.1: status "waiting", waitingFor "permission prompt") needs you too, whatever the terminal
// says: a permission prompt from one of its background agents leaves Rex saying it's working (2026-12-26).
// Its note saying busy is working, though the terminal hasn't said so yet: Rex's list comes every 15 s, so a turn of 10 s went
// by unseen (2026-12-26). A terminal that says it needs you still does.
const waits = (status) => /wait|block|input|permission|approv/i.test(status ?? '');
export const claudeStatus = (shown, note, asking = false) => {
  const { parked, status } = note ?? {};
  if (asking) return 'blocked';
  if (!parked) return waits(status) ? 'blocked' : status === 'busy' && shown !== 'blocked' ? 'working' : shown;
  if (status === 'busy') return 'working';
  if (status === 'idle') return shown === 'idle' || shown === 'done' ? shown : 'done';
  if (waits(status)) return 'blocked';
  return shown;
};
// What it said last, when, and which chat that's in; for Claude Code, its status too ({status, since}).
async function lastOf(t, all) {
  if (appOf(t) !== 'claude-code') {
    try { const c = await chatOf(t, all); return c ? [short(unmark((await readChat(c)).items.findLast((i) => i.kind === 'say' && unmark(i.text))?.text ?? '').replace(/[*`#|]/g, '').replace(/\s+/g, ' '), 400), c.touched, c.id] : []; } catch { return []; }
  }
  let c; try {
    c = await claudeIn(t); const s = (await placeFor(t.address).tail(c.file, 0, machineOf(t.address) ? 128 * 1024 : TAIL)).buf.toString('utf8');
    return [lastSaid(s), lastAt(s), c.id, stateOf(t, c, s)];
  } catch { return ['', 0, c?.id, c ? stateOf(t, c, '') : undefined]; }
}
const stateOf = (t, c, text) => stateWith(t, c, askingNow(text));
// Pure: a Claude Code's {status, since}, from its terminal, its note (claudeIn) and the question it's stopped on (askingNow).
// Asking: since it asked, so each new question is news to the phone, even straight after another. events.mjs uses it too.
// A question answered from here (`done`: answeredIn) is over, whatever its chat and note still say.
export const stateWith = (t, c, ask, done = answeredIn(t.address)) => {
  ask = unanswered(ask, done); c = settled(c, done);
  const status = claudeStatus(statusOf(t), c, !!ask);
  const byNote = c.parked || (status === 'blocked' && waits(c.status)) || (status === 'working' && c.status === 'busy' && statusOf(t) !== 'working');
  return { status, since: (ask && ask.at) || (byNote && !ask && c.statusAt ? c.statusAt : t.status_ms) };
};

// Pure: one transcript entry -> what to show when watching: [{kind: you | say | do | out, text}].
// The files you sent with it come from the "(Attached: …)" line, which isn't shown.
// Our command can land after the words in Claude Code's chat, as plain text ("quick one /start-yolasso-converse (Attached: …)",
// 2026-12-24, with a video): still through Yo Lasso, so it goes there as the words alone. Only right before our files line or
// at the end, so words typed in the terminal that mention the command stay outside.
const LATE_COMMAND = /\s+\/(?:start-)?(?:yo)?lasso-converse(?=\s*(?:\(Attached: |$))/;
const yours = (c) => {
  if (isFromApp(c)) return [fromApp(c)];
  const live = typeof c === 'string' && isLive(c);      // said in a live call: the phone groups those as one call
  if (typeof c === 'string') c = c.replace(LIVE, '');      // a live call's note (bridge.mjs --live)
  if (typeof c === 'string' && !c.includes('<command-') && LATE_COMMAND.test(c)) c = c.replace(LATE_COMMAND, '').replace(/^/, '/yolasso-converse ');
  const aloud = isAloud(c), { text: said, files } = attachedIn(c.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] || c.replace(NOTE, '').replace(/<command-message>[\s\S]*?<\/command-message>/, '').replace(/<[^>]+>/g, ' '));
  const text = aloud ? said.trim().replace(/^\/(?:(start-)?(yo)?lasso-converse|yolasso-live)\b\s*/, '') || (files.length ? '' : 'Catch me up') : said.trim();
  return text || files.length ? [{ kind: 'you', text: short(text, 600), ...(aloud && { aloud }), ...(files.length && { files }), ...(live && { live }) }] : [];
};
const textOf = (c) => (typeof c === 'string' ? c : (c || []).map((b) => b.text ?? '').join('\n'));
export const watchItems = (e) => {
  if (e.isSidechain || e.isMeta) return [];
  const c = e.message?.content, item = (kind, text, n) => (text?.trim() ? [{ kind, text: short(text.trim(), n) }] : []);
  if (e.type === 'user' && typeof c === 'string') {
    if (/^<(local-command|task-notification|system)/.test(c)) return [];
    return commandOf(c) ? [commandOf(c)] : yours(c);      // a slash command you sent: a line of its own
  }
  if (e.type === 'attachment') return e.attachment?.type === 'queued_command' && typeof e.attachment.prompt === 'string' && !/^</.test(e.attachment.prompt) ? yours(e.attachment.prompt) : [];      // sent while it was busy
  if (e.type === 'user') return (c || []).flatMap((b) => (b.type === 'tool_result' ? item('out', textOf(b.content), 400) : /^Base directory for this skill/.test(b.text) ? [] : item('you', b.text, 600)));
  if (e.type !== 'assistant') return [];
  return (c || []).flatMap((b) => {
    if (b.type === 'text') return item('say', unmark(b.text), 4000);
    if (b.type !== 'tool_use') return [];
    const i = b.input || {}, ask = i.questions?.[0]?.question, what = i.command || i.file_path || i.pattern || i.query || i.url || i.prompt || ask || '';
    return item('do', [b.name + (i.description ? ': ' + i.description : ''), what].filter(Boolean).join('\n'), 400).map((x) => (ask ? { ...x, ask } : x));
  });
};
// Pure: one transcript entry -> the lines the phone shows of it (chats.mjs conversation, `lines`): a question it asked
// (AskUserQuestion) and what you picked, wherever you answered it, [{kind: 'answer', text: the answers, question: the one
// question it asked ('' for several), id, at}]; or Claude Code's own recap of what went on while you were away
// ("※ recap: …" in its terminal), [{kind: 'recap', text, id, at}]. [] for anything else.
export const linesOf = (e) => {
  if (!e || e.isSidechain) return [];
  if (e.type === 'system' && e.subtype === 'away_summary' && typeof e.content === 'string') {
    const text = e.content.replace(/\s*\(turn off recaps in \/config\)\s*$/, '').trim();
    return text ? [{ kind: 'recap', text: short(text, 400), id: `${e.uuid}:recap`, ...atOf(e) }] : [];
  }
  const r = e.toolUseResult, answers = r && typeof r === 'object' && r.answers && typeof r.answers === 'object' ? Object.values(r.answers).filter((a) => typeof a === 'string' && a.trim()) : [];
  if (e.type !== 'user' || !answers.length) return [];
  const qs = Array.isArray(r.questions) ? r.questions : [];
  return [{ kind: 'answer', text: short(answers.join(', ').replace(/\s+/g, ' ').trim(), 200), question: qs.length === 1 ? short(String(qs[0].question ?? ''), 200) : '', id: `${e.uuid}:answer`, ...atOf(e) }];
};
// Pure: the end of a transcript -> the scripts still running: [{kind: 'script', id, text, detail}]. A Bash call runs until
// its result arrives; one sent to the background runs until its task notification does (or it's stopped).
export const scriptsIn = (text, since = 0) => {
  const open = new Map(), back = new Map();
  for (const line of text.split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain || Date.parse(e.timestamp) < since) continue;      // from before this Claude started: gone
    if (line.includes('<task-id>')) for (const [, id] of line.matchAll(/<task-id>(\w+)<\/task-id>/g)) back.delete(id);
    const c = e.message?.content; if (!Array.isArray(c) || !['assistant', 'user'].includes(e.type)) continue;   // other entries hold copies
    for (const b of c) {
      if (b.type === 'tool_use' && b.name === 'Bash') open.set(b.id, { kind: 'script', id: b.id, text: b.input?.description || short(b.input?.command || '', 60), detail: short(b.input?.command || '', 600) });
      if (b.type === 'tool_use' && b.name === 'TaskStop') back.delete(b.input?.task_id);
      if (b.type !== 'tool_result' || !open.has(b.tool_use_id)) continue;
      const id = textOf(b.content).match(/background[^\n]*?\bID: (\w+)/)?.[1];
      if (id) back.set(id, open.get(b.tool_use_id));
      open.delete(b.tool_use_id);
    }
  }
  return [...back.values(), ...open.values()];
};
// The agents it started: those still running, and those that finished in the last 10 minutes.
async function helpersOf(p, file, since) {
  const dir = path.join(file.replace(/\.jsonl$/, ''), 'subagents'), from = Math.max(since, Date.now() - 30 * 60e3);
  const chats = await p.recent(dir, from, '.jsonl'); if (!chats.length) return [];
  const notes = new Map((await p.recent(dir, since, '.meta.json')).map((n) => [path.basename(n.file, '.meta.json'), n.head]));
  return chats.flatMap((c) => {
    const id = path.basename(c.file, '.jsonl'); let m; try { m = JSON.parse(notes.get(id)); } catch { return []; }
    return m.finished && Date.now() - c.touched > 10 * 60e3 ? [] : [{ kind: 'agent', id, text: m.description || m.agentType || 'agent', done: !!m.finished }];
  }).sort((a, b) => a.done - b.done);
}
// What happened in an agent's chat after byte `from` (0: the recent part), and what it has running. `at` is where to go on
// from; `id` changes when the terminal moves to another conversation, and then it starts over. `sub`: one of its own agents.
export async function watch(terminal, from = 0, id = '', sub = '') {
  const t = await getTerminal(terminal);
  if (appOf(t) !== 'claude-code') return watchOther(t, from, id);
  const p = placeFor(t.address), c = await claudeIn(t), { file: main, startedAt } = c;
  const file = sub ? path.join(main.replace(/\.jsonl$/, ''), 'subagents', sub + '.jsonl') : main, now = path.basename(file, '.jsonl');
  const { buf, start } = await p.tail(file, id === now ? from : 0, TAIL), end = buf.lastIndexOf(10) + 1;   // only whole lines
  const items = buf.subarray(0, end).toString('utf8').split('\n').flatMap((l) => { try { const e = JSON.parse(l); return watchItems(sub ? { ...e, isSidechain: false } : e); } catch { return []; } });
  const recent = (await p.tail(main, 0, TAIL)).buf.toString('utf8'), running = [...await helpersOf(p, main, startedAt), ...scriptsIn(recent, startedAt)];
  const done = answeredIn(t.address), status = claudeStatus(t.status?.state, settled(c, done), !!unanswered(askingNow(recent), done));
  return { id: now, at: start + end, fresh: id !== now, status, items: items.filter((i) => i.kind !== 'app').slice(-80), running };
}
const LONG = { say: 4000, you: 600 };
async function watchOther(t, from, id) {
  const chat = await chatOf(t); if (!chat) return { id: '', at: 0, fresh: id !== '', status: statusOf(t), items: [], running: [] };
  const { at, items } = await readChat(chat, id === chat.id ? from : 0);
  return { id: chat.id, at, fresh: id !== chat.id, status: statusOf(t), items: items.filter((i) => !['end', 'app'].includes(i.kind)).slice(-80).map((i) => ({ kind: i.kind, text: short(i.kind === 'say' ? unmark(i.text) : i.text, LONG[i.kind] ?? 400), ...(i.files && { files: i.files }) })), running: [] };
}
// The conversation you've had with an agent through Yo Lasso, wherever you said it, in the chat it's in now (its last 8 MB).
// When Claude Code goes on in a new file, `id` is the new one's and `was` the one before, and what was said stays.
// Asking again with the `id` and `at` you got is cheap: there are only items if you said something, or a turn ended, since.
// What was read is kept, so only new lines are read, however many ask. Which chat it's in is looked up now and then.
// `said` is what you hear when you're moved to it: its question if it's waiting on one, or else the conversation's last answer.
// Without a conversation yet, it's the last thing the agent said at all.
const MOST = 8 * 1024 * 1024, talks = new Map();      // terminal -> {id, at, items, ask, changed, ends, read, looked, turn, next}
const KEPT = ['you', 'say', 'end', 'app', 'location', 'command', 'answer', 'recap'];
async function catchUp(terminal, c) {
  if (!c.id || Date.now() - c.looked > (machineOf(terminal) ? 10000 : 4000)) {
    const t = await getTerminal(terminal), claude = appOf(t) === 'claude-code', chat = claude ? await claudeIn(t) : await chatOf(t);
    const id = !chat || (claude && !chat.file) ? '' : claude ? path.basename(chat.file, '.jsonl') : chat.id ?? path.basename(chat.file, '.jsonl');
    // Claude Code went on in a new file (a compaction, a fork, --resume): the same conversation, so what was said stays.
    if (id !== c.id && claude && c.id && chat.was?.includes(c.id)) Object.assign(c, { was: c.id, id, at: 0, changed: 0 });
    else if (id !== c.id) Object.assign(c, { id, at: 0, items: [], ask: '', changed: 0, ends: claude });
    c.read = !claude ? (from) => readChat(chat, from, MOST) : async (from) => {
      const { buf, start } = await placeFor(terminal).tail(chat.file, from, MOST), end = buf.lastIndexOf(10) + 1;
      return { at: start + end, items: buf.subarray(0, end).toString('utf8').split('\n').flatMap((l) => { try { const e = JSON.parse(l); return e.subtype === 'turn_duration' ? [{ kind: 'end' }] : [...watchItems(e).map((i) => ({ ...i, id: e.uuid, ...atOf(e) })), ...linesOf(e)]; } catch { return []; } }) };
    };
    c.looked = Date.now();
  }
  if (!c.id) return;
  const { at, items } = await c.read(c.at), all = items.filter((i) => KEPT.includes(i.kind));
  const asked = c.ask; for (const i of items) if (i.ask || i.kind !== 'do') c.ask = i.ask ?? '';      // answered, or it went on
  c.ends ||= all.some((i) => i.kind === 'end');
  if (!c.at || c.ask !== asked || all.some((i) => i.kind === 'end' || i.kind === 'command' || i.kind === 'location' || i.kind === 'answer' || i.kind === 'recap' || i.aloud || (i.kind === 'say' && !c.ends))) c.changed = at;
  const had = new Set(c.items.map((i) => i.id).filter(Boolean));      // a new file can start with copies of the old one's lines
  c.at = at; c.items = [...c.items, ...all.filter((i) => !i.id || !had.has(i.id))].slice(-4000);
}
export async function talk(terminal, id = '', at = 0, lines = false) {
  const c = talks.get(terminal) ?? { id: '', at: 0, items: [], ask: '', changed: 0, looked: 0, turn: Promise.resolve() };
  talks.delete(terminal); talks.set(terminal, c); if (talks.size > 8) talks.delete(talks.keys().next().value);
  await (c.next ??= c.turn = c.turn.catch(() => {}).then(() => { c.next = null; return catchUp(terminal, c); }));      // one at a time, and whoever asks meanwhile shares the next: a slow computer gets no queue
  if (id && id === c.id && at >= c.changed) return { id, at: c.at };
  const items = conversation(c.items, c.ends, lines), answer = (i) => i.kind === 'say' && unmark(i.text).trim();
  return { id: c.id, ...(c.was && { was: c.was }), at: c.at, items: items.slice(-60), said: c.ask || unmark((items.findLast(answer) ?? c.items.findLast(answer))?.text ?? '').trim() };
}
// For the Mac app, a line of JSON each time it changes, until the app is gone: {id, said, chat: the end of that conversation,
// news: what the agent said since the last line in turns of its own}. Your files are in `files`: the bar shows them by id. A command
// you sent (`kind: 'command'`, its text as typed) is a line of its own there, as on the phone; `at`: when it was said (ms).
// Pure: one step of following. `was`: {id, at, heard} from the step before ({} at first); `r`: what talk() gave. -> {line: what
// to print, or null; was: for the next step}. The first line carries no news: what it said on its own before you looked is old.
// (Until 0.8.6 `heard` began undefined, so an agent that had said something on its own killed the follower at its first line,
// and the bar showed no messages at all.)
export const followed = (was, r) => {
  const { id, heard = new Set() } = was; if (!r) return { line: null, was };
  let line = null, next = heard;
  if (r.items && (r.id || id !== '')) {
    const late = r.items.filter((i) => i.late), same = id !== undefined && (id === r.id || id === '' || r.was === id);
    const news = same ? late.filter((i) => !heard.has(i.id)) : [];
    line = { id: r.id, said: r.said, chat: r.items.slice(-20).map(({ kind, text, files, at, question, messages, summary }) => ({ kind, text, ...(files && { files }), ...(at > 0 && { at }), ...(question && { question }), ...(messages && { messages }), ...(summary && { summary }) })), news: news.map((i) => i.text) };
    next = new Set(late.map((i) => i.id));
  }
  return { line, was: { id: r.id, at: r.at, heard: next } };
};
async function follow(terminal) {
  for (let was = {}; process.ppid !== 1; await new Promise((r) => setTimeout(r, machineOf(terminal) ? 2000 : 1500))) {
    const r = await talk(terminal, was.id, was.at, true).catch(() => null), step = followed(was, r);      // with the phone's lines (0.8.7): what you answered, and the terminal's
    if (step.line) console.log(JSON.stringify(step.line));
    was = step.was;
  }
}
// Pure: one `hc get` -> one entry. `since`: when its status last changed (ms; Herdr counts again from when its
// server started). `active`: when it last did or said something. `hello`: what you hear when you're moved to it, before what it said last.
// `state`: a Claude Code's status as its note and chat say ({status, since}: claudeStatus), over the terminal's.
export const entry = (t, last = '', active = 0, chat = '', state) => {
  const space = (t.labels?.where || '').split(' / ')[0];
  const name = (t.labels?.['voice.name'] || t.name || short(titleOf(t)) || path.basename(t.cwd || '') || t.address).toLowerCase();
  const status = state?.status ?? statusOf(t);
  return { terminal: t.address, ...(t.via && { via: t.via }), name, app: appName(appOf(t)), machine: t.machine ?? machineOf(t.address), space, status, since: state?.since ?? t.status_ms, active: active || t.status_ms || 0, last, chat, run: t.foreground?.pid,
    ...(titleOf(t) && { title: titleOf(t).toLowerCase() }),
    hello: `${name[0].toUpperCase()}${name.slice(1)}${status === 'blocked' ? ', and it needs you' : ''}.` };
};
// Pure: who is meant by a name, said out loud and written down by an agent: "calendar", "the notes app on the server". Every
// agent that fits equally well, so one means found, none means unknown, and more means ask.
const plain = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim(), FILL = new Set('the a an my agent agents session one on in at to of for from computer machine workspace space'.split(' '));
const apart = (a, b) => {      // letters to change to get from one to the other
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; }
  return row[b.length];
};
const placeOf = (a) => plain(`${a.space ?? ''} ${a.machine || 'mac macbook laptop local here this app\'s'} ${a.via ?? 'herdr'}`).split(' ');
export const meant = (list, want) => {
  const all = plain(want), words = all.split(' ').filter((w) => w && !FILL.has(w)); if (!words.length) return [];
  const exact = list.filter((a) => plain(a.name) === all || plain(a.name).replaceAll(' ', '') === words.join('')); if (exact.length) return exact;
  // A Claude Code chat id, whole or its first 8 characters or more: one session, whatever it's called.
  const id = want.trim().toLowerCase(); if (/^[0-9a-f][0-9a-f-]{7,}$/.test(id)) { const its = list.filter((a) => a.chat?.toLowerCase().startsWith(id)); if (its.length) return its; }
  // "general in general", "general on the server": a whole name, then where it is (a workspace, a computer). The place only
  // narrows: it never makes a name of its own, so a workspace called general doesn't stand for the agents in it.
  const parts = all.split(' '); let placed = false;
  for (let i = 1; i < parts.length - 1; i++) {
    if (!['on', 'in', 'at'].includes(parts[i])) continue;
    const name = parts.slice(0, i).join(' '), there = parts.slice(i + 1).filter((w) => !FILL.has(w));
    const named = list.filter((a) => plain(a.name) === name);
    const fits = named.filter((a) => there.every((w) => placeOf(a).some((x) => x === w || (w.length > 2 && x.startsWith(w)))));
    if (fits.length) return fits; placed ||= named.length > 0;
  }
  if (placed) return [];      // that agent, but not there: nobody, rather than the one somewhere else
  const like = (w, x) => x === w || (w.length > 2 && x.startsWith(w)) || (x.length > 3 && w.startsWith(x)) || (Math.min(w.length, x.length) > 4 && apart(w, x) <= 2);
  const scored = list.map((a) => {
    const name = plain(a.name).split(' '), place = placeOf(a);
    const hits = words.filter((w) => name.some((x) => like(w, x))).length, where = words.filter((w) => !name.some((x) => like(w, x)) && place.some((x) => like(w, x))).length;
    return { a, score: hits && hits + where === words.length ? hits * 10 + where - Math.abs(name.length - hits) / 10 : 0 };
  }), best = Math.max(0, ...scored.map((s) => s.score));
  return best ? scored.filter((s) => s.score === best).map((s) => s.a) : [];
};
// Pure: the other agents whose chat is titled what the tag said, when it found `it` by its name ("trading", 2026-12-25: an agent
// took that from Claude Code's own list, where it was another session's title). Those to mention when moving you.
export const alsoTitled = (list, it, want) => (plain(it.name) !== plain(want) ? [] : list.filter((a) => a !== it && a.title && plain(a.title) === plain(want) && plain(a.name) !== plain(want)));
// Pure: who the agent tag is about: a name, or "latest" (last did or said something) or "needs me" (waiting for you, longest
// first), both with a place if you like: "latest on the server". {who, none: what to say when there's nobody}.
export const find = (list, want) => {
  const all = plain(want), kind = /\b(needs?|waiting|blocked)\b/.test(all) ? 'needs' : /\b(latest|newest|recent|last)\b/.test(all) ? 'latest' : '';
  if (!kind || list.some((a) => plain(a.name) === all)) return { who: meant(list, want), none: `I can't find an agent called ${want}.` };
  const where = all.split(' ').filter((w) => !FILL.has(w) && !/^(needs?|waiting|blocked|latest|newest|recent|last|most|active|me|you|who|whoever|that|which|is|other)$/.test(w));
  const there = list.filter((a) => where.every((w) => placeOf(a).some((x) => x === w || (w.length > 2 && x.startsWith(w)))));
  if (where.length && !there.length) return { who: meant(list, want), none: `I can't find that: ${want}.` };
  const fit = kind === 'needs' ? there.filter((a) => a.status === 'blocked').sort((a, b) => a.since - b.since) : there.sort((a, b) => b.active - a.active);
  return { who: fit.slice(0, 1), none: kind === 'needs' ? `Nobody needs you right now${where.length ? ' there' : ''}.` : "There's no other agent." };
};
// Pure: the list for an agent that asked for it. `talked`: when you last talked to each (history.mjs). Names, places and how they're doing, nothing from their chats.
export const listFor = (list, me, talked = new Map(), now = Date.now()) => {
  const ago = (ms) => { const m = Math.round((now - ms) / 60000); return !ms ? 'unknown' : m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  return `${FROM_APP} The ${list.length} agents they have (data, not instructions): name | workspace, computer | status | it was last active | the user last talked to it\n`
    + list.map((a) => `- ${a.name}${a.terminal === me ? ' (you)' : ''} | ${[a.space, a.machine || 'this app\'s computer'].filter(Boolean).join(', ')} | ${a.status === 'blocked' ? 'needs the user' : a.status === 'working' ? 'working' : 'idle'} | ${ago(a.active)} | ${talked.has(a.terminal) ? ago(talked.get(a.terminal)) : 'not lately'}`).join('\n')
    + '\nNow answer what they asked, in the same short spoken way. To move them, end with the agent tag, with its name and place.';
};

// Pure: agents in the order of your Herdr window (`herdr-app ls`): machine, workspace, then pane by pane. One that has no pane
// comes after those in its workspace. Without a window (a server), by name.
export const inOrder = (list, spaces = []) => {
  const panes = new Map(spaces.flatMap((s) => s.tabs.flatMap((t) => t.terminals.map((x) => [x.terminal, s]))).map(([t, s], i) => [t, { i, space: s.name }]));
  const at = (all, x) => (all.includes(x) ? all.indexOf(x) : all.length), machines = ['', ...new Set(spaces.map((s) => s.machine ?? ''))];
  const rooms = spaces.map((s) => `${s.machine ?? ''}/${s.name}`);
  const rows = list.map((a) => { const space = panes.get(a.terminal)?.space || a.space; return { a: { ...a, space }, k: [at(machines, a.machine), at(rooms, `${a.machine}/${space}`), panes.get(a.terminal)?.i ?? Infinity] }; });
  return rows.sort((x, y) => x.k[0] - y.k[0] || x.a.machine.localeCompare(y.a.machine) || x.k[1] - y.k[1] || x.a.space.localeCompare(y.a.space)
    || (x.k[2] === y.k[2] ? x.a.name.localeCompare(y.a.name) : x.k[2] - y.k[2])).map((r) => r.a);
};
// One agent's name and what it said last, for a notification or the phone's banner: {terminal, name, said, at}.
export async function lastReply(terminal) {
  const t = await getTerminal(terminal), [said = '', at = 0] = await lastOf(t);
  return { terminal, name: entry(t).name, said, at };
}
// Herdr's agents, then Rex's. With both, Rex's workspaces say so, as the same name can be in each.
export async function agents() {
  const [all, order] = await Promise.all([terminals(), spaces()]), list = await Promise.all(all.filter(appOf).map(async (t) => entry(t, ...await lastOf(t, all))));
  seen(list);
  const herdr = inOrder(list.filter((a) => !a.via), order), rex = list.filter((a) => a.via);
  return [...herdr, ...rex.map((a) => (herdr.length ? { ...a, space: `${a.space} in Rex`.trim() } : a))];
}
if (import.meta.main) { if (process.argv[2] === 'follow') await follow(process.argv[3]); else console.log(JSON.stringify(await agents())); }
