// Checks the Mac's chat (Sources/YoLasso/Chat.swift): the page server gives the phone app's built page at /app/, with the Mac's
// touches only at /app/?mac=1, and nothing else from that folder. Then, in WebKit (checks/chatpage.swift), the page itself
// with a pretend Herdr: the Mac's touches, Enter sends, the time when you point, the Character Viewer for the tapback's +.
//   mkdir -p .build/w && swiftc -swift-version 5 -parse-as-library checks/chatpage.swift -o .build/w/chatpage && node checks/chat.mjs
// and the window and popover (checks/chatwindow.swift, its line says how to build it). Without those it checks only the server.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-chat-')), at = (...p) => path.join(HOME, ...p), PORT = 19100 + Math.floor(Math.random() * 500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), repo = new URL('..', import.meta.url).pathname;
const HC = `import fs from 'node:fs'; import { spawn } from 'node:child_process';
const [cmd, t, said] = process.argv.slice(2), chat = (t) => ${JSON.stringify(at('.claude/projects/p/'))} + 'chat-' + t + '.jsonl', add = (...l) => fs.appendFileSync(chat(t), l.map((e) => JSON.stringify(e) + '\\n').join(''));
if (cmd === 'ls') console.log(JSON.stringify({ terminals: ['t1'].map((address) => ({ address, state: 'live' })) }));
if (cmd === 'get') console.log(JSON.stringify({ address: t, state: 'live', name: 'trading', cwd: '/x', status: { app: 'claude-code', state: 'idle' }, status_ms: 1, foreground: { pid: 1 } }));
if (cmd === 'send') { fs.appendFileSync(${JSON.stringify(at('sent'))}, said + '\\n'); add({ type: 'user', timestamp: new Date().toISOString(), message: { content: said } }); spawn(process.execPath, [process.argv[1], 'answer', t], { detached: true, stdio: 'ignore' }).unref(); }
if (cmd === 'answer') { await new Promise((r) => setTimeout(r, 200)); add({ type: 'assistant', timestamp: new Date().toISOString(), message: { id: 'r' + Date.now(), content: [{ type: 'text', text: 'Hello.' }] } }, { type: 'system', subtype: 'turn_duration' }); }`;
for (const d of ['bin', 'data', '.claude/sessions', '.claude/projects/p']) fs.mkdirSync(at(d), { recursive: true });
fs.writeFileSync(at('hc.mjs'), HC); fs.writeFileSync(at('bin/hc'), `#!/bin/sh\nexec "${process.execPath}" "${at('hc.mjs')}" "$@"\n`, { mode: 0o755 });
for (const c of ['rex', 'herdr-app', 'tailscale']) fs.writeFileSync(at('bin', c), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
fs.writeFileSync(at('.claude/sessions/1.json'), JSON.stringify({ sessionId: 'chat-t1', startedAt: 1, status: 'idle' }));
const iso = (m) => new Date(Date.now() - m * 60000).toISOString();
fs.writeFileSync(at('.claude/projects/p/chat-t1.jsonl'), [
  { type: 'user', timestamp: iso(40), message: { content: '/yolasso-converse What is the range?' } },
  { type: 'assistant', timestamp: iso(39), message: { id: 'a1', content: [{ type: 'text', text: 'Forty-two points.' }] } }, { type: 'system', subtype: 'turn_duration', timestamp: iso(39) },
].map((e) => JSON.stringify(e) + '\n').join(''));
const server = spawn(process.execPath, [path.join(repo, 'helpers/server.mjs'), PORT, at('data/phone.key')], { env: { HOME, TMPDIR: os.tmpdir(), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: 'ignore' });
const ask = (p, headers = {}, method = 'GET', body) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT, path: p, headers, method }, async (res) => { let b = ''; for await (const c of res.setEncoding('utf8')) b += c; ok({ code: res.statusCode, type: res.headers['content-type'], body: b }); }); r.on('error', no); r.end(body); });
let failed = false;
const check = async (name, f) => { try { await f(); console.log('✓', name); } catch (e) { failed = true; console.log('✗', name, '\n ', e.message.split('\n').join('\n  ')); } };
try {
  for (let i = 0; i < 50 && !(await ask('/ping').catch(() => null)); i++) await sleep(100);
  const key = fs.readFileSync(at('data/phone.key'), 'utf8').trim();

  await check('the phone page at /app/, the Mac touches only with mac=1', async () => {
    const plain = await ask(`/app/?k=${key}`), mac = await ask(`/app/?mac=1&k=${key}`);
    assert.equal(plain.code, 200); assert.match(plain.type, /text\/html/); assert.match(plain.body, /<script src="main.js">/); assert.doesNotMatch(plain.body, /mac\.(css|js)/);
    assert.equal(mac.code, 200); assert.match(mac.body, /<link rel="stylesheet" href="mac.css">\n<script type="module" src="mac.js"><\/script>\n<\/head>/);
  });
  await check('its files, with their types, and only those', async () => {
    for (const [f, t] of [['main.js', 'text/javascript'], ['look.css', 'text/css'], ['ports.js', 'text/javascript'], ['mac.js', 'text/javascript'], ['mac.css', 'text/css']]) {
      const r = await ask(`/app/${f}`); assert.equal(r.code, 200, f); assert.match(r.type, new RegExp(t), f); assert.ok(r.body.length > 100, f);
    }
    for (const p of ['/app/../server.mjs', '/app/%2e%2e/server.mjs', '/app/nope.js', '/app/sub/x.js', '/app/manifest.sig']) assert.notEqual((await ask(p)).code, 200, p);
  });
  await check('a wrong key, or another site, gets nothing', async () => {
    assert.equal((await ask('/app/?mac=1&k=wrong')).code, 403);
    assert.equal((await ask(`/app/main.js?k=${key}`, { 'sec-fetch-site': 'cross-site' })).code, 403);
    assert.equal((await ask('/talk?t=t1')).code, 403, 'the conversation needs the key');
  });
  await check('the built files are the phone app\'s, not its source', async () => {
    const files = fs.readdirSync(path.join(repo, 'helpers/app'));
    assert.ok(files.every((f) => /\.(js|css|html|json)$/.test(f)), files.join(' ')); assert.ok(!files.some((f) => f.endsWith('.elm')));
  });

  const page = path.join(repo, '.build/w/chatpage');
  if (fs.existsSync(page)) await check('the page in WebKit (checks/chatpage.swift)', async () => {
    await ask(`/picked?k=${key}`, { 'content-type': 'application/json' }, 'POST', JSON.stringify({ terminal: 't1', name: 'trading', machine: '', space: '' }));
    let out; try { out = execFileSync(page, [`http://127.0.0.1:${PORT}/app/?mac=1&k=${key}`], { encoding: 'utf8', timeout: 60000 }); } catch (e) { out = String(e.stdout ?? '') + '✗ it stopped: ' + (e.signal ?? e.status); }
    process.stdout.write(out.split('\n').filter(Boolean).map((l) => '    ' + l + '\n').join(''));
    assert.doesNotMatch(out, /✗/);
    const sent = fs.readFileSync(at('sent'), 'utf8'); assert.match(sent, /Typed on the Mac/, 'Enter sent it to the agent');
  });
  else console.log('- the page in WebKit: build .build/w/chatpage first');
  const win = path.join(repo, '.build/w/chatwindow');
  if (fs.existsSync(win)) await check('the window and the popover (checks/chatwindow.swift)', async () => {
    let out; try { out = execFileSync(win, [String(PORT), at('data/phone.key')], { encoding: 'utf8', timeout: 60000 }); } catch (e) { out = String(e.stdout ?? '') + '✗ it stopped: ' + (e.signal ?? e.status); }
    process.stdout.write(out.split('\n').filter(Boolean).map((l) => '    ' + l + '\n').join(''));
    assert.doesNotMatch(out, /✗/);
  });
  else console.log('- the window and the popover: build .build/w/chatwindow first');
} finally { server.kill(); await sleep(100); fs.rmSync(HOME, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
