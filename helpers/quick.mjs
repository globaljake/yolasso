#!/usr/bin/env node
// The Mac bar opened for typing (Resources/bar.html, through Talk.swift) does what the phone does with /skills, /command,
// /prompt and /answer (server.mjs), with the same functions, also while the phone companion app is off. One line of JSON out.
//   node quick.mjs skills <terminal>                the skills and commands you can call there: {app, skills: [{name, description, source, hint?}]}
//   node quick.mjs command <terminal> <json>        {action, name, args}: stop it, or type /compact, /clear or a skill (commands.mjs)
//   node quick.mjs prompt <terminal>                what it's asking now (prompts.mjs): {kind, id, summary, questions, …}
//   node quick.mjs answer <terminal> <id> <json>    your answers to it, [{pick} | {text}]
import { skillsFor, commandIn } from './commands.mjs';
import { promptIn, answerIn } from './prompts.mjs';

// Pure: what the command line asks for -> [what, its arguments], or null.
export const asked = (argv) => {
  const [what, terminal, a, b] = argv, parse = (s) => { try { return JSON.parse(s); } catch { return undefined; } };
  if (!terminal) return null;
  if (what === 'skills' || what === 'prompt') return [what, terminal];
  if (what === 'command') { const m = parse(a); return m && typeof m === 'object' ? [what, terminal, m] : null; }
  if (what === 'answer') { const m = parse(b); return typeof a === 'string' && Array.isArray(m) ? [what, terminal, a, m] : null; }
  return null;
};

export async function run([what, terminal, x, y]) {
  try {
    if (what === 'skills') return { ok: true, ...(await skillsFor(terminal)) };
    if (what === 'prompt') return { ok: true, ...(await promptIn(terminal)) };
    if (what === 'command') { const { code, ...r } = await commandIn(terminal, { action: x.action, name: x.name, args: x.args }); return r; }
    if (what === 'answer') { const { code, ...r } = await answerIn(terminal, x, y); return r; }
  } catch { return { ok: false, why: "Couldn't reach that agent. It may not be running anymore." }; }
  return { ok: false, why: 'unknown' };
}

if (import.meta.main) {
  const a = asked(process.argv.slice(2));
  if (!a) { console.error('usage: quick.mjs skills|prompt <terminal> | command <terminal> <json> | answer <terminal> <id> <json>'); process.exit(2); }
  console.log(JSON.stringify(await run(a)));
}
