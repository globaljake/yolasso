// Checks /events (helpers/events.mjs) through the server, with a pretend Herdr and Claude Code chats written here: a question
// shows within a second, its answer turns it back to working, several phones each get it, the long poll, the key, and that
// nothing is left running when the phones go. Twice: with fs.watch, and with the 500 ms look that stands in where it fails.
//   node checks/events.mjs
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { toolsOpen, endedAt, hoping, hoped } from '../helpers/events.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lines = (...l) => l.map((e) => JSON.stringify(e) + '\n').join('');

// The tool calls still waiting: a call without its result yet, not its agents' (sidechain), none once the turn has ended.
const use = (id, more = {}) => JSON.stringify({ type: 'assistant', ...more, message: { content: [{ type: 'tool_use', id, name: 'Bash', input: {} }] } });
const result = (id) => JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
assert.deepEqual([...toolsOpen([use('a'), use('b'), result('a')])], ['b']);
assert.deepEqual([...toolsOpen([use('a'), use('s', { isSidechain: true }), 'not json', '{"type":"assistant", "half'])], ['a']);
assert.deepEqual([...toolsOpen([use('a'), JSON.stringify({ type: 'system', subtype: 'turn_duration' })])], []);
assert.deepEqual([...toolsOpen([result('a')], new Set(['a', 'b']))], ['b']);
// Sent to from Yo Lasso at 1000: working till something says otherwise after that (its terminal, its note, a turn's end), 20 s at most.
const idle = { status: 'idle', since: 5, t: { status_ms: 5 }, c: { status: 'idle', statusAt: 4 } };
assert.deepEqual(hoped(1000, idle, 1500), { ...idle, status: 'working', since: 1000 });
for (const [why, st] of [['its terminal', { ...idle, t: { status_ms: 1200 } }], ['its note', { ...idle, c: { status: 'idle', statusAt: 1200 } }], ['our words reached it', { ...idle, c: { status: 'idle', promptedAt: 900 } }], ['a turn ended', { ...idle, end: 1300 }]]) assert.equal(hoping(1000, st, 1500), false, why);
assert.equal(hoping(1000, idle, 21500), false, '20 s at most'); assert.equal(hoping(1000, { ...idle, c: { status: 'idle', promptedAt: 1000 - 9000 } }, 1500), true, 'an older prompt');
assert.equal(hoped(1000, { ...idle, status: 'blocked' }, 1500).status, 'blocked'); assert.equal(hoped(0, idle, 1500), idle); assert.equal(hoped(undefined, idle), idle);
assert.equal(endedAt(lines({ type: 'user' }, { type: 'system', subtype: 'turn_duration', timestamp: '2026-12-26T10:00:00.000Z' }, { type: 'user' })), Date.parse('2026-12-26T10:00:00.000Z'));
assert.equal(endedAt(lines({ type: 'user' })), 0);

