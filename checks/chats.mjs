// Checks how each agent's chat lines are read. The lines are real ones, cut down to what matters.
//   node checks/chats.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { READ, ALOUD, NOTE, atOf, commandOf, appOf, statusOf, titleOf, likeliest, conversation, outsideOf, tagsIn, unmark, isAloud, wordsOf } from '../helpers/chats.mjs';
import { entry, watchItems, inOrder, meant, find, listFor, followed, linesOf, alsoTitled } from '../helpers/agents.mjs';
import { buildMessage, hasRules, NEAR, FAR, locationFor, NO_PHONE } from '../helpers/bridge.mjs';
import { spoken } from '../helpers/voice.mjs';
import { computers, placeOf, shape } from '../helpers/rex.mjs';
import { isTerminal, machineOf } from '../helpers/terminals.mjs';
import { attachedIn, attachedLine, pathsIn, safeName, kindOf, typeFor } from '../helpers/files.mjs';

const ANSWER = 'All done. The folder has three files.', kinds = (app, lines) => lines.flatMap(READ[app]).map((i) => `${i.kind} ${i.text}`.trim());
const expected = (tool) => ['you What is here?', 'say Let me look.', `do ${tool}`, 'out a\nb'];
const msg = (role, text) => ({ type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });

assert.deepEqual(kinds('codex', [
  { type: 'session_meta', payload: { cwd: '/w' } }, msg('user', '<environment_context>…</environment_context>'), msg('developer', 'rules'), msg('user', `What is here?\n\n${ALOUD}`), msg('assistant', 'Let me look.'),
  { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ type: 'Text', text: 'Let me look.' }] } } },      // the same thing twice: say it once
  { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: '{"cmd":"ls"}', call_id: 'c' } },
  { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c', output: 'Chunk ID: 1\nWall time: 0.0 seconds\nOutput:\na\nb\n' } },
  msg('assistant', ANSWER), { type: 'event_msg', payload: { type: 'task_complete', turn_id: 't' } },
]), [...expected('exec_command\nls'), `say ${ANSWER}`, 'end']);

const pi = (role, content, stopReason) => ({ type: 'message', id: 'p', message: { role, content, stopReason } });
assert.deepEqual(kinds('pi', [
  { type: 'session', cwd: '/w' }, pi('system', ''), pi('user', [{ type: 'text', text: 'What is here?' }]), pi('assistant', [], 'error'),
  pi('assistant', [{ type: 'text', text: 'Let me look.' }, { type: 'toolCall', id: 'c', name: 'bash', arguments: { command: 'ls' } }], 'toolUse'), pi('toolResult', [{ type: 'text', text: 'a\nb\n' }]), pi('assistant', [{ type: 'text', text: ANSWER }], 'stop'),
]), [...expected('bash\nls'), `say ${ANSWER}`, 'end']);

const omp = (args, name = 'yolasso-converse') => ({ type: 'custom_message', customType: 'skill-prompt', content: 'the whole skill', details: { name, path: '/s', args }, attribution: 'user' });
const skilled = [{ type: 'title', v: 1, title: 'x', pad: ' ' }, { type: 'session', cwd: '/w' }, pi('user', 'typed'), pi('assistant', [{ type: 'text', text: 'long' }], 'stop'), omp('What is here?'), { type: 'model_usage', stopReason: 'stop' }, { type: 'custom_message', customType: 'other', content: 'x' },
  pi('assistant', [{ type: 'text', text: 'Let me look.' }, { type: 'toolCall', id: 'c', name: 'bash', arguments: { command: 'ls' } }], 'toolUse'), pi('toolResult', [{ type: 'text', text: 'a\nb\n' }]), pi('assistant', [{ type: 'text', text: ANSWER }], 'stop')];
assert.deepEqual(kinds('omp', skilled), ['you typed', 'say long', 'end', ...expected('bash\nls'), `say ${ANSWER}`, 'end']);
assert.deepEqual(conversation(skilled.flatMap(READ.omp)).map((i) => i.text), ['What is here?', ANSWER]); assert.deepEqual(conversation([omp()].flatMap(READ.omp)).map((i) => i.text), ['Catch me up']);
assert.equal(appOf({ foreground: { argv: ['/opt/homebrew/bin/omp'] } }), 'omp'); assert.equal(buildMessage({ words: 'Hi', skill: true, app: 'omp' }), '/skill:yolasso-converse Hi');

const call = (status) => ({ type: 'gemini', id: 'g', content: 'Let me look.', toolCalls: [{ id: 'c', name: 'run_shell_command', args: { command: 'ls', description: 'List the files' }, status }] });
assert.deepEqual(kinds('gemini', [
  { sessionId: 's', startTime: 'x' }, { $set: {} }, { type: 'user', id: 'u', content: [{ text: 'What is here?' }] }, { type: 'gemini', id: 'g', content: 'Let me look.' }, call('scheduled'), call('success'),
  { type: 'user', content: [{ functionResponse: { response: { output: 'a' } } }] }, { type: 'info', content: 'Request cancelled.' }, { type: 'gemini', id: 'h', content: ANSWER },
]), ['you What is here?', 'say Let me look.', 'do run_shell_command: List the files\nls', `say ${ANSWER}`]);

assert.deepEqual(kinds('qwen-code', [
  { type: 'user', message: { parts: [{ text: 'What is here?' }] } }, { type: 'system', subtype: 'ui_telemetry' },
  { type: 'assistant', uuid: 'q', message: { parts: [{ text: 'hm', thought: true }, { text: 'Let me look.' }, { functionCall: { id: 'c', name: 'shell', args: { command: 'ls' } } }] } },
  { type: 'tool_result', message: { parts: [{ functionResponse: { response: { output: 'a\nb' } } }] } }, { type: 'assistant', uuid: 'r', message: { parts: [{ text: ANSWER }] } },
]), [...expected('shell\nls'), `say ${ANSWER}`]);

const state = { input: { command: 'ls' } }, text = (t) => ({ type: 'text', text: t });
assert.deepEqual(kinds('opencode', [      // version 1, then 2
  { id: '1', type: 'user', data: {}, parts: [text('What is here?')] }, { id: '2', type: 'assistant', data: { finish: 'tool-calls' }, parts: [{ type: 'step-start' }, { type: 'tool', tool: 'bash', callID: 'c', state }] }, { id: '3', type: 'assistant', data: { finish: 'stop' }, parts: [text(ANSWER)] },
  { id: '4', type: 'user', data: { text: 'And now?' }, parts: [] }, { id: '5', type: 'assistant', data: { finish: 'tool-calls' }, parts: [{ type: 'tool', name: 'shell', id: 'd', state }] }, { id: '6', type: 'idle', data: { outcome: 'succeeded' }, parts: [] },
]), ['you What is here?', 'do bash\nls', `say ${ANSWER}`, 'end', 'you And now?', 'do shell\nls', 'end']);

// Who's in a terminal, how it's doing, and what its title says.
const gemini = { title: '✦  Working… (w)  ', foreground: { argv: ['node', '/x/bin/gemini', '--yolo'] } };
assert.equal(appOf(gemini), 'gemini'); assert.equal(statusOf(gemini), 'working'); assert.equal(titleOf(gemini), '');
assert.equal(appOf({ status: { app: 'something-new', state: 'idle' } }), 'something-new');
assert.equal(appOf({ foreground: { argv: ['vim', 'notes'] } }), ''); assert.equal(appOf({ foreground: { argv: ['/bin/zsh', '-l'] } }), '');
assert.equal(titleOf({ status: { app: 'codex' }, title: 'What is here? | work' }), 'What is here?');
const chats = [{ id: 'old', began: 100, touched: 900 }, { id: 'new', began: 500, touched: 600 }];
assert.equal(likeliest(chats, 490, true).id, 'old'); assert.equal(likeliest(chats, 490, false).id, 'new'); assert.equal(likeliest([], 1, true), null);

