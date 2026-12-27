// What an agent that needs you is asking, read off its screen, and answering it with key presses.
//   GET /prompt?t=    the question as JSON: {kind, id, summary, title, command, detail, questions, screen}
//   POST /answer      {terminal, id, answers}: presses the keys, then reads the screen again to see that it's gone
//
// Claude Code asks in a menu at the bottom of its screen: may it run something (permission), may it trust a folder (trust),
// or its own questions (AskUserQuestion: one is a choice, several are multi). Other agents' numbered menus read the same way.
// The screen says it all, but AskUserQuestion's options are also in the transcript, whole: they're used when they match.
// Anything that can't be read safely is `unknown`, with the screen, and nothing is ever pressed then.
//
// kind: permission | choice | multi | trust | unknown | none. An option: {label, description, other: the "type your own"
// row, no: a refusal}. A question: {header, question, many: tick several, options}.
// An answer, one per question: {pick: 1-based} | {picks: [..]} | {text}. Text on a permission is "no, do this instead".
import crypto from 'node:crypto';

// ---- pure: reading the screen ------------------------------------------------------------------------------------

const CURSOR = /^(\s*)[❯›▶]\s?/;
const NUMBERED = /^(\s*)(?:[❯›▶]\s*)?(\d{1,2})[.)]\s+(.*)$/;
const FOOTER = /enter to (confirm|select|submit)|esc to (cancel|exit)|to navigate|press enter to confirm|space to toggle|tab to amend/i;
// Lines between a menu's rows and its hint that are no row: "↑ 11 more lines" (2.1.3xx, when the prompt is taller than the screen).
const MORE = /^\s*[↑↓]\s*\d+ more (lines?|options?)\s*$/;
// A hint on the title's line: "Bash command · from the fork agent   ctrl+x r to report unwanted prompt".
const TITLE_HINT = /\s{2,}(ctrl|esc|tab|shift)\+?\S*.*$/i;
const RULE = /^\s*[─━]{8,}\s*$/, DASHED = /^\s*[╌┄]{8,}\s*$/, BOX_EDGE = /^\s*[╭╰][─]+[╮╯]\s*$/;
const BOXES = /^\s*\[[ ✔✓x×]\]\s+/;
// A line without its box: Claude Code before 2.0 drew one round its prompts.
const unbox = (l) => l.replace(/^\s?│ ?/, (m) => ' '.repeat(m.length)).replace(/\s*│\s*$/, '').replace(/\s+$/, '');
const squash = (s) => s.replace(/\s+/g, ' ').trim();
// /Users/me/x and /home/me/x -> ~/x
export const shortPath = (p) => p.replace(/^\/(?:Users|home)\/[^/\s]+(?=\/|$)/, '~');

