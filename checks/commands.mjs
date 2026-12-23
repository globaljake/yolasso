// Checks session commands (helpers/commands.mjs): reading skills and commands from made-up folders, what each action types or
// presses, and GET /skills and POST /command through the server with a pretend Herdr that only writes down what it was asked.
// Nothing goes to a real agent: the server runs with a home folder of its own and only the pretend `hc` and `rex` on its PATH.
//   node checks/commands.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { frontmatter, entryOf, listOf, pluginsOf, lineFor, skillsFor, commandIn, isName } from '../helpers/commands.mjs';

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-commands-'))), at = (...p) => path.join(HOME, ...p);
const put = (f, text) => { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), text); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.env.PATH = `${at('bin')}:/usr/bin:/bin`;      // only the pretend hc, should anything here reach for one

// ---- pure ------------------------------------------------------------------------------------------------------

assert.deepEqual(frontmatter('---\nname: deploy\ndescription: "Ship it: now"\n---\nbody'), { name: 'deploy', description: 'Ship it: now' });
assert.deepEqual(frontmatter('---\ndescription: >\n  Two\n  lines\nuser-invocable: false\n---\n'), { description: 'Two lines', 'user-invocable': 'false' });
assert.deepEqual(frontmatter('no front matter'), {});
assert.equal(entryOf({ source: 'user', kind: 'skill', name: 'x', head: '---\nname: x\nuser-invocable: false\n---\n' }), null, 'not for you to call');
assert.equal(entryOf({ source: 'user', kind: 'skill', name: 'yolasso-converse', head: '---\nname: yolasso-converse\n---\n' }), null, 'ours');
assert.equal(entryOf({ source: 'user', kind: 'skill', name: 'dir', head: '---\nname: start-yolasso-converse\n---\n' }), null, 'ours, by its name');
assert.deepEqual(entryOf({ source: 'project', kind: 'command', name: 'fix', head: '# Fix the build\n\nThen test.' }), { name: 'fix', description: 'Fix the build', source: 'project' }, 'its first line');
assert.deepEqual(entryOf({ source: 'plugin', kind: 'skill', name: 'cf:dir', head: '---\nname: workers\ndescription: W\n---\n' }), { name: 'cf:workers', description: 'W', source: 'plugin' });
assert.equal(entryOf({ source: 'user', kind: 'command', name: 'bad name; rm', head: '' }), null, 'a name that could be anything');
assert.deepEqual(listOf([
  { source: 'user', kind: 'skill', name: 'b', head: '---\ndescription: mine\n---\n' },
  { source: 'project', kind: 'skill', name: 'b', head: '---\ndescription: theirs\n---\n' },
  { source: 'user', kind: 'command', name: 'a', head: 'A' },
]), [{ name: 'a', description: 'A', source: 'user' }, { name: 'b', description: 'mine', source: 'user' }]);
assert.deepEqual(pluginsOf(JSON.stringify({ version: 2, plugins: { 'cf@m': [{ installPath: '/p/cf' }], 'off@m': [{ installPath: '/p/off' }] } }), JSON.stringify({ enabledPlugins: { 'cf@m': true, 'off@m': false } })), [['cf', '/p/cf']]);
assert.deepEqual(pluginsOf(null, '{}'), []);
assert.equal(lineFor('compact'), '/compact'); assert.equal(lineFor('clear', 'x', 'y'), '/clear'); assert.equal(lineFor('exit'), '/exit');
assert.equal(lineFor('skill', 'review', 'the\nlast\x1b[2J one '), '/review the last [2J one'); assert.equal(lineFor('skill', 'review'), '/review');
assert.equal(lineFor('compact', '', ' keep\nthe plan '), '/compact keep the plan', 'what to keep'); assert.equal(lineFor('exit', '', 'now'), '/exit');
assert.deepEqual(entryOf({ source: 'user', kind: 'skill', name: 'ask', head: '---\nname: ask\ndescription: A\nargument-hint: [question]\n---\n' }), { name: 'ask', description: 'A', source: 'user', hint: '[question]' }, 'what to type after it');
assert.equal(lineFor('skill', '../x'), null); assert.equal(lineFor('stop'), null); assert.equal(lineFor('rm'), null);
assert.ok(isName('cf:workers-best_practices.v2')); assert.ok(!isName('-x')); assert.ok(!isName('a b')); assert.ok(!isName(''));