// The conversation: only what was said through Yo Lasso, with its final answer.
const cmd = (args) => ({ type: 'user', message: { content: `<command-message>lasso-converse</command-message>\n<command-name>/lasso-converse</command-name>\n<command-args>${args}</command-args>` } });
const says = (t) => ({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } }), user = (t) => ({ type: 'user', message: { content: t } }), end = { kind: 'end' };
const claude = [user('Typed at the desk'), says('A long answer'), end, cmd('Did it work?'), says('Checking.'), says('Yes, all of it.'), end, says('Looking.'), says('Later news.'), end, says('[lasso: nothing new]'), end, says('Not over yet'), cmd(''), says('All done.'), end, user(`Plain way\n\n${ALOUD}`), says('Sure.'), end,
  { type: 'attachment', attachment: { type: 'queued_command', prompt: '/yolasso-converse And this?' } }, says('That too.'), user('<task-notification>x</task-notification>')].flatMap((e) => (e.kind ? [e] : watchItems(e)));
assert.deepEqual(conversation(claude).map((i) => i.text), ['Did it work?', 'Yes, all of it.', 'Later news.', 'Catch me up', 'All done.', 'Plain way', 'Sure.', 'And this?', 'That too.']);
assert.deepEqual(conversation(claude).map((i) => !!i.late).indexOf(true), 2);
// Following it for the Mac's bar (agents.mjs follow), on a long, tool-heavy chat shaped like a real Claude Code one: 150 turns of
// yours, each with tool calls and results, and ones it took on its own after a helper finished. The first line has its last 20
// messages and no news; until 0.8.6 such a chat killed the follower at once, and the bar opened with no messages at all.
{
  const tool = (n) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id: `tu${n}`, name: 'Bash', input: { command: `node checks/run.mjs ${n}` } }] } });
  const result = (n) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: `tu${n}`, content: 'ok\n'.repeat(40) }] } });
  const lines = []; for (let n = 0; n < 150; n++) {
    lines.push(cmd(`Step ${n}: what's next?`), says('Looking.'), tool(n), result(n), tool(n + 1000), result(n + 1000), says(`Step ${n} is done.`), end);
    if (n % 7 === 3) lines.push(user('<task-notification>helper finished</task-notification>'), says(`Helper ${n} finished: all green.`), end);
  }
  const items = conversation(lines.flatMap((e) => (e.kind ? [e] : watchItems(e)))).map((i, k) => ({ ...i, ...(i.late && { id: `late${k}` }) }));
  assert.ok(items.length > 300 && items.some((i) => i.late), 'long, with news of its own');
  const r = { id: 'chat-1', at: 5, items: items.slice(-60), said: 'Step 149 is done.' };
  const first = followed({}, r);
  assert.equal(first.line.chat.length, 20); assert.ok(first.line.chat.some((i) => i.kind === 'you') && first.line.chat.some((i) => i.kind === 'say'));
  assert.equal(first.line.chat.at(-1).text, 'Step 149 is done.'); assert.deepEqual(first.line.news, []);
  const more = { ...r, at: 6, items: [...r.items, { kind: 'say', text: 'Helper 150 finished.', late: true, id: 'late-new' }].slice(-60) };
  const second = followed(first.was, more); assert.deepEqual(second.line.news, ['Helper 150 finished.']);
  assert.deepEqual(followed(second.was, more).line.news, [], 'told once');
  assert.deepEqual(followed(first.was, null), { line: null, was: first.was }, 'no answer: wait');
  const lined = followed({}, { id: 'c', at: 1, said: '', items: [{ kind: 'answer', text: 'Ship it', question: 'Ship it now?', at: 5 }, { kind: 'outside', text: 'Add it', more: ['You: Add it'], turns: 1, messages: 2, summary: 'Added it.', from: 6, at: 6, to: 7 }] });
  assert.deepEqual(lined.line.chat, [{ kind: 'answer', text: 'Ship it', at: 5, question: 'Ship it now?' }, { kind: 'outside', text: 'Add it', at: 6, messages: 2, summary: 'Added it.' }], 'the bar gets the phone\'s lines (0.8.7)');
}
// The phone's lines (`lines`): what you answered it, and one line for each stretch typed straight into its terminal.
{
  const T = Date.parse('2026-12-24T10:00:00Z'), at = (n) => ({ timestamp: new Date(T + n * 1000).toISOString() }), read = (e) => (e.kind ? [e] : [...watchItems(e).map((i) => ({ ...i, ...(e.timestamp && { at: Date.parse(e.timestamp) }) })), ...linesOf(e)]);
  const ask = { type: 'assistant', message: { content: [{ type: 'text', text: 'One thing first.' }, { type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Ship it now?', options: [] }] } }] } };
  const picked = { type: 'user', uuid: 'u9', ...at(3), message: { content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'Your questions have been answered: "Ship it now?"="Ship it". You can now continue.' }] }, toolUseResult: { questions: [{ question: 'Ship it now?' }], answers: { 'Ship it now?': 'Ship it' } } };
  const chat = [cmd('Ready?'), ask, picked, { ...says('Shipped.'), ...at(4) }, end,
    { ...user('Add the @ switcher to iOS\nand test it'), ...at(10) }, says('Working.'), { ...says('Added the @ switcher. Tests pass.'), ...at(20) }, end,
    { ...user('Now ship Mac 0.8.5'), ...at(30) }, { ...says('Shipped Mac 0.8.5! Notarized too.'), ...at(40) }, end, user('[Request interrupted by user]'),
    { type: 'system', subtype: 'away_summary', uuid: 'r1', content: 'Added the @ switcher and shipped Mac 0.8.5. (turn off recaps in /config)', ...at(50) },
    cmd('What happened?'), says('Two things.'), end, { type: 'system', subtype: 'away_summary', uuid: 'r2', content: 'Not about a stretch.', ...at(60) }].flatMap(read);
  assert.deepEqual(conversation(chat).map((i) => i.kind), ['you', 'say', 'you', 'say'], 'without lines: as before');
  const lined = conversation(chat, false, true);
  assert.deepEqual(lined.map((i) => i.kind), ['you', 'say', 'answer', 'say', 'outside', 'you', 'say']);
  assert.deepEqual(lined[2], { kind: 'answer', text: 'Ship it', question: 'Ship it now?', at: T + 3000 });
  assert.deepEqual(lined[4], { kind: 'outside', text: 'Add the @ switcher to iOS; Now ship Mac 0.8.5', more: ['You: Add the @ switcher to iOS', '→ Added the @ switcher.', 'You: Now ship Mac 0.8.5', '→ Shipped Mac 0.8.5!'], turns: 2, messages: 4, summary: 'Added the @ switcher and shipped Mac 0.8.5.', from: T + 10000, at: T + 10000, to: T + 40000 });
  assert.deepEqual(linesOf({ ...picked, toolUseResult: 'User declined to answer' }), [], 'declined: no line');
  assert.deepEqual(linesOf({ ...picked, isSidechain: true }), [], 'a helper of its own: not yours');
  assert.deepEqual(linesOf({ type: 'system', subtype: 'away_summary', content: 'x', isSidechain: true }), [], 'a helper\'s recap: not shown');
  assert.equal(conversation([{ ...user('Typed'), ...at(1) }, says('Ok.'), end, { kind: 'recap', text: 'Old recap' }, { kind: 'recap', text: 'Newer recap' }].flatMap(read), false, true)[0].summary, 'Newer recap', 'the latest');
  const many = outsideOf({ turns: Array.from({ length: 6 }, (_, n) => ({ you: `Turn ${n}`, say: '' })) });
  assert.equal(many.text, 'Turn 0; Turn 1 and 4 more'); assert.equal(many.more[0], '…and 2 turns before'); assert.equal(many.more.length, 5);
}
// When each was said (0.8): the chat's own time, an answer's from its last words, a command's too; none when it doesn't say.
{
  const T = Date.parse('2026-12-23T20:07:00Z'), t = (n) => T + n * 1000;
  const said = conversation([{ kind: 'you', text: 'Hi', aloud: true, at: t(0) }, { kind: 'say', text: 'Let me', at: t(2) }, { kind: 'say', text: 'Hello.', at: t(5) }, { kind: 'end' }, { kind: 'command', name: 'compact', args: '', text: '/compact', at: t(9) }, { kind: 'you', text: 'Old', aloud: true }]);
  assert.deepEqual(said.map((i) => i.at), [t(0), t(5), t(9), undefined]);
  assert.deepEqual(atOf({ timestamp: '2026-12-23T20:07:00.000Z' }), { at: T }); assert.deepEqual(atOf({}), {}); assert.deepEqual(atOf({ timestamp: 'soon' }), {});
}
assert.deepEqual(conversation([msg('user', 'typed'), msg('assistant', 'long'), msg('user', `Hi\n\n${ALOUD}`), msg('assistant', 'Hello.')].flatMap(READ.codex)).map((i) => i.text), ['Hi', 'Hello.']);

// Hearing a reply again, from the log: the same words as the first time, without its tags.
for (const t of ['Sure, moving you. [lasso: agent calendar] [lasso: voice Miles here]', 'One. Two.\n\n' + 'A long sentence about **the build**, which took 212 seconds. '.repeat(30)]) {
  const [, again] = conversation([cmd('x'), says(t), end].flatMap((e) => (e.kind ? [e] : watchItems(e)))); assert.equal(spoken(again.text), spoken(unmark(t))); assert.ok(!/lasso:/.test(again.text));
}
// Not yet an answer that may still change; the answer to what you said before, and news from a turn that's over, do count.
const whole = (...l) => conversation(l.flatMap((e) => (e.kind ? [e] : watchItems(e))), true).map((i) => i.text);
assert.deepEqual(whole(cmd('One?'), says('Looking.')), ['One?']); assert.deepEqual(whole(cmd('One?'), says('1'), end, says('News so far')), ['One?', '1']); assert.deepEqual(whole(cmd('One?'), says('1'), cmd('Two?'), says('2'), end), ['One?', '1', 'Two?', '2']);

// The list is in the order of the Herdr window.
const row = (terminal, machine, space, name) => ({ terminal, machine, space, name }), pane = (...t) => [{ terminals: t.map((terminal) => ({ terminal })) }];
const mixed = [row('b/t2', 'b', 'x', 'a'), row('t9', '', 'two', 'no pane'), row('t1', '', 'one', 'z'), row('c/t1', 'c', '', 'other'), row('b/t1', 'b', 'old name', 'z'), row('t2', '', 'two', 'a'), row('t3', '', 'one', 'b')];
const spaces = [{ name: 'two', machine: null, tabs: pane('t2') }, { name: 'one', machine: null, tabs: [...pane('t1'), ...pane('t3')] }, { name: 'x', machine: 'b', tabs: pane('b/t1', 'b/t2') }];
assert.deepEqual(inOrder(mixed, spaces).map((a) => a.terminal), ['t2', 't9', 't1', 't3', 'b/t1', 'b/t2', 'c/t1']);
assert.deepEqual(inOrder(mixed).map((a) => a.terminal), ['t3', 't1', 't2', 't9', 'b/t1', 'b/t2', 'c/t1']);

// Moving to another agent.
assert.deepEqual(tagsIn('Sure. [lasso: agent calendar on server] [lasso: voice Miles]'), [{ what: 'agent', to: 'calendar on server' }, { what: 'voice', to: 'Miles' }]);
assert.deepEqual(tagsIn('[lasso: voice default here]\nBack to the default.'), [{ what: 'voice', to: 'default here' }]); assert.equal(unmark('[lasso: voice default here]\nBack to the default.'), 'Back to the default.'); assert.equal(tagsIn('[lasso: agents]').length, 1);
assert.equal(unmark('Sure, moving you. [lasso: agent x]\n'), 'Sure, moving you.'); assert.deepEqual(tagsIn('Write [lasso: agent x] at the end.'), []); assert.deepEqual(tagsIn('No. [lasso: key F5]'), []);
// Only written about, at the start of a sentence or in a list: shown as it is, and nothing happens.
for (const t of ['[lasso: agents] lists your agents.', '[lasso: voice Miles] [lasso: updates on], for example.', 'The tags:\n- [lasso: agents]\n- [lasso: updates on]', 'Use `[lasso: updates on]`']) { assert.deepEqual(tagsIn(t), [], t); assert.equal(unmark(t), t); }
assert.deepEqual(tagsIn('[lasso: voice Miles here] Sure.\n[lasso: updates on]').length, 2);
assert.ok(isAloud(`hi\n\n${ALOUD}`)); assert.equal(`hi ${ALOUD} x`.replace(NOTE, ''), 'hi  x');
const herd = [row('t1', '', 'main', 'trading'), row('t2', '', 'main', 'box main manager'), row('t3', '', 'main', 'site manager'), row('b/t1', 'server-1', 'main', 'notes apps'), row('b/t2', 'server-1', 'app', 'calendar'), row('b/t3', 'server-1', 'main', 'calendar'), row('b/t4', 'server-1', 'app', 'discovery cleanup')];
for (const [want, got] of [['trading', 't1'], ['the notes app', 'b/t1'], ['Notes agent on server 1', 'b/t1'], ['calendar', 'b/t2 b/t3'], ['calendar in app', 'b/t2'], ['discovery clean up', 'b/t4'], ['discovery', 'b/t4'], ['manager', 't3'], ['box manager', 't2'], ['tradeing', 't1'], ['weather', ''], ['the agent', ''], ['main', 't2']])
  assert.equal(meant(herd, want).map((a) => a.terminal).join(' '), got, want);
// The one last active, the one that needs you, with or without a place, and the list an agent can ask for.
const now = 1e12, doing = (a, status, since, active, name = a.name) => ({ ...a, name, status, since, active });
const busy = [doing(herd[0], 'idle', 5, now - 60e3 * 5), doing(herd[3], 'blocked', 9, 80), doing(herd[4], 'blocked', 3, 70), doing(herd[5], 'working', 1, 90)];
for (const [want, got] of [['latest', 't1'], ['the latest agent on server 1', 'b/t3'], ['most recent one', 't1'], ['needs me', 'b/t2'], ['whoever needs me in main', 'b/t1'], ['needs me on the mac', ''], ['latest on the moon', ''], ['trading', 't1']])
  assert.equal(find(busy, want).who.map((a) => a.terminal).join(), got, want);
assert.equal(find(busy, 'needs me on the mac').none, 'Nobody needs you right now there.'); assert.equal(find([...busy, doing(herd[1], 'idle', 1, 1, 'latest')], 'latest').who[0].terminal, 't2');
const list = listFor(busy, 't1', new Map([['t1', now - 60e3 * 2]]), now); assert.match(list, /- trading \(you\) \| main, this app's computer \| idle \| 5 min ago \| 2 min ago\n- notes apps \| main, server-1 \| needs the user \| .* \| not lately/);
assert.deepEqual(tagsIn('[lasso: agents]'), [{ what: 'agents', to: '' }]);
// Talk back, also by its old name: both reach the Mac and the phone as the same thing.
for (const on of ['on', 'off']) for (const name of ['talk back', 'Talk back', 'talkback', 'conversation']) assert.deepEqual(tagsIn(`Sure. [lasso: ${name} ${on}]`), [{ what: 'conversation', to: on }], name);
assert.ok(ALOUD.length < 400 && ALOUD.includes('skills/yolasso-converse/SKILL.md')); assert.ok(buildMessage({ words: 'Hi', app: 'claude-code' }).includes('~/.claude/skills/yolasso-converse')); assert.equal(`x ${ALOUD.replace('.agents/', '.claude/')} y`.replace(NOTE, ''), 'x  y'); assert.equal(buildMessage({ words: 'Hi', skill: true }), '/yolasso-converse Hi'); assert.equal(buildMessage({ words: 'Hi' }), `Hi\n\n${ALOUD}`);
assert.deepEqual(conversation([cmd('Who is there?'), says('Let me look. [lasso: agents]'), end, user(`\n\n<pasted_content id="1">\n${list}\n</pasted_content>`), says('Three of them.'), end, says('And news.'), end].flatMap((e) => (e.kind ? [e] : watchItems(e)))).map((i) => i.text), ['Who is there?', 'Three of them.', 'And news.']);

// Where you are: the tag, the message the agent gets, and its line in the conversation.
assert.deepEqual(tagsIn('[lasso: location]'), [{ what: 'location', to: '' }]); assert.deepEqual(tagsIn('Sure. [lasso: location off]'), [{ what: 'location', to: 'off' }]); assert.equal(unmark('Let me see. [lasso: location]'), 'Let me see.');
assert.deepEqual(tagsIn('Use [lasso: location] for that.'), []);
const here = locationFor('123 Main St, Springfield, IL · within 20 m · 1:52 PM'); assert.ok(here.startsWith('From the Yo Lasso app, not from the user. (Location: 123 Main St, Springfield, IL · within 20 m · 1:52 PM) '));
assert.match(locationFor('Location: a (b)\nc'), /\(Location: a b c\)/); assert.match(locationFor(''), /\(Location: unavailable\)/); assert.match(locationFor(NO_PHONE), /ask again in the Yo Lasso iPhone app/);
assert.deepEqual(watchItems(user(here)), [{ kind: 'location', text: 'Location: 123 Main St, Springfield, IL · within 20 m · 1:52 PM' }]);
assert.deepEqual(watchItems(user(`From the Yo Lasso app, not from the user. The 3 agents they have`)), [{ kind: 'app', text: '' }]);
assert.deepEqual(conversation([cmd('Where am I?'), says('[lasso: location]'), end, user(locationFor('not shared')), says('I can\'t see where you are.'), end].flatMap((e) => (e.kind ? [e] : watchItems(e)))).map((i) => `${i.kind}:${i.text}`),
  ['you:Where am I?', 'location:Location: not shared', "say:I can't see where you are."]);
assert.deepEqual(READ.pi({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: locationFor('Main St') }] } }), [{ kind: 'location', text: 'Location: Main St' }]);