// The menu at the bottom of a screen: {top, rows: [{n, at, text, more: [lines], cursor, box, ticked}], numbered, foot}, or null.
function menuOf(lines) {
  let end = lines.length; while (end && !lines[end - 1].trim()) end--;
  const from = Math.max(0, end - 60);
  // The last row with the cursor on it that has words after it.
  let c = -1; for (let i = end - 1; i >= from; i--) if (CURSOR.test(lines[i]) && lines[i].replace(CURSOR, '').trim()) { c = i; break; }
  if (c < 0) return null;
  // On a list you tick, the cursor can be on its Submit row, which has no number.
  const SUBMIT = /^\s*(?:[❯›▶]\s*)?(Submit|Next)\s*$/;
  if (SUBMIT.test(lines[c])) { let k = c - 1; while (k >= from && !NUMBERED.test(lines[k])) k--; if (k < from || !BOXES.test(lines[k].match(NUMBERED)[3])) return null; c = k; }
  // Below it: only more rows, their second lines, blank lines and the hint. A rule there means it's the box you type in.
  let foot = -1;
  for (let i = c + 1; i < end; i++) { if (RULE.test(lines[i]) || BOX_EDGE.test(lines[i])) { if (lines.slice(i + 1, end).some((l) => l.trim() && !FOOTER.test(l) && !BOX_EDGE.test(l))) return null; break; } if (FOOTER.test(lines[i])) { foot = i; break; } }
  const numbered = NUMBERED.test(lines[c]), col = numbered ? lines[c].match(NUMBERED)[1].length : lines[c].match(CURSOR)[0].length;
  const isRow = (l) => (numbered ? NUMBERED.test(l) && (l.match(NUMBERED)[1].length <= col + 2) : CURSOR.test(l) || (l.length - l.trimStart().length === col && l.trim()));
  // Rows above the cursor, then below it.
  let top = c; for (let i = c - 1; i >= Math.max(from, c - 30); i--) { if (!lines[i].trim()) break; if (isRow(lines[i])) top = i; else if (!numbered || lines[i].search(/\S/) <= col) break; }
  const rows = [];
  for (let i = top; i < (foot < 0 ? end : foot); i++) {
    const l = lines[i]; if (!l.trim() || MORE.test(l)) { if (!numbered && !MORE.test(l)) break; continue; }
    if (RULE.test(l) || BOX_EDGE.test(l)) break;
    if (numbered && rows.at(-1)?.box && SUBMIT.test(l)) { rows.push({ n: 0, at: i, text: l.replace(CURSOR, '').trim(), more: [], cursor: CURSOR.test(l), box: false, ticked: false }); continue; }
    if (isRow(l) && (!numbered || NUMBERED.test(l))) {
      const m = l.match(NUMBERED), text = (m ? m[3] : l.replace(CURSOR, '')).trim();
      rows.push({ n: m ? +m[2] : rows.length + 1, at: i, text: text.replace(BOXES, ''), more: [], cursor: CURSOR.test(l), box: BOXES.test(text), ticked: /^\[[✔✓x×]\]/.test(text) });
    } else if (rows.length && l.search(/\S/) > (numbered ? col : col - 1)) rows.at(-1).more.push(l.trim());
    else break;
  }
  if (rows.length < 2 && !(rows.length === 1 && foot >= 0)) return null;
  // A numbered menu counts 1, 2, 3…; anything else isn't one.
  if (numbered && rows.some((r, i) => r.n && r.n !== i + 1)) return null;
  if (!numbered && foot < 0) return null;                  // only Claude Code's own hint makes a list without numbers a menu
  if (numbered && rows.length < 2) return null;
  return { top, rows, numbered, foot, hint: foot >= 0 ? lines[foot] : '' };
}

// The lines above the menu, back to the rule that starts the prompt (or its box), in paragraphs.
function headOf(lines, top) {
  let s = top - 1; while (s >= 0 && !RULE.test(lines[s]) && !BOX_EDGE.test(lines[s]) && top - s < 80) s--;
  const head = lines.slice(s + 1, top);
  const paras = []; let cur = null, inDash = false, dash = [];
  for (const l of head) {
    if (DASHED.test(l)) { if (inDash) { paras.push({ dashed: true, lines: dash }); dash = []; } inDash = !inDash; cur = null; continue; }
    if (inDash) { dash.push(l); continue; }
    if (!l.trim()) { cur = null; continue; }
    if (!cur) paras.push(cur = { lines: [] }); cur.lines.push(l);
  }
  // A dashed box whose other edge isn't on the screen: the rule that's there ends the command, so what follows is the prompt's.
  if (inDash) {
    const before = paras.flatMap((p) => p.lines); paras.length = 0; if (before.length) paras.push({ dashed: true, lines: before }); cur = null;
    for (const l of dash) { if (!l.trim()) { cur = null; continue; } if (!cur) paras.push(cur = { lines: [] }); cur.lines.push(l); }
  }
  return paras;
}

// A command wrapped over lines, with Claude Code's "│ " in front of each.
const commandOf = (ls) => ls.map((l) => l.replace(/^\s*│\s?/, '').replace(/^\s*\$\s/, '')).map((l, i) => (i ? l.trim() : l.trim())).filter(Boolean).join(' ').slice(0, 2000);
const idOf = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 12);

