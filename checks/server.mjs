// Checks the phone page's server and what goes to an agent and back, with a pretend Herdr, agents that answer from a list, and a
// home folder of its own. Says nothing out loud.
//   node checks/server.mjs
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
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
const SAYS = { 'where am i': '[lasso: location]', 'move me': 'Moving you. [lasso: agent notes]', 'two tags': 'Moving you, with Ethan.\\n\\n[lasso: voice Ethan for notes]\\n[lasso: agent notes]', 'about tags': '[lasso: agents] is a tag.', slow: 'At last.' };
if (cmd === 'ls') { if (fs.existsSync(${JSON.stringify(at('broken'))})) process.exit(1); console.log(JSON.stringify({ terminals: ['t1', 't2'].map((address) => ({ address, state: 'live' })) })); }
if (cmd === 'get' && t === 't9') { const f = ${JSON.stringify(at('t9'))}, n = fs.existsSync(f) ? +fs.readFileSync(f, 'utf8') : 0; fs.writeFileSync(f, String(n + 1)); console.log(JSON.stringify({ address: t, state: 'live', name: 'crush', cwd: '/x', status: { app: 'crush', state: n < 4 || (n > 6 && n < 12) ? 'working' : 'idle' }, status_ms: 1, foreground: { pid: 9 } })); process.exit(0); }
if (cmd === 'send' && t === 't9') process.exit(0);
if (cmd === 'exec') { const { spawnSync } = await import('node:child_process'), i = process.argv.indexOf('sh', 3); process.exit(spawnSync('/bin/sh', process.argv.slice(i + 1), { stdio: 'inherit' }).status); }      // another machine: here
if (cmd === 'label') { fs.writeFileSync(${JSON.stringify(at('label-'))} + t, said); process.exit(0); }
if (cmd === 'get') console.log(JSON.stringify({ address: t, state: 'live', name: { t1: 'trading', t2: 'notes' }[t], ...(fs.existsSync(${JSON.stringify(at('label-'))} + t) && { labels: Object.fromEntries([fs.readFileSync(${JSON.stringify(at('label-'))} + t, 'utf8').split('=')]) }), cwd: '/x', status: { app: 'claude-code', state: 'idle' }, status_ms: 1, foreground: { pid: +t.slice(1) } }));
if (cmd === 'send') { add({ type: 'user', message: { content: said } }); spawn(process.execPath, [process.argv[1], 'answer', t, said], { detached: true, stdio: 'ignore' }).unref(); }
if (cmd === 'answer') { const [k] = Object.keys(SAYS).filter((k) => said.startsWith(k)); await new Promise((r) => setTimeout(r, k === 'slow' ? 1200 : 200)); add({ type: 'assistant', timestamp: new Date().toISOString(), message: { content: [{ type: 'text', text: SAYS[k] ?? 'Hello.' }] } }, { type: 'system', subtype: 'turn_duration' }); }`;
// The pretend `rex`: only the script that follows a terminal (stream.mjs), which says how it starts and then a change every 100ms.
const REX = `import fs from 'node:fs';
const a = process.argv.slice(2), e = a[a.indexOf('-e') + 1] ?? ''; if (!a.includes('do') || !e.includes('yolasso-stream')) process.exit(1);
fs.appendFileSync(${JSON.stringify(at('rex-pids'))}, process.pid + '\\n'); let input = ''; for await (const c of process.stdin) input += c; const { block } = JSON.parse(input), say = (o) => console.log(JSON.stringify(o));
say({ t: 'init', cols: 20, rows: 3, modes: '\\x1b[?25l\\x1b[?1000h', text: ['old', '\\x1b[31mred\\x1b[0m', 'b', ''].join('\\r\\n'), cur: '\\x1b[3;1H', block });
let n = 0; setInterval(() => say({ t: 'up', d: 1, set: [[3, 'c' + n], [4, 'n' + n++]], cur: '\\x1b[3;2H' }), 100);`;
for (const d of ['bin', 'data', 'tmp', '.claude/sessions', '.claude/projects/p']) fs.mkdirSync(at(d), { recursive: true });
fs.writeFileSync(at('hc.mjs'), HC); fs.writeFileSync(at('bin/hc'), `#!/bin/sh\nexec "${process.execPath}" "${at('hc.mjs')}" "$@"\n`, { mode: 0o755 }); fs.writeFileSync(at('bin/herdr-app'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
fs.writeFileSync(at('rex.mjs'), REX); fs.writeFileSync(at('bin/rex'), `#!/bin/sh\nexec "${process.execPath}" "${at('rex.mjs')}" "$@"\n`, { mode: 0o755 });
// Files sent long ago, and lately: only the old ones go when the server starts.
const ago = (days) => { const d = new Date(Date.now() - days * 86400e3); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
for (const d of [ago(40), ago(29)]) { fs.mkdirSync(at('data/attachments', d), { recursive: true }); fs.writeFileSync(at('data/attachments', d, 'x'), ''); }
for (const n of [1, 2]) { fs.writeFileSync(at(`.claude/sessions/${n}.json`), JSON.stringify({ sessionId: `chat-t${n}`, startedAt: 1, status: 'idle' })); fs.writeFileSync(at(`.claude/projects/p/chat-t${n}.jsonl`), ''); }
const server = spawn(process.execPath, [helper('server.mjs'), PORT, at('data/phone.key')], { env: { HOME, TMPDIR: at('tmp'), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: 'ignore' });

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
  for (const r of ['GET /herd', 'GET /picked', 'POST /picked', 'POST /voice', 'GET /tts', 'GET /watch', 'GET /talk', 'GET /screen', 'GET /screen/stream', 'POST /send', 'GET /computers', 'POST /visit', 'POST /upload', 'GET /file', 'GET /nope']) { const [m, p] = r.split(' '); assert.equal((await ask(m, p)).code, 403, r); assert.equal((await ask(m, `${p}?k=x`)).code, 403, r); assert.equal((await ask(m, p, '', { 'x-yolasso-key': 'x' })).code, 403, r); }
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
  // A new name for an agent from the phone: its Herdr label (Rex: its block's label), there at once in /herd. The key is needed;
  // a name is one line of 1 to 40 characters. /herd says it can, so a phone shows it only for a Mac that can.
  const herd = async () => JSON.parse((await ask('GET', `/herd?${k}`)).body);
  assert.deepEqual((await herd()).can, ['rename', 'call']);
  const renameTo = (body, kk = k) => ask('POST', `/rename?${kk}`, JSON.stringify(body));
  assert.equal((await renameTo({ terminal: 't2', name: 'x' }, 'k=nope')).code, 403);
  for (const body of [{ terminal: 't2', name: '   ' }, { terminal: 't2', name: 'x'.repeat(41) }, { terminal: 't2' }, { terminal: '../t2', name: 'x' }]) assert.equal((await renameTo(body)).code, 400, JSON.stringify(body));
  const renamed = await renameTo({ terminal: 't2', name: '  Notes\n  Two ' });
  assert.equal(renamed.code, 200); assert.deepEqual(JSON.parse(renamed.body), { ok: true, terminal: 't2', name: 'notes two' });
  assert.equal(fs.readFileSync(at('label-t2'), 'utf8'), 'voice.name=Notes Two');
  assert.equal((await herd()).agents.find((a) => a.terminal === 't2').name, 'notes two', 'the list has it at once');
  fs.rmSync(at('label-t2'));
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
  // and that's who you're with now, for every device: a look at /picked right after doesn't take you back to t1
  assert.equal(JSON.parse((await ask('GET', `/picked?${k}`)).body).picked.terminal, 't2'); await ask('POST', `/picked?${k}`, JSON.stringify({ terminal: 't1', name: 'trading' }));
  // Two tags, each on its own line: a voice there's none of is said and does nothing else, and the move still happens.
  { const both = await send('two tags'); assert.deepEqual(both.map((e) => e.ev), ['sent', 'switch', 'text', 'done', 'end']); assert.equal(both[1].to.terminal, 't2'); assert.match(both[1].to.hello, /voice called Ethan.*Notes\.$/);
    assert.equal(JSON.parse((await ask('GET', `/picked?${k}`)).body).picked.terminal, 't2'); await ask('POST', `/picked?${k}`, JSON.stringify({ terminal: 't1', name: 'trading' })); }
  fs.writeFileSync(at('broken'), ''); assert.match(said(await send('move me')).join(), /^Moving you\. Sorry/); fs.rmSync(at('broken'));
  // Where you are: the phone that can say so is asked (location), its POST /location goes to that agent alone, and the answer
  // follows. Only while it's asked. Without `location` (the Mac's chat, an older phone) the agent hears so at once.
  const chatOf1 = () => fs.readFileSync(at('.claude/projects/p/chat-t1.jsonl'), 'utf8');
  assert.equal((await ask('POST', `/location?${k}`, JSON.stringify({ terminal: 't1', text: 'x' }))).code, 409, 'not asked');
  const located = await new Promise((ok) => { const got = []; let b = ''; const r = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: `/send?${k}` }, (res) => {
    res.setEncoding('utf8').on('data', async (c) => { b += c; let i; while ((i = b.indexOf('\n\n')) >= 0) { const e = JSON.parse(b.slice(6, i)); b = b.slice(i + 2); got.push(e);
      if (e.ev === 'location') { assert.equal(e.agent, 'trading'); assert.equal((await ask('POST', `/location?${k}`, JSON.stringify({ terminal: 't2', text: 'elsewhere' }))).code, 409, 'another agent'); assert.equal((await ask('POST', `/location?${k}`, JSON.stringify({ terminal: 't1', text: '1 Main St · within 20 m · 1:52 PM' }))).code, 200); } } }).on('end', () => ok(got));
  }); r.end(JSON.stringify({ terminal: 't1', words: 'where am i', speak: true, from: '1', location: true })); });
  assert.deepEqual(located.map((e) => e.ev), ['sent', 'location', 'text', 'done', 'end']); assert.deepEqual(said(located), ['Hello.']);
  assert.match(chatOf1(), /From the Yo Lasso app, not from the user\. \(Location: 1 Main St · within 20 m · 1:52 PM\)/); assert.doesNotMatch(chatOf1(), /elsewhere/);
  const talked1 = JSON.parse((await ask('GET', `/talk?${k}&t=t1`)).body).items; assert.deepEqual(talked1.slice(-3).map((i) => i.kind), ['you', 'location', 'say']); assert.equal(talked1.at(-2).text, 'Location: 1 Main St · within 20 m · 1:52 PM');
  const unlocated = await send('where am i'); assert.deepEqual(unlocated.map((e) => e.ev), ['sent', 'text', 'done', 'end']); assert.match(chatOf1(), /\(Location: not available from here, ask again in the Yo Lasso iPhone app\)/);

  // Only the device you used last speaks: the other one is told.
  const slow = send('slow', 'phone-a'); await sleep(700); fs.writeFileSync(at('data/last'), 'mac'); const got = (await slow).map((e) => e.ev); assert.ok(got.includes('elsewhere') && got.indexOf('elsewhere') < got.indexOf('text'), got.join()); assert.ok(!(await send('hi', 'mac')).some((e) => e.ev === 'elsewhere'));
  // The same conversation for whoever asks. Asking often at the same time is fine.
  const talks = await Promise.all(Array.from({ length: 12 }, () => ask('GET', `/talk?${k}&t=t1`))); assert.equal(new Set(talks.map((r) => r.body)).size, 1); assert.equal(JSON.parse(talks[0].body).items.at(-1).text, 'Hello.');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(at('data/talked.json'), 'utf8'))[0]).sort(), ['at', 'chat', 'machine', 'name', 'terminal']); assert.ok(!fs.readFileSync(at('data/talked.json'), 'utf8').includes('move me'));
  // What an agent said last, for the phone's banner: its name, its newest bubble in your Yo Lasso conversation, and that it's new (a message: push.mjs).
  { const l = JSON.parse((await ask('GET', `/last?${k}&t=t1`)).body); assert.equal(l.name, 'trading'); assert.equal(l.said, 'Hello.'); assert.equal(l.lately, true);
    assert.equal(JSON.parse((await ask('GET', `/last?${k}&t=t2`)).body).lately, false); assert.equal((await ask('GET', `/last?${k}&t=..`)).code, 400); assert.equal((await ask('GET', '/last?t=t1')).code, 403); }
  // What you hear when you're moved to an agent: the last thing it said, also when you only typed to it, or its open question.
  const log = (...l) => fs.appendFileSync(at('.claude/projects/p/chat-t2.jsonl'), l.map((e) => JSON.stringify(e) + '\n').join('')), of = async () => JSON.parse((await ask('GET', `/talk?${k}&t=t2`)).body), says = (...content) => ({ type: 'assistant', message: { content } });
  assert.equal((await of()).said, ''); log({ type: 'user', message: { content: 'typed' } }, says({ type: 'text', text: 'All typed. [lasso: voice Miles here]' })); let r = await of(); assert.deepEqual([r.items, r.said], [[], 'All typed.']);
  log({ type: 'user', message: { content: '/yolasso-converse hi' } }, says({ type: 'text', text: 'Hi there.' }), { type: 'system', subtype: 'turn_duration' }); r = await of(); assert.equal(r.said, 'Hi there.'); assert.equal(r.items.at(-1).text, r.said);
  log(says({ type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: { questions: [{ question: 'Red or blue?' }] } })); assert.equal((await of()).said, 'Red or blue?'); log({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'q', content: 'Red' }] } }); assert.equal((await of()).said, 'Hi there.');
  // Your other computers: only what the app said, over the server's input, and only links that are their own address. The phone
  // gets names, addresses and fingerprints; a link only from /visit. It asks the app now and then.
  assert.deepEqual(JSON.parse((await ask('GET', `/computers?${k}`)).body).computers, null);
  const fed = spawn(process.execPath, [helper('server.mjs'), PORT + 1, at('data/phone.key')], { env: { HOME, TMPDIR: at('tmp'), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: ['pipe', 'pipe', 'ignore'] }); let out = ''; fed.stdout.on('data', (c) => (out += c));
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
  { const t0 = Date.now(), p = spawn(process.execPath, [helper('bridge.mjs'), 't9', 'hello there'], { env: { HOME, TMPDIR: at('tmp'), YOLASSO_DATA: at('data'), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: ['ignore', 'pipe', 'inherit'] }); let out = ''; p.stdout.on('data', (c) => (out += c));
    const kill = setTimeout(() => p.kill(), 20000); await new Promise((r) => p.on('exit', r)); clearTimeout(kill); const got = out.trim().split('\n').map((l) => JSON.parse(l));
    assert.deepEqual(got.map((e) => e.ev), ['sent', 'queued', 'text', 'done'], out); assert.match(got[2].text, /is done\. Its answer is in its terminal/); assert.ok(+fs.readFileSync(at('t9'), 'utf8') > 12, 'not in the gap before its turn'); assert.ok(Date.now() - t0 < 15000); }
  await files(key, k);
  console.log('ok');
} finally { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); }