// ---- reading the folders ---------------------------------------------------------------------------------------

put('.claude/skills/review/SKILL.md', '---\nname: review\ndescription: Review the diff\n---\nbody');
put('.claude/skills/yolasso-converse/SKILL.md', '---\nname: yolasso-converse\ndescription: ours\n---\n');
put('.claude/skills/start-yolasso-converse/SKILL.md', '---\nname: start-yolasso-converse\ndescription: ours\n---\n');
put('.claude/skills/quiet/SKILL.md', '---\nname: quiet\ndescription: Only for the model\nuser-invocable: false\n---\n');
put('.claude/skills/.trash/old/SKILL.md', '---\nname: old\n---\n');
put('.claude/skills/notes.txt', 'not a skill');
put('.claude/commands/standup.md', '---\ndescription: Write the standup\n---\nDo it.');
put('.claude/commands/git/pr.md', 'Open a pull request\n');
put('repo/.git/HEAD', 'ref');
put('repo/.claude/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Deploy this app\n---\n');
put('repo/.claude/commands/seed.md', '---\ndescription: Seed the database\n---\n');
put('repo/app/.claude/commands/lint.md', '# Lint the app\n');
put('.claude/plugins/cache/m/tools/1.0/skills/fmt/SKILL.md', '---\nname: fmt\ndescription: Format code\n---\n');
put('.claude/plugins/cache/m/tools/1.0/commands/hello.md', '---\ndescription: Say hello\n---\n');
put('.claude/plugins/cache/m/off/1.0/skills/nope/SKILL.md', '---\nname: nope\n---\n');
put('.claude/plugins/installed_plugins.json', JSON.stringify({ version: 2, plugins: { 'tools@m': [{ installPath: at('.claude/plugins/cache/m/tools/1.0') }], 'off@m': [{ installPath: at('.claude/plugins/cache/m/off/1.0') }] } }));
put('.claude/settings.json', JSON.stringify({ enabledPlugins: { 'tools@m': true, 'off@m': false } }));
const local = { home: async () => HOME, env: () => undefined, read: (f) => fs.promises.readFile(f, 'utf8').catch(() => null) };
const term = (app, cwd = at('repo/app')) => ({ address: 't1', status: app ? { app } : undefined, foreground: { cwd, argv: [app ? 'claude' : 'zsh'] } });
const got = await skillsFor('t1', { getTerminal: async () => term('claude-code'), place: () => local });
assert.equal(got.app, 'claude-code');
assert.deepEqual(got.skills, [
  { name: 'deploy', description: 'Deploy this app', source: 'project' },
  { name: 'lint', description: 'Lint the app', source: 'project' },
  { name: 'pr', description: 'Open a pull request', source: 'user' },
  { name: 'review', description: 'Review the diff', source: 'user' },
  { name: 'seed', description: 'Seed the database', source: 'project' },
  { name: 'standup', description: 'Write the standup', source: 'user' },
  { name: 'tools:fmt', description: 'Format code', source: 'plugin' },
  { name: 'tools:hello', description: 'Say hello', source: 'plugin' },
]);
// In your home folder: only yours. Another agent: none.
assert.deepEqual((await skillsFor('t1', { getTerminal: async () => term('claude-code', HOME), place: () => local })).skills.map((s) => s.source).filter((s) => s === 'project'), []);
assert.deepEqual(await skillsFor('t1', { getTerminal: async () => term('codex'), place: () => local }), { app: 'codex', skills: [] });
// CLAUDE_CONFIG_DIR instead of ~/.claude.
put('alt/skills/other/SKILL.md', '---\nname: other\ndescription: From the other folder\n---\n');
const alt = await skillsFor('t1', { getTerminal: async () => term('claude-code', HOME), place: () => ({ ...local, env: (k) => (k === 'CLAUDE_CONFIG_DIR' ? at('alt') : undefined) }) });
assert.deepEqual(alt.skills, [{ name: 'other', description: 'From the other folder', source: 'user' }]);

// ---- actions, with pretend terminals ---------------------------------------------------------------------------