// Pure: a screen's text -> what it's asking, or {kind: 'none'} when its bottom isn't a menu.
export function parse(text) {
  const lines = String(text ?? '').replace(/\r/g, '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split('\n').map(unbox);
  const menu = menuOf(lines); if (!menu) return { kind: 'none' };
  const paras = headOf(lines, menu.top), plain = paras.filter((p) => !p.dashed);
  const rawFirst = (plain[0]?.lines[0] ?? '').trim(), first = squash(rawFirst), askLine = /^(Ask\b|←)/.test(first) || /\bSubmit\b\s*(→)?\s*$/.test(first);
  // The question: the last paragraph that asks one, else the last one.
  const qAt = plain.findLastIndex((x) => /\?\s*$/.test(x.lines.join(' '))), qPara = plain[qAt >= 0 ? qAt : plain.length - 1], question = squash((qPara?.lines ?? []).join(' '));
  const options = menu.rows.map((r) => {
    const label = askLine ? r.text : squash([r.text, ...r.more].join(' ')), description = askLine ? squash(r.more.join(' ')) : '';
    const [l, d] = !askLine && / · /.test(label) ? [label.slice(0, label.indexOf(' · ')), label.slice(label.indexOf(' · ') + 3)] : [label, description];
    const clean = l.replace(/\s*\((esc|[a-z])\)$/, '');      // Codex's "(y)", Claude Code's old "(esc)"
    return { label: clean, description: d, other: /^(Type something( else)?\.?|Other)$/i.test(clean) || (r.box && /^Type something/i.test(clean)), no: !askLine && /^No\b/.test(clean) };
  });
  // The "Submit" row after ticked boxes isn't an option.
  const many = menu.rows.some((r) => r.box), submit = many ? menu.rows.findIndex((r) => !r.box && /^(Submit|Next)$/i.test(r.text)) : -1;
  const lines2 = menu.rows.map((r) => r.at);
  const opts = options.filter((_, i) => i !== submit);
  const base = { id: '', summary: '', title: '', command: '', detail: '', questions: [] };

  // Trust this folder?
  const folderLine = plain.flatMap((p) => p.lines).map((l) => l.trim()).find((l) => /^(\/|~\/)\S*$/.test(l));
  if (/trust (this folder|the files in this folder)/i.test(question + ' ' + first)) {
    const q = plain.find((p) => /trust/i.test(p.lines.join(' '))), folder = folderLine ?? '';
    const note = plain.filter((p) => p !== q && !p.lines.some((l) => l.trim() === folder)).map((p) => squash(p.lines.join(' ')).replace(/\s*Learn more$/, '')).filter((s) => !/^https?:/.test(s))[0] ?? '';
    const trustQ = squash(q?.lines.join(' ') ?? 'Do you trust the files in this folder?');
    return finish({ ...base, kind: 'trust', title: 'New session', command: shortPath(folder), detail: note, summary: `Do you trust the files in ${shortPath(folder) || 'this folder'}?`,
      questions: [{ header: '', question: trustQ, many: false, options }] }, menu, lines2);
  }
  // AskUserQuestion: "Ask · Header", or tabs "Ask  Time zone ✔   Reminders   Submit".
  if (askLine) {
    const tabs = rawFirst.replace(/^(Ask\b\s*(·\s*)?|←\s*)/, '').replace(/\s*→\s*$/, '').split(/\s{2,}|(?<=\S) (?=[☐☒✔] )/).map((t) => t.replace(/^[☐☒✔]\s*/, '').replace(/\s*✔$/, '').trim()).filter((t) => t && !/^Submit$/i.test(t));
    const reviewing = /^Submit answers$/i.test(opts[0]?.label ?? '');
    const done = (first.match(/✔(?!\s*Submit)/g) ?? []).length, at = reviewing ? tabs.length : Math.min(done, tabs.length - 1);
    const q = { header: tabs[at] ?? '', question, many, options: opts };
    const kind = tabs.length > 1 ? 'multi' : 'choice';
    return finish({ ...base, kind, title: tabs.length > 1 ? `Question ${Math.min(at + 1, tabs.length)} of ${tabs.length}` : (tabs[0] ?? ''), headers: tabs, step: at, reviewing,
      summary: kind === 'multi' ? `${tabs.length} questions: ${tabs.join(', ')}` : `${question}${opts.length > 1 ? ` (${opts.filter((o) => !o.other).length} choices)` : ''}`, questions: [q] }, menu, lines2);
  }
  // A permission: a title ("Bash command", "Create file"), maybe a command or file, and "Do you want to …?"
  if (/^(Do you want|Would you like|Allow|May I|Can I)\b/i.test(question) || options.some((o) => /^Yes\b/.test(o.label))) {
    const dashed = paras.find((p) => p.dashed);
    // The title is above the command: with the top off the screen, there's none.
    const title = plain[0] !== qPara && !/^\s*(\$|│)/.test(rawFirst) && !(dashed && paras.indexOf(dashed) < paras.indexOf(plain[0])) ? squash(rawFirst.replace(TITLE_HINT, '')) : '';
    const bodyLines = plain.filter((x) => x !== qPara).flatMap((x) => x.lines).slice(title ? 1 : 0).map((l) => l.trim());
    let command = '', detail = '', reason = '';
    if (dashed && /command/i.test(title || 'command')) {
      // Under the command, before the question: why it asks though it may run anything ("Dangerous rm operation on 'x/*': …").
      // That's what to tell you first; the line under the title says what the command is for.
      const at = paras.indexOf(dashed), after = paras.slice(at + 1).filter((x) => !x.dashed && x !== qPara);
      reason = squash(after.flatMap((x) => x.lines).join(' '));
      command = commandOf(dashed.lines); detail = squash(plain.filter((x) => x !== qPara && !after.includes(x)).flatMap((x) => x.lines).slice(title ? 1 : 0).join(' '));
    }
    else if (dashed) { command = squash(bodyLines.join(' ')); detail = ''; }
    else if (bodyLines.length) { command = /command/i.test(title + question) ? commandOf(bodyLines.slice(0, -1).length ? bodyLines.slice(0, -1) : bodyLines) : bodyLines[0]; detail = /command/i.test(title + question) && bodyLines.length > 1 ? bodyLines.at(-1) : bodyLines.slice(1).join(' '); }
    const want = question.match(/^Do you want to (.+?)\??$/i)?.[1];
    const summary = reason ? reason : /command/i.test(title + question) && command ? `Wants to run ${command}` : want && !/^proceed$/i.test(want) ? `Wants to ${want}` : command ? `${title || 'Wants to'}: ${command}` : question;
    return finish({ ...base, kind: 'permission', title, command, detail, summary: summary.slice(0, 300), ...(reason && { reason }), questions: [{ header: '', question: reason ? `${reason} ${question}`.trim() : question, many: false, options }] }, menu, lines2);
  }
  // Some other menu with numbers: a choice, as it stands.
  if (menu.numbered && question) return finish({ ...base, kind: 'choice', title: plain.length > 1 ? first : '', summary: question, questions: [{ header: '', question, many, options: opts }] }, menu, lines2);
  return { kind: 'unknown' };
}
// What every prompt has: its id (from what it asks, not where the cursor is) and where its rows are, for pressing keys.
function finish(p, menu, rowLines) {
  const q = p.questions[0];
  // Typing: the cursor is in the row where you write your own answer. A digit there is a letter, not a choice.
  const cursor = menu.rows.findIndex((r) => r.cursor), typing = /enter to submit/i.test(menu.hint) && ['choice', 'multi'].includes(p.kind) && cursor === menu.rows.filter((r) => r.n).length - 1;
  return { ...p, id: idOf([p.kind, p.title, p.command, q.question, q.options.map((o) => o.label)]), menu: { numbered: menu.numbered, cursor, typing, rows: menu.rows.map((r) => ({ text: r.text, box: r.box, ticked: r.ticked })) } };
}

// Pure: the end of a Claude Code transcript -> the questions of the AskUserQuestion it's waiting on, or null.
export function pendingAsk(text) {
  let ask = null; const answered = new Set();
  for (const line of String(text).split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain) continue;
    for (const b of Array.isArray(e.message?.content) ? e.message.content : []) {
      if (b.type === 'tool_use' && b.name === 'AskUserQuestion' && Array.isArray(b.input?.questions)) ask = { id: b.id, questions: b.input.questions };
      if (b.type === 'tool_result') answered.add(b.tool_use_id);
    }
  }
  return ask && !answered.has(ask.id) ? ask.questions : null;
}
// Pure: the end of a Claude Code transcript -> the AskUserQuestion it's stopped on now, {id, questions, at: when it asked (ms, 0
// if the line has no time)}, or null. Stricter than pendingAsk: one left unanswered by a chat that went on isn't counted. Only its
// answer (the tool_result for it) or a real turn ends it: something you said, or something it said or did in a new reply.
// Whatever else gets written meanwhile doesn't: notes, attachments, its own agents' lines, other tools' results, finished
// background jobs, messages from other sessions, local commands, its thinking.
export function askingNow(text) {
  let ask = null;
  for (const line of String(text).split('\n')) {
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain || !['user', 'assistant'].includes(e.type)) continue;
    const c = e.message?.content, blocks = Array.isArray(c) ? c : [];
    const q = e.type === 'assistant' && blocks.find((b) => b.type === 'tool_use' && b.name === 'AskUserQuestion' && Array.isArray(b.input?.questions) && b.input.questions.length);
    if (q) { ask = { id: q.id, questions: q.input.questions, msg: e.message?.id, at: Date.parse(e.timestamp) || 0 }; continue; }
    if (!ask) continue;
    if (e.type === 'user' && blocks.some((b) => b.type === 'tool_result' && b.tool_use_id === ask.id)) { ask = null; continue; }      // answered
    if (e.type === 'assistant' ? saidOrDid(e, ask.msg) : youSaid(e, c, blocks)) ask = null;      // it went on
  }
  return ask && { id: ask.id, questions: ask.questions, at: ask.at };
}
// Lines Claude Code writes as "user" that nobody typed, or that are only a note for the model.
const ASIDE = /^\s*<(task-notification|system-reminder|local-command-|command-name|bash-stdout|bash-stderr)/;
// Pure: a user line -> whether it's you saying something (or stopping it), not bookkeeping.
const youSaid = (e, c, blocks) => {
  if (e.isMeta || e.isCompactSummary || e.isVisibleInTranscriptOnly || e.promptSource === 'system') return false;
  if (e.origin?.kind ? e.origin.kind !== 'human' : ['local', 'recorded'].includes(e.rowSource)) return false;      // a job's or another session's message, a local command
  if (typeof c === 'string') return !!c.trim() && !ASIDE.test(c);
  return blocks.some((b) => b.type === 'text' && b.text?.trim() && !ASIDE.test(b.text) || b.type === 'image');      // other tools' results aren't
};
// Pure: an assistant line -> whether it's a new reply that says or does something (its thinking alone isn't).
const saidOrDid = (e, msg) => {
  const c = e.message?.content;
  if (e.isMeta || (msg && e.message?.id === msg)) return false;      // the same reply, written block by block
  return typeof c === 'string' ? !!c.trim() : (c ?? []).some((b) => (b.type === 'text' && b.text?.trim()) || b.type === 'tool_use');
};
// Pure: the question it's stopped on, made from the transcript, for when no menu is on the screen to read it from: the same shape
// as one read off the screen, with no rows to press. Its id is the question's own, so it can't be mistaken for a screen's.
export function fromTranscript(ask) {
  const questions = ask.questions.map((q) => ({
    header: String(q.header ?? ''), question: String(q.question ?? ''), many: !!q.multiSelect,
    options: [...(q.options ?? []).map((o) => ({ label: String(o.label ?? ''), description: String(o.description ?? ''), other: false, no: false })), { label: 'Type something else', description: '', other: true, no: false }],
  }));
  const kind = questions.length > 1 ? 'multi' : 'choice', q = questions[0];
  return { kind, id: idOf(['transcript', ask.id]), title: kind === 'multi' ? `Question 1 of ${questions.length}` : q.header, command: '', detail: '',
    summary: kind === 'multi' ? `${questions.length} questions: ${questions.map((x) => x.header || x.question).join(', ')}` : `${q.question}${q.options.length > 2 ? ` (${q.options.length - 1} choices)` : ''}`, questions, unseen: true };
}
// ---- answered here ----------------------------------------------------------------------------------------------------