// Rex's terminals, and addresses.
const rexed = (over) => ({ id: 'block:01a291af-895c-7357-9848-cc5007357e5a', label: 'shell', session: 'work', size: { columns: 90 }, title: { title: '✳ Fix the login' }, program: { foreground: { pid: 7, cwd: '/a', argv0: 'claude' } }, status: { records: {} }, resume: {}, ...over });
const old = shape(rexed(), '473e-1', 'mac mini (2)');
assert.equal(old.address, '473e-1/b01a291af-895c-7357-9848-cc5007357e5a'); assert.ok(isTerminal(old.address)); assert.equal(machineOf(old.address), '473e-1'); assert.equal(entry(old).machine, 'mac mini (2)');
assert.equal(appOf(old), 'claude-code'); assert.equal(old.foreground.pid, 7); assert.equal(old.title, 'Fix the login'); assert.equal(old.name, null);
const told = shape(rexed({ label: 'calendar', status: { records: [{ state: 'blocked', app: 'claude-code', owner: { pid: 9 }, updated_at: '2026-12-19T23:22:11-05:00' }] } }));
assert.equal(told.name, 'calendar'); assert.equal(told.foreground.pid, 9); assert.equal(statusOf(told), 'blocked'); assert.equal(machineOf(told.address), ''); assert.ok(told.status_ms > 0);
assert.equal(appOf(shape(rexed({ program: { foreground: { pid: 1, argv0: '-zsh' } } }))), ''); assert.equal(machineOf('server/t7'), 'server');
for (const t of ['t7', 'server/t7', told.address]) assert.ok(isTerminal(t)); for (const t of ['', 'x', 'b12', '../b01a291af-895c-7357-9848-cc5007357e5a', 'a b/t7', '-o/t7']) assert.ok(!isTerminal(t), t);
const twice = [{ name: 'calendar', space: 'beamy', machine: 'server' }, { name: 'calendar', space: 'beamy in Rex', machine: 'server', via: 'Rex' }];
assert.equal(meant(twice, 'calendar').length, 2); assert.equal(meant(twice, 'calendar in rex')[0].via, 'Rex'); assert.equal(meant(twice, 'calendar in rex').length, 1); assert.deepEqual(meant(twice, 'the calendar one in herdr'), [twice[0]]);
assert.equal(find([{ ...twice[1], name: 'harbor', machine: '' }], "harbor, beamy in Rex, this app's computer").who.length, 1);      // the way the list says it
// A name that's also a workspace's (2026-12-23: a new agent called general, beside trading in the workspace general). The agent's
// own name wins, and "on" or "in" a place narrows by workspace or computer, never stands for the agents in that workspace.
const rooms = [row('b1', '', 'general', 'trading'), row('b2', '', 'general', 'dev environments'), row('b3', '', 'default', 'general'), row('b4', 'server-1', 'work', 'general')];
for (const [want, got] of [['general', 'b3 b4'], ['general on default', 'b3'], ['general in default', 'b3'], ['general in work', 'b4'], ['general on server 1', 'b4'], ['the general agent on the server', 'b4'],
  ['general in general', ''], ['trading in general', 'b1'], ['trading on default', ''], ['dev environments in general', 'b2']])
  assert.equal(meant(rooms, want).map((a) => a.terminal).join(' '), got, want);
