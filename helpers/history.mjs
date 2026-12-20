// Who you talked to, newest first, in the file `talked.json` beside the voices: a line for each visit to an agent, with its
// chat, name, computer and when you last said something there. Never what you said. Only bridge.mjs adds to it, as that's where
// every message goes out, from the phone and from the app.
import fs from 'node:fs';
import path from 'node:path';

// ---- pure: lines and agents are both {terminal, chat, name, …} --------------------------------------------------

const same = (a, b) => (a.chat && a.chat === b.chat) || a.terminal === b.terminal;
const agentIn = (agents, line) => agents.find((a) => a.chat && a.chat === line.chat) ?? agents.find((a) => a.terminal === line.terminal);
// Still with the same agent: the same line, with a new time.
export const visit = (lines, line) => [line, ...(lines[0] && same(lines[0], line) ? lines.slice(1) : lines)].slice(0, 50);
// The one you talked to before the one you're with. {it, gone: the name of one that came first but isn't there anymore, none}
export const before = (lines, agents, me) => {
  const others = lines.filter((l) => (agentIn(agents, l) ?? l).terminal !== me);      // by where it is now: your chat may have moved, and a new agent taken its place
  const it = others.map((l) => agentIn(agents, l)).find(Boolean), gone = others[0] && !agentIn(agents, others[0]) ? others[0].name : '';
  return { it, gone, none: !others.length };
};
// When you last talked to each agent: terminal -> time.
export const times = (lines, agents) => { const m = new Map(); for (const l of lines) { const a = agentIn(agents, l); if (a && !m.has(a.terminal)) m.set(a.terminal, l.at); } return m; };

// ---- effects ---------------------------------------------------------------------------------------------------

const file = () => path.join(process.env.YOLASSO_DATA, 'talked.json');
export const talked = () => { try { const l = JSON.parse(fs.readFileSync(file(), 'utf8')); return Array.isArray(l) ? l.filter((x) => x?.terminal) : []; } catch { return []; } };
export const remember = ({ terminal, chat = '', name, machine }) => {
  try { const tmp = `${file()}.${process.pid}`; fs.writeFileSync(tmp, JSON.stringify(visit(talked(), { terminal, chat, name, machine, at: Date.now() })), { mode: 0o600 }); fs.renameSync(tmp, file()); } catch {}
};