// What was answered from here, by terminal: {id: the AskUserQuestion it was (its tool call), or '' for a menu its chat doesn't
// have; at: when (ms)}. Its chat and its note catch up a moment later (the answer is on its screen first): until they do,
// that question isn't asked again, and a parked job's note that still says it waits is old. A new question is a new call.
const answeredHere = new Map(), KEEP_ANSWERED = 10 * 60e3;
export const markAnswered = (terminal, id = '', at = Date.now()) => { answeredHere.set(terminal, { id, at }); if (answeredHere.size > 64) answeredHere.delete(answeredHere.keys().next().value); };
export const answeredIn = (terminal, now = Date.now()) => { const d = answeredHere.get(terminal); if (d && now - d.at > KEEP_ANSWERED) { answeredHere.delete(terminal); return null; } return d ?? null; };
// Pure: the question its chat says it's stopped on (askingNow), unless it's the one answered here (`done`: answeredIn).
export const unanswered = (ask, done) => (ask && done?.id && ask.id === done.id ? null : ask ?? null);
// Pure: a Claude Code's note (claudeIn), as it is after an answer from here (`done`): a note that says it's waiting on you (a
// parked job's, or its own), written before that answer, is from before it, so it's busy now. Any later note stands.
export const settled = (c, done) => (c && done && c.statusAt && c.statusAt <= done.at && /wait|block|input|permission|approv/i.test(c.status ?? '') ? { ...c, status: 'busy' } : c);