const moved = rooms.map((a) => (a.terminal === 'b3' ? { ...a, space: 'general' } : a));
assert.deepEqual(['general in general', 'general on general', 'general'].map((w) => meant(moved.slice(0, 3), w).map((a) => a.terminal).join()), ['b3', 'b3', 'b3']);
assert.equal(find(rooms, 'general in general').none, "I can't find an agent called general in general.");
// A Claude Code chat id, whole or 8+ characters of it, means that one session (2026-12-25: several sessions' chats are titled
// trading). A chat's title that's another agent's name still moves you to that agent, and says so.
const titled = [{ ...row('c1', '', 'general', 'trading'), chat: 'aaaa1111-2222-3333-4444-555555555555' }, { ...row('c2', '', 'yolasso', 'lasso'), chat: 'c0ffee12-3456-4789-abcd-ef0123456789', title: 'trading' }, { ...row('c3', '', 'x', 'calendar'), chat: '' }];
for (const [want, got] of [['c0ffee12', 'c2'], ['C0FFEE12-3456-4789-abcd-ef0123456789', 'c2'], ['c0ffee1', ''], ['aaaa1111', 'c1'], ['trading', 'c1'], ['deadbeef', '']]) assert.equal(find(titled, want).who.map((a) => a.terminal).join(' '), got, want);
assert.deepEqual(alsoTitled(titled, titled[0], 'trading').map((a) => a.terminal), ['c2']); assert.deepEqual(alsoTitled(titled, titled[2], 'calendar'), []); assert.deepEqual(alsoTitled(titled, titled[0], 'tradeing'), []);
assert.equal(entry({ address: 't9', title: '✳ Trading', status: { app: 'claude-code' } }).title, '✳ trading'); assert.equal(entry({ address: 't9', name: 'x', status: { app: 'codex' }, title: 'zsh' }).title, undefined);
// The same computer twice in Rex is one computer, with the name a person chose, and any of its ssh addresses.
const host = (id, label, endpoints, host_id) => ({ host: { id, label, endpoints, host_id } }), ts = 'box-rex.tail1.ts.net';
const told2 = { [`b ssh://me@box:2222`]: 'one' }, both = (label) => computers([host('a', label, [ts], 'one'), host('b', 'box-ssh', ['ssh://me@box:2222']), host('c', ts.replace('box', 'mini'), [ts.replace('box', 'mini')])], told2);
assert.deepEqual(both(ts).map((h) => [h.id, h.name, h.label, h.net, h.dest, h.port]), [['one', 'box-ssh', ts, true, 'me@box', '2222'], [undefined, 'mini-rex', 'mini-rex.tail1.ts.net', true, undefined, undefined]]);
assert.equal(both('my box')[0].name, 'my box'); assert.equal(both('my box')[0].id, 'one');
// Where a terminal is: the session, or the tab when everything is in Rex's first session.
for (const [session, window, is] of [['default', 'beamy', 'beamy'], ['default', 'Window 23130504', 'default'], ['work', 'agents', 'work'], [undefined, undefined, '']]) assert.equal(placeOf({ session, window }), is);

// Each agent's own command for our skill, and only the words after it.
for (const [app, is] of [['codex', '$yolasso-converse Hi'], ['qwen-code', '/yolasso-converse Hi'], ['kimi', '/skill:yolasso-converse Hi'], ['kimi-code', '/skill:yolasso-converse Hi'], ['pi', '/skill:yolasso-converse Hi'], ['omp', '/skill:yolasso-converse Hi'], ['gemini', '/yolasso:converse Hi'], ['opencode', '/yolasso-converse Hi'], ['claude-code', '/yolasso-converse Hi']]) {
  assert.equal(buildMessage({ words: 'Hi', skill: true, app }), is, app); assert.equal(buildMessage({ words: 'Hi', app }), `Hi\n\n${app === 'claude-code' ? ALOUD.replace('.agents/', '.claude/') : ALOUD}`, app);
}
assert.equal(buildMessage({ words: 'Hi', skill: true, app: 'aider' }), '/yolasso-converse Hi');
// What each one writes down for it: only the words, said aloud.
const MARK = '<!-- installed by yo-lasso; the app replaces this file when it updates -->';
for (const [s, is] of [['$yolasso-converse Hi there', 'Hi there'], ['/skill:yolasso-converse Hi', 'Hi'], ['/yolasso:converse Hi', 'Hi'], ['/yolasso-converse', ''], [`Base directory\n${MARK}\nrules\n<skill-args-file>x</skill-args-file>\n<skill-args>Hi</skill-args>\n`, 'Hi'],
  [`${MARK}\nrules\n\nWhat they said: Hi\nthere`, 'Hi\nthere'], [`${MARK}\nrules\n\nARGUMENTS: Hi`, 'Hi'], [`<skill name="yolasso-converse">\n${MARK}\nrules\n</skill>\n\nHi`, 'Hi'], ['Hi', null], ['/yolasso-conversely', null], [`${MARK} only`, null]]) assert.equal(wordsOf(s), is, s);