const doubles = (app = 'claude-code', { sendFails, gone } = {}) => {
  const log = [];
  return {
    log,
    io: {
      getTerminal: async () => { if (gone) throw new Error('gone'); return term(app); },
      send: async (t, text) => { if (sendFails) throw sendFails; log.push(['send', t, text]); },
      keys: async (t, names) => log.push(['keys', t, names]),
      skills: async () => ({ skills: [{ name: 'review' }, { name: 'tools:fmt' }] }),
    },
  };
};
let d = doubles(), r;
r = await commandIn('t1', { action: 'stop' }, d.io); assert.deepEqual(r, { code: 200, ok: true, action: 'stop', sent: 'esc' }); assert.deepEqual(d.log, [['keys', 't1', ['esc']]], 'Escape, never Ctrl-C');
for (const a of ['compact', 'clear', 'exit']) { d = doubles(); r = await commandIn('t1', { action: a, name: 'x', args: 'y' }, d.io); assert.equal(r.code, 200); assert.deepEqual(d.log, [['send', 't1', a === 'compact' ? '/compact y' : `/${a}`]]); }      // only /compact takes what to keep
d = doubles(); r = await commandIn('t1', { action: 'skill', name: 'tools:fmt', args: 'src/\nnow' }, d.io); assert.equal(r.sent, '/tools:fmt src/ now'); assert.deepEqual(d.log, [['send', 't1', '/tools:fmt src/ now']]);
d = doubles(); r = await commandIn('t1', { action: 'skill', name: 'review' }, d.io); assert.equal(r.sent, '/review');
// Nothing typed: not a skill there, no name, a name that could be anything, an action that isn't one.
for (const [m, code] of [[{ action: 'skill', name: 'deploy' }, 422], [{ action: 'skill' }, 400], [{ action: 'skill', name: 'x; rm -rf ~' }, 400], [{ action: 'kill' }, 400], [{}, 400], [{ action: 'skill', name: 'compact' }, 422]]) {
  d = doubles(); r = await commandIn('t1', m, d.io); assert.equal(r.code, code, JSON.stringify(m)); assert.equal(r.ok, false); assert.ok(r.why); assert.deepEqual(d.log, [], JSON.stringify(m));
}
// Only Claude Code takes the typed ones; stop goes to any agent, not to a plain shell.
d = doubles('codex'); r = await commandIn('t1', { action: 'compact' }, d.io); assert.equal(r.code, 409); assert.deepEqual(d.log, []);
d = doubles('codex'); r = await commandIn('t1', { action: 'stop' }, d.io); assert.equal(r.code, 200);
d = doubles(''); r = await commandIn('t1', { action: 'stop' }, d.io); assert.equal(r.code, 409); assert.deepEqual(d.log, []);
d = doubles('claude-code', { gone: true }); r = await commandIn('t1', { action: 'stop' }, d.io); assert.equal(r.code, 404);
d = doubles('claude-code', { sendFails: Object.assign(new Error('x'), { said: JSON.stringify({ error: { kind: 'blocked' } }) }) }); r = await commandIn('t1', { action: 'clear' }, d.io); assert.equal(r.code, 409); assert.match(r.why, /waiting for your answer/);
d = doubles('claude-code', { sendFails: new Error('x') }); r = await commandIn('t1', { action: 'clear' }, d.io); assert.equal(r.code, 502);

// ---- through the server ----------------------------------------------------------------------------------------