export const BACKGROUND = 'This session is running in the background; answer it in its terminal.';

// Pure: the screen's prompt, made whole with the transcript's questions when they're the same ones. The screen shows one
// question at a time; the transcript has them all, with descriptions that aren't cut. Only the ones still to answer.
export function withTranscript(p, asked) {
  if (!asked || !['choice', 'multi'].includes(p.kind) || p.reviewing) return p;
  const same = (a, b) => squash(a).toLowerCase() === squash(b).toLowerCase();
  const at = asked.findIndex((q) => same(q.question ?? '', p.questions[0].question));
  if (at < 0) return p;
  const shown = p.questions[0].options, other = shown.find((o) => o.other);
  const questions = asked.slice(at).map((q, i) => ({
    header: String(q.header ?? ''), question: String(q.question ?? ''), many: !!q.multiSelect,
    options: [...(q.options ?? []).map((o) => ({ label: String(o.label ?? ''), description: String(o.description ?? ''), other: false, no: false })), ...(i === 0 && !other ? [] : [{ label: other?.label ?? 'Type something else', description: '', other: true, no: false }])],
  }));
  // The first one must be the one on the screen, option for option.
  if (questions[0].options.length !== shown.length || questions[0].options.some((o, i) => !o.other && !same(o.label, shown[i].label))) return p;
  const kind = questions.length > 1 || p.kind === 'multi' ? 'multi' : 'choice';      // the last of several is still one of several
  return { ...p, kind, questions, summary: p.kind === 'multi' ? p.summary : kind === 'multi' ? `${questions.length} questions: ${questions.map((q) => q.header || q.question).join(', ')}` : p.summary };
}

