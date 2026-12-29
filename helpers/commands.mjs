// Session commands from the phone: stop an agent, or type one of Claude Code's own commands or skills into its terminal.
//   skillsFor(terminal)                  the skills and commands you can call in that session: [{name, description, source, hint?}]
//   commandIn(terminal, {action, name, args})   does it: {code, ok, action, sent} or {code, ok: false, why}
// The actions:
//   stop      presses Escape. Never Ctrl-C: two of those quit Claude Code.
//   compact   types /compact and what you add (args), then enter. clear and exit the same, with /clear and /exit (no args).
//   skill     types /<name> and what you add (args), then enter. Only a name from skillsFor: nothing else is ever typed.
// All but stop are Claude Code's, so they only go to a terminal running it. Typed while it works, Claude Code queues them.
//
// The skills and commands are read where the agent is (this computer or another, places.mjs), like Claude Code reads them:
// yours in its folder (~/.claude, or CLAUDE_CONFIG_DIR) skills/*/SKILL.md and commands/**/*.md, the project's in .claude of its
// folder and the ones above it up to the repo (or your home folder), and those of the plugins you turned on, as plugin:name.
// Yo Lasso's own skills aren't in the list, and neither is one that says `user-invocable: false`.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { appOf } from './chats.mjs';
import { placeFor } from './places.mjs';
import * as terms from './terminals.mjs';

const run = promisify(execFile);
export const ACTIONS = ['stop', 'compact', 'clear', 'skill', 'exit'];
const HIDDEN = new Set(['yolasso-converse', 'start-yolasso-converse', 'yolasso-live', 'lasso-converse', 'start-lasso-converse']);
export const isName = (s) => typeof s === 'string' && /^[A-Za-z0-9][\w.:-]{0,99}$/.test(s);
const MAX_ARGS = 2000;

// ---- pure ------------------------------------------------------------------------------------------------------

// A file's front matter -> {key: value}, plain values only (a quoted one, or a > or | block, joined into one line). {} without any.
export const frontmatter = (text) => {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text ?? ''); if (!m) return {};
  const out = {}, lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(lines[i]); if (!kv) continue;
    let v = kv[2].trim();
    if (/^[>|][+-]?$/.test(v) || v === '') {
      const more = []; while (i + 1 < lines.length && /^(\s+\S|\s*$)/.test(lines[i + 1]) && !/^[\w-]+:/.test(lines[i + 1])) more.push(lines[++i].trim());
      v = more.filter(Boolean).join(' ');
    } else if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1).replace(/''/g, "'").replace(/\\"/g, '"');
    out[kv[1]] = v;
  }
  return out;
};
const body = (text) => (text ?? '').replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
const no = (v) => /^(false|no|off)$/i.test(String(v ?? '').trim());
const short = (s, n = 300) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
// One file found -> what the list shows, or null when it's hidden. found: {source, kind: skill | command, name (from its
// folder or file, with plugin: in front for a plugin's), head (the file's start)}.
export const entryOf = ({ source, kind, name, head }) => {
  const f = frontmatter(head), plugin = name.includes(':') ? name.slice(0, name.indexOf(':') + 1) : '';
  const own = kind === 'skill' && isName(f.name) && !f.name.includes(':') ? plugin + f.name : name;
  if (!isName(own) || HIDDEN.has(own) || no(f['user-invocable']) || no(f.user_invocable)) return null;
  const first = body(head).split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean) ?? '';
  const hint = short(f['argument-hint'] || f.argument_hint || '', 80);      // what to type after it, shown in the box
  return { name: own, description: short(f.description || (kind === 'command' ? first : '')), source, ...(hint && { hint }) };
};
// Everything found -> the list: each name once (the first one: yours, then the project's, then the plugins'; a skill before a
// command), sorted by name.
export const listOf = (found) => {
  const seen = new Map();
  for (const f of found) { const e = entryOf(f); if (e && !seen.has(e.name)) seen.set(e.name, e); }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
};
// installed_plugins.json and settings.json -> the plugins you turned on: [[name, its folder]].
export const pluginsOf = (installed, settings) => {
  let i, s; try { i = JSON.parse(installed); s = JSON.parse(settings); } catch { return []; }
  const on = s?.enabledPlugins ?? {};
  return Object.entries(i?.plugins ?? {}).flatMap(([id, all]) => {
    const last = Array.isArray(all) ? all.at(-1) : all, name = id.split('@')[0];
    return on[id] === true && isName(name) && !name.includes(':') && typeof last?.installPath === 'string' ? [[name, last.installPath]] : [];
  });
};
// An action -> what's typed, or null for stop (a key) and for one that isn't right.
// /compact takes what to keep (its args); /clear and /exit take nothing.
export const lineFor = (action, name, args) => {
  const more = typeof args === 'string' ? args.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, MAX_ARGS) : '';
  if (['clear', 'exit'].includes(action)) return `/${action}`;
  if (action === 'compact') return `/compact${more ? ' ' + more : ''}`;
  if (action !== 'skill' || !isName(name)) return null;
  return `/${name}${more ? ' ' + more : ''}`;
};

