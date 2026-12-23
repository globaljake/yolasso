// Checks how the Mac app's working card learns that the agent is still at it, and what it's doing, in a line (helpers/working.mjs).
//   node checks/working.mjs
import assert from 'node:assert/strict';
import { lineOf, workOf } from '../helpers/working.mjs';

// A tool, in a line: its description, else its name and what it's about (a file by its name).
assert.equal(lineOf('Bash: Run the checks\nnpm run check'), 'Run the checks');
assert.equal(lineOf('Read\n/a/b/src/View.elm'), 'Read View.elm');
assert.equal(lineOf('Grep\nneedsYou'), 'Grep needsYou');
assert.equal(lineOf('TodoWrite'), 'TodoWrite');

// Working: its status says so; the line is its last tool.
const tools = [{ kind: 'say', text: 'On it.' }, { kind: 'do', text: 'Bash: Run the checks\nnpm run check' }];
assert.deepEqual(workOf({ status: 'working', items: tools }), { working: true, doing: 'Run the checks', last: 'Run the checks' });
// Nothing new since: the line it had.
assert.deepEqual(workOf({ status: 'working', items: [] }, 'Run the checks'), { working: true, doing: 'Run the checks', last: 'Run the checks' });
// Something you said starts over: what it did before isn't what it does now.
assert.deepEqual(workOf({ status: 'working', items: [...tools, { kind: 'you', text: 'And then?' }] }), { working: true, doing: '', last: '' });
// Done: not working, no line, but it remembers its last tool.
assert.deepEqual(workOf({ status: 'idle', items: tools }), { working: false, doing: '', last: 'Run the checks' });
// Something it started in the background counts as working, also with its status idle; what's finished doesn't.
assert.deepEqual(workOf({ status: 'idle', running: [{ kind: 'script', text: 'Run the tests in the background' }, { kind: 'agent', text: 'Old', done: true }] }),
  { working: true, doing: 'Run the tests in the background', last: '' });
assert.equal(workOf({ status: 'done', running: [{ kind: 'script', text: 'a' }, { kind: 'agent', text: 'b' }] }).doing, '2 things running in the background');
assert.equal(workOf({ status: 'idle', running: [{ kind: 'agent', text: 'b', done: true }] }).working, false);
// Nothing known: not working.
assert.deepEqual(workOf(), { working: false, doing: '', last: '' });
console.log('ok');
