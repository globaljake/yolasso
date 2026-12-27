// Checks how an agent's question is read off its screen and answered with keys (helpers/prompts.mjs), then GET /prompt and
// POST /answer through the server with a pretend Herdr and a pretend Rex. The screens in checks/prompts/ are real Claude Code
// ones (2.1, at 100 and 60 columns), cut to their end, with the folder renamed; old-*.txt are the boxed layout from before 2.0.
//   node checks/prompts.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { parse, pendingAsk, askingNow, fromTranscript, BACKGROUND, withTranscript, forPhone, answer, shortPath, unanswered, settled } from '../helpers/prompts.mjs';

const DIR = new URL('./prompts/', import.meta.url).pathname, screen = (f) => fs.readFileSync(path.join(DIR, f + '.txt'), 'utf8');
const labels = (p) => p.questions[0].options.map((o) => o.label);

// ---- reading ------------------------------------------------------------------------------------------------------

// May it run a command: the title, the command (wrapped, with its "│"), what it's for, and the answers with their notes.
let p = parse(screen('bash-2.1'));
assert.equal(p.kind, 'permission'); assert.equal(p.title, 'Bash command'); assert.equal(p.command, 'npm test -- calendar'); assert.equal(p.detail, 'Run npm test filtered to calendar');
assert.equal(p.summary, 'Wants to run npm test -- calendar'); assert.equal(p.questions[0].question, 'Do you want to proceed?');
assert.deepEqual(labels(p), ['Yes', 'Yes, and don’t ask again for: npm test *', 'Yes, and switch to auto mode', 'No']);
assert.equal(p.questions[0].options[2].description, 'auto mode handles these prompts for you'); assert.deepEqual(p.questions[0].options.map((o) => o.no), [false, false, false, true]);
assert.equal(p.menu.cursor, 0); assert.ok(p.menu.numbered); assert.match(p.id, /^[0-9a-f]{12}$/);
p = parse(screen('bash-long-60col'));
assert.equal(p.command, 'mkdir -p build/out && cp package.json build/out/package-copy-for-the-calendar-release.json && echo copied'); assert.equal(p.detail, 'Create build/out and copy package.json into it');
assert.equal(labels(p).length, 4); assert.match(labels(p)[1], /^Yes, and don't ask again for mkdir -p build\/out and cp package.json build\/out\/package-copy-for-the-calendar-release.json commands in /);
// A safety check that asks even with permissions bypassed (2.1.3xx, from one of its background agents): the reason under the
// command, in a "│" box of its own, leads; "↑ 11 more lines" under the rows and the newer hint are no rows.
const DANGER = "Dangerous rm operation on 'photos/*': Claude Code can't follow the directory changes in this command, so it can't tell what that would remove";
for (const [why, text] of [['whole', screen('bash-dangerous-2.1')],
  ['hint without esc', screen('bash-dangerous-2.1').replace(' · esc to cancel', '')],
  ['top off the screen', screen('bash-dangerous-2.1').split('\n').slice(10).join('\n')],
  ['top and its dashed rule off the screen', screen('bash-dangerous-2.1').split('\n').slice(13).join('\n')]]) {
  p = parse(text);
  assert.equal(p.kind, 'permission', why); assert.deepEqual(labels(p), ['Yes', 'No'], why); assert.deepEqual(p.questions[0].options.map((o) => o.no), [false, true], why);
  assert.equal(p.reason, DANGER, why); assert.equal(p.summary, DANGER, why); assert.equal(p.questions[0].question, `${DANGER} Do you want to proceed?`, why);
  assert.match(p.command, /^(cd \/tmp\/work; python3 -I - <<'E' import re|.*)rm -f photos\/\*/, why); assert.equal(p.menu.rows.length, 2, why);
}
p = parse(screen('bash-dangerous-2.1'));
assert.deepEqual([p.title, p.detail], ['Bash command · from the fork agent', 'Download the full-size photos']);
p = parse(screen('write-60col'));
assert.deepEqual([p.kind, p.title, p.command, p.summary], ['permission', 'Create file', 'notes.txt', 'Wants to create notes.txt']);
assert.deepEqual(labels(p), ['Yes', 'Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)', 'No']);
p = parse(screen('old-bash-1.0'));       // in a box, before 2.0; the conversation above it doesn't count
assert.deepEqual([p.kind, p.title, p.command, p.detail, p.summary], ['permission', 'Bash command', 'npm test -- calendar', 'Run the calendar tests', 'Wants to run npm test -- calendar']);
assert.deepEqual(labels(p), ['Yes', "Yes, and don't ask again for npm test commands in /Users/me/repo/calendar", 'No, and tell Claude what to do differently']);

// Trust this folder: 2.1 has no numbers and puts No first.
p = parse(screen('trust-2.1'));
assert.deepEqual([p.kind, p.command, p.detail, p.summary], ['trust', '~/repo/calendar', 'Files here can run code without asking.', 'Do you trust the files in ~/repo/calendar?']);
assert.deepEqual(labels(p), ['No, exit', 'Yes, I trust this folder']); assert.deepEqual(p.questions[0].options.map((o) => o.no), [true, false]); assert.ok(!p.menu.numbered);
p = parse(screen('old-trust-1.0'));
assert.deepEqual([p.kind, p.command, labels(p)], ['trust', '~/repo/calendar', ['Yes, proceed', 'No, exit']]);
assert.equal(shortPath('/home/sam/x'), '~/x'); assert.equal(shortPath('/opt/x'), '/opt/x');

// Its own questions: one is a choice, with its header; the "type your own" row is `other`; "No reminder" isn't a refusal.
p = parse(screen('ask1-2.1'));
assert.deepEqual([p.kind, p.title, p.summary], ['choice', 'Repeat rule', 'How should repeating events be stored? (3 choices)']);
assert.deepEqual(p.questions[0].options, [['One rule per event', 'Store the rule'], ['One row per date', 'Write every date'], ['Both', 'Keep both']].map(([label, description]) => ({ label, description, other: false, no: false })).concat({ label: 'Type something else', description: '', other: true, no: false }));
p = parse(screen('ask2-q1-2.1'));       // several: the tabs say how many, and which one this is
assert.deepEqual([p.kind, p.title, p.summary, p.questions[0].header], ['multi', 'Question 1 of 2', '2 questions: Time zone, Reminders', 'Time zone']);
p = parse(screen('ask2-q2-2.1'));
assert.deepEqual([p.kind, p.title, p.questions[0].header, p.questions[0].options[2].no], ['multi', 'Question 2 of 2', 'Reminders', false]);
p = parse(screen('ask2-q2-typing'));     // writing its own answer: digits there would be letters
assert.ok(p.menu.typing); assert.equal(p.menu.cursor, 3); assert.ok(!parse(screen('ask2-q2-2.1')).menu.typing);
p = parse(screen('ask2-submit'));
assert.ok(p.reviewing); assert.deepEqual(labels(p), ['Submit answers', 'Cancel']);
p = parse(screen('askmulti-2.1'));       // tick several: Submit is a row, not an answer
assert.ok(p.questions[0].many); assert.deepEqual(labels(p), ['iPhone', 'Mac', 'Web', 'Type something else']); assert.deepEqual(p.menu.rows.map((r) => r.ticked), [false, false, false, false, false]); assert.equal(p.menu.rows[4].text, 'Submit');
p = parse(screen('askmulti-next-2.1'));  // the same as the second of several: it says Next
assert.deepEqual([p.kind, p.questions[0].header, p.menu.rows[4].text, p.menu.rows.map((r) => r.ticked).join()], ['multi', 'Platforms', 'Next', 'true,false,true,false,false']);

// Nothing to answer: the box you type in, with its suggestion, and the conversation's own "❯" lines.
assert.equal(parse(screen('idle-2.1')).kind, 'none'); assert.equal(parse('').kind, 'none');
assert.equal(parse('❯ create notes.txt with hello\n──────────────────\n  ⏸ manual mode on · ? for shortcuts').kind, 'none');
// Something with a cursor that isn't a menu Claude Code draws, or numbers that don't count up: never guessed at.
assert.notEqual(parse('Pick one\n❯ 1. a\n  3. b\n').kind, 'permission'); assert.equal(parse('Pick one\n❯ 1. a\n  3. b\n').kind, 'none');
assert.equal(parse('hello\n❯ a\n  b\n').kind, 'none');
// Another agent's numbered menu (Codex's layout) reads the same way.
p = parse('Would you like to run the following command?\n\n  $ npm test -- calendar\n\n› 1. Yes, proceed (y)\n  2. Yes, and don\'t ask again for this command (a)\n  3. No, and tell Codex what to do differently (esc)\n\n  Press enter to confirm or esc to cancel');
assert.deepEqual([p.kind, p.command, p.summary, labels(p)], ['permission', 'npm test -- calendar', 'Wants to run npm test -- calendar', ['Yes, proceed', "Yes, and don't ask again for this command", 'No, and tell Codex what to do differently']]);
// The id is what's asked, not where the cursor is.
assert.equal(parse(screen('bash-2.1').replace('❯ 1. Yes', '  1. Yes').replace('  4. No', '❯ 4. No')).id, parse(screen('bash-2.1')).id);
assert.notEqual(parse(screen('bash-2.1').replace('npm test -- calendar\n╌', 'rm -rf build\n╌')).id, parse(screen('bash-2.1')).id);

// The transcript: the question it's still waiting on, whole, for the ones that are left.
const T = (questions, id = 'a') => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'AskUserQuestion', input: { questions } }] } });
const QS = [{ question: 'Which time zone should all-day events use?', header: 'Time zone', multiSelect: false, options: [{ label: 'The phone time zone', description: 'An all-day event follows you when you travel' }, { label: 'The event own time zone', description: 'Saved with the event; it stays put' }, { label: 'UTC', description: 'Same everywhere' }] },
  { question: 'When should reminders go out by default?', header: 'Reminders', multiSelect: false, options: [{ label: '10 minutes before', description: 'a' }, { label: '1 hour before', description: 'b' }, { label: 'No reminder', description: 'c' }] }];