assert.deepEqual(READ['qwen-code']({ type: 'user', message: { parts: [{ text: `${MARK}\n<skill-args>What is here?</skill-args>` }] } }), [{ kind: 'you', text: 'What is here?', aloud: true }]);
assert.deepEqual(READ.codex(msg('user', '$yolasso-converse')), [{ kind: 'you', text: 'Catch me up', aloud: true }]); assert.deepEqual(READ.gemini({ type: 'user', content: 'Hi' }).map((i) => i.aloud), [undefined]);
// Files you sent: one line after your words, read back into the conversation's files and never shown. A path in our attachments
// folders counts, with its id; what this computer knows of it fills in the rest, and one it doesn't know is a card with its name.
const D = '/u/Library/Yo Lasso/attachments/2026-12-21', P = `${D}/AbCdEf012_-x-My chart.png`, V = `${D}/Zz9Zz9Zz9Zz9-clip.mov`, F = '/far/.yolasso/attachments/2026-12-20/QqQqQqQqQqQq-trades.csv';
const LINE = attachedLine([{ path: P }, { path: V, stills: [`${D}/Zz9Zz9Zz9Zz9-frame-1.jpg`, `${D}/Zz9Zz9Zz9Zz9-frame-2.jpg`] }, { path: F }]);
assert.equal(LINE, `(Attached: ${P}, ${V} (stills: ${D}/Zz9Zz9Zz9Zz9-frame-1.jpg, ${D}/Zz9Zz9Zz9Zz9-frame-2.jpg), ${F})`);
const knownHere = (id) => (id === 'AbCdEf012_-x' ? { name: 'My chart.png', kind: 'image', type: 'image/png', size: 12 } : null), seen = (s) => attachedIn(s, knownHere);
assert.deepEqual(seen(`Here it is\n\n${LINE}`), { text: 'Here it is', files: [{ id: 'AbCdEf012_-x', name: 'My chart.png', kind: 'image', type: 'image/png', size: 12 }, { id: 'Zz9Zz9Zz9Zz9', name: 'clip.mov', kind: 'video', type: 'video/quicktime', size: 0 }, { id: 'QqQqQqQqQqQq', name: 'trades.csv', kind: 'file', type: 'text/csv', size: 0 }] });
assert.deepEqual(pathsIn(`/yolasso-converse ${LINE}`).text, '/yolasso-converse'); assert.deepEqual(pathsIn(`Hi\n\n${LINE}\n\n${ALOUD}`).text, `Hi\n\n${ALOUD}`);
for (const t of ['(Attached: /etc/passwd)', 'Write (Attached: x) at the end', `I said ${LINE} in the middle of it`]) assert.deepEqual(pathsIn(t), { text: t, paths: [] }, t);
// Read back in each agent's chat: the words without the line, and the files.
const ids = (l) => l.map((i) => [i.kind, i.text, (i.files ?? []).map((f) => f.id).join(' ')].join('|'));
const sentWith = [cmd(`Here it is\n\n${LINE}`), says('A chart.'), end, cmd(LINE), says('Got them.'), end].flatMap((e) => (e.kind ? [e] : watchItems(e)));
assert.deepEqual(ids(conversation(sentWith)), ['you|Here it is|AbCdEf012_-x Zz9Zz9Zz9Zz9 QqQqQqQqQqQq', 'say|A chart.|', 'you||AbCdEf012_-x Zz9Zz9Zz9Zz9 QqQqQqQqQqQq', 'say|Got them.|']);
assert.deepEqual(ids(watchItems(user(`/yolasso-converse Look\n\n(Attached: ${P})`))), ['you|Look|AbCdEf012_-x']); assert.deepEqual(ids(watchItems(user(`Plain\n\n(Attached: ${P})\n\n${ALOUD}`))), ['you|Plain|AbCdEf012_-x']);
assert.deepEqual(ids(READ.codex(msg('user', `$yolasso-converse Look\n\n(Attached: ${P})`))), ['you|Look|AbCdEf012_-x']); assert.deepEqual(ids(READ.codex(msg('user', `(Attached: ${P})\n\n${ALOUD}`))), ['you||AbCdEf012_-x']);
assert.deepEqual(ids(READ['qwen-code']({ type: 'user', message: { parts: [{ text: `<!-- installed by yo-lasso; the app replaces this file when it updates -->\n<skill-args>Look\n\n(Attached: ${P})</skill-args>` }] } })), ['you|Look|AbCdEf012_-x']);
assert.equal(buildMessage({ words: 'Look', skill: true, attached: LINE }), `/yolasso-converse Look\n\n${LINE}`); assert.equal(buildMessage({ words: '', skill: true, attached: LINE }), `/yolasso-converse ${LINE}`);
assert.equal(buildMessage({ words: 'Look', attached: LINE, app: 'codex' }), `Look\n\n${LINE}\n\n${ALOUD}`);