// ---- effects -----------------------------------------------------------------------------------------------------

// Its functions share the variables: each loop has its own letter. $1 Claude's folder, $2 the home folder, $3 the agent's folder, then a plugin's name and folder, for each. One line for each
// file: source, kind, name, file, its start in base64.
const LIST = `emit() { [ -f "$4" ] || return 0; printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "$1" "$2" "$3" "$4" "$(head -c 4096 "$4" | base64 | tr -d '\\n')"; }
skills() { for s in "$3"/*/; do [ -d "$s" ] || continue; n=\${s%/}; emit "$1" skill "$2\${n##*/}" "\${s}SKILL.md"; done; }
cmds() { [ -d "$3" ] || return 0; find -L "$3" -maxdepth 4 -type f -name '*.md' 2>/dev/null | sort | while IFS= read -r f; do n=\${f##*/}; emit "$1" command "$2\${n%.md}" "$f"; done; }
c=$1 h=$2 w=$3; shift 3
skills user '' "$c/skills"; cmds user '' "$c/commands"
p=$w; while [ -n "$p" ] && [ "$p" != / ] && [ "$p" != "$h" ]; do skills project '' "$p/.claude/skills"; cmds project '' "$p/.claude/commands"; [ -e "$p/.git" ] && break; p=\${p%/*}; done
while [ $# -ge 2 ]; do skills plugin "$1:" "$2/skills"; cmds plugin "$1:" "$2/commands"; shift 2; done; exit 0`;
const shOn = (address) => (terms.machineOf(address) ? (script, ...args) => terms.sh(address, script, ...args) : async (script, ...args) => (await run('/bin/sh', ['-c', script, 'sh', ...args.map(String)], { encoding: 'buffer', maxBuffer: 2e7, timeout: 12000 })).stdout);
export async function skillsFor(terminal, { getTerminal = terms.getTerminal, place = placeFor, sh = shOn } = {}) {
  const t = await getTerminal(terminal); if (appOf(t) !== 'claude-code') return { app: appOf(t), skills: [] };
  const p = place(terminal), home = await p.home(), dir = p.env('CLAUDE_CONFIG_DIR') || path.join(home, '.claude'), cwd = t.foreground?.cwd ?? t.cwd ?? '';
  const [installed, settings] = await Promise.all([p.read(path.join(dir, 'plugins/installed_plugins.json')), p.read(path.join(dir, 'settings.json'))]);
  const out = String(await sh(terminal)(LIST, dir, home, cwd, ...pluginsOf(installed, settings).flat()));
  const found = out.split('\n').filter(Boolean).map((l) => { const [source, kind, name, , head] = l.split('\t'); return { source, kind, name, head: Buffer.from(head ?? '', 'base64').toString('utf8') }; });
  return { app: 'claude-code', skills: listOf(found) };
}

const fail = (code, why) => ({ code, ok: false, why });
const blocked = (e) => { try { return JSON.parse(e.said).error?.kind === 'blocked'; } catch { return false; } };
// io: {getTerminal, send(address, text), keys(address, names), skillsFor(terminal)}, for the checks.
export async function commandIn(terminal, { action, name, args } = {}, io = {}) {
  const { getTerminal = terms.getTerminal, send = terms.send, keys = terms.keys, skills = skillsFor } = io;
  if (!ACTIONS.includes(action)) return fail(400, `action is one of ${ACTIONS.join(', ')}`);
  if (action === 'skill' && !isName(name)) return fail(400, 'which skill?');
  let t; try { t = await getTerminal(terminal); } catch { return fail(404, "That terminal isn't running anymore."); }
  const app = appOf(t);
  if (!app) return fail(409, "There's no agent running there.");
  if (action !== 'stop' && app !== 'claude-code') return fail(409, 'Only Claude Code takes that command.');
  if (action === 'stop') {
    try { await keys(terminal, ['esc']); } catch { return fail(502, "Couldn't reach it. Look at its terminal."); }
    return { code: 200, ok: true, action, sent: 'esc' };
  }
  if (action === 'skill') {
    let list; try { list = (await skills(terminal)).skills; } catch { return fail(502, "Couldn't read its skills. Look at its terminal."); }
    if (!list.some((s) => s.name === name)) return fail(422, `There's no skill ${name} there.`);
  }
  const line = lineFor(action, name, args);
  try { await send(terminal, line); } catch (e) {
    return blocked(e) ? fail(409, 'This agent is waiting for your answer. Look at its terminal first, then try again.') : fail(502, "Couldn't reach it. Look at its terminal.");
  }
  return { code: 200, ok: true, action, sent: line };
}
