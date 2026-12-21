// Checks the phone page's server and what goes to an agent and back, with a pretend Herdr, agents that answer from a list, and a
// home folder of its own. Says nothing out loud.
//   node checks/server.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-check-')), at = (...p) => path.join(HOME, ...p), PORT = 18700 + Math.floor(Math.random() * 1000);
const helper = (f) => new URL(`../helpers/${f}`, import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The pretend `hc`. There's no list of agents while the file `broken` is there.
const HC = `import fs from 'node:fs'; import { spawn } from 'node:child_process';
const [cmd, t, said] = process.argv.slice(2), chat = (t) => ${JSON.stringify(at('.claude/projects/p/'))} + 'chat-' + t + '.jsonl', add = (...l) => fs.appendFileSync(chat(t), l.map((e) => JSON.stringify(e) + '\\n').join(''));
const SAYS = { 'move me': 'Moving you. [lasso: agent notes]', 'about tags': '[lasso: agents] is a tag.', slow: 'At last.' };
if (cmd === 'ls') { if (fs.existsSync(${JSON.stringify(at('broken'))})) process.exit(1); console.log(JSON.stringify({ terminals: ['t1', 't2'].map((address) => ({ address, state: 'live' })) })); }
if (cmd === 'get' && t === 't9') { const f = ${JSON.stringify(at('t9'))}, n = fs.existsSync(f) ? +fs.readFileSync(f, 'utf8') : 0; fs.writeFileSync(f, String(n + 1)); console.log(JSON.stringify({ address: t, state: 'live', name: 'crush', cwd: '/x', status: { app: 'crush', state: n < 4 || (n > 6 && n < 12) ? 'working' : 'idle' }, status_ms: 1, foreground: { pid: 9 } })); process.exit(0); }
if (cmd === 'send' && t === 't9') process.exit(0);
if (cmd === 'get') console.log(JSON.stringify({ address: t, state: 'live', name: { t1: 'trading', t2: 'notes' }[t], cwd: '/x', status: { app: 'claude-code', state: 'idle' }, status_ms: 1, foreground: { pid: +t.slice(1) } }));
if (cmd === 'send') { add({ type: 'user', message: { content: said } }); spawn(process.execPath, [process.argv[1], 'answer', t, said], { detached: true, stdio: 'ignore' }).unref(); }
if (cmd === 'answer') { const [k] = Object.keys(SAYS).filter((k) => said.startsWith(k)); await new Promise((r) => setTimeout(r, k === 'slow' ? 1200 : 200)); add({ type: 'assistant', message: { content: [{ type: 'text', text: SAYS[k] ?? 'Hello.' }] } }, { type: 'system', subtype: 'turn_duration' }); }`;
// The pretend `rex`: only the script that follows a terminal (stream.mjs), which says how it starts and then a change every 100ms.
const REX = `import fs from 'node:fs';
const a = process.argv.slice(2), e = a[a.indexOf('-e') + 1] ?? ''; if (!a.includes('do') || !e.includes('yolasso-stream')) process.exit(1);
fs.appendFileSync(${JSON.stringify(at('rex-pids'))}, process.pid + '\\n'); let input = ''; for await (const c of process.stdin) input += c; const { block } = JSON.parse(input), say = (o) => console.log(JSON.stringify(o));
say({ t: 'init', cols: 20, rows: 3, modes: '\\x1b[?25l\\x1b[?1000h', text: ['old', '\\x1b[31mred\\x1b[0m', 'b', ''].join('\\r\\n'), cur: '\\x1b[3;1H', block });
let n = 0; setInterval(() => say({ t: 'up', d: 1, set: [[3, 'c' + n], [4, 'n' + n++]], cur: '\\x1b[3;2H' }), 100);`;
for (const d of ['bin', 'data', '.claude/sessions', '.claude/projects/p']) fs.mkdirSync(at(d), { recursive: true });
fs.writeFileSync(at('hc.mjs'), HC); fs.writeFileSync(at('bin/hc'), `#!/bin/sh\nexec "${process.execPath}" "${at('hc.mjs')}" "$@"\n`, { mode: 0o755 }); fs.writeFileSync(at('bin/herdr-app'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
fs.writeFileSync(at('rex.mjs'), REX); fs.writeFileSync(at('bin/rex'), `#!/bin/sh\nexec "${process.execPath}" "${at('rex.mjs')}" "$@"\n`, { mode: 0o755 });
for (const n of [1, 2]) { fs.writeFileSync(at(`.claude/sessions/${n}.json`), JSON.stringify({ sessionId: `chat-t${n}`, startedAt: 1, status: 'idle' })); fs.writeFileSync(at(`.claude/projects/p/chat-t${n}.jsonl`), ''); }
const server = spawn(process.execPath, [helper('server.mjs'), PORT, at('data/phone.key')], { env: { HOME, TMPDIR: os.tmpdir(), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: 'ignore' });

// As it's written, also an address that fetch would tidy up.
// Server-sent events, until there are n (or it ends): [event, data]
const events = (p, n, headers = {}) => new Promise((ok) => { const got = []; const r = http.get({ host: '127.0.0.1', port: PORT, path: p, headers }, (res) => {
  if (res.statusCode !== 200) { res.resume(); return ok({ code: res.statusCode, got }); } let b = '';
  res.setEncoding('utf8').on('data', (c) => { b += c; let i; while ((i = b.indexOf('\n\n')) >= 0) { const e = b.slice(0, i); b = b.slice(i + 2); const ev = e.match(/^event: (.*)$/m)?.[1]; if (ev) got.push([ev, JSON.parse(e.match(/^data: (.*)$/m)[1])]); } if (got.length >= n) { r.destroy(); ok({ code: 200, got }); } }).on('end', () => ok({ code: 200, got }));
}); r.on('error', () => {}); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const ask = (method, p, body, headers = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, async (res) => { let b = ''; for await (const c of res.setEncoding('utf8')) b += c; ok({ code: res.statusCode, body: b }); }); r.on('error', no); r.end(body); });
try {
  for (let i = 0; i < 50 && !(await ask('GET', '/').catch(() => null)); i++) await sleep(100);
  const key = fs.readFileSync(at('data/phone.key'), 'utf8'), k = `k=${key}`, send = async (words, from = '1') => (await ask('POST', `/send?${k}`, JSON.stringify({ terminal: 't1', words, speak: true, from }))).body.split('\n\n').filter(Boolean).map((l) => JSON.parse(l.slice(6)));
  const said = (l) => l.filter((e) => e.ev === 'text').map((e) => e.text);
  // Nothing without the key, and nothing it's asked stops it. The page, its icon and /ping need none; a wrong key in the address is turned away.
  for (const r of ['GET /herd', 'GET /picked', 'POST /picked', 'POST /voice', 'GET /tts', 'GET /watch', 'GET /talk', 'GET /screen', 'GET /screen/stream', 'POST /send', 'GET /computers', 'POST /visit', 'GET /nope']) { const [m, p] = r.split(' '); assert.equal((await ask(m, p)).code, 403, r); assert.equal((await ask(m, `${p}?k=x`)).code, 403, r); assert.equal((await ask(m, p, '', { 'x-yolasso-key': 'x' })).code, 403, r); }
  for (const p of ['/', '/icon.png', '/ping', '/xterm/xterm.js', '/xterm/xterm.css', '/xterm/LICENSE']) { assert.equal((await ask('GET', p)).code, 200, p); assert.equal((await ask('GET', `${p}?k=x`)).code, 403, p); }
  // The five short sounds need no key either: real wav files. Nothing else in that folder, and nothing outside it.
  for (const c of ['start', 'send', 'back', 'reply', 'error']) {
    const p = `/sounds/cue-${c}.wav`, r = await new Promise((ok) => http.get({ host: '127.0.0.1', port: PORT, path: p }, (res) => { const b = []; res.on('data', (d) => b.push(d)); res.on('end', () => ok({ code: res.statusCode, type: res.headers['content-type'], body: Buffer.concat(b) })); }));
    assert.equal(r.code, 200, p); assert.equal(r.type, 'audio/wav', p); assert.equal(r.body.subarray(0, 4).toString(), 'RIFF', p); assert.ok(r.body.length > 10000 && r.body.length < 60000, p); assert.equal((await ask('GET', `${p}?k=x`)).code, 403, p);
  }
  for (const p of ['/sounds/', '/sounds/cue-nope.wav', '/sounds/../phone.html', '/sounds/%2e%2e/server.mjs', '/server.mjs', '/sounds/cue-start.caf']) assert.equal((await ask('GET', p)).code, 403, p);
  assert.equal((await ask('GET', '/ping')).body, 'yolasso'); assert.equal((await ask('GET', '/herd', '', { 'x-yolasso-key': key })).code, 200, 'the key in its header');
  // Another web page can go to this one, or ask if it's there, and nothing else. ts.net addresses are one site, so same-site is another page too.
  for (const site of ['same-site', 'cross-site']) {
    assert.equal((await ask('GET', '/herd', '', { 'x-yolasso-key': key, 'sec-fetch-site': site })).code, 403, site); assert.equal((await ask('GET', `/talk?${k}&t=t1`, '', { 'sec-fetch-site': site })).code, 403, site);
    assert.equal((await ask('GET', '/', '', { 'sec-fetch-site': site, 'sec-fetch-mode': 'navigate' })).code, 200, site); assert.equal((await ask('GET', '/', '', { 'sec-fetch-site': site, 'sec-fetch-mode': 'no-cors' })).code, 403, site); assert.equal((await ask('GET', '/ping', '', { 'sec-fetch-site': site, 'sec-fetch-mode': 'no-cors' })).code, 200, site);
  }
  for (const site of ['same-origin', 'none']) assert.equal((await ask('GET', '/herd', '', { 'x-yolasso-key': key, 'sec-fetch-site': site })).code, 200, site);
  // A terminal, live: first how it is, with its scrollback, then what changed. Not without the key, nor for another page.
  // Two people watching share one follower, which stops a moment after they've both gone.
  const T = 'b01a2963a-0000-7000-8000-000000000001';
  assert.equal((await events(`/screen/stream?t=${T}`, 1)).code, 403); assert.equal((await events(`/screen/stream?k=x&t=${T}`, 1)).code, 403); assert.equal((await events(`/screen/stream?t=${T}`, 1, { 'x-yolasso-key': key, 'sec-fetch-site': 'cross-site' })).code, 403);
  assert.equal((await ask('GET', `/screen/stream?${k}&t=../x`)).code, 400);
  const [w1, w2] = await Promise.all([events(`/screen/stream?${k}&t=${T}`, 4), events(`/screen/stream?t=${T}`, 3, { 'x-yolasso-key': key, 'sec-fetch-site': 'same-origin' })]);
  for (const w of [w1, w2]) {
    assert.deepEqual(w.got.map(([e]) => e), ['init', ...Array(w.got.length - 1).fill('data')]); const [, i] = w.got[0];
    assert.deepEqual([i.cols, i.rows], [20, 3]); assert.ok(i.data.includes('old\r\n\x1b[31mred\x1b[0m\r\nb\r\n') && i.data.includes('\x1b[?25l') && i.data.endsWith('\x1b[3;1H'), JSON.stringify(i.data));
    assert.ok(!i.data.includes('1000h'), 'no mouse modes'); assert.match(w.got[1][1].data, /\x1b\[3;1H\x1b\[0m\x1b\[2Kc\d+\x1b\[3;1H\x1b\[0m\r\n\x1b\[2Kn\d+/);
  }
  const pids = () => fs.readFileSync(at('rex-pids'), 'utf8').trim().split('\n').map(Number); assert.equal(pids().length, 1, 'one follower for both');
  await sleep(500); assert.ok(alive(pids()[0]), 'it waits a moment'); await sleep(3500); assert.ok(!alive(pids()[0]), 'then stops');
  assert.equal((await events(`/screen/stream?${k}&t=${T}`, 2)).got[0][0], 'init'); assert.equal(pids().length, 2, 'and starts again for the next one');
  assert.ok(!(await ask('GET', '/')).body.includes(key), 'the page holds no key');
  assert.equal((await ask('GET', '//')).code, 400); assert.equal((await ask('GET', `/icon.png?${k}`)).code, 200);
  // A key file that can't be written: no server at all.
  const none = spawn(process.execPath, [helper('server.mjs'), PORT + 2, '/dev/null'], { stdio: 'ignore' }); assert.equal(await new Promise((r) => none.on('exit', r)), 1);
  for (const p of ['v=../x', 'v=../x&t=t1', 't=__proto__', '', 'v=&t=../x']) assert.equal((await ask('POST', `/voice?${k}&${p}`)).code, 400, p);
  assert.notEqual((await ask('GET', `/tts?${k}&t=t1&text=${'a%20'.repeat(20000)}`)).code, 431);      // a very long reply (read out only so far: server.mjs)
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
  // Your other computers: only what the app said, over the server's input, and only links that are their own address. The phone
  // gets names, addresses and fingerprints; a link only from /visit. It asks the app now and then.
  assert.deepEqual(JSON.parse((await ask('GET', `/computers?${k}`)).body).computers, null);
  const fed = spawn(process.execPath, [helper('server.mjs'), PORT + 1, at('data/phone.key')], { env: { HOME, TMPDIR: os.tmpdir(), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: ['pipe', 'pipe', 'ignore'] }); let out = ''; fed.stdout.on('data', (c) => (out += c));
  try {
    const ask2 = (p, body) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT + 1, path: p, method: body ? 'POST' : 'GET', headers: { 'x-yolasso-key': key } }, async (res) => { let b = ''; for await (const c of res.setEncoding('utf8')) b += c; ok(res.statusCode === 200 ? JSON.parse(b) : res.statusCode); }); r.on('error', no); r.end(body); });
    for (let i = 0; i < 50 && !(await ask2('/computers').catch(() => null)); i++) await sleep(100);
    const O = 'https://home.tail-fake.ts.net', good = { name: 'home <b>server</b>', origin: O, link: `${O}/?k=abc-123` }, bare = { name: 'box', origin: 'https://box.tail-fake.ts.net:8443' };
    fed.stdin.write(JSON.stringify({ computers: [good, bare, { name: 'x', origin: O, link: 'http://home.tail-fake.ts.net/?k=a' }, { name: 'y', origin: 'https://evil.example', link: `${O}/?k=a` }, { name: 3, origin: O }, { name: 'z', origin: 'javascript:alert(1)//' }] }) + '\nnot json\n');
    await sleep(300); const r = await ask2('/computers'); assert.deepEqual(r.computers, [{ name: good.name, origin: O, key: crypto.createHash('sha256').update('abc-123').digest('hex').slice(0, 8) }, bare]); assert.equal(typeof r.here, 'string'); assert.ok(!JSON.stringify(r).includes('abc-123'));
    assert.deepEqual(await ask2('/visit', JSON.stringify({ origin: O })), { link: good.link }); assert.equal(await ask2('/visit', JSON.stringify({ origin: bare.origin })), 404); assert.equal(await ask2('/visit', '{'), 404);
    await ask2('/computers'); assert.equal(out, 'want-computers\n');      // once a minute
    fed.stdin.end(); await sleep(200); assert.equal((await ask2('/computers')).computers.length, 2);      // the app going doesn't take the server with it
  } finally { fed.kill(); }
  // An agent whose chat can't be read, busy when you speak: your words wait for its turn, and when it's free for good, that was it.
  { const t0 = Date.now(), p = spawn(process.execPath, [helper('bridge.mjs'), 't9', 'hello there'], { env: { HOME, TMPDIR: os.tmpdir(), YOLASSO_DATA: at('data'), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: ['ignore', 'pipe', 'inherit'] }); let out = ''; p.stdout.on('data', (c) => (out += c));
    const kill = setTimeout(() => p.kill(), 20000); await new Promise((r) => p.on('exit', r)); clearTimeout(kill); const got = out.trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(got.map((e) => e.ev), ['sent', 'queued', 'text', 'done'], out); assert.match(got[2].text, /is done\. Its answer is in its terminal/); assert.ok(+fs.readFileSync(at('t9'), 'utf8') > 12, 'not in the gap before its turn'); assert.ok(Date.now() - t0 < 15000); }
  console.log('ok');
} finally { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); }
