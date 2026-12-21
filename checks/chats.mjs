// Checks how each agent's chat lines are read. The lines are real ones, cut down to what matters.
//   node checks/chats.mjs
import assert from 'node:assert/strict';
import { READ, ALOUD, NOTE, appOf, statusOf, titleOf, likeliest, conversation, tagsIn, unmark, isAloud } from '../helpers/chats.mjs';
import { entry, watchItems, inOrder, meant, find, listFor } from '../helpers/agents.mjs';
import { buildMessage } from '../helpers/bridge.mjs';
import { spoken } from '../helpers/voice.mjs';
import { computers, placeOf, shape } from '../helpers/rex.mjs';
import { isTerminal, machineOf } from '../helpers/terminals.mjs';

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
assert.ok(ALOUD.includes('[lasso: talk back off]') && !ALOUD.includes('[lasso: conversation')); assert.equal(buildMessage({ words: 'Hi', skill: true }), '/yolasso-converse Hi'); assert.equal(buildMessage({ words: 'Hi' }), `Hi\n\n${ALOUD}`);
assert.deepEqual(conversation([cmd('Who is there?'), says('Let me look. [lasso: agents]'), end, user(`\n\n<pasted_content id="1">\n${list}\n</pasted_content>`), says('Three of them.'), end, says('And news.'), end].flatMap((e) => (e.kind ? [e] : watchItems(e)))).map((i) => i.text), ['Who is there?', 'Three of them.', 'And news.']);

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
// The same computer twice in Rex is one computer, with the name a person chose, and any of its ssh addresses.
const host = (id, label, endpoints, host_id) => ({ host: { id, label, endpoints, host_id } }), ts = 'box-rex.tail1.ts.net';
const told2 = { [`b ssh://me@box:2222`]: 'one' }, both = (label) => computers([host('a', label, [ts], 'one'), host('b', 'box-ssh', ['ssh://me@box:2222']), host('c', ts.replace('box', 'mini'), [ts.replace('box', 'mini')])], told2);
assert.deepEqual(both(ts).map((h) => [h.id, h.name, h.label, h.net, h.dest, h.port]), [['one', 'box-ssh', ts, true, 'me@box', '2222'], [undefined, 'mini-rex', 'mini-rex.tail1.ts.net', true, undefined, undefined]]);
assert.equal(both('my box')[0].name, 'my box'); assert.equal(both('my box')[0].id, 'one');
// Where a terminal is: the session, or the tab when everything is in Rex's first session.
for (const [session, window, is] of [['default', 'beamy', 'beamy'], ['default', 'Window 23130504', 'default'], ['work', 'agents', 'work'], [undefined, undefined, '']]) assert.equal(placeOf({ session, window }), is);
console.log('ok');