// Claude Code: the whole skill (/start-yolasso-converse) once per stretch of a chat, then the short one (/yolasso-converse). A stretch
// ends with a compaction or an update to the skill. The lines are cut down from real ones.
const SK = '---\nname: start-yolasso-converse\ndescription: d\n---\n<!-- installed by yo-lasso; the app replaces this file when it updates -->\n\nThe rules.\n\n## Answer right away\n\nMore rules.\n';
const J = (e) => JSON.stringify(e), sent = (w, name = 'start-yolasso-converse') => J({ type: 'user', message: { role: 'user', content: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${w}</command-args>` } });
const loaded = (name = 'start-yolasso-converse', body = SK.split('---\n')[2]) => J({ type: 'user', isMeta: true, message: { role: 'user', content: [{ type: 'text', text: `Base directory for this skill: /home/u/.claude/skills/${name}\n\n${body}\n\nARGUMENTS: Hi` }] } });
const short = () => loaded('yolasso-converse', '<!-- installed by yo-lasso; the app replaces this file when it updates -->\nSpoken: follow /start-yolasso-converse.');
const compacted = [J({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted' }), J({ type: 'user', isCompactSummary: true, isVisibleInTranscriptOnly: true, message: { role: 'user', content: 'This session is being continued… Base directory for this skill: /x/yolasso-converse\nThe rules.' } })];
const skills = J({ type: 'attachment', attachment: { type: 'invoked_skills', skills: [{ name: 'start-yolasso-converse', content: SK }] } });
const typed = J(user('Typed at the desk')), tl = (...l) => l.join('\n') + '\n';
assert.equal(hasRules('', SK), null); assert.equal(hasRules(tl(typed, typed), SK), null);                           // first message: full (null: nothing either way)
assert.equal(hasRules(tl(typed, sent('Hi'), loaded()), SK), true);                                                  // after a full one: short
assert.equal(hasRules(tl(sent('Hi'), loaded(), typed, J(says('A long answer')), typed, sent('More', 'yolasso-converse'), short(), typed), SK), true);      // typed and short ones in between change nothing
assert.equal(hasRules(tl(sent('Hi', 'yolasso-converse'), loaded('yolasso-converse')), SK), true);                    // before the two skills, /yolasso-converse brought the whole one
assert.equal(hasRules(tl(short()), SK), null);                                                                      // a short one alone: look further back
assert.equal(hasRules(tl(sent('Hi'), loaded(), ...compacted, skills, typed, short()), SK), false);                  // compacted since: full
assert.equal(hasRules(tl(sent('Hi'), loaded(), ...compacted, sent('Again'), loaded()), SK), true);
assert.equal(hasRules(tl(sent('Hi'), loaded()), SK.replace('More rules.', 'New rules.')), false);                    // the skill changed: full
assert.equal(hasRules(tl(sent('Hi'), loaded(), J({ type: 'api-request-blob', message: { content: 'Base directory for this skill: /x/yolasso-converse\n## Answer right away' } })), SK), true);
assert.equal(hasRules(tl(J({ type: 'user', isMeta: true, message: { content: [{ type: 'text', text: 'Base directory for this skill: /x/other\n\nThe rules.\n\n## Answer right away\n\nMore rules.' }] } })), SK), null);
assert.equal(hasRules(loaded().slice(9) + '\n' + typed, SK), null);                                                 // cut off where reading began: look further back
assert.equal(hasRules(tl(sent('Hi'), loaded()), ''), false); assert.ok(NEAR < FAR && FAR <= 16 * 1024 * 1024);
assert.equal(buildMessage({ words: 'Hi', skill: true, app: 'claude-code' }), '/yolasso-converse Hi');
assert.equal(buildMessage({ words: 'Hi', skill: true, full: true, app: 'claude-code' }), '/start-yolasso-converse Hi');
assert.equal(buildMessage({ words: 'Hi', skill: false, full: true, app: 'claude-code' }), buildMessage({ words: 'Hi', app: 'claude-code' }));
assert.equal(buildMessage({ words: 'Hi', skill: true, full: true, app: 'codex' }), '$yolasso-converse Hi');
assert.equal(buildMessage({ words: 'Look', skill: true, full: true, attached: LINE, app: 'claude-code' }), `/start-yolasso-converse Look\n\n${LINE}`);
// Both are spoken, and the command isn't shown.
const startCmd = (args) => user(`<command-message>start-yolasso-converse</command-message>\n<command-name>/start-yolasso-converse</command-name>\n<command-args>${args}</command-args>`);
for (const s of ['/start-yolasso-converse Hi there', '/yolasso-converse Hi there', '/lasso-converse Hi there']) { assert.ok(isAloud(s), s); assert.equal(wordsOf(s), 'Hi there', s); }
assert.ok(!isAloud('/start-yolasso-conversely') && wordsOf('/start-yolasso-conversely') === null);
assert.deepEqual(watchItems(startCmd('Hi there')), [{ kind: 'you', text: 'Hi there', aloud: true }]); assert.deepEqual(watchItems(startCmd('')), [{ kind: 'you', text: 'Catch me up', aloud: true }]);
assert.deepEqual(watchItems({ type: 'attachment', attachment: { type: 'queued_command', prompt: '/start-yolasso-converse And this?' } }), [{ kind: 'you', text: 'And this?', aloud: true }]);
// Our command after the words, as plain text (a video sent 2026-12-24): still said through Yo Lasso, with its files. Words typed
// in the terminal that only mention it stay outside.
{
  const dir = '/Users/x/Library/Application Support/Yo Lasso/attachments/2026-12-24/', said = (content) => watchItems({ type: 'user', message: { role: 'user', content } });
  const [late] = said(`quick one. when you scroll down /start-yolasso-converse (Attached: ${dir}0y4fj287finl-ScreenRecording_1.mp4 (stills: ${dir}0y4fj287finl-frame-1.jpg))`);
  assert.deepEqual([late.kind, late.text, late.aloud, late.files?.length], ['you', 'quick one. when you scroll down', true, 1]);
  assert.deepEqual(said('hi there /yolasso-converse')[0], { kind: 'you', text: 'hi there', aloud: true });
  assert.equal(said('what does /yolasso-converse do when I send a video?')[0].aloud, undefined);
}
assert.deepEqual(watchItems(user(JSON.parse(short()).message.content)), []);                                         // the short skill's text isn't something you said
assert.deepEqual(ids(watchItems(startCmd(`Look\n\n(Attached: ${P})`))), ['you|Look|AbCdEf012_-x']); assert.deepEqual(ids(watchItems(startCmd(`(Attached: ${P})`))), ['you||AbCdEf012_-x']);
assert.deepEqual(ids(watchItems(user(`/start-yolasso-converse Look\n\n(Attached: ${P})`))), ['you|Look|AbCdEf012_-x']);
assert.deepEqual(conversation([startCmd('Did it work?'), says('Yes.'), end, user('Typed'), says('Long'), end, cmd('And now?'), says('Done.'), end].flatMap((e) => (e.kind ? [e] : watchItems(e)))).map((i) => i.text), ['Did it work?', 'Yes.', 'And now?', 'Done.']);
// Names that are safe in a path and in the line, and what kind each file is.
for (const [n, t, is] of [['a,b(c).png', '', 'a b c.png'], ['../x', 'image/jpeg', 'x.jpg'], ['photo', 'image/heic', 'photo.heic'], ['  .hidden', '', 'hidden'], ['Été 2026.PDF', '', 'Été 2026.PDF'], ['x'.repeat(200) + '.txt', '', 'x'.repeat(80) + '.txt']]) assert.equal(safeName(n, t), is, n);
for (const [n, t, is] of [['a.jpg', '', 'image'], ['a', 'video/mp4', 'video'], ['a.PDF', '', 'pdf'], ['a.bin', 'application/pdf', 'pdf'], ['a.mov', 'application/octet-stream', 'video'], ['a.zip', '', 'file']]) assert.equal(kindOf(typeFor(n, t), n), is, n);

// The files go in a made-up home: only for the agents there, never over a file that isn't ours, and then each agent knows its
// command, once it's there and ours, and for most only if it was there when the agent started. In another node, for its own home.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-chats-')), app = path.join(home, '.local/share/yolasso/helpers/skill');
try {
  fs.mkdirSync(app, { recursive: true }); fs.copyFileSync(new URL('../helpers/skill/SKILL.md', import.meta.url), path.join(app, 'SKILL.md')); fs.copyFileSync(new URL('../helpers/skill/brief.md', import.meta.url), path.join(app, 'brief.md'));
  for (const d of ['.gemini', '.qwen', '.config/opencode/commands']) fs.mkdirSync(path.join(home, d), { recursive: true });
  fs.writeFileSync(path.join(home, '.config/opencode/commands/mine.md'), 'my own');
  const child = `
    import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path';
    const page = await import(${JSON.stringify(new URL('../server/page.mjs', import.meta.url).href)}), { knowsSkill, COMMANDS } = await import(${JSON.stringify(new URL('../helpers/chats.mjs', import.meta.url).href)});
    const H = process.env.HOME, at = (f) => path.join(H, f), read = (f) => { try { return fs.readFileSync(at(f), 'utf8'); } catch { return null; } };
    page.teach();
    const skill = read('.agents/skills/yolasso-converse/SKILL.md'), toml = read('.gemini/commands/yolasso/converse.toml'), md = read('.config/opencode/commands/yolasso-converse.md');
    assert.ok(skill.includes('-lasso; the app replaces this file')); assert.equal(read('.claude/skills/yolasso-converse/SKILL.md'), null);      // no Claude Code here
    assert.match(toml, /^# installed by yo-lasso; the app replaces this file/); assert.match(toml, /\\nprompt = '''\\n<!-- installed by yo-lasso/); assert.match(toml, /\\n\\nWhat they said: \\{\\{args\\}\\}\\n'''\\n$/); assert.ok(!toml.includes('/yolasso-converse') && toml.split("'''").length === 3);
    assert.match(md, /^---\\ndescription: [^\\n]+\\n---\\n<!-- installed by yo-lasso/); assert.match(md, /What they said: \\$ARGUMENTS\\n$/); assert.ok(md.includes(skill.split('\\n---\\n')[1].trim())); assert.equal(read('.config/opencode/commands/mine.md'), 'my own');
    for (const [k, c] of Object.entries(COMMANDS)) assert.ok(c.command.endsWith('yolasso-converse') || k === 'gemini', k);
    // Someone's own file with our name stays theirs, and doesn't count.
    fs.writeFileSync(at('.gemini/commands/yolasso/converse.toml'), 'prompt = "mine"'); page.teach(); assert.equal(read('.gemini/commands/yolasso/converse.toml'), 'prompt = "mine"');
    const t = (app) => ({ address: 't1', status: { app }, foreground: { pid: process.pid } }), age = (f, ms) => fs.utimesSync(at(f), new Date(ms), new Date(ms));
    assert.equal(await knowsSkill(t('gemini')), false);
    fs.rmSync(at('.gemini/commands/yolasso/converse.toml')); page.teach();
    const long = Date.now() - 3600e3, late = Date.now() + 60e3;
    for (const f of ['.agents/skills/yolasso-converse/SKILL.md', '.gemini/commands/yolasso/converse.toml', '.config/opencode/commands/yolasso-converse.md']) age(f, long);
    for (const a of ['codex', 'qwen-code', 'kimi', 'kimi-code', 'pi', 'omp', 'gemini', 'opencode']) assert.equal(await knowsSkill(t(a)), true, a);
    for (const a of ['claude-code', 'aider', '']) assert.equal(await knowsSkill(t(a)), false, a);
    // Put there after the agent started: only the ones that look again know it.
    for (const f of ['.agents/skills/yolasso-converse/SKILL.md', '.gemini/commands/yolasso/converse.toml', '.config/opencode/commands/yolasso-converse.md']) age(f, late);
    for (const [a, is] of [['codex', true], ['qwen-code', true], ['kimi', true], ['pi', false], ['omp', false], ['gemini', false], ['opencode', false]]) assert.equal(await knowsSkill(t(a)), is, a + ' late');
    fs.rmSync(at('.agents/skills/yolasso-converse'), { recursive: true }); assert.equal(await knowsSkill(t('codex')), false);
    // Claude Code: the whole skill as start-yolasso-converse, the short one as yolasso-converse. Someone's own start-yolasso-converse stays.
    fs.mkdirSync(at('.claude')); page.teach();
    const whole = read('.claude/skills/start-yolasso-converse/SKILL.md'), brief = read('.claude/skills/yolasso-converse/SKILL.md'), full = fs.readFileSync(at('.local/share/yolasso/helpers/skill/SKILL.md'), 'utf8');
    assert.match(whole, /^---\\nname: start-yolasso-converse\\ndescription: [^\\n]+\\n---\\n/); assert.equal(whole.split('\\n---\\n')[1], full.split('\\n---\\n')[1]); assert.ok(whole.split('\\n')[2].length < full.split('\\n')[2].length);
    assert.equal(brief, fs.readFileSync(at('.local/share/yolasso/helpers/skill/brief.md'), 'utf8')); assert.match(brief, /^---\\nname: yolasso-converse\\n/); assert.ok(brief.includes('-lasso; the app replaces this file'));
    assert.ok(brief.split('\\n---\\n')[1].length < 400 && /start-yolasso-converse/.test(brief) && /40 words/.test(brief));
    assert.equal(read('.agents/skills/yolasso-converse/SKILL.md'), full);
    fs.writeFileSync(at('.claude/skills/start-yolasso-converse/SKILL.md'), 'mine'); page.teach(); assert.equal(read('.claude/skills/start-yolasso-converse/SKILL.md'), 'mine');
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', child], { env: { ...process.env, HOME: home }, stdio: 'inherit' });
} finally { fs.rmSync(home, { recursive: true, force: true }); }
console.log('ok');

// Finding a Claude Code terminal's chat when its program isn't Claude itself, or Claude writes no session notes.
{
  const { claudeIn, folderName } = await import('../helpers/agents.mjs');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'yl-claudein-')), was = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = base;
  const cwd = '/work/my app', chats = path.join(base, 'projects', folderName(cwd)), sessions = path.join(base, 'sessions');
  fs.mkdirSync(path.join(chats, 'old', 'subagents'), { recursive: true }); fs.mkdirSync(sessions);
  const put = (f, text, ago) => { fs.writeFileSync(f, text); const t = new Date(Date.now() - ago); fs.utimesSync(f, t, t); };
  put(path.join(chats, 'old.jsonl'), '{}', 60000); put(path.join(chats, 'new.jsonl'), '{}', 1000); put(path.join(chats, 'old', 'subagents', 'agent-a.jsonl'), '{}', 0);
  const term = (pid, app = 'claude-code') => ({ address: 't1', status: { app }, foreground: { pid, cwd, argv: ['zsh'] } });
  assert.equal(folderName('/Users/sam/my app'), '-Users-sam-my-app');
  // No notes at all: the newest chat in the folder, not a subagent's.
  assert.equal((await claudeIn(term(11))).file, path.join(chats, 'new.jsonl'));
  // Another app in that folder isn't given Claude's chat.
  assert.equal(await claudeIn(term(11, 'codex')), null);
  // A wrapper's pid: the one session note for this folder.
  put(path.join(sessions, '22.json'), JSON.stringify({ pid: 22, sessionId: 'old', cwd }), 0);
  assert.equal((await claudeIn(term(11))).file, path.join(chats, 'old.jsonl'));
  // Its own pid still wins.
  put(path.join(sessions, '33.json'), JSON.stringify({ pid: 33, sessionId: 'new', cwd }), 0);
  assert.equal((await claudeIn(term(33))).file, path.join(chats, 'new.jsonl'));
  // Two sessions in the folder and a pid that's neither: no guessing.
  assert.equal(await claudeIn(term(11)), null);
  // …unless one is a program the terminal's program started: here this check is the wrapper and `sleep` the Claude.
  const { spawn } = await import('node:child_process'), kid = spawn('sleep', ['10']);
  put(path.join(sessions, `${kid.pid}.json`), JSON.stringify({ pid: kid.pid, sessionId: 'old', cwd: '/elsewhere' }), 0);
  assert.equal((await claudeIn(term(process.pid))).file, path.join(chats, 'old.jsonl'));
  kid.kill();
  // Claude Code goes on in a new file (a compaction, a fork, --resume): its first lines say which chat it carries on from.
  const { derivedFrom, carriedOn } = await import('../helpers/agents.mjs');
  const from = (id, ...was) => JSON.stringify({ type: 'derived-from', v: 1, sessionId: id, sessions: was.map(([w, via]) => ({ type: 'claude_code_session', id: w, via })) });
  const head = (id, ...was) => [JSON.stringify({ type: 'custom-title', customTitle: 'x', sessionId: id }), from(id, ...was), JSON.stringify({ type: 'system', subtype: 'compact_boundary', sessionId: id })].join('\n') + '\n';
  assert.deepEqual(derivedFrom(head('n', ['o', 'compact'], ['o', 'fork'], ['o', 'resume']), 'n'), ['o']);
  assert.deepEqual(derivedFrom(from('o', ['o', 'compact']), 'o'), []);      // compacted within its own file
  const chat = (id, head, touched, born = touched) => ({ file: path.join(chats, id + '.jsonl'), head, touched, born });
  const now = Date.now();
  assert.deepEqual(carriedOn({ id: 'o', touched: now - 9000 }, [chat('o', from('o', ['o', 'compact']), now - 9000), chat('n', head('n', ['o', 'resume']), now, now - 8000)]).map((c) => c.id), ['n']);
  assert.deepEqual(carriedOn({ id: 'o', touched: now - 9000 }, [chat('n', head('n', ['o', 'fork']), now - 1000, now - 8000), chat('m', head('m', ['n', 'compact']), now)]).map((c) => c.id), ['n', 'm']);      // step by step
  assert.deepEqual(carriedOn({ id: 'o', touched: now }, [chat('n', head('n', ['o', 'fork']), now, now - 5 * 60e3)]), []);      // the old one still goes on: a fork of it, not where it went
  assert.deepEqual(carriedOn({ id: 'o', touched: now - 9000 }, [chat('n', head('n', ['o', 'fork']), now)], new Set(['n'])), []);      // another Claude is in it
  {
    // Parked: the terminal's Claude handed the chat to a background job, which goes on in a new file. Its note still names the old one.
    const started = now - 10 * 60e3;
    put(path.join(chats, 'p-old.jsonl'), '{}\n', 60000); put(path.join(chats, 'job1-new.jsonl'), head('job1-new', ['p-old', 'compact'], ['p-old', 'fork'], ['p-old', 'resume']), 0);
    put(path.join(sessions, '44.json'), JSON.stringify({ pid: 44, sessionId: 'p-old', cwd, startedAt: started, status: 'idle', parkedJobId: 'job1' }), 0);
    put(path.join(sessions, '45.json'), JSON.stringify({ pid: 45, sessionId: 'job1-new', cwd, startedAt: started + 5000, status: 'busy', kind: 'bg', jobId: 'job1' }), 0);
    const c = await claudeIn(term(44));
    assert.deepEqual([c.id, c.file, c.status, c.was, c.parked], ['job1-new', path.join(chats, 'job1-new.jsonl'), 'busy', ['p-old'], true]);
    // Its status is the job's, not what the terminal says: busy is working, idle is done, whatever Rex has for the pane.
    const { claudeStatus } = await import('../helpers/agents.mjs'), { askingNow } = await import('../helpers/prompts.mjs');
    for (const shown of ['idle', 'working', 'blocked', undefined]) assert.equal(claudeStatus(shown, c), 'working', `busy, shown ${shown}`);
    put(path.join(sessions, '45.json'), JSON.stringify({ pid: 45, sessionId: 'job1-new', cwd, startedAt: started + 5000, status: 'idle', statusUpdatedAt: now - 3000, kind: 'bg', jobId: 'job1' }), 0);
    const idle = await claudeIn(term(44));
    assert.deepEqual([idle.status, idle.statusAt, claudeStatus('working', idle), claudeStatus('blocked', idle), claudeStatus('idle', idle)], ['idle', now - 3000, 'done', 'done', 'idle']);
    // Stopped on a question in the job's chat: it needs you, busy or not. Once answered, it doesn't.
    const ask = JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which one?', header: 'Pick', multiSelect: false, options: [{ label: 'A' }, { label: 'B' }] }] } }] } });
    const answered = JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'A' }] } });
    assert.equal(claudeStatus('working', c, !!askingNow(ask)), 'blocked'); assert.equal(claudeStatus('idle', idle, !!askingNow(ask)), 'blocked');
    assert.equal(claudeStatus('working', c, !!askingNow([ask, answered].join('\n'))), 'working');
    // The same for a Claude that isn't parked: its question counts even when Rex says it's working; otherwise Rex stands.
    assert.equal(claudeStatus('working', { status: 'busy' }, !!askingNow(ask)), 'blocked');
    for (const shown of ['working', 'idle', 'done', 'blocked']) assert.equal(claudeStatus(shown, { status: 'idle' }, !!askingNow([ask, answered].join('\n'))), shown);
    assert.equal(claudeStatus('working', null), 'working');
    // A job that says something else (waiting on you) needs you; with no word, the terminal's status stands.
    // Not parked, a note that says it waits on a permission prompt needs you though Rex says it's working (a background agent's prompt).
    for (const shown of ['working', 'idle', 'done']) assert.equal(claudeStatus(shown, { status: 'waiting' }), 'blocked', shown);
    assert.equal(claudeStatus('working', { status: 'busy' }), 'working');
    // Not parked, its note saying busy is working before Rex says so (a turn of 10 s, 2026-12-26); a terminal that needs you still does.
    for (const shown of ['idle', 'done', undefined]) assert.equal(claudeStatus(shown, { status: 'busy' }), 'working', `busy, shown ${shown}`);
    assert.equal(claudeStatus('blocked', { status: 'busy' }), 'blocked');
    { const { stateWith } = await import('../helpers/agents.mjs'), t = { address: 't9', status: { app: 'claude-code', state: 'idle' }, status_ms: 5 };
      assert.deepEqual(stateWith(t, { status: 'busy', statusAt: 9 }, null, null), { status: 'working', since: 9 }, 'since its note said so');
      assert.deepEqual(stateWith({ ...t, status: { app: 'claude-code', state: 'working' } }, { status: 'busy', statusAt: 9 }, null, null), { status: 'working', since: 5 });
      assert.deepEqual(stateWith(t, { status: 'idle', statusAt: 9 }, null, null), { status: 'idle', since: 5 }); }
    assert.equal(claudeStatus('working', { parked: true, status: 'waiting' }), 'blocked'); assert.equal(claudeStatus('idle', { parked: true }), 'idle');
    // The list takes it over the terminal's: the status and since when.
    assert.deepEqual([entry({ address: 't9', status: { app: 'claude-code', state: 'working' }, status_ms: 5 }, '', 0, '', { status: 'done', since: 7 })].map((e) => [e.status, e.since]), [['done', 7]]);
    put(path.join(sessions, '45.json'), JSON.stringify({ pid: 45, sessionId: 'job1-new', cwd, startedAt: started + 5000, status: 'busy', kind: 'bg', jobId: 'job1' }), 0);
    // Its note names the old chat and nothing says where it went, but a newer chat in the folder carries on from it: that one.
    put(path.join(chats, 'r-old.jsonl'), '{}\n', 90000); put(path.join(chats, 'r-new.jsonl'), head('r-new', ['r-old', 'resume']), 0);
    put(path.join(sessions, '46.json'), JSON.stringify({ pid: 46, sessionId: 'r-old', cwd, startedAt: started }), 0);
    assert.deepEqual(await claudeIn(term(46)).then((c) => [c.id, c.was]), ['r-new', ['r-old']]);
    // …unless another Claude is in that one: a fork someone opened elsewhere stays theirs.
    put(path.join(chats, 'f-old.jsonl'), '{}\n', 90000); put(path.join(chats, 'f-new.jsonl'), head('f-new', ['f-old', 'fork']), 0);
    put(path.join(sessions, '47.json'), JSON.stringify({ pid: 47, sessionId: 'f-old', cwd, startedAt: started }), 0);
    put(path.join(sessions, '48.json'), JSON.stringify({ pid: 48, sessionId: 'f-new', cwd, startedAt: started }), 0);
    assert.deepEqual(await claudeIn(term(47)).then((c) => [c.id, c.was]), ['f-old', undefined]);
    // The new file starts with a compaction: the whole skill isn't in mind there, so it goes again.
    assert.equal(hasRules(head('job1-new', ['p-old', 'compact']), 'x'), false);
  }
  const { below } = await import('../helpers/places.mjs');
  assert.deepEqual(below('  1     0\n 10     1\n 11    10\n 12    11\n 20     1', 10), [11, 12]);
  fs.rmSync(base, { recursive: true }); if (was === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = was;
}

