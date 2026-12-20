// Checks the phone page's server and what goes to an agent and back, with a pretend Herdr, agents that answer from a list, and a
// home folder of its own. Says nothing out loud.
//   node checks/server.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-check-')), at = (...p) => path.join(HOME, ...p), PORT = 18700 + Math.floor(Math.random() * 1000);
const helper = (f) => new URL(`../helpers/${f}`, import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The pretend `hc`. There's no list of agents while the file `broken` is there.
const HC = `import fs from 'node:fs'; import { spawn } from 'node:child_process';
const [cmd, t, said] = process.argv.slice(2), chat = (t) => ${JSON.stringify(at('.claude/projects/p/'))} + 'chat-' + t + '.jsonl', add = (...l) => fs.appendFileSync(chat(t), l.map((e) => JSON.stringify(e) + '\\n').join(''));
const SAYS = { 'move me': 'Moving you. [lasso: agent notes]', 'about tags': '[lasso: agents] is a tag.', slow: 'At last.' };
if (cmd === 'ls') { if (fs.existsSync(${JSON.stringify(at('broken'))})) process.exit(1); console.log(JSON.stringify({ terminals: ['t1', 't2'].map((address) => ({ address, state: 'live' })) })); }
if (cmd === 'get') console.log(JSON.stringify({ address: t, state: 'live', name: { t1: 'trading', t2: 'notes' }[t], cwd: '/x', status: { app: 'claude-code', state: 'idle' }, status_ms: 1, foreground: { pid: +t.slice(1) } }));
if (cmd === 'send') { add({ type: 'user', message: { content: said } }); spawn(process.execPath, [process.argv[1], 'answer', t, said], { detached: true, stdio: 'ignore' }).unref(); }
if (cmd === 'answer') { const [k] = Object.keys(SAYS).filter((k) => said.startsWith(k)); await new Promise((r) => setTimeout(r, k === 'slow' ? 1200 : 200)); add({ type: 'assistant', message: { content: [{ type: 'text', text: SAYS[k] ?? 'Hello.' }] } }, { type: 'system', subtype: 'turn_duration' }); }`;
for (const d of ['bin', 'data', '.claude/sessions', '.claude/projects/p']) fs.mkdirSync(at(d), { recursive: true });
fs.writeFileSync(at('hc.mjs'), HC); fs.writeFileSync(at('bin/hc'), `#!/bin/sh\nexec "${process.execPath}" "${at('hc.mjs')}" "$@"\n`, { mode: 0o755 }); for (const c of ['rex', 'herdr-app']) fs.writeFileSync(at('bin', c), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
for (const n of [1, 2]) { fs.writeFileSync(at(`.claude/sessions/${n}.json`), JSON.stringify({ sessionId: `chat-t${n}`, startedAt: 1, status: 'idle' })); fs.writeFileSync(at(`.claude/projects/p/chat-t${n}.jsonl`), ''); }
const server = spawn(process.execPath, [helper('server.mjs'), PORT, at('data/phone.key')], { env: { HOME, TMPDIR: os.tmpdir(), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: 'ignore' });

// As it's written, also an address that fetch would tidy up.
const ask = (method, p, body) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p }, async (res) => { let b = ''; for await (const c of res.setEncoding('utf8')) b += c; ok({ code: res.statusCode, body: b }); }); r.on('error', no); r.end(body); });
try {
  for (let i = 0; i < 50 && !(await ask('GET', '/').catch(() => null)); i++) await sleep(100);
  const k = `k=${fs.readFileSync(at('data/phone.key'), 'utf8')}`, send = async (words, from = '1') => (await ask('POST', `/send?${k}`, JSON.stringify({ terminal: 't1', words, speak: true, from }))).body.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)));
  const said = (l) => l.filter((e) => e.ev === 'text').map((e) => e.text);
  // Nothing without the key, and nothing it's asked stops it.
  for (const r of ['GET /', 'GET /icon.png', 'GET /herd', 'GET /picked', 'POST /picked', 'POST /voice', 'GET /tts', 'GET /watch', 'GET /talk', 'GET /screen', 'POST /send', 'GET /nope']) { const [m, p] = r.split(' '); assert.equal((await ask(m, p)).code, 403, r); assert.equal((await ask(m, `${p}?k=x`)).code, 403, r); }
  assert.equal((await ask('GET', '//')).code, 400); assert.equal((await ask('GET', `/icon.png?${k}`)).code, 200);
  for (const p of ['v=../x', 'v=../x&t=t1', 't=__proto__', '', 'v=&t=../x']) assert.equal((await ask('POST', `/voice?${k}&${p}`)).code, 400, p);
  assert.notEqual((await ask('GET', `/tts?${k}&t=t1&text=${'a%20'.repeat(20000)}`)).code, 431);      // a very long reply
  // An answer, once. A tag that's only written about is shown. When a tag can't be acted on, you still get an answer.
  assert.deepEqual((await send('hi')).map((e) => e.ev), ['sent', 'text', 'done', 'end']); assert.deepEqual(said(await send('about tags')), ['[lasso: agents] is a tag.']);
  const moved = await send('move me'); assert.deepEqual(said(moved), ['Moving you.']); assert.deepEqual(moved.map((e) => e.ev), ['sent', 'switch', 'text', 'done', 'end']); const { to } = moved[1]; assert.deepEqual([to.terminal, to.hello], ['t2', 'Notes.']);
  fs.writeFileSync(at('broken'), ''); assert.match(said(await send('move me')).join(), /^Moving you\. Sorry/); fs.rmSync(at('broken'));
  // Only the device you used last speaks: the other one is told.
  const slow = send('slow', 'phone-a'); await sleep(700); fs.writeFileSync(at('data/last'), 'mac'); const got = (await slow).map((e) => e.ev); assert.ok(got.includes('elsewhere') && got.indexOf('elsewhere') < got.indexOf('text'), got.join()); assert.ok(!(await send('hi', 'mac')).some((e) => e.ev === 'elsewhere'));
  // The same conversation for whoever asks. Asking often at the same time is fine.
  const talks = await Promise.all(Array.from({ length: 12 }, () => ask('GET', `/talk?${k}&t=t1`))); assert.equal(new Set(talks.map((r) => r.body)).size, 1); assert.equal(JSON.parse(talks[0].body).items.at(-1).text, 'Hello.');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(at('data/talked.json'), 'utf8'))[0]).sort(), ['at', 'chat', 'machine', 'name', 'terminal']); assert.ok(!fs.readFileSync(at('data/talked.json'), 'utf8').includes('move me'));
  // What you hear when you're moved to an agent: the last thing it said, also when you only typed to it, or its open question.
  const log = (...l) => fs.appendFileSync(at('.claude/projects/p/chat-t2.jsonl'), l.map((e) => JSON.stringify(e) + '\n').join('')), of = async () => JSON.parse((await ask('GET', `/talk?${k}&t=t2`)).body), says = (...content) => ({ type: 'assistant', message: { content } });
  assert.equal((await of()).said, ''); log({ type: 'user', message: { content: 'typed' } }, says({ type: 'text', text: 'All typed. [lasso: voice Miles here]' })); let r = await of(); assert.deepEqual([r.items, r.said], [[], 'All typed.']);
  log({ type: 'user', message: { content: '/yolasso-converse hi' } }, says({ type: 'text', text: 'Hi there.' }), { type: 'system', subtype: 'turn_duration' }); r = await of(); assert.equal(r.said, 'Hi there.'); assert.equal(r.items.at(-1).text, r.said);
  log(says({ type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: { questions: [{ question: 'Red or blue?' }] } })); assert.equal((await of()).said, 'Red or blue?'); log({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'q', content: 'Red' }] } }); assert.equal((await of()).said, 'Hi there.');
  console.log('ok');
} finally { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); }
