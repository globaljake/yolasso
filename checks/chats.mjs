// Checks how each agent's chat lines are read. The lines are real ones, cut down to what matters.
//   node checks/chats.mjs
import assert from 'node:assert/strict';
import { READ, ALOUD, appOf, statusOf, titleOf, likeliest, conversation } from '../helpers/chats.mjs';
import { watchItems, inOrder } from '../helpers/agents.mjs';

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

// The conversation: only what was said in conversation mode, with its final answer.
const cmd = (args) => ({ type: 'user', message: { content: `<command-message>lasso-converse</command-message>\n<command-name>/lasso-converse</command-name>\n<command-args>${args}</command-args>` } });
const says = (t) => ({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } }), user = (t) => ({ type: 'user', message: { content: t } }), end = { kind: 'end' };
const claude = [user('Typed at the desk'), says('A long answer'), end, cmd('Did it work?'), says('Checking.'), says('Yes, all of it.'), end, says('Later news, not an answer'), cmd(''), says('All done.'), end, user(`Plain way\n\n${ALOUD}`), says('Sure.'), end,
  { type: 'attachment', attachment: { type: 'queued_command', prompt: '/lasso-converse And this?' } }, says('That too.'), user('<task-notification>x</task-notification>')].flatMap((e) => (e.kind ? [e] : watchItems(e)));
assert.deepEqual(conversation(claude).map((i) => i.text), ['Did it work?', 'Yes, all of it.', 'Catch me up', 'All done.', 'Plain way', 'Sure.', 'And this?', 'That too.']);
assert.deepEqual(conversation([msg('user', 'typed'), msg('assistant', 'long'), msg('user', `Hi\n\n${ALOUD}`), msg('assistant', 'Hello.')].flatMap(READ.codex)).map((i) => i.text), ['Hi', 'Hello.']);

// The list is in the order of the Herdr window.
const row = (terminal, machine, space, name) => ({ terminal, machine, space, name }), pane = (...t) => [{ terminals: t.map((terminal) => ({ terminal })) }];
const mixed = [row('b/t2', 'b', 'x', 'a'), row('t9', '', 'two', 'no pane'), row('t1', '', 'one', 'z'), row('c/t1', 'c', '', 'other'), row('b/t1', 'b', 'old name', 'z'), row('t2', '', 'two', 'a'), row('t3', '', 'one', 'b')];
const spaces = [{ name: 'two', machine: null, tabs: pane('t2') }, { name: 'one', machine: null, tabs: [...pane('t1'), ...pane('t3')] }, { name: 'x', machine: 'b', tabs: pane('b/t1', 'b/t2') }];
assert.deepEqual(inOrder(mixed, spaces).map((a) => a.terminal), ['t2', 't9', 't1', 't3', 'b/t1', 'b/t2', 'c/t1']);
assert.deepEqual(inOrder(mixed).map((a) => a.terminal), ['t3', 't1', 't2', 't9', 'b/t1', 'b/t2', 'c/t1']);
console.log('ok');