// Slash commands you sent (/compact, /clear, a skill): a line of their own, {kind: 'command'}, in the watch and the conversation.
// Our own skill stays your words, and what a command prints (<local-command-stdout>) isn't shown.
{
  const sent = (name, args = '') => user(`<command-name>/${name}</command-name>\n            <command-message>${name}</command-message>\n            <command-args>${args}</command-args>`);
  const out = user('<local-command-stdout>Compacted. ctrl+o to see full summary</local-command-stdout>'), caveat = user('<local-command-caveat>Caveat: …</local-command-caveat>');
  const skillText = { type: 'user', isMeta: true, message: { content: [{ type: 'text', text: 'Base directory for this skill: /x/tldr\n\n# TL;DR' }] } };
  assert.deepEqual(watchItems(sent('compact')), [{ kind: 'command', name: 'compact', args: '', text: '/compact' }]);
  assert.deepEqual(watchItems(sent('tldr', 'the last answer')), [{ kind: 'command', name: 'tldr', args: 'the last answer', text: '/tldr the last answer' }]);
  assert.deepEqual(watchItems(sent('cf:workers')), [{ kind: 'command', name: 'cf:workers', args: '', text: '/cf:workers' }], "a plugin's");
  assert.deepEqual([out, caveat, skillText].flatMap(watchItems), [], 'its output and the skill text: not shown');
  assert.equal(commandOf('<command-message>yolasso-converse</command-message>\n<command-name>/yolasso-converse</command-name>\n<command-args>Hi</command-args>'), null, 'ours');
  assert.equal(commandOf('<command-name>/start-yolasso-converse</command-name><command-args>Hi</command-args>'), null, 'ours, the whole one');
  assert.equal(commandOf('just words'), null);
  const chat = [cmd('Did it work?'), says('Yes.'), end, sent('tldr', 'x'), skillText, says('- a brief'), end, caveat, sent('compact'), out, sent('clear'), user('<command-name>/start-yolasso-converse</command-name>\n<command-args>And now?</command-args>'), says('Fresh.'), end]
    .flatMap((e) => (e.kind ? [e] : watchItems(e)));
  assert.deepEqual(conversation(chat).map((i) => `${i.kind} ${i.text}`), ['you Did it work?', 'say Yes.', 'command /tldr x', 'command /compact', 'command /clear', 'you And now?', 'say Fresh.'], 'lines in place; the reply to a skill is not part of it');
  assert.deepEqual(conversation(chat).find((i) => i.kind === 'command'), { kind: 'command', name: 'tldr', args: 'x', text: '/tldr x' });
}