const result = (id) => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'answered' }] } });
assert.deepEqual(pendingAsk(['half a line', T(QS)].join('\n')), QS); assert.equal(pendingAsk([T(QS), result('a')].join('\n')), null); assert.equal(pendingAsk(''), null);
assert.equal(pendingAsk(JSON.stringify({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'tool_use', id: 'b', name: 'AskUserQuestion', input: { questions: QS } }] } })), null);
// Stopped on it now: nothing said since, by it or you. Its own agents' lines, notes and other tools' results don't count.
const said = (type, content, more = {}) => JSON.stringify({ type, message: { content }, ...more });
assert.deepEqual(askingNow([said('user', 'Plan the calendar'), T(QS)].join('\n')), { id: 'a', questions: QS, at: 0 });
{
  // The lines Claude Code 2.1 writes around a question, in the order a real one had them (made up, the same shapes): while it
  // waits only bookkeeping comes, and none of it ends the wait. Its answer does, and so would a real turn.
  const at = (s) => `2026-01-02T03:04:${s}Z`, line = (o) => JSON.stringify(o), u = (content, more = {}) => line({ type: 'user', timestamp: at('40.000'), message: { role: 'user', content }, ...more });
  const a = (id, content, s) => line({ type: 'assistant', timestamp: at(s), message: { id, role: 'assistant', content } });
  const ask = a('msg_q', [{ type: 'tool_use', id: 'toolu_q', name: 'AskUserQuestion', input: { questions: QS.slice(0, 1) } }], '43.085');
  const before = [line({ type: 'api-request', timestamp: at('40.795') }), line({ type: 'last-prompt' }), line({ type: 'custom-title' }), line({ type: 'ai-title' }), line({ type: 'mode' }), line({ type: 'permission-mode' }), line({ type: 'data-flow-records' }),
    a('msg_q', [{ type: 'text', text: 'One question.' }], '42.026'), ask];
  const waiting = [
    line({ type: 'data-flow-records' }), line({ type: 'file-history-snapshot', messageId: 'x', snapshot: {}, isSnapshotUpdate: true }), line({ type: 'attachment', attachment: { type: 'queued_command' } }),
    line({ type: 'call-started', toolUseId: 'toolu_q', name: 'AskUserQuestion' }), line({ type: 'progress', toolUseID: 'toolu_bg', data: { type: 'bash_progress' } }), line({ type: 'queue-operation', operation: 'enqueue' }),
    line({ type: 'system', subtype: 'stop_hook_summary', isMeta: false }), line({ type: 'system', subtype: 'turn_duration', isMeta: true }), line({ type: 'api-request-blob', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'old', content: 'x' }, { type: 'text', text: 'x' }] } }),
    a('msg_q', [{ type: 'thinking', thinking: '' }], '43.200'),      // the same reply, block by block
    a('msg_side', [{ type: 'text', text: 'its agent' }], '44.000').replace('{', '{"isSidechain":true,'),
    u([{ type: 'tool_result', tool_use_id: 'toolu_bg', content: 'another tool' }]),
    u('<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n</task-notification>', { rowSource: 'recorded', origin: { kind: 'task-notification' }, promptSource: 'system', turnOrigin: 'task_notification' }),
    u([{ type: 'text', text: '<task-notification>done</task-notification>' }]),
    u('a message from another session', { isMeta: true, origin: { kind: 'peer', from: 'uds:/tmp/x.sock' }, promptSource: 'system', turnOrigin: 'peer' }),
    u('a message from another session, not marked meta', { origin: { kind: 'peer' }, promptSource: 'system' }),
    u([{ type: 'text', text: 'a skill' }], { isMeta: true, rowSource: 'local' }), u('<system-reminder>x</system-reminder>', { isMeta: true, rowSource: 'recorded' }),
    u('<command-name>/cost</command-name>', { rowSource: 'local' }), u('<local-command-stdout>$0.12</local-command-stdout>', { rowSource: 'local' }),
    u('a summary', { isCompactSummary: true, isVisibleInTranscriptOnly: true }),
  ];
  const now = (lines) => askingNow(lines.join('\n'));
  assert.deepEqual(now(before), { id: 'toolu_q', questions: QS.slice(0, 1), at: Date.parse(at('43.085')) });
  for (let i = 1; i <= waiting.length; i++) assert.equal(now([...before, ...waiting.slice(0, i)])?.id, 'toolu_q', `still asking after ${waiting[i - 1].slice(0, 60)}`);
  // Answered (a choice, or turned down with Esc, then the harness's note): over.
  const answer = u([{ type: 'tool_result', tool_use_id: 'toolu_q', content: 'User has answered your questions: …' }], { toolUseResult: { answers: {} } });
  assert.equal(now([...before, ...waiting, answer]), null);
  assert.equal(now([...before, ...waiting, u([{ type: 'tool_result', tool_use_id: 'toolu_q', content: "The user doesn't want to proceed", is_error: true }], { toolDenialKind: 'user-rejected' }), u([{ type: 'text', text: '[Request interrupted by user for tool use]' }], { rowSource: 'harness' })]), null);
  // Only a real turn ends it without an answer: you typed something, or a new reply says or does something.
  assert.equal(now([...before, ...waiting, u('do the other thing', { origin: { kind: 'human' }, promptSource: 'typed', turnOrigin: 'human' })]), null);
  assert.equal(now([...before, ...waiting, u('<command-message>simplify</command-message>\n<command-name>/simplify</command-name>', { origin: { kind: 'human' }, turnOrigin: 'human' })]), null);
  assert.equal(now([...before, ...waiting, u([{ type: 'text', text: '[Request interrupted by user]' }], { rowSource: 'harness' })]), null);
  assert.equal(now([...before, ...waiting, a('msg_next', [{ type: 'tool_use', id: 'toolu_r', name: 'Read', input: {} }], '50.000')]), null);
  assert.equal(now([...before, ...waiting, a('msg_next', [{ type: 'text', text: 'Moving on.' }], '50.000')]), null);
  assert.equal(now([...before, ...waiting, a('msg_next', [{ type: 'thinking', thinking: '' }], '50.000')])?.id, 'toolu_q', 'thinking alone says nothing');
  // A second question straight after the first: its own time, so the phone sees a new one.
  assert.equal(now([...before, answer, a('msg_q2', [{ type: 'tool_use', id: 'toolu_q2', name: 'AskUserQuestion', input: { questions: QS } }], '55.500')])?.at, Date.parse(at('55.500')));
}
assert.deepEqual(askingNow([T(QS), said('assistant', [{ type: 'text', text: 'sub' }], { isSidechain: true }), JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command' } }), said('user', [{ type: 'tool_result', tool_use_id: 'z', content: 'x' }]), said('user', '<task-notification>done</task-notification>')].join('\n'))?.id, 'a');
assert.equal(askingNow([T(QS), result('a')].join('\n')), null, 'answered');
assert.equal(askingNow([T(QS), said('user', 'never mind, do the other thing')].join('\n')), null, 'it went on without an answer');
assert.equal(askingNow([T(QS), said('assistant', [{ type: 'text', text: 'Moving on.' }])].join('\n')), null);
assert.equal(askingNow(''), null);
// Made from the transcript when no menu is on the screen: the same shape as one read off it, for the phone's card.
p = fromTranscript({ id: 'a', questions: QS });
assert.deepEqual([p.kind, p.title, p.questions.length, p.questions[0].many, labels(p)], ['multi', 'Question 1 of 2', 2, false, ['The phone time zone', 'The event own time zone', 'UTC', 'Type something else']]);
assert.equal(p.summary, '2 questions: Time zone, Reminders'); assert.equal(p.questions[1].options.at(-1).other, true);
assert.deepEqual(Object.keys(forPhone(p, 't1')).sort(), Object.keys(forPhone(parse(screen('bash-2.1')), 't1')).sort(), 'the same shape');
const one = fromTranscript({ id: 'b', questions: [{ ...QS[0], multiSelect: true }] });
assert.deepEqual([one.kind, one.title, one.questions[0].many, one.summary], ['choice', 'Time zone', true, 'Which time zone should all-day events use? (3 choices)']);
assert.notEqual(one.id, fromTranscript({ id: 'c', questions: QS.slice(0, 1) }).id); assert.equal(fromTranscript({ id: 'a', questions: QS }).id, p.id);
p = withTranscript(parse(screen('ask2-q1-2.1')), QS);
assert.equal(p.questions.length, 2); assert.deepEqual(p.questions.map((q) => q.options.length), [4, 4]); assert.ok(p.questions[1].options[3].other);
assert.equal(withTranscript(parse(screen('ask2-q2-2.1')), QS).questions.length, 1, 'only the ones left');
assert.equal(withTranscript(parse(screen('ask1-2.1')), QS).questions[0].question, 'How should repeating events be stored?', "another question's transcript isn't used");
assert.deepEqual(Object.keys(forPhone(parse(screen('bash-2.1')), 't1')).sort(), ['command', 'detail', 'id', 'kind', 'questions', 'summary', 'terminal', 'title']);
assert.equal(forPhone({ kind: 'unknown' }, 't1', 'x\ny').screen, 'x\ny');

// ---- answering, against a pretend terminal ------------------------------------------------------------------------

// A terminal that shows one of the screens and goes to the next on the keys a person would press there. `on`: key -> state.
// Unknown keys leave it where it is (as a menu does) and are kept, so a wrong key shows.
const swap = (s, from, to) => s.replace(new RegExp(`^(\\s*)❯ (${from}\\.)`, 'm'), '$1  $2').replace(new RegExp(`^(\\s*)  (${to}\\.)`, 'm'), '$1❯ $2');
function fake(states, start, asked = null) {
  let at = start; const pressed = [], typed = [], said = [];
  const go = (k) => { const next = states[at].on?.[k]; if (next) at = next; };
  return { pressed, typed, said, get at() { return at; },
    io: { screen: async () => (typeof states[at].screen === 'function' ? states[at].screen() : states[at].screen),
      keys: async (ks) => { for (const k of ks) { pressed.push(k); go(k); } }, type: async (t) => { typed.push(t); go('type'); }, say: async (t) => { if (states[at].blocked) throw new Error('blocked'); said.push(t); }, asked: async () => asked } };
}
const IDLE = { screen: screen('idle-2.1') }, opts = { wait: 1, tries: 5 };
const perm = () => ({ q: { screen: screen('bash-2.1'), on: { 1: 'done', 2: 'done', 3: 'done', 4: 'done', esc: 'done' } }, done: IDLE });
let f = fake(perm(), 'q'), id = parse(screen('bash-2.1')).id, r;
// A permission: its digit, and nothing else. Then what's there now.
r = await answer(f.io, id, [{ pick: 2 }], opts); assert.deepEqual([r.code, r.ok, r.prompt.kind, f.pressed], [200, true, 'none', ['2']]);
// Words instead: no (esc), then the words as a message.
f = fake(perm(), 'q'); r = await answer(f.io, id, [{ text: 'Run only the repeat tests' }], opts); assert.deepEqual([r.code, f.pressed, f.said], [200, ['esc'], ['Run only the repeat tests']]);
// Not what you saw anymore, or nothing at all: nothing is pressed.
f = fake(perm(), 'q'); r = await answer(f.io, '000000000000', [{ pick: 1 }], opts); assert.deepEqual([r.code, r.ok, r.prompt.id, f.pressed], [409, false, id, []]);
f = fake({ idle: IDLE }, 'idle'); r = await answer(f.io, id, [{ pick: 1 }], opts); assert.deepEqual([r.code, r.prompt.kind, f.pressed], [409, 'none', []]);
f = fake({ odd: { screen: 'Something odd\n❯ 1. a\n  3. b' } }, 'odd'); r = await answer(f.io, id, [{ pick: 1 }], opts); assert.deepEqual([r.code, f.pressed], [409, []]);
// Its chat says it's asking, but no menu is on its screen (a parked Claude Code's job may show it only in its own terminal):
// nothing is pressed, and it says where to answer. The question comes back as the transcript has it.
const tq = fromTranscript({ id: 'a', questions: QS });
for (const [parked, why] of [[true, BACKGROUND], [false, /isn't on its screen/]]) {
  f = fake({ idle: IDLE }, 'idle'); Object.assign(f.io, { asking: async () => ({ id: 'a', questions: QS }), parked: async () => parked });
  r = await answer(f.io, tq.id, [{ pick: 1 }], opts); assert.deepEqual([r.code, r.ok, r.prompt.id, r.prompt.kind, f.pressed, f.typed, f.said], [409, false, tq.id, 'multi', [], [], []]);
  if (parked) assert.equal(r.why, why); else assert.match(r.why, why);
}
// Answers that don't fit: nothing is pressed.
for (const bad of [[{ pick: 9 }], [{ pick: 0 }], [{}], [], [{ picks: [1] }]]) { f = fake(perm(), 'q'); r = await answer(f.io, id, bad, opts); assert.equal(r.code, 400, JSON.stringify(bad)); assert.deepEqual(f.pressed, []); }
// It doesn't go away: say so.
f = fake({ q: { screen: screen('bash-2.1') } }, 'q'); r = await answer(f.io, id, [{ pick: 1 }], opts); assert.deepEqual([r.code, r.ok, r.prompt.kind], [502, false, 'permission']); assert.match(r.why, /still asking/);

// Trust, without numbers: down to it, then enter.
const yes = swap(screen('trust-2.1').replace('❯ No, exit', '  No, exit').replace('   Yes, I trust', ' ❯ Yes, I trust'), 'x', 'x');
f = fake({ q: { screen: screen('trust-2.1'), on: { down: 'yes', enter: 'out' } }, yes: { screen: yes, on: { up: 'q', enter: 'in' } }, in: IDLE, out: { screen: '' } }, 'q');
r = await answer(f.io, parse(screen('trust-2.1')).id, [{ pick: 2 }], opts); assert.deepEqual([r.code, f.at, f.pressed], [200, 'in', ['down', 'enter']]);
f = fake({ q: { screen: screen('trust-2.1'), on: { enter: 'out' } }, out: { screen: '' } }, 'q');
r = await answer(f.io, parse(screen('trust-2.1')).id, [{ pick: 1 }], opts); assert.deepEqual([r.code, f.pressed], [200, ['enter']]);
r = await answer(fake({ q: { screen: screen('trust-2.1') } }, 'q').io, parse(screen('trust-2.1')).id, [{ text: 'sure' }], opts); assert.equal(r.code, 400, 'no words for trust');

// Two questions: a pick, your own words in the row for them, then the page that checks them is sent.
const other = screen('ask2-q2-typing').replace('❯ 4. Two hours before', '❯ 4. Type something else');
const ask2 = () => ({ q1: { screen: screen('ask2-q1-2.1'), on: { 2: 'q2' } }, q2: { screen: screen('ask2-q2-2.1'), on: { 4: 'q2other', 1: 'review', 2: 'review' } }, q2other: { screen: other, on: { type: 'review' } }, review: { screen: screen('ask2-submit'), on: { 1: 'done' } }, done: IDLE });
f = fake(ask2(), 'q1', QS); id = parse(screen('ask2-q1-2.1')).id;
r = await answer(f.io, id, [{ pick: 2 }, { text: 'Two hours before' }], opts);
assert.deepEqual([r.code, f.at, f.pressed, f.typed], [200, 'done', ['2', '4', '1'], ['Two hours before']]);
f = fake(ask2(), 'q1', QS); r = await answer(f.io, id, [{ pick: 2 }, { pick: 1 }], opts); assert.deepEqual([r.code, f.pressed], [200, ['2', '1', '1']]);
// Only the first: then the next question is what's asked.
f = fake(ask2(), 'q1', QS); r = await answer(f.io, id, [{ pick: 2 }], opts);
assert.deepEqual([r.code, r.prompt.kind, r.prompt.questions[0].question, f.pressed], [200, 'multi', 'When should reminders go out by default?', ['2']]);
// Already writing in that row: no digit (it would be a letter); arrows to pick something else.
const typing = { t: { screen: other, on: { type: 'done', up: 't3' } }, t3: { screen: swap(screen('ask2-q2-2.1'), 1, 3), on: { enter: 'done' } }, done: IDLE };
f = fake(typing, 't'); r = await answer(f.io, parse(other).id, [{ text: 'Later' }], opts); assert.deepEqual([r.code, f.pressed, f.typed], [200, [], ['Later']]);
f = fake(typing, 't'); r = await answer(f.io, parse(other).id, [{ pick: 2 }], opts); assert.deepEqual([r.code, f.pressed], [200, ['up', 'up', 'enter']]);
// The row didn't open for words: nothing is typed.
f = fake({ q: { screen: screen('ask1-2.1') } }, 'q'); r = await answer(f.io, parse(screen('ask1-2.1')).id, [{ text: 'mine' }], opts); assert.deepEqual([r.code, f.pressed, f.typed], [502, ['4'], []]);

// Tick several: the ones that should change, then down to Submit, then enter.
function ticks() {
  const s = { on: new Set(), cur: 1 };
  const draw = () => screen('askmulti-2.1').replace(/^(\s*)(❯ |  )(\d)\. \[.\]/gm, (m, sp, c, n) => `${sp}${+n === s.cur ? '❯ ' : '  '}${n}. [${s.on.has(+n) ? '✔' : ' '}]`).replace(/^(\s*)(❯ |  )(\s*)Submit$/m, (m, sp, c, pad) => `${sp}${s.cur === 5 ? '❯ ' : '  '}${pad}Submit`);
  const st = { screen: draw, on: {} }, states = { q: st, done: IDLE }, f = fake(states, 'q');
  f.io.keys = async (ks) => { for (const k of ks) { f.pressed.push(k); if (/^\d$/.test(k)) s.on.has(+k) ? s.on.delete(+k) : s.on.add(+k); if (k === 'down') s.cur = Math.min(5, s.cur + 1); if (k === 'up') s.cur = Math.max(1, s.cur - 1); if (k === 'enter' && s.cur === 5) states.q = IDLE; } };
  return f;
}
f = ticks(); r = await answer(f.io, parse(screen('askmulti-2.1')).id, [{ picks: [1, 3] }], opts); assert.deepEqual([r.code, f.pressed], [200, ['1', '3', 'down', 'down', 'down', 'down', 'enter']]);
f = ticks(); r = await answer(f.io, parse(screen('askmulti-2.1')).id, [{ picks: [7] }], opts); assert.deepEqual([r.code, f.pressed], [400, []]);

// Answered from here: that question is over though its chat hasn't caught up; another one isn't. A parked job's note that says
// it waits, from before the answer, is old: busy. A later one, a working one, and one that isn't parked stand.
const q7 = { id: 'q7', questions: QS, at: 1 };
assert.equal(unanswered(q7, { id: 'q7', at: 5 }), null); assert.equal(unanswered(q7, { id: 'q8', at: 5 }), q7); assert.equal(unanswered(q7, { id: '', at: 5 }), q7); assert.equal(unanswered(q7, null), q7); assert.equal(unanswered(undefined, null), null);
assert.equal(settled({ parked: true, status: 'waiting', statusAt: 4 }, { id: '', at: 5 }).status, 'busy');
assert.equal(settled({ status: 'waiting', statusAt: 4 }, { id: '', at: 5 }).status, 'busy');      // its own note too, not only a parked job's
for (const c of [{ parked: true, status: 'waiting', statusAt: 6 }, { parked: true, status: 'idle', statusAt: 4 }, { status: 'waiting', statusAt: 6 }, { parked: true, status: 'waiting' }]) assert.equal(settled(c, { id: '', at: 5 }), c);
assert.equal(settled({ parked: true, status: 'waiting', statusAt: 4 }, null).status, 'waiting');

// ---- the server, with a pretend Herdr and Rex ----------------------------------------------------------------------

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-prompts-')), at = (...x) => path.join(HOME, ...x), PORT = 19700 + Math.floor(Math.random() * 300);
for (const d of ['bin', 'data']) fs.mkdirSync(at(d), { recursive: true });
// Herdr's t5 is blocked on the screen in `state`; `hc keys` and `hc send` are written down and move it on as Claude Code would.
fs.writeFileSync(at('states.json'), JSON.stringify({ at: 'q', states: { q: { screen: screen('bash-2.1'), on: { 1: 'done', esc: 'done' } }, done: { screen: screen('idle-2.1') } } }));
const HC = `import fs from 'node:fs'; const F = ${JSON.stringify(at('states.json'))}, s = JSON.parse(fs.readFileSync(F, 'utf8')), [cmd, ...a] = process.argv.slice(2), log = (x) => fs.appendFileSync(${JSON.stringify(at('hc.log'))}, JSON.stringify(x) + '\\n');
const blocked = s.at !== 'done';
if (cmd === 'ls') console.log(JSON.stringify({ terminals: [{ address: 't5', state: 'live' }] }));
if (cmd === 'get') console.log(JSON.stringify({ address: a[0], state: 'live', cols: 100, status: { app: 'claude-code', state: blocked ? 'blocked' : 'idle' }, foreground: { pid: 5 } }));
if (cmd === 'read') console.log(JSON.stringify({ text: s.states[s.at].screen }));
if (cmd === 'keys') { log(['keys', ...a.slice(1)]); for (const k of a.slice(1)) s.at = s.states[s.at].on?.[k] ?? s.at; fs.writeFileSync(F, JSON.stringify(s)); }
if (cmd === 'send') { if (blocked && !a.includes('--force')) { console.error(JSON.stringify({ error: { kind: 'blocked' } })); process.exit(9); } log(['send', ...a]); }`;
// Rex's block shows the same screens; the script that presses keys is written down with what it was given.
const B = 'b01a2963a-0000-7000-8000-000000000002';
const REX = `import fs from 'node:fs'; const a = process.argv.slice(2), e = a[a.indexOf('-e') + 1] ?? '', F = ${JSON.stringify(at('states.json'))}, s = JSON.parse(fs.readFileSync(F, 'utf8'));
let input = ''; if (a.includes('-')) for await (const c of process.stdin) input += c;
if (e.includes('rex.args.steps')) { const { steps } = JSON.parse(input); fs.appendFileSync(${JSON.stringify(at('rex.log'))}, JSON.stringify(steps) + '\\n'); for (const d of steps) s.at = s.states[s.at].on?.[d.data === '\\x1b' ? 'esc' : d.data] ?? s.at; fs.writeFileSync(F, JSON.stringify(s)); console.log('"sent"'); }
else if (e.includes('server.status')) console.log(JSON.stringify({ host: 'h', blocks: [{ id: 'block:${B.slice(1)}', label: 'calendar', session: 'default', session_id: 's', status: { records: [{ app: 'claude-code', state: s.at === 'done' ? 'idle' : 'blocked' }] }, size: { columns: 100 }, ...(a.includes('screen=1') && { screen: s.states[s.at].screen }) }] }));
else process.exit(1);`;
fs.writeFileSync(at('hc.mjs'), HC); fs.writeFileSync(at('bin/hc'), `#!/bin/sh\nexec "${process.execPath}" "${at('hc.mjs')}" "$@"\n`, { mode: 0o755 });
fs.writeFileSync(at('rex.mjs'), REX); fs.writeFileSync(at('bin/rex'), `#!/bin/sh\nexec "${process.execPath}" "${at('rex.mjs')}" "$@"\n`, { mode: 0o755 });
fs.writeFileSync(at('bin/herdr-app'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
const server = spawn(process.execPath, [new URL('../helpers/server.mjs', import.meta.url).pathname, PORT, at('data/phone.key')], { env: { HOME, TMPDIR: os.tmpdir(), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: 'ignore' });
const ask = (method, p, body = '', headers = {}) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: { 'content-length': Buffer.byteLength(body), ...headers } }, async (res) => { let b = ''; for await (const c of res.setEncoding('utf8')) b += c; ok({ code: res.statusCode, body: b }); }); q.on('error', no); q.end(body); });
const reset = (states) => { fs.writeFileSync(at('states.json'), JSON.stringify({ at: 'q', states })); for (const l of ['hc.log', 'rex.log']) fs.rmSync(at(l), { force: true }); };
const logged = (l) => { try { return fs.readFileSync(at(l), 'utf8').trim().split('\n').filter(Boolean).map((x) => JSON.parse(x)); } catch { return []; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (let i = 0; i < 50 && !(await ask('GET', '/ping').catch(() => null)); i++) await sleep(100);
  const key = fs.readFileSync(at('data/phone.key'), 'utf8'), H = { 'x-yolasso-key': key }, PERM = { q: { screen: screen('bash-2.1'), on: { 1: 'done', esc: 'done' } }, done: { screen: screen('idle-2.1') } };
  // Only with the key, and not from another page.
  for (const [m, p] of [['GET', '/prompt?t=t5'], ['POST', '/answer']]) { assert.equal((await ask(m, p)).code, 403, p); assert.equal((await ask(m, p + (p.includes('?') ? '&' : '?') + 'k=x')).code, 403, p); assert.equal((await ask(m, p, '{}', { ...H, 'sec-fetch-site': 'cross-site' })).code, 403, p); }
  assert.equal((await ask('GET', '/prompt?t=../x', '', H)).code, 400);
  for (const bad of ['nope', '{}', JSON.stringify({ terminal: 't5', id: 'x', answers: [{ pick: 1 }] }), JSON.stringify({ terminal: 't5', id: '0123456789ab', answers: [] }), JSON.stringify({ terminal: '../x', id: '0123456789ab', answers: [{ pick: 1 }] })]) assert.equal((await ask('POST', '/answer', bad, H)).code, 400, bad);
  assert.deepEqual(logged('hc.log'), [], 'nothing pressed for a bad request');
  for (const t of ['t5', B]) {
    reset(PERM); const log = t === B ? 'rex.log' : 'hc.log';
    // What it's asking.
    let r = await ask('GET', `/prompt?t=${t}`, '', H), p = JSON.parse(r.body);
    assert.equal(r.code, 200, t); assert.deepEqual([p.terminal, p.kind, p.summary, p.questions[0].options.length], [t, 'permission', 'Wants to run npm test -- calendar', 4], t); assert.ok(!('menu' in p), 'only what the phone needs');
    // A stale answer: 409 with what's there now, and nothing pressed.
    r = await ask('POST', '/answer', JSON.stringify({ terminal: t, id: '0123456789ab', answers: [{ pick: 1 }] }), H); assert.equal(r.code, 409, t); assert.equal(JSON.parse(r.body).prompt.id, p.id); assert.deepEqual(logged(log), [], t);
    // Yes: one key, and then nothing's asked.
    r = await ask('POST', '/answer', JSON.stringify({ terminal: t, id: p.id, answers: [{ pick: 1 }] }), H); assert.equal(r.code, 200, t + r.body); assert.deepEqual(JSON.parse(r.body), { ok: true, prompt: { terminal: t, kind: 'none', id: '', summary: '', title: '', command: '', detail: '', questions: [] } });
    assert.deepEqual(logged(log), t === B ? [[{ data: '1' }]] : [['keys', '1']], t);
    assert.equal(JSON.parse((await ask('GET', `/prompt?t=${t}`, '', H)).body).kind, 'none');
  }
  // No, do this instead: esc, then the words as a message once it isn't blocked.
  reset(PERM); let p = JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body);
  let r = await ask('POST', '/answer', JSON.stringify({ terminal: 't5', id: p.id, answers: [{ text: 'Only the repeat tests' }] }), H); assert.equal(r.code, 200, r.body);
  assert.deepEqual(logged('hc.log'), [['keys', 'esc'], ['send', 't5', 'Only the repeat tests']]);
  // Words for its own question go in its row, typed there (it's blocked: --force).
  reset({ q: { screen: screen('ask1-2.1'), on: { 4: 'other' } }, other: { screen: screen('ask1-2.1').replace('❯ 1. One rule', '  1. One rule').replace('  4. Type something else', '❯ 4. Type something else').replace('enter to select', 'enter to submit') }, done: { screen: screen('idle-2.1') } });
  p = JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body); assert.equal(p.kind, 'choice');
  r = await ask('POST', '/answer', JSON.stringify({ terminal: 't5', id: p.id, answers: [{ text: 'Rules, but cache a month' }] }), H);
  assert.deepEqual(logged('hc.log'), [['keys', '4'], ['send', '--force', 't5', 'Rules, but cache a month']]); assert.equal(r.code, 502, 'the pretend terminal stays put, so it says so');
  // Blocked, but nothing on the screen reads as a question: unknown, with the screen, and no answer goes.
  reset({ q: { screen: 'Some dialog we have never seen\n[ OK ]   [ Cancel ]' } });
  p = JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body); assert.deepEqual([p.kind, p.id, p.screen.includes('never seen')], ['unknown', '', true]);
  r = await ask('POST', '/answer', JSON.stringify({ terminal: 't5', id: '0123456789ab', answers: [{ pick: 1 }] }), H); assert.equal(r.code, 409); assert.deepEqual(logged('hc.log'), []);
  // Parked: t5's Claude (pid 5) handed its chat to a background job, which is stopped on a question its terminal doesn't show.
  // /prompt builds it from the job's transcript; /answer presses nothing and says to answer it in its terminal.
  const notes = at('.claude/sessions'), chats = at('.claude/projects/-work');
  fs.mkdirSync(notes, { recursive: true }); fs.mkdirSync(chats, { recursive: true });
  fs.writeFileSync(path.join(notes, '5.json'), JSON.stringify({ pid: 5, sessionId: 'pane-chat', cwd: '/work', kind: 'interactive', status: 'idle', parkedJobId: 'job9' }));
  fs.writeFileSync(path.join(notes, '6.json'), JSON.stringify({ pid: 6, sessionId: 'job9-chat', cwd: '/work', kind: 'bg', status: 'busy', jobId: 'job9' }));
  fs.writeFileSync(path.join(chats, 'pane-chat.jsonl'), '{}\n'); fs.writeFileSync(path.join(chats, 'job9-chat.jsonl'), [JSON.stringify({ type: 'user', message: { content: 'Plan it' } }), T(QS, 'q9')].join('\n') + '\n');
  reset({ q: { screen: screen('idle-2.1'), on: { 1: 'done', 2: 'done' } }, done: { screen: screen('idle-2.1') } });
  p = JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body);
  assert.deepEqual([p.terminal, p.kind, p.id, p.questions.map((q) => q.question)], ['t5', 'multi', fromTranscript({ id: 'q9', questions: QS }).id, QS.map((q) => q.question)]);
  // While it waits, the job's chat gets bookkeeping (a finished background job, another tool's result, notes): still asked.
  fs.appendFileSync(path.join(chats, 'job9-chat.jsonl'), [JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command' } }), JSON.stringify({ type: 'data-flow-records' }),
    JSON.stringify({ type: 'user', rowSource: 'recorded', origin: { kind: 'task-notification' }, promptSource: 'system', message: { content: '<task-notification>done</task-notification>' } }),
    JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'other', content: 'x' }] } }), JSON.stringify({ type: 'system', subtype: 'turn_duration', isMeta: true })].join('\n') + '\n');
  assert.equal(JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body).id, p.id, 'still asked');
  r = await ask('POST', '/answer', JSON.stringify({ terminal: 't5', id: p.id, answers: [{ pick: 1 }, { pick: 1 }] }), H);
  assert.equal(r.code, 409); assert.equal(JSON.parse(r.body).why, BACKGROUND); assert.equal(JSON.parse(r.body).prompt.id, p.id); assert.deepEqual(logged('hc.log'), [], 'nothing pressed');
  // Answered: nothing to ask.
  fs.appendFileSync(path.join(chats, 'job9-chat.jsonl'), result('q9') + '\n');
  assert.equal(JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body).kind, 'none');
  // The card that came back (2026-12-23): the parked job asks, its question is on t5's screen, and the phone answers it. Its
  // screen moves on first; its chat gets the answer and its note says busy a moment later. Meanwhile it isn't asking that
  // anymore (not even from its chat), and isn't blocked. A new question in its chat is asked at once.
  const job = path.join(chats, 'job9-chat.jsonl'), herdT5 = async () => JSON.parse((await ask('GET', '/herd', '', H)).body).agents.find((a) => a.terminal === 't5');
  const one = [{ question: 'How should repeating events be stored?', header: 'Repeat rule', multiSelect: false, options: [{ label: 'One rule per event', description: 'Store the rule' }, { label: 'One row per date', description: 'Write every date' }, { label: 'Both', description: 'Keep both' }] }];
  fs.writeFileSync(path.join(notes, '6.json'), JSON.stringify({ pid: 6, sessionId: 'job9-chat', cwd: '/work', kind: 'bg', status: 'waiting', statusUpdatedAt: Date.now() - 1000, jobId: 'job9' }));
  fs.appendFileSync(job, JSON.stringify({ ...JSON.parse(T(one, 'q10')), timestamp: new Date(Date.now() - 1000).toISOString() }) + '\n');
  reset({ q: { screen: screen('ask1-2.1'), on: { 1: 'done' } }, done: { screen: screen('idle-2.1') } });
  p = JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body); assert.deepEqual([p.kind, (await herdT5()).status], ['choice', 'blocked']);
  r = await ask('POST', '/answer', JSON.stringify({ terminal: 't5', id: p.id, answers: [{ pick: 1 }] }), H); assert.equal(r.code, 200, r.body); assert.deepEqual(logged('hc.log'), [['keys', '1']]);
  assert.equal(JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body).kind, 'none', 'not asked again from its chat before the answer is in it');
  assert.equal((await herdT5()).status, 'working', 'its note from before the answer is old');
  fs.appendFileSync(job, result('q10') + '\n'); assert.equal(JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body).kind, 'none');
  fs.appendFileSync(job, T(QS, 'q11') + '\n');
  p = JSON.parse((await ask('GET', '/prompt?t=t5', '', H)).body); assert.deepEqual([p.kind, p.id, (await herdT5()).status], ['multi', fromTranscript({ id: 'q11', questions: QS }).id, 'blocked'], 'a new question at once');
} finally { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); }
console.log('prompts: ok');