// Files from the phone: any size (straight to disk), of any kind, kept by day, given back whole or in parts, and sent along with your words.
async function files(key, k) {
  const K = { 'x-yolasso-key': key }, up = (name, type, body, headers = {}) => ask('POST', `/upload?name=${encodeURIComponent(name)}&type=${encodeURIComponent(type)}`, body, { ...K, ...headers }).then((r) => ({ ...r, f: r.code === 200 ? JSON.parse(r.body) : null }));
  const get = (p, headers = {}) => new Promise((ok) => http.get({ host: '127.0.0.1', port: PORT, path: p, headers }, (res) => { const b = []; res.on('data', (d) => b.push(d)); res.on('end', () => ok({ code: res.statusCode, h: res.headers, body: Buffer.concat(b) })); }));
  const today = ago(0), day = at('data/attachments', today);
  // Only the old day went when the server started.
  assert.ok(!fs.existsSync(at('data/attachments', ago(40))) && fs.existsSync(at('data/attachments', ago(29), 'x')), 'the 30-day clean-up');
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  // A photo: saved under its id and a safe name, and what it is.
  const png = await up('../../My chart <1>.png', 'image/png', PNG); assert.equal(png.code, 200);
  const { f } = png; assert.match(f.id, /^[\w-]{12}$/); assert.deepEqual([f.name, f.type, f.size, f.kind], ['My chart 1.png', 'image/png', PNG.length, 'image']);
  assert.deepEqual(fs.readFileSync(path.join(day, `${f.id}-My chart 1.png`)), PNG); assert.equal(f.src, `/file?id=${f.id}&s=${f.src.split('&s=')[1]}`); assert.equal(f.thumb, f.src + '&thumb=1');
  // Kinds: from the type, then the name. A missing extension comes from the type.
  for (const [name, type, kind, saved] of [['notes', 'text/plain', 'file', 'notes.txt'], ['Spec.PDF', '', 'pdf', 'Spec.PDF'], ['clip.mov', 'application/octet-stream', 'video', 'clip.mov'], ['scan', 'image/heic', 'image', 'scan.heic'], ['a/b\\c.csv', 'text/csv', 'file', 'a b c.csv'], ['', '', 'file', 'file']]) {
    const r = await up(name, type, 'x'); assert.equal(r.code, 200, name); assert.deepEqual([r.f.kind, r.f.name], [kind, saved], name);
  }
  // No size limit: 110 MB with no length given comes in whole, a piece at a time. Only more than the computer has room for is
  // turned away, at once from its length; nothing is kept then.
  const big = await ask('POST', '/upload?name=big.mp4&type=video/mp4', 'x'.repeat(10), { ...K, 'content-length': String(2 ** 52) }).catch((e) => ({ code: e.code }));
  assert.deepEqual([big.code, big.body], [413, 'Not enough room on your computer for that file']);
  const flood = await new Promise((ok) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: '/upload?name=flood.bin', headers: K }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ code: res.statusCode, body: b })); });
    r.on('error', (e) => ok({ code: e.code })); const mb = Buffer.alloc(1024 * 1024); let n = 0; const more = () => { while (n++ < 110) if (!r.write(mb)) return void r.once('drain', more); r.end(); }; more();
  });
  assert.equal(flood.code, 200, flood.body); const fl = JSON.parse(flood.body); assert.equal(fl.size, 110 * 1024 * 1024);
  assert.equal(fs.statSync(path.join(day, `${fl.id}-flood.bin`)).size, 110 * 1024 * 1024); fs.rmSync(path.join(day, `${fl.id}-flood.bin`));
  assert.ok(!fs.readdirSync(day).some((n) => n.endsWith('.part') || n.includes('big')), 'nothing kept'); assert.equal((await ask('GET', '/ping')).body, 'yolasso', 'still there');
  // Given back: with the key, or at its own signed address (from anywhere), in parts too. Not at a made-up one.
  let r = await get(`/file?id=${f.id}`, K); assert.deepEqual([r.code, r.h['content-type'], r.h['accept-ranges']], [200, 'image/png', 'bytes']); assert.deepEqual(r.body, PNG);
  assert.match(r.h['content-security-policy'], /^sandbox/); assert.equal(r.h['x-content-type-options'], 'nosniff');
  r = await get(f.src, { 'sec-fetch-site': 'cross-site' }); assert.equal(r.code, 200); assert.deepEqual(r.body, PNG);
  for (const p of [`/file?id=${f.id}&s=${'A'.repeat(22)}`, `/file?id=${f.id}&s=x`, `/file?id=${f.id}`, f.src.replace(f.id, f.id.slice(0, 11) + (f.id[11] === 'A' ? 'B' : 'A'))]) assert.equal((await get(p)).code, 403, p);
  r = await get(f.src, { range: 'bytes=2-5' }); assert.deepEqual([r.code, r.h['content-range'], r.h['content-length']], [206, `bytes 2-5/${PNG.length}`, '4']); assert.deepEqual(r.body, PNG.subarray(2, 6));
  r = await get(f.src, { range: 'bytes=-3' }); assert.deepEqual(r.body, PNG.subarray(-3)); r = await get(f.src, { range: `bytes=${PNG.length}-` }); assert.equal(r.code, 416);
  assert.deepEqual((await get(f.thumb)).body, PNG, "a photo's picture is itself"); assert.equal((await get('/file?id=nope&thumb=1', K)).code, 404);
  const txt = (await up('notes.txt', 'text/plain', 'hello')).f; assert.equal(txt.thumb, undefined); assert.equal((await get(`/file?id=${txt.id}&thumb=1`, K)).code, 404);
  // A page someone sent opens as itself, but can't do anything here.
  const page = (await up('x.html', 'text/html', '<script>alert(1)</script>')).f; r = await get(page.src); assert.equal(r.h['content-type'], 'text/html'); assert.match(r.h['content-security-policy'], /sandbox; default-src 'none'/);
  // A HEIC photo gets a JPEG for agents and pages (on a Mac).
  let photo, video;
  if (process.platform === 'darwin') {
    fs.writeFileSync(at('p.png'), PNG); execFileSync('/usr/bin/sips', ['-s', 'format', 'heic', '-z', '40', '40', at('p.png'), '--out', at('p.heic')], { stdio: 'ignore' });
    photo = (await up('IMG_0001.HEIC', 'image/heic', fs.readFileSync(at('p.heic')))).f; r = await get(photo.thumb);
    assert.deepEqual([r.code, r.h['content-type'], r.body.subarray(0, 2).toString('hex')], [200, 'image/jpeg', 'ffd8']); assert.ok(fs.existsSync(path.join(day, `${photo.id}-IMG_0001.HEIC.jpg`)));
  }
  // A video: its poster and four stills come a moment later, with ffmpeg; its length even without.
  const ffmpeg = (() => { try { execFileSync('/bin/sh', ['-c', 'PATH=$PATH:/opt/homebrew/bin:/usr/local/bin command -v ffmpeg'], { stdio: 'ignore' }); return true; } catch { return false; } })();
  if (ffmpeg) {
    execFileSync('/bin/sh', ['-c', `PATH=$PATH:/opt/homebrew/bin:/usr/local/bin ffmpeg -v error -f lavfi -i testsrc=duration=3:size=160x120:rate=10 -pix_fmt yuv420p -y "${at('v.mp4')}"`]);
    const { mp4Seconds } = await import('../helpers/files.mjs'); assert.equal(Math.round(mp4Seconds(at('v.mp4'))), 3);
    video = (await up('clip.mp4', 'video/mp4', fs.readFileSync(at('v.mp4')))).f; assert.equal(video.kind, 'video'); assert.ok(video.thumb);
    for (let i = 0; i < 100 && (await get(video.thumb)).code !== 200; i++) await sleep(100);
    r = await get(video.thumb); assert.deepEqual([r.code, r.h['content-type']], [200, 'image/jpeg']);
    const note = () => JSON.parse(fs.readFileSync(path.join(day, `${video.id}.json`), 'utf8')); for (let i = 0; i < 100 && !note().ready; i++) await sleep(100); const m = note(); assert.equal(m.stills.length, 4); assert.equal(Math.round(m.duration), 3); assert.ok(m.stills.every((s) => fs.existsSync(s)));
    r = await get(video.src, { range: 'bytes=0-1' }); assert.deepEqual([r.code, r.h['content-type'], r.body.length], [206, 'video/mp4', 2]);
  }
  // Sent with your words: the agent gets their paths in one line, and the conversation has them as files, without that line.
  const sendWith = async (words, ids) => (await ask('POST', `/send?${k}`, JSON.stringify({ terminal: 't1', words, files: ids, from: '1' }))).body;
  const ids = [f.id, ...(photo ? [photo.id] : []), ...(video ? [video.id] : []), txt.id];
  assert.match(await sendWith('Look at these', ids), /"ev":"done"/);
  const lastSaid = () => fs.readFileSync(at('.claude/projects/p/chat-t1.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).findLast((e) => e.type === 'user').message.content;
  const said = lastSaid(), line = said.split('\n\n')[1]; assert.ok(said.startsWith('Look at these\n\n(Attached: '), said);
  assert.ok(line.includes(path.join(day, `${f.id}-My chart 1.png`)) && line.includes(path.join(day, `${txt.id}-notes.txt`)), line);
  if (photo) assert.ok(line.includes(`${photo.id}-IMG_0001.HEIC.jpg`) && !line.includes('IMG_0001.HEIC,'), 'the JPEG, not the HEIC');
  if (video) assert.match(line, new RegExp(`${video.id}-clip\\.mp4 \\(stills: [^)]*${video.id}-frame-1\\.jpg, [^)]*frame-4\\.jpg\\)`));
  let talked = JSON.parse((await ask('GET', `/talk?${k}&t=t1`)).body).items, mine = talked.at(-2);
  assert.equal(mine.text, 'Look at these'); assert.deepEqual(mine.files.map((x) => x.id), ids); assert.deepEqual(Object.keys(mine.files[0]).sort(), ['id', 'kind', 'name', 'size', 'src', 'thumb', 'type']); assert.equal(mine.files[0].name, 'My chart 1.png'); assert.equal(talked.at(-1).text, 'Hello.');
  if (photo) assert.equal(mine.files[1].name, 'IMG_0001.HEIC', 'its own name');
  // Files alone, no words. Ten at most, and only ones it has.
  assert.match(await sendWith('', [f.id]), /"ev":"done"/); assert.ok(lastSaid().startsWith('(Attached: '));
  talked = JSON.parse((await ask('GET', `/talk?${k}&t=t1`)).body).items; assert.deepEqual([talked.at(-2).text, talked.at(-2).files[0].id], ['', f.id]);
  for (const [files, words] of [[['nope'], 'x'], [Array(11).fill(f.id), 'x'], ['x', 'x'], [[], '']]) assert.equal((await ask('POST', `/send?${k}`, JSON.stringify({ terminal: 't1', words, files }))).code, 400, JSON.stringify(files));
  // To an agent on another computer: copies go there first, in pieces when there's no ssh, with the same names.
  const { copyOver } = await import('../helpers/bridge.mjs'), was = process.env.PATH; process.env.PATH = `${at('bin')}:${was}`;
  try {
    const blob = path.join(day, 'blob.bin'); fs.writeFileSync(blob, crypto.randomBytes(120 * 1024));
    const there = await copyOver('box/t1', [{ path: blob, stills: [path.join(day, `${f.id}-My chart 1.png`)] }], { home: async () => at('far') });
    assert.deepEqual(there, [{ path: at('far/.yolasso/attachments', today, 'blob.bin'), stills: [at('far/.yolasso/attachments', today, `${f.id}-My chart 1.png`)] }]);
    assert.deepEqual(fs.readFileSync(there[0].path), fs.readFileSync(blob)); assert.deepEqual(fs.readFileSync(there[0].stills[0]), PNG);
  } finally { process.env.PATH = was; }
}

