#!/usr/bin/env node
// The agents on this computer, as JSON: [{terminal, name, app, space, status, since, last}]. Claude Code's chats are read here,
// everyone else's in chats.mjs.
// One source for the bar and the phone page. Names live in Herdr, on the terminal itself, under our own
// namespaced label `voice.name`:   hc label t1p voice.name="Trading"     (voice.name= removes it)
// Without one: the name it was started with, then its conversation title, then its folder.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { ALOUD, isAloud, conversation, appOf, appName, statusOf, titleOf, chatOf, readChat, readEnd, terminals, getTerminal } from './chats.mjs';
const run = promisify(execFile);
const HC = 'hc';   // Herdr's own command, found on the PATH the app sets
const short = (s, n = 32) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// Pure: the end of a transcript -> the last thing the agent said, or the question it's waiting on. Plain text, shortened.
export const lastSaid = (text, n = 400) => {
  for (const line of text.split('\n').reverse()) {
    let e; try { e = JSON.parse(line); } catch { continue; }          // the first line is usually cut in half
    if (e.type !== 'assistant' || e.isSidechain) continue;
    for (const b of [...(e.message?.content || [])].reverse()) {
      const said = b.type === 'text' ? b.text : b.name === 'AskUserQuestion' ? b.input?.questions?.[0]?.question : '';
      if (said?.trim()) return short(said.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/[*`#|]/g, '').replace(/\s+/g, ' ').trim(), n);
    }
  }
  return '';
};
const CLAUDE = path.join(os.homedir(), '.claude'), TAIL = 512 * 1024;
async function transcriptOf(pid) {
  const { sessionId } = JSON.parse(await fs.promises.readFile(path.join(CLAUDE, 'sessions', `${pid}.json`), 'utf8'));
  return fs.readdirSync(path.join(CLAUDE, 'projects')).map((d) => path.join(CLAUDE, 'projects', d, `${sessionId}.jsonl`)).find((f) => fs.existsSync(f));
}
async function lastOf(t, all) {
  if (appOf(t) !== 'claude-code') {
    try { const c = await chatOf(t, all); return c ? short((await readChat(c)).items.findLast((i) => i.kind === 'say')?.text.replace(/[*`#|]/g, '').replace(/\s+/g, ' ') ?? '', 400) : ''; } catch { return ''; }
  }
  const pid = t.foreground?.pid;
  try { return lastSaid((await readEnd(await transcriptOf(pid))).buf.toString('utf8')); } catch { return ''; }
}

// Pure: one transcript entry -> what to show when watching: [{kind: you | say | do | out, text}].
const yours = (c) => {
  const aloud = isAloud(c), said = c.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1] || c.replace(ALOUD, '').replace(/<command-message>[\s\S]*?<\/command-message>/, '').replace(/<[^>]+>/g, ' ');
  const text = aloud ? said.trim().replace(/^\/lasso-converse\b\s*/, '') || 'Catch me up' : said.trim();
  return text ? [{ kind: 'you', text: short(text, 600), ...(aloud && { aloud }) }] : [];
};
const textOf = (c) => (typeof c === 'string' ? c : (c || []).map((b) => b.text ?? '').join('\n'));
export const watchItems = (e) => {
  if (e.isSidechain || e.isMeta) return [];
  const c = e.message?.content, item = (kind, text, n) => (text?.trim() ? [{ kind, text: short(text.trim(), n) }] : []);
  if (e.type === 'user' && typeof c === 'string') {
    if (/^<(local-command|task-notification|system)/.test(c)) return [];
    return yours(c);
  }
  if (e.type === 'attachment') return e.attachment?.type === 'queued_command' && typeof e.attachment.prompt === 'string' && !/^</.test(e.attachment.prompt) ? yours(e.attachment.prompt) : [];      // sent while it was busy
  if (e.type === 'user') return (c || []).flatMap((b) => (b.type === 'tool_result' ? item('out', textOf(b.content), 400) : /^Base directory for this skill/.test(b.text) ? [] : item('you', b.text, 600)));
  if (e.type !== 'assistant') return [];
  return (c || []).flatMap((b) => {
    if (b.type === 'text') return item('say', b.text, 4000);
    if (b.type !== 'tool_use') return [];
    const i = b.input || {}, what = i.command || i.file_path || i.pattern || i.query || i.url || i.prompt || i.questions?.[0]?.question || '';
    return item('do', [b.name + (i.description ? ': ' + i.description : ''), what].filter(Boolean).join('\n'), 400);
  });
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
async function helpersOf(file, since) {
  const dir = path.join(file.replace(/\.jsonl$/, ''), 'subagents'), ls = await fs.promises.readdir(dir).catch(() => []);
  const all = await Promise.all(ls.filter((f) => f.endsWith('.meta.json')).map(async (f) => {
    try {
      const id = f.slice(0, -'.meta.json'.length), { mtimeMs } = await fs.promises.stat(path.join(dir, id + '.jsonl')), age = Date.now() - mtimeMs;
      if (mtimeMs < since || age > 30 * 60e3) return null;
      const m = JSON.parse(await fs.promises.readFile(path.join(dir, f), 'utf8'));
      return m.finished && age > 10 * 60e3 ? null : { kind: 'agent', id, text: m.description || m.agentType || 'agent', done: !!m.finished };
    } catch { return null; }
  }));
  return all.filter(Boolean).sort((a, b) => a.done - b.done);
}
// What happened in an agent's chat after byte `from` (0: the recent part), and what it has running. `at` is where to go on
// from; `id` changes when the terminal moves to another conversation, and then it starts over. `sub`: one of its own agents.
export async function watch(terminal, from = 0, id = '', sub = '') {
  const t = await getTerminal(terminal);
  if (appOf(t) !== 'claude-code') return watchOther(t, from, id);
  const pid = t.foreground?.pid, main = await transcriptOf(pid);
  const file = sub ? path.join(main.replace(/\.jsonl$/, ''), 'subagents', sub + '.jsonl') : main, now = path.basename(file, '.jsonl');
  const { buf, start } = await readEnd(file, id === now ? from : 0), end = buf.lastIndexOf(10) + 1;   // only whole lines
  const items = buf.subarray(0, end).toString('utf8').split('\n').flatMap((l) => { try { const e = JSON.parse(l); return watchItems(sub ? { ...e, isSidechain: false } : e); } catch { return []; } });
  const { startedAt = 0 } = JSON.parse(await fs.promises.readFile(path.join(CLAUDE, 'sessions', `${pid}.json`), 'utf8'));
  const running = [...await helpersOf(main, startedAt), ...scriptsIn((await readEnd(main)).buf.toString('utf8'), startedAt)];
  return { id: now, at: start + end, fresh: id !== now, status: t.status?.state, items: items.slice(-80), running };
}
const LONG = { say: 4000, you: 600 };
async function watchOther(t, from, id) {
  const chat = await chatOf(t); if (!chat) return { id: '', at: 0, fresh: id !== '', status: statusOf(t), items: [], running: [] };
  const { at, items } = await readChat(chat, id === chat.id ? from : 0);
  return { id: chat.id, at, fresh: id !== chat.id, status: statusOf(t), items: items.filter((i) => i.kind !== 'end').slice(-80).map((i) => ({ kind: i.kind, text: short(i.text, LONG[i.kind] ?? 400) })), running: [] };
}
// The conversation you've had with an agent in conversation mode, in the chat it's in now (its last 8 MB).
export async function talk(terminal) {
  const t = await getTerminal(terminal), most = 8 * 1024 * 1024;
  if (appOf(t) !== 'claude-code') { const c = await chatOf(t); return { items: c ? conversation((await readChat(c, 0, most)).items).slice(-60) : [] }; }
  const { buf } = await readEnd(await transcriptOf(t.foreground?.pid), 0, most);
  const items = buf.toString('utf8').split('\n').flatMap((l) => { try { const e = JSON.parse(l); return e.subtype === 'turn_duration' ? [{ kind: 'end' }] : watchItems(e); } catch { return []; } });
  return { items: conversation(items).slice(-60) };
}
// The terminal's screen, exactly as it is.
export async function screen(terminal) {
  const [get, read] = await Promise.all([run(HC, ['get', terminal, '--json']), run(HC, ['read', terminal, '--json'])]);
  return { cols: JSON.parse(get.stdout).cols, text: JSON.parse(read.stdout).text.trimEnd(), status: JSON.parse(get.stdout).status?.state };
}

// Pure: one `hc get` -> one entry. `since`: when its status last changed (ms).
export const entry = (t, last = '') => {
  const space = (t.labels?.where || '').split(' / ')[0];
  const name = (t.labels?.['voice.name'] || t.name || short(titleOf(t)) || path.basename(t.cwd || '') || t.address).toLowerCase();
  return { terminal: t.address, name, app: appName(appOf(t)), space, status: statusOf(t), since: t.status_ms, last };
};
export async function agents() {
  const all = await terminals(), got = await Promise.all(all.filter(appOf).map(async (t) => entry(t, await lastOf(t, all))));
  return got.sort((a, b) => `${a.space} ${a.name}`.localeCompare(`${b.space} ${b.name}`));
}
if (import.meta.main) console.log(JSON.stringify(await agents()));