// The pretend `hc`: t1 is Claude Code in repo/app, t2 a shell, t3 Claude Code waiting for an answer. It writes down every send and key.
const LOG = at('hc-log');
const HC = `import fs from 'node:fs';
const [cmd, ...a] = process.argv.slice(2), log = (x) => fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify(x) + '\\n');
const T = { t1: 'claude-code', t2: '', t3: 'claude-code' };
if (cmd === 'get') { if (!(a[0] in T)) process.exit(1); console.log(JSON.stringify({ address: a[0], state: 'live', cwd: ${JSON.stringify(at('repo/app'))}, ...(T[a[0]] && { status: { app: T[a[0]], state: 'idle' } }), foreground: { pid: 1, cwd: ${JSON.stringify(at('repo/app'))}, argv: [T[a[0]] ? 'claude' : 'zsh'] } })); process.exit(0); }
if (cmd === 'send') { const t = a.filter((x) => x !== '--force'); if (t[0] === 't3') { process.stderr.write(JSON.stringify({ error: { kind: 'blocked' } })); process.exit(1); } log(['send', ...t]); process.exit(0); }
if (cmd === 'keys') { log(['keys', ...a]); process.exit(0); }
if (cmd === 'ls') { console.log(JSON.stringify({ terminals: [] })); process.exit(0); }
process.exit(1);`;
put('hc.mjs', HC); put('bin/hc', `#!/bin/sh\nexec "${process.execPath}" "${at('hc.mjs')}" "$@"\n`); fs.chmodSync(at('bin/hc'), 0o755);
for (const b of ['rex', 'herdr-app']) { put(`bin/${b}`, '#!/bin/sh\nexit 1\n'); fs.chmodSync(at(`bin/${b}`), 0o755); }
const PORT = 19700 + Math.floor(Math.random() * 1000);
fs.mkdirSync(at('data'));
const server = spawn(process.execPath, [new URL('../helpers/server.mjs', import.meta.url).pathname, PORT, at('data/phone.key')], { env: { HOME, TMPDIR: os.tmpdir(), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: 'ignore' });
const ask = (method, p, body, headers = {}) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, async (res) => { let b = ''; for await (const c of res.setEncoding('utf8')) b += c; ok({ code: res.statusCode, body: b }); }); q.on('error', no); q.end(body); });
const logged = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
try {
  for (let i = 0; i < 50 && !(await ask('GET', '/ping').catch(() => null)); i++) await sleep(100);
  const key = fs.readFileSync(at('data/phone.key'), 'utf8').trim(), H = { 'x-yolasso-key': key };
  const command = (m, headers = H) => ask('POST', '/command', JSON.stringify(m), headers).then((r) => ({ code: r.code, ...JSON.parse(r.body) }));
  // The same key as every other route, and not from another web page.
  for (const [m, p] of [['GET', '/skills?t=t1'], ['POST', '/command']]) {
    const b = m === 'POST' ? '{"terminal":"t1","action":"stop"}' : undefined;
    assert.equal((await ask(m, p, b)).code, 403); assert.equal((await ask(m, p + (p.includes('?') ? '&' : '?') + 'k=x', b)).code, 403);
    assert.equal((await ask(m, p, b, { ...H, 'sec-fetch-site': 'cross-site' })).code, 403);
  }
  assert.deepEqual(logged(), [], 'nothing went out without the key');
  const list = await ask('GET', '/skills?t=t1', '', H); assert.equal(list.code, 200);
  const l = JSON.parse(list.body); assert.equal(l.terminal, 't1'); assert.equal(l.app, 'claude-code'); assert.deepEqual(l.skills.map((s) => s.name), ['deploy', 'lint', 'pr', 'review', 'seed', 'standup', 'tools:fmt', 'tools:hello']);
  assert.equal((await ask('GET', `/skills?t=t2&k=${key}`)).code, 200); assert.deepEqual(JSON.parse((await ask('GET', `/skills?t=t2&k=${key}`)).body).skills, []);
  assert.equal((await ask('GET', '/skills?t=../x', '', H)).code, 400); assert.equal((await ask('GET', '/skills?t=t8', '', H)).code, 404);
  assert.deepEqual(await command({ terminal: 't1', action: 'stop' }), { code: 200, ok: true, action: 'stop', sent: 'esc' });
  assert.deepEqual(await command({ terminal: 't1', action: 'compact' }), { code: 200, ok: true, action: 'compact', sent: '/compact' });
  assert.deepEqual(await command({ terminal: 't1', action: 'skill', name: 'deploy', args: 'staging' }), { code: 200, ok: true, action: 'skill', sent: '/deploy staging' });
  assert.equal((await command({ terminal: 't1', action: 'skill', name: 'yolasso-converse' })).code, 422);
  assert.equal((await command({ terminal: 't1', action: 'skill', name: 'quiet' })).code, 422);
  assert.equal((await command({ terminal: 't2', action: 'clear' })).code, 409);
  assert.equal((await command({ terminal: 't3', action: 'exit' })).code, 409);
  assert.equal((await command({ terminal: 't8', action: 'stop' })).code, 404);
  assert.equal((await command({ terminal: '../t1', action: 'stop' })).code, 400);
  assert.equal((await command({ terminal: 't1', action: 'ctrl-c' })).code, 400);
  assert.equal((await ask('POST', '/command', 'not json', H)).code, 400);
  assert.deepEqual(logged(), [['keys', 't1', 'esc'], ['send', 't1', '/compact'], ['send', 't1', '/deploy staging']]);
  console.log('commands: ok');
} finally { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); }