async function check(mode) {
  const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-events-')), at = (...p) => path.join(HOME, ...p), PORT = 19700 + Math.floor(Math.random() * 1000);
  const chat = (t) => at(`.claude/projects/p/chat-${t}.jsonl`), add = (t, ...l) => fs.appendFileSync(chat(t), lines(...l));
  // The pretend `hc`: t1 and t2 are Claude Codes, t3 is Codex. Each one's status is in the file status-<t>, and every call is
  // written down in `calls`, so it shows whether anything still runs.
  const HC = `import fs from 'node:fs';
const [cmd, t] = process.argv.slice(2), f = (n) => ${JSON.stringify(HOME)} + '/' + n; fs.appendFileSync(f('calls'), cmd + '\\n');
const st = (t) => { try { return fs.readFileSync(f('status-' + t), 'utf8').trim().split(' '); } catch { return ['idle', '1']; } };
if (cmd === 'ls') console.log(JSON.stringify({ terminals: ['t1', 't2', 't3'].map((address) => ({ address, state: 'live' })) }));
const shown = f('screen-' + t); if (cmd === 'read') console.log(JSON.stringify({ text: fs.existsSync(shown) ? fs.readFileSync(shown, 'utf8') : '' }));
if (cmd === 'keys' && fs.existsSync(f('screen-' + process.argv[3]))) fs.rmSync(f('screen-' + process.argv[3]));
if (cmd === 'get') { const [state, ms] = st(t); console.log(JSON.stringify({ address: t, state: 'live', name: t, cwd: '/x', status: { app: t === 't3' ? 'codex' : 'claude-code', state }, status_ms: +ms, foreground: { pid: +t.slice(1) } })); }`;
  for (const d of ['bin', 'data', '.claude/sessions', '.claude/projects/p']) fs.mkdirSync(at(d), { recursive: true });
  fs.writeFileSync(at('hc.mjs'), HC); fs.writeFileSync(at('bin/hc'), `#!/bin/sh\nexec "${process.execPath}" "${at('hc.mjs')}" "$@"\n`, { mode: 0o755 });
  fs.writeFileSync(at('bin/herdr-app'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  for (const n of [1, 2]) { fs.writeFileSync(at(`.claude/sessions/${n}.json`), JSON.stringify({ pid: n, sessionId: `chat-t${n}`, startedAt: 1, status: 'idle' })); fs.writeFileSync(chat(`t${n}`), lines({ type: 'user', message: { content: 'hi' } })); }
  const status = (t, s, ms) => fs.writeFileSync(at(`status-${t}`), `${s} ${ms}`);
  status('t1', 'working', 100); status('t2', 'idle', 200); status('t3', 'working', 300);
  const env = { HOME, TMPDIR: os.tmpdir(), PATH: `${at('bin')}:/usr/bin:/bin`, YOLASSO_EVENTS_BEAT: '400', ...(mode === 'poll' && { YOLASSO_EVENTS_POLL: '1' }) };
  const server = spawn(process.execPath, [new URL('../helpers/server.mjs', import.meta.url).pathname, PORT, at('data/phone.key')], { env, stdio: 'ignore' });

  const ask = (method, p, headers = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, async (res) => { let b = ''; for await (const c of res.setEncoding('utf8')) b += c; ok({ code: res.statusCode, body: b }); }); r.on('error', no); r.end(); });
  // A phone listening: every event, with when it came. close() hangs up.
  const listen = (p, method = 'GET', headers = {}) => new Promise((ok, no) => {
    const got = [], r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, (res) => {
      let b = ''; res.setEncoding('utf8').on('data', (c) => { b += c; for (let i; (i = b.indexOf('\n\n')) >= 0;) { const e = b.slice(0, i); b = b.slice(i + 2); if (e.startsWith('data: ')) got.push({ ...JSON.parse(e.slice(6)), came: Date.now() }); } });
      ok({ code: res.statusCode, type: res.headers['content-type'], got, close: () => r.destroy(),
        async until(f, ms = 3000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(20)) { const e = got.find(f); if (e) return e; } return null; } });
    });
    r.on('error', no); r.end();
  });
  const calls = () => (fs.existsSync(at('calls')) ? fs.readFileSync(at('calls'), 'utf8').split('\n').length : 0);
  // Whether the server has the chat file open (fs.watch keeps it open on a Mac); null where that can't be told.
  const holds = (file) => { if (mode === 'poll') return null; try { return execFileSync('lsof', ['-p', String(server.pid)], { encoding: 'utf8' }).includes(file); } catch (e) { return e.status === 1 ? false : null; } };
  try {
    for (let i = 0; i < 50 && !(await ask('GET', '/ping').catch(() => null)); i++) await sleep(100);
    const key = fs.readFileSync(at('data/phone.key'), 'utf8').trim(), k = `k=${key}`;

    // The key is needed, for the stream and the long poll, either way it's sent.
    for (const [m, p, h] of [['GET', '/events'], ['POST', '/events'], ['GET', '/events?wait=1'], ['GET', '/events?k=nope'], ['GET', '/events', { 'x-yolasso-key': 'nope' }]]) assert.equal((await ask(m, p, h)).code, 403, `${m} ${p}`);
    await sleep(300); assert.equal(calls(), 0, 'nothing looked at for a phone without the key');

    // Connected: hello, then how each agent is now.
    const a = await listen(`/events?${k}`);
    assert.equal(a.code, 200); assert.equal(a.type, 'text/event-stream');
    assert.ok(await a.until((e) => e.type === 'hello'));
    assert.ok(await a.until((e) => e.type === 'status' && e.terminal === 't2'), 'the agents as they are');
    const now = (t) => a.got.findLast((e) => e.type === 'status' && e.terminal === t);
    assert.deepEqual([now('t1').status, now('t1').since, now('t2').status, now('t3').status, now('t3').since], ['working', 100, 'idle', 'working', 300]);
    // Several phones at once; the iPhone app's way is a POST, with the key in its header.
    const b = await listen('/events', 'POST', { 'x-yolasso-key': key, 'content-type': 'application/json' });
    assert.equal(b.code, 200); assert.ok(await b.until((e) => e.type === 'status' && e.terminal === 't1'));
    assert.ok(await a.until((e) => e.type === 'beat', 2000), 'a beat keeps it open');
    await sleep(400);      // the terminal looked at again after the first look: settled
    if (holds(chat('t1')) !== null) { assert.equal(holds(chat('t1')), true, 'a working one is watched'); assert.equal(holds(chat('t2')), false, 'an idle one is not'); }

    // A question: blocked, and the ask, within a second, for both. Its `at` is the question's time, and so is `since`.
    const asked = Date.now(), when = new Date(asked - 50).toISOString();
    add('t1', { type: 'assistant', timestamp: when, message: { id: 'm1', content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ question: 'Which?', header: 'Pick', options: [{ label: 'A' }, { label: 'B' }] }] } }] } });
    const e1 = await a.until((e) => e.type === 'ask' && e.terminal === 't1', 1000), e2 = await b.until((e) => e.type === 'ask' && e.terminal === 't1', 1000);
    assert.ok(e1 && e2, 'the ask within a second'); assert.equal(e1.at, Date.parse(when));
    const blocked = a.got.find((e) => e.type === 'status' && e.terminal === 't1' && e.status === 'blocked');
    assert.ok(blocked && blocked.came <= e1.came, 'blocked comes first'); assert.equal(blocked.since, Date.parse(when));
    const askMs = e1.came - asked;
    // What /herd says is the same, so the phone doesn't ask for the question twice.
    const herd = JSON.parse((await ask('GET', `/herd?${k}`)).body).agents.find((x) => x.terminal === 't1');
    assert.deepEqual([herd.status, herd.since], ['blocked', Date.parse(when)]);

    // Answered: working again within a second, and no other ask.
    const answered = Date.now();
    add('t1', { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'A' }] } });
    const back = await a.until((e) => e.type === 'status' && e.terminal === 't1' && e.status === 'working' && e.came >= answered, 1000);
    assert.ok(back, 'working again within a second'); const backMs = back.came - answered;
    assert.equal(a.got.filter((e) => e.type === 'ask').length, 1);
    // A status only Herdr knows (a permission prompt) is caught by the look again a second after the chat changed.
    add('t1', { type: 'assistant', message: { id: 'm2', content: [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'ls' } }] } });
    status('t1', 'blocked', 500);
    const perm = await a.until((e) => e.type === 'status' && e.terminal === 't1' && e.status === 'blocked' && e.since === 500, 2500);
    assert.ok(perm, 'a permission prompt within about a second'); status('t1', 'working', 600);
    // Sent to from Yo Lasso (bridge.mjs writes talked.json): working within a second, though Herdr and its note still say idle;
    // then idle again as soon as its turn ends. A short turn its note says it's busy for: working, then idle, each within a second
    // or so (2026-12-26: a turn of 10 s showed nothing).
    const talkedTo = (terminal) => { const f = at('data/talked.json'); fs.writeFileSync(f + '.tmp', JSON.stringify([{ terminal, chat: 'chat-t2', name: terminal, at: Date.now() }])); fs.renameSync(f + '.tmp', f); };
    const sentAt = Date.now(); talkedTo('t2');
    const hopeful = await a.until((e) => e.type === 'status' && e.terminal === 't2' && e.status === 'working' && e.came >= sentAt, 1500);
    assert.ok(hopeful, 'working within a second of a send'); const sentMs = hopeful.came - sentAt;
    await sleep(1500); assert.equal(now('t2').status, 'working', 'still, while nothing says otherwise');
    const endAt = Date.now(); add('t2', { type: 'system', subtype: 'turn_duration', timestamp: new Date().toISOString() });
    assert.ok(await a.until((e) => e.type === 'status' && e.terminal === 't2' && e.status === 'idle' && e.came >= endAt, 2500), 'idle again once its turn ended');
    const note2 = (st) => fs.writeFileSync(at('.claude/sessions/2.json'), JSON.stringify({ pid: 2, sessionId: 'chat-t2', startedAt: 1, status: st, statusUpdatedAt: Date.now() }));
    const busyAt = Date.now(); note2('busy');
    assert.ok(await a.until((e) => e.type === 'status' && e.terminal === 't2' && e.status === 'working' && e.came >= busyAt, 2000), 'its note says busy: working');
    const idleAt = Date.now(); note2('idle');
    assert.ok(await a.until((e) => e.type === 'status' && e.terminal === 't2' && e.status === 'idle' && e.came >= idleAt, 2000), 'its note says idle: idle');
    // Another agent's status, seen with the list every 5 s.
    status('t3', 'done', 700);
    assert.ok(await a.until((e) => e.type === 'status' && e.terminal === 't3' && e.status === 'done', 6000), 'the list again');

    // The long poll: without `after`, how each is now, at once; with it, the first change.
    const first = JSON.parse((await ask('GET', `/events?wait=5&${k}`)).body);
    assert.ok(Number.isInteger(first.seq)); assert.deepEqual(first.events.map((e) => e.terminal).sort(), ['t1', 't2', 't3']);
    const polled = ask('GET', `/events?wait=5&after=${first.seq}&${k}`), t0 = Date.now();
    await sleep(200); add('t1', { type: 'assistant', timestamp: new Date().toISOString(), message: { id: 'm3', content: [{ type: 'tool_use', id: 'q2', name: 'AskUserQuestion', input: { questions: [{ question: 'Sure?', options: [{ label: 'Yes' }] }] } }] } });
    const got = JSON.parse((await polled).body);
    assert.ok(got.events.some((e) => e.type === 'ask' && e.terminal === 't1'), 'the long poll has the ask'); assert.ok(Date.now() - t0 < 2000);
    const quiet = Date.now(), none = JSON.parse((await ask('GET', `/events?wait=1&after=${got.seq}&${k}`)).body);
    assert.deepEqual(none.events, []); assert.ok(Date.now() - quiet >= 900, 'it waits when nothing changes');

    // One phone goes: the other still gets news. The question answered from the phone (POST /answer): working at once, though
    // its chat gets the answer only later; then not blocked again, and no ask (the card came back, 2026-12-23).
    b.close(); await sleep(100);
    fs.writeFileSync(at('screen-t1'), fs.readFileSync(new URL('./prompts/ask1-2.1.txt', import.meta.url), 'utf8'));
    const pr = JSON.parse((await ask('GET', `/prompt?t=t1&${k}`)).body), answeredAt = Date.now();
    const posted = await new Promise((ok, no) => { const body = JSON.stringify({ terminal: 't1', id: pr.id, answers: [{ pick: 1 }] }), r = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: `/answer?${k}`, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => { res.resume(); ok(res.statusCode); }); r.on('error', no); r.end(body); });
    assert.equal(posted, 200);
    assert.ok(await a.until((e) => e.type === 'status' && e.terminal === 't1' && e.status === 'working' && e.came >= answeredAt, 1000), 'working at once, before its chat has the answer');
    await sleep(300); add('t1', { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'q2', content: 'Yes' }] } }); await sleep(800);
    assert.deepEqual(a.got.filter((e) => e.terminal === 't1' && e.came >= answeredAt && (e.type === 'ask' || e.status === 'blocked')), [], 'not blocked again');
    a.close();
    await sleep(31000);      // the long polls' 30 s go by too
    const n = calls(); await sleep(6000);
    assert.equal(calls(), n, 'nothing runs with nobody listening');
    if (holds(chat('t1')) !== null) assert.equal(holds(chat('t1')), false, 'no chat watched with nobody listening');
    console.log(`  ${mode}: ask in ${askMs} ms, answered in ${backMs} ms, sent to in ${sentMs} ms`);
  } finally { server.kill(); fs.rmSync(HOME, { recursive: true, force: true }); }
}

await Promise.all([check('watch'), check('poll')]);
console.log('events: ok');