// The prompt as the phone gets it.
export const forPhone = (p, terminal, screen) => {
  if (p.kind === 'none') return { terminal, kind: 'none', id: '', summary: '', title: '', command: '', detail: '', questions: [] };
  if (p.kind === 'unknown') return { terminal, kind: 'unknown', id: '', summary: 'It needs you: look at its terminal', title: '', command: '', detail: '', questions: [], screen: String(screen ?? '').split('\n').slice(-60).join('\n') };
  const { menu, headers, step, reviewing, unseen, ...rest } = p; return { terminal, ...rest };
};

// ---- answering ---------------------------------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (code, why, prompt) => ({ code, ok: false, why, prompt });

// How to get the cursor from where it is to row `to`, then press enter.
const moveTo = (menu, to) => { const d = to - Math.max(0, menu.cursor); return [...Array(Math.abs(d)).fill(d > 0 ? 'down' : 'up')]; };

// Answers what `p` asks (the screen as it is now) with `answers`, through `io`: {screen(): text, keys([key]), type(text): types
// it and presses enter, say(text): sends it as a message, asked(): the transcript's pending questions or null}.
// Before each step it reads the screen again, and stops when that isn't what it expects. -> {code, ok, why?, prompt}
export async function answer(io, id, answers, { wait = 120, tries = 25 } = {}) {
  const look = async () => { const s = await io.screen(); return { s, p: parse(s) }; };
  let { s, p } = await look();
  if (p.kind === 'none' || p.kind === 'unknown') {
    // No menu on its screen, but its chat says it's asking: there's nothing safe to press. A parked Claude Code goes on in a
    // background job, and its question may be shown only in that job's own terminal.
    const ask = await io.asking?.();
    if (ask) return fail(409, (await io.parked?.()) ? BACKGROUND : p.kind === 'none' ? "Its question isn't on its screen. Answer it in its terminal." : "Its question can't be read off its screen. Answer it in its terminal.", forPhone(fromTranscript(ask), '', s));
  }
  if (p.kind === 'none' || p.kind === 'unknown' || p.id !== id) return fail(409, p.kind === 'none' ? "It isn't asking anything now." : "It isn't asking that anymore.", forPhone(withTranscript(p, await io.asked?.()), '', s));
  if (!Array.isArray(answers) || !answers.length) return fail(400, 'Which answer?', null);
  const changed = async (before) => { for (let i = 0; i < tries; i++) { await sleep(wait); const now = await look(); if (now.p.id !== before) return now; } return null; };

  for (let a = 0; a < answers.length; a++) {
    const ans = answers[a] ?? {}, q = p.questions[0], opts = q.options;
    const before = p.id, last = a === answers.length - 1;
    const pick = Number.isInteger(ans.pick) ? ans.pick : null, picks = Array.isArray(ans.picks) ? ans.picks.filter(Number.isInteger) : null, text = typeof ans.text === 'string' ? ans.text.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 4000) : '';
    if (p.kind === 'permission' && text && pick === null) {
      // No, and here's what to do instead: esc says no, then the words go as a message.
      await io.keys(['esc']); const now = await changed(before); if (!now) return fail(502, "It's still asking. Look at its terminal.", forPhone(p, '', s));
      for (let i = 0; ; i++) { try { await io.say(text); break; } catch (e) { if (i > 10) return fail(502, "It said no, but your words didn't go. Say them again.", forPhone(now.p, '', now.s)); await sleep(300); } }
      return { code: 200, ok: true, prompt: forPhone((await look()).p, '') };
    }
    if (q.many) {
      if (!picks) return fail(400, 'Which ones?', null);
      const want = new Set(picks), boxes = p.menu.rows.map((r, i) => ({ ...r, i })).filter((r) => r.box);
      if ([...want].some((n) => n < 1 || n > boxes.length) || !want.size) return fail(400, 'Which ones?', null);
      if (p.menu.typing) return fail(502, "It's waiting for words there. Look at its terminal.", forPhone(p, '', s));
      for (const r of boxes) if (r.ticked !== want.has(r.i + 1)) { await io.keys([String(r.i + 1)]); await sleep(wait); }
      ({ s, p } = await look());
      if (p.id !== before) return fail(502, "It changed while answering. Look at its terminal.", forPhone(p, '', s));
      const ticks = p.menu.rows.filter((r) => r.box).map((r, i) => (r.ticked ? i + 1 : 0)).filter(Boolean);
      if (ticks.join() !== [...want].sort((x, y) => x - y).join()) return fail(502, "Those didn't all tick. Look at its terminal.", forPhone(p, '', s));
      const sub = p.menu.rows.findIndex((r) => !r.box && /^(Submit|Next)$/i.test(r.text)); if (sub < 0) return fail(502, "There's no Submit. Look at its terminal.", forPhone(p, '', s));
      await io.keys([...moveTo(p.menu, sub), 'enter']);
    } else if (text) {
      const o = opts.findIndex((x) => x.other); if (o < 0) return fail(400, 'Pick one of its answers.', null);
      const row = p.menu.rows.findIndex((r) => /^(Type something|Other)/i.test(r.text)); if (row < 0) return fail(502, 'No place to type. Look at its terminal.', forPhone(p, '', s));
      if (!p.menu.typing) { await io.keys(p.menu.numbered ? [String(row + 1)] : moveTo(p.menu, row)); await sleep(wait); }
      const now = await look();      // it should now be waiting for words in that row, and nothing else
      if (now.p.id !== before || now.p.menu?.cursor !== row || !now.p.menu.typing) return fail(502, "It didn't open the place to type. Look at its terminal.", forPhone(now.p, '', now.s));
      await io.type(text);
    } else {
      if (pick === null || pick < 1 || pick > opts.length) return fail(400, 'Which answer?', null);
      if (opts[pick - 1].other) return fail(400, 'Say or type your own answer.', null);
      const row = p.menu.rows.findIndex((r, i) => i === pick - 1);
      await io.keys(p.menu.numbered && pick <= 9 && !p.menu.typing ? [String(pick)] : [...moveTo(p.menu, row), 'enter']);
    }
    const now = await changed(before); if (!now) return fail(502, "It's still asking. Look at its terminal.", forPhone(p, '', s));
    ({ s, p } = now);
    if (!last) { if (p.kind !== 'multi' && p.kind !== 'choice') return fail(502, 'It went on before all your answers were in. Look at its terminal.', forPhone(p, '', s)); continue; }
  }
  // Several questions end on a page to check them: send them.
  if (p.reviewing) {
    const before = p.id; await io.keys(['1']); const now = await changed(before); if (!now) return fail(502, "It's still asking. Look at its terminal.", forPhone(p, '', s));
    ({ s, p } = now);
  }
  return { code: 200, ok: true, prompt: forPhone(p.kind === 'unknown' ? { kind: 'none' } : withTranscript(p, await io.asked?.()), '', s) };
}

