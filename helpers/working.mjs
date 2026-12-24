#!/usr/bin/env node
// Is the agent still at it, and what is it doing, in a line? For the Mac app's working card (Resources/bar.html `ui.work`): the
// agent works on after it has answered you. The phone page reads the same off /watch (helpers/phone.html `lookIn`).
//   node working.mjs <terminal>   a line of JSON each time it changes, until the app is gone: {working, doing, needs?}
// `working`: its status says so, or something it started in the background still runs (a script, one of its own agents).
// `doing`: its last tool, in a line ("Run the checks", "Read View.elm"), or what runs in the background; "" when nothing says.
import { watch } from './agents.mjs';
import { machineOf } from './terminals.mjs';

// Pure: one tool use, as /watch has it ("Bash: Run the checks\nnpm run check", "Read\n/a/b/View.elm") -> a line.
export const lineOf = (text) => {
  const [head, what = ''] = String(text).split('\n'), i = head.indexOf(': '), w = what.trim();
  return i > 0 ? head.slice(i + 2) : w ? `${head} ${/^[~/]/.test(w) ? w.split('/').pop() : w}` : head;
};
// Pure: what /watch said (status, what runs, the items since last time) and the last tool before them -> {working, doing, last}.
// Something you said starts over: what it did before that is no answer to it.
export const workOf = ({ status = '', running = [], items = [] } = {}, last = '') => {
  for (const i of items) last = i.kind === 'do' ? lineOf(i.text) : i.kind === 'you' ? '' : last;
  const bg = running.filter((r) => !r.done), working = status === 'working' || bg.length > 0;
  const doing = !working ? '' : status === 'working' ? last : bg.length === 1 ? bg[0].text : `${bg.length} things running in the background`;
  return { working, doing, last };
};

async function follow(terminal) {
  let at = 0, id = '', last = '', said = '';
  for (; process.ppid !== 1; await new Promise((r) => setTimeout(r, machineOf(terminal) ? 3000 : 1500))) {
    const w = await watch(terminal, at, id).catch(() => null); if (!w) continue;
    const now = workOf(w.fresh ? { ...w } : w, w.fresh ? '' : last), line = JSON.stringify({ working: now.working, doing: now.doing, ...(w.status === 'blocked' && { needs: true }) });      // needs: it waits for you (the bar comes up with the question)
    ({ at, id } = w); last = now.last;
    if (line !== said) { console.log(line); said = line; }
  }
}
if (import.meta.main) { if (process.argv[2]) await follow(process.argv[2]); else { console.error('usage: working.mjs <terminal>'); process.exit(2); } }
