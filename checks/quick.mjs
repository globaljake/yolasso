// The bar's helper for typing (helpers/quick.mjs): what its command line means. The work itself is commands.mjs's and
// prompts.mjs's, checked in checks/commands.mjs and checks/prompts.mjs.
//   node checks/quick.mjs
import assert from 'node:assert/strict';
import { asked, run } from '../helpers/quick.mjs';

assert.deepEqual(asked(['skills', 't1']), ['skills', 't1']);
assert.deepEqual(asked(['prompt', 't1']), ['prompt', 't1']);
assert.deepEqual(asked(['command', 't1', '{"action":"skill","name":"tldr","args":"x"}']), ['command', 't1', { action: 'skill', name: 'tldr', args: 'x' }]);
assert.deepEqual(asked(['answer', 't1', 'q1', '[{"pick":2}]']), ['answer', 't1', 'q1', [{ pick: 2 }]]);
assert.equal(asked(['skills']), null, 'which terminal?');
assert.equal(asked(['command', 't1', 'not json']), null);
assert.equal(asked(['answer', 't1', 'q1', '{"pick":2}']), null, 'answers are a list');
assert.equal(asked(['rm', 't1']), null);
// A terminal that isn't there: an answer that says so, not a crash.
const r = await run(['command', 'no-such-terminal-xyz', { action: 'nope' }]);
assert.equal(r.ok, false); assert.ok(r.why);
console.log('ok');