// ---- effects -----------------------------------------------------------------------------------------------------

// A terminal, for answer(): its screen, its keys, and Claude Code's transcript. `asking`: the question its transcript says it's
// stopped on now, or null; `parked`: it's a Claude Code that went on in a background job; `status`: what it's doing, as the list has it.
export async function ioFor(terminal) {
  const [{ screen, keys, typeIn, send, getTerminal }, { claudeIn, claudeStatus }, { appOf, statusOf }, { placeFor }] = await Promise.all([import('./terminals.mjs'), import('./agents.mjs'), import('./chats.mjs'), import('./places.mjs')]);
  let found;      // which chat is looked up once; the chat itself is read each time, as answering moves it on
  const claude = async () => {
    try {
      const { t, c } = await (found ??= (async () => { const t = await getTerminal(terminal); return { t, c: appOf(t) === 'claude-code' ? await claudeIn(t) : null }; })());
      return { t, c, text: c?.file ? (await placeFor(terminal).tail(c.file, 0, 256 * 1024)).buf.toString('utf8') : '' };
    } catch { found = null; return {}; }
  };
  return {
    screen: async () => (await screen(terminal)).text,
    keys: (ks) => keys(terminal, ks),
    type: (text) => typeIn(terminal, text),
    say: (text) => send(terminal, text),
    async asked() { const { text } = await claude(); return text ? pendingAsk(text) : null; },
    async asking() { const { text } = await claude(); return text ? unanswered(askingNow(text), answeredIn(terminal)) : null; },
    async parked() { return !!(await claude()).c?.parked; },
    async status(rex) { const { t, c, text } = await claude(), done = answeredIn(terminal); return t ? claudeStatus(rex ?? statusOf(t), settled(c, done), !!(text && unanswered(askingNow(text), done))) : rex; },
  };
}
// What it's asking now, for GET /prompt. A menu on its screen first; else the question its transcript says it's stopped on (a
// parked Claude Code's may not be on this screen); blocked with nothing that reads as a question: unknown, with its screen.
export async function promptIn(terminal) {
  const io = await ioFor(terminal), { screen } = await import('./terminals.mjs'), { text: s, status } = await screen(terminal), read = parse(s);
  if (read.kind !== 'none' && read.kind !== 'unknown') return forPhone(withTranscript(read, await io.asked()), terminal, s);
  const ask = await io.asking(); if (ask) return forPhone(fromTranscript(ask), terminal, s);
  const p = read.kind === 'none' && (await io.status(status)) === 'blocked' ? { kind: 'unknown' } : read;      // it says it needs you, but nothing here reads as a question
  return forPhone(p, terminal, s);
}
// POST /answer.
// Answered: that question is done here at once (markAnswered), and the phones are told how it is now (events.mjs), though
// its chat and note are written a moment after its screen moves on.
export async function answerIn(terminal, id, answers) {
  const io = await ioFor(terminal), asked = await io.asking().catch(() => null), r = await answer(io, id, answers);
  if (r.ok) { markAnswered(terminal, asked?.id ?? ''); await import('./events.mjs').then((e) => e.answered(terminal)).catch(() => {}); }
  return { ...r, prompt: r.prompt && { ...r.prompt, terminal } };
}
