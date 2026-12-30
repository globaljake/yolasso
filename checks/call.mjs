// Checks live calls (helpers/call.mjs), their routes in the page server, and the agent's tools (helpers/mcp.mjs): the ring of
// frames (by time and by size), what's kept and what goes when a call ends, the low-room stop, a frame going along with your
// words once, the call's card in the conversation, the MCP server over stdio, and registering it with a pretend `claude`. All in
// folders of its own, with a pretend Herdr and Claude Code; nothing of this computer's is looked at or changed.
//   node checks/call.mjs
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const HOME = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-check-'))), at = (...p) => path.join(HOME, ...p);
const helper = (f) => new URL(`../helpers/${f}`, import.meta.url).pathname, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (const d of ['bin', 'data', 'tmp', 'mod', 'mod-tmp', '.claude/sessions', '.claude/projects/p']) fs.mkdirSync(at(d), { recursive: true });
process.env.YOLASSO_DATA = at('mod');
const call = await import('../helpers/call.mjs'), files = await import('../helpers/files.mjs');
const { reply, resultOf, parseGet, ours, same, register, NO_CALL } = await import('../helpers/mcp.mjs');
const { attachedIn } = files, { LIVE_NOTE } = await import('../helpers/chats.mjs'), { buildMessage } = await import('../helpers/bridge.mjs');
const { watchItems } = await import('../helpers/agents.mjs');
// A JPEG header that says how big it is (enough for jpegSize; the server never decodes a frame), then `n` bytes of its own.
const jpeg = (w, h, n = 100, fill = 0) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]), Buffer.alloc(n, fill), Buffer.from([0xff, 0xd9])]);

try {
  // ---- pure ----------------------------------------------------------------------------------------------------
  const L = { ringMs: 1000, ringBytes: 300 };
  const fr = (at, size = 100) => ({ at, size });
  assert.deepEqual(call.trimRing([fr(0), fr(500), fr(1500)], 1600, L).keep.map((f) => f.at), [1500], 'older than ringMs goes');
  assert.deepEqual(call.trimRing([fr(1000), fr(1100), fr(1200), fr(1300)], 1400, L).keep.map((f) => f.at), [1100, 1200, 1300], 'then the oldest past ringBytes');
  assert.deepEqual(call.trimRing([fr(0, 999)], 5000, L).keep.length, 1, 'the newest always stays');
  const ten = Array.from({ length: 10 }, (_, i) => fr(i * 100));
  assert.deepEqual(call.sample(ten, 0, 4).map((f) => f.at), [0, 300, 600, 900]); assert.deepEqual(call.sample(ten, 750, 4).map((f) => f.at), [800, 900]); assert.deepEqual(call.sample(ten, 0, 1).map((f) => f.at), [900]);
  const c0 = { start: 0, seen: 0, said: 0 }, lim = { hardMs: 100, goneMs: 50, idleMs: 70 };
  assert.equal(call.overWhy({ ...c0, seen: 40, said: 40 }, 60, lim), ''); assert.equal(call.overWhy({ ...c0, said: 60 }, 60, lim), 'phone-gone');
  assert.equal(call.overWhy({ ...c0, seen: 60 }, 80, lim), 'idle'); assert.equal(call.overWhy({ ...c0, seen: 99, said: 99 }, 100, lim), 'hard-stop');
  assert.deepEqual(call.capKept([fr(1, 40), fr(2, 40), fr(3, 40)], 90).drop.map((f) => f.at), [1]);
  assert.match(call.liveName(new Date(2026, 0, 2, 3, 4, 5).getTime()), /^live-030405\.jpg$/);
  assert.deepEqual(call.jpegSize(jpeg(2000, 1500)), { w: 2000, h: 1500 }); assert.equal(call.jpegSize(Buffer.from('nope')), null);
  // Folding: what was said in a call goes into its card, which goes where the call began; lines without a time stay.
  const card = (id) => ({ kind: 'call', id }), calls = [{ start: 10000, end: 20000, card: card('a') }, { start: 500, end: 900, card: card('old') }];
  const items = [{ kind: 'you', text: '1', at: 5000 }, { kind: 'say', text: 'x' }, { kind: 'you', text: '2', at: 12000 }, { kind: 'say', text: '3', at: 24000 }, { kind: 'say', text: 'y' }, { kind: 'you', text: '4', at: 30000 }];
  assert.deepEqual(call.fold(items, calls).map((i) => i.text ?? i.id), ['1', 'x', 'a', 'y', '4']);
  assert.deepEqual(call.fold(items.slice(0, 1), calls).map((i) => i.text ?? i.id), ['1', 'a'], 'a call after the last line: at the end');
  assert.deepEqual(call.fold([], calls), []); assert.deepEqual(call.fold(items, []), items);
  const cc = call.cardOf({ id: 'c', start: 5, seconds: 150, frames: [{ id: 'f1', t: 3 }, { id: 'gone', t: 9 }], lines: [{ who: 'you', text: 'hi', at: 7 }] }, (id) => (id === 'gone' ? null : { id, src: '/x' }));
  assert.deepEqual(cc, { kind: 'call', text: 'Live call · 3 min', at: 5, call: { id: 'c', seconds: 150, frames: [{ id: 'f1', src: '/x', t: 3 }], lines: [{ who: 'you', text: 'hi' }] } });
  // The note in a live call goes after the words and files, and is never shown as something you said.
  const msg = buildMessage({ words: 'what is this', attached: '(Attached: /h/attachments/2026-01-02/abcdefghijkl-live-010203.jpg)', skill: true, app: 'claude-code', live: true });
  assert.ok(msg.startsWith('/yolasso-converse what is this\n\n(Attached: ') && msg.endsWith(`\n\n${LIVE_NOTE}`), msg);
  const back = watchItems({ type: 'user', message: { content: `<command-message>yolasso-converse</command-message>\n<command-name>/yolasso-converse</command-name>\n<command-args>${msg.slice(18)}</command-args>` } });
  assert.equal(back[0].text, 'what is this'); assert.equal(back[0].files.length, 1);
  assert.equal(watchItems({ type: 'user', message: { content: msg } })[0].text, 'what is this');
  assert.equal(attachedIn(msg.replace(LIVE_NOTE, '')).files.length, 1);
  // Go live, conversational (0.8.28): the live skill's command, what happened since as one more note, an Esc that ends a turn,
  // each text once per call, never idle while the agent works, and the call's own follower saying only untagged words.
  const { liveNote, isLive, conversation } = await import('../helpers/chats.mjs'), { eventsFor, isInterrupted } = await import('../helpers/bridge.mjs'), { spoken } = await import('../helpers/watch-call.mjs');
  assert.equal(buildMessage({ words: 'hi', skill: true, app: 'claude-code', live: true, liveSkill: true }), `/yolasso-live hi\n\n${LIVE_NOTE}`);
  assert.equal(buildMessage({ words: 'hi', skill: true, app: 'claude-code', live: true, liveSkill: false }), `/yolasso-converse hi\n\n${LIVE_NOTE}`, 'no live skill: the converse one and the note');
  assert.equal(buildMessage({ words: 'hi', skill: true, app: 'codex', live: true, liveSkill: true }), `$yolasso-converse hi\n\n${LIVE_NOTE}`, 'only Claude Code has it');
  assert.equal(buildMessage({ words: 'hi', skill: true, app: 'claude-code', liveSkill: true }), '/yolasso-converse hi', 'not in a call: never');
  assert.equal(liveNote({}), ''); assert.equal(liveNote(), '');
  assert.equal(liveNote({ cut: 'The timer "shows" (20)' }), "(Live call: Your last reply was cut off after: 'The timer shows 20'. They didn't hear the rest.)");
  assert.equal(liveNote({ cut: '' }), '(Live call: They cut your last reply off before hearing any of it.)');
  assert.equal(liveNote({ seeing: 'camera-back' }), "(Live call: They're showing you their back camera.)");
  assert.equal(liveNote({ seeing: 'camera-front', screen: 'Hello' }), '(Live call: Their front camera shows, read by the app: Hello.)');
  assert.equal(liveNote({ seeing: 'voice' }), '', 'voice only: nothing to say');
  assert.match(liveNote({ added: true, continues: true }), /They weren't done: this finishes what they were saying/); assert.doesNotMatch(liveNote({ added: true, continues: true }), /while you were still working/, 'a continuation, not an addition');
  assert.match(liveNote({ cancelled: true, added: true }), /^\(Live call: They said stop while you worked: Esc was pressed[^()]*They added this while you were still working[^()]*\.\)$/);
  const noted = buildMessage({ words: 'no the other one', skill: true, app: 'claude-code', live: true, liveSkill: true, note: { cut: 'Sure, the' } });
  assert.ok(noted.endsWith("\n\n(Live call: Your last reply was cut off after: 'Sure, the'. They didn't hear the rest.)"));
  assert.equal(watchItems({ type: 'user', message: { content: `<command-message>yolasso-live</command-message>\n<command-name>/yolasso-live</command-name>\n<command-args>${noted.slice(14)}</command-args>` } })[0].text, 'no the other one', 'notes never shown');
  assert.equal(watchItems({ type: 'user', message: { content: `<command-name>/yolasso-live</command-name>\n<command-args>hey${'\n\n' + LIVE_NOTE}</command-args>` } })[0].live, true, 'tagged live');
  assert.ok(isLive(`/yolasso-live hi`) && isLive(`hi\n\n${LIVE_NOTE}`) && !isLive('/yolasso-converse hi'));
  const conv = conversation([{ kind: 'you', text: 'a', aloud: true, live: true, at: 1 }, { kind: 'say', text: 'b', at: 2 }, { kind: 'end' }, { kind: 'say', text: 'later', at: 3, id: 'x' }, { kind: 'end' }, { kind: 'you', text: 'c', aloud: true, at: 4 }, { kind: 'say', text: 'd', at: 5 }, { kind: 'end' }], true);
  assert.deepEqual(conv.map((i) => [i.text, !!i.live]), [['a', true], ['b', true], ['later', true], ['c', false], ['d', false]], 'a call\'s lines, and its own turns after, are live');
  assert.ok(isInterrupted({ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } }) && isInterrupted({ type: 'user', message: { content: '[Request interrupted by user for tool use]' } }));
  assert.ok(!isInterrupted({ type: 'user', isSidechain: true, message: { content: '[Request interrupted by user]' } }));
  assert.deepEqual(eventsFor({ type: 'user', message: { content: '[Request interrupted by user]' } }, new Set()), [{ ev: 'done', interrupted: true }], 'Esc ends the turn');
  assert.deepEqual(eventsFor({ type: 'assistant', uuid: 'u1', message: { content: [{ type: 'text', text: 'One.' }, { type: 'tool_use', id: 't9', name: 'Read', input: { file_path: '/a/server.mjs' } }] } }, new Set()),
    [{ ev: 'text', text: 'One.', id: 'u1:0' }, { ev: 'tool', text: 'Read: /a/server.mjs', id: 't9' }]);
  const told = new Set(); assert.deepEqual([call.once(told, 'a'), call.once(told, 'a'), call.once(told, 'b'), call.once(told, undefined), call.once(told, undefined)], [true, false, true, true, true], 'each id once; no id: always');
  assert.equal(call.overWhy({ ...c0, seen: 79, open: 1 }, 80, lim), '', 'the agent still works: not idle'); assert.equal(call.overWhy({ ...c0, seen: 79, worked: 20 }, 80, lim), '', 'worked lately: not idle');
  assert.equal(call.overWhy({ ...c0, seen: 80, open: 1 }, 100, lim), 'hard-stop', 'the hard stop still holds');
  assert.deepEqual(spoken({ ev: 'text', text: ' Tests passed. ', id: 'u:0' }), { ev: 'text', text: 'Tests passed.', id: 'u:0' });
  assert.equal(spoken({ ev: 'text', text: '[lasso: nothing new]' }), null, 'nothing new: never said'); assert.deepEqual(spoken({ ev: 'text', text: 'Done, all passed. [lasso: voice x]', id: 'u:1' }), { ev: 'text', text: 'Done, all passed.', id: 'u:1' }, 'a tag: its words still said, without it');
  // review fixes: a new file's copies aren't said again; its work keeps the call up; Esc on a queued message ends it; the tools
  // are the call's own agent's; an item with no id has its place
  { const { fresh, working } = await import('../helpers/watch-call.mjs'), { queuedStopped } = await import('../helpers/bridge.mjs'), { placeId } = await import('../helpers/chats.mjs'), { sessionOf } = await import('../helpers/mcp.mjs');
    const t = Date.parse('2026-12-29T10:00:00Z');
    assert.ok(!fresh({ timestamp: '2026-12-29T09:59:00Z' }, t) && fresh({ timestamp: '2026-12-29T10:00:01Z' }, t) && fresh({ timestamp: '2026-12-29T09:00:00Z' }, 0), 'only what came after the switch');
    assert.ok(working({ type: 'assistant' }) && working({ type: 'progress' }) && !working({ type: 'summary' }) && !working(null));
    const stopped = { type: 'user', message: { content: '[Request interrupted by user]' } };
    assert.ok(queuedStopped(stopped, { started: false, busy: true }) && !queuedStopped(stopped, { started: true, busy: true }) && !queuedStopped(stopped, { started: false, busy: false }) && !queuedStopped({ type: 'assistant' }, { started: false, busy: true }));
    assert.ok(call.sameAgent('s1', { id: 's1' }) && call.sameAgent('old', { id: 's2', was: ['old'] }) && call.sameAgent('', { id: 's1' }) && call.sameAgent('s1', null) && !call.sameAgent('s9', { id: 's1' }), 'only its own agent');
    assert.equal(placeId({ id: 'c1' }, 120, 0), 'c1@120:0');
    fs.writeFileSync(at('.claude/sessions/4242.json'), JSON.stringify({ sessionId: 'abc' })); assert.equal(sessionOf(4242, { HOME: at('') }), 'abc'); assert.equal(sessionOf(1, { HOME: at('x') }), '');
    const idle = { start: 0, seen: 1e9, said: 0, worked: 0, open: 0 }, lim = { hardMs: 1e12, goneMs: 1e12, idleMs: 600e3 };
    assert.equal(call.overWhy(idle, 700e3, lim), 'idle'); assert.equal(call.overWhy({ ...idle, worked: 650e3 }, 700e3, lim), '', 'its helpers at work (busy): not idle'); }
  assert.equal(spoken({ ev: 'thinking' }), null); assert.deepEqual(spoken({ ev: 'done' }), { ev: 'done' });
  console.log('ok live');

  // MCP: the messages, and a tool's result from what the server says.
  const ask = async (name) => ({ content: [{ type: 'text', text: name }], isError: false });
  assert.deepEqual((await reply({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, ask)).result.protocolVersion, '2025-03-26');
  assert.deepEqual((await reply({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, ask)).result.protocolVersion, '2025-06-18');
  assert.equal(await reply({ jsonrpc: '2.0', method: 'notifications/initialized' }, ask), null);
  assert.equal((await reply({ jsonrpc: '2.0', id: 2, method: 'nope' }, ask)).error.code, -32601); assert.deepEqual((await reply({ jsonrpc: '2.0', id: 3, method: 'ping' }, ask)).result, {});
  assert.equal((await reply({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'rm' } }, ask)).error.code, -32602);
  assert.equal(resultOf('look', { code: 409 }).content[0].text, NO_CALL); assert.equal(resultOf('listen', { code: 409 }).isError, false);
  assert.equal(resultOf('listen', { code: 200, body: Buffer.from(JSON.stringify({ lines: [{ who: 'you', text: 'hi' }, { who: 'agent', text: 'yo' }] })) }).content[0].text, 'User: hi\nYou: yo');
  assert.equal(parseGet('No MCP server named "yolasso". Configured servers: x', 1).there, false); assert.equal(parseGet('boom', 1).unknown, true);
  const g = parseGet('yolasso:\n  Scope: User config (available in all your projects)\n  Status: ✓ Connected\n  Type: stdio\n  Command: /a b/node\n  Args: /c d/mcp.mjs --port 8791 --key /e f/phone.key\n', 0);
  assert.ok(ours(g)); assert.ok(same(g, ['/a b/node', '/c d/mcp.mjs', '--port', '8791', '--key', '/e f/phone.key'])); assert.ok(!same(g, ['/a b/node', '/c d/mcp.mjs', '--port', '8792', '--key', '/e f/phone.key']));
  assert.ok(!ours({ ...g, args: 'server.js' })); assert.ok(!ours({ ...g, scope: 'Local config (private to you in this project)' }));
  console.log('ok pure');

  // ---- the ring, what's kept, the end, low room (in this process, with tiny limits) ----------------------------
  fs.mkdirSync(at('mod-tmp/yolasso-call-leftover')); fs.writeFileSync(at('mod-tmp/yolasso-call-leftover/1.jpg'), 'x'); fs.writeFileSync(at('mod-tmp/other'), 'stays');
  let room = 10e9;
  call.init(at('mod'), { tmp: at('mod-tmp'), free: () => room, ringMs: 300, ringBytes: 1000, keptBytes: 700, lowDisk: 1e9, every: 3600e3 });
  assert.ok(!fs.existsSync(at('mod-tmp/yolasso-call-leftover')), 'a folder left from before goes'); assert.equal(fs.readFileSync(at('mod-tmp/other'), 'utf8'), 'stays');
  assert.equal(call.frame(jpeg(10, 10)).code, 409, 'no call');
  const id = call.start({ terminal: 't1', name: 'trading' }), dir = at('mod-tmp', `yolasso-call-${id}`); assert.ok(files.isId(id)); assert.ok(fs.existsSync(dir));
  const shot = (n) => jpeg(10, 10, 200, n);      // 223 bytes each
  assert.deepEqual(call.frame(shot(1)), { code: 200, ok: true, saved: true }); assert.deepEqual(call.frame(shot(1)), { code: 200, ok: true, saved: false }, 'the same screen again');
  for (let i = 2; i <= 6; i++) call.frame(shot(i));
  assert.equal(call.status(id).frames, 4, '1000 bytes hold 4'); assert.equal(fs.readdirSync(dir).length, 4);
  await sleep(350); call.frame(shot(7)); assert.equal(call.status(id).frames, 1, 'older than ringMs goes'); assert.equal(fs.readdirSync(dir).length, 1);
  assert.equal(call.status(id).sharing, true); assert.equal(call.status(id).active, true);
  // Sent along with words: once, and again only when the screen changed.
  assert.ok(call.heard(id, 'what is this')); const a1 = await call.attachFor(id); assert.ok(files.meta(a1)); assert.match(files.meta(a1).name, /^live-\d{6}\.jpg$/);
  assert.equal(await call.attachFor(id), null, 'not again while unchanged'); call.frame(shot(7)); assert.equal(await call.attachFor(id), null, 'the same picture');
  call.frame(shot(8)); const a2 = await call.attachFor(id); assert.ok(a2 && a2 !== a1);
  call.frame(shot(9)); const looked = await call.look(); assert.equal(looked.jpeg.length, 223); assert.equal(call.kept().length, 3);
  // All kept frames: 700 bytes at most, oldest out first (and only call frames).
  assert.deepEqual(call.kept().map((f) => f.id), [a1, a2, call.kept()[2].id]);
  call.frame(shot(10)); await call.look(); assert.equal(call.kept().length, 3, 'the oldest went'); assert.ok(!fs.existsSync(files.meta(a1).file), 'its file too'); assert.ok(fs.existsSync(files.meta(a2).file));
  call.replied(id, 'A login page.'); assert.deepEqual(call.listen().map((l) => l.who), ['you', 'agent']);
  // Low room: frames are turned away, and say so.
  room = 5e8; assert.deepEqual(call.frame(shot(11)), { code: 507, ok: false, why: 'low-disk' }); assert.equal(call.status(id).lowDisk, true); room = 10e9;
  // The end: the ring's folder goes, kept frames stay as attachments, and it's written down. Ending again says the same.
  const s = call.end(id); assert.ok(!fs.existsSync(dir)); assert.equal(s.frames.length, 3); for (const f of s.frames) assert.ok(fs.existsSync(files.meta(f.id).file));
  assert.deepEqual(call.end(id), s); assert.equal(call.status(id).active, false); assert.equal(call.status(id).endedWhy, 'ended'); assert.equal(call.newest(), null);
  call.replied(id, 'And one more thing.'); assert.equal(JSON.parse(fs.readFileSync(at('mod/calls.json'), 'utf8')).calls[0].lines.at(-1).text, 'And one more thing.', 'a reply just after the end');
  assert.equal(await call.look(), null); assert.equal(call.listen(), null);
  // A new call ends the one before; the phone going quiet, or the 2 hours, end it too.
  const b1 = call.start({ terminal: 't1' }), b2 = call.start({ terminal: 't1' }); assert.equal(call.status(b1).endedWhy, 'replaced'); assert.equal(call.status(b2).active, true);
  call.tick(Date.now() + 3 * 60e3 + 1); assert.equal(call.status(b2).endedWhy, 'phone-gone');
  const b3 = call.start({ terminal: 't1' }); call.tick(Date.now() + 12 * 60e3 + 1); assert.notEqual(call.status(b3).active, true);
  // From calls.json again when the server starts; calls older than 30 days go.
  const rec = JSON.parse(fs.readFileSync(at('mod/calls.json'), 'utf8')); rec.calls.push({ ...rec.calls[0], id: 'oldoldoldold', end: Date.now() - 31 * 86400e3 }); fs.writeFileSync(at('mod/calls.json'), JSON.stringify(rec));
  call.init(at('mod'), { tmp: at('mod-tmp'), every: 3600e3 }); assert.equal(call.finished('t1').length, 4); assert.ok(!call.finished('t1').some((c) => c.id === 'oldoldoldold')); assert.equal(call.status(id).endedWhy, 'ended');
  if (process.platform === 'darwin') {      // a big frame is made smaller for the agent
    execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-z', '1500', '2000', helper('icon.png'), '--out', at('big.jpg')], { stdio: 'ignore' });
    const near = (a, b, why) => assert.ok(Math.abs(a.w - b.w) <= 1 && Math.abs(a.h - b.h) <= 1, `${why}: ${JSON.stringify(a)}`);      // sips rounds down
    near(call.jpegSize(await call.small(at('big.jpg'))), { w: 523, h: 392 }, 'the short side at 392');
    near(call.jpegSize(await call.small(at('big.jpg'), { short: 784 })), { w: 1045, h: 784 }, 'detail');
    execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-z', '1560', '720', helper('icon.png'), '--out', at('tall.jpg')], { stdio: 'ignore' });
    near(call.jpegSize(await call.small(at('tall.jpg'))), { w: 392, h: 849 }, 'a phone screen: about 400 wide');
    near(call.jpegSize(await call.small(at('tall.jpg'), { band: 'bottom' })), { w: 720, h: 784 }, 'a band of it, at its own width');
  }
  // ---- Round 3: the screen in words, cleaned before it's kept; frames only when they're wanted; recall ------------
  assert.ok(call.sensitive([{ text: 'Enter your password' }]) && call.sensitive(['Verification code']) && call.sensitive(['Available balance $1,204.33']), 'secrets and money');
  assert.ok(call.sensitive(['Card 4111 1111 1111 1111']) && !call.sensitive(['Order 4111 1111 1111 1112']), 'a card number passes the Luhn check; others don\'t');
  assert.ok(call.sensitive(['IBAN']) && call.sensitive(['DE89 3704 0044 0532 0130 00']), 'an IBAN');
  assert.ok(!call.sensitive(['Build failed: missing API key', 'Settings', '12:45']), 'an ordinary screen');
  assert.deepEqual(call.noteOf({ lines: [{ text: 'body', x: 0, y: 0.5 }, { text: 'Title', x: 0, y: 0.1 }], labels: ['screenshot', 'text', 'document', 'x'] }), { text: 'Title · body', labels: ['screenshot', 'text', 'document'] });
  assert.ok(call.alike('Build failed: missing key', 'build FAILED missing key') === 1 && call.alike('a b c d', 'e f g h') === 0);
  assert.ok(call.POINTING.test('what is this') && call.POINTING.test('look at the top') && !call.POINTING.test('run the tests'));
  assert.deepEqual(call.recallIn([{ text: 'The error said missing key' }, { text: 'hello there' }, { text: 'another error, timeout' }], 'what was that error earlier').map((i) => i.text), ['another error, timeout', 'The error said missing key'], 'matches, newest first among equals');
  assert.deepEqual(call.fit({ w: 720, h: 1560 }), { w: 392, h: 849 }); assert.deepEqual(call.fit({ w: 300, h: 600 }), { w: 300, h: 600 }, 'never bigger');
  {
    const seen = new Map(); let asked = 0;
    call.setSeer(async (file, out) => { asked++; const b = fs.readFileSync(file), r = seen.get(b.at(-3)) ?? { ok: true, lines: [], labels: [] }; if (r.redacted) fs.writeFileSync(out, jpeg(10, 10, 200, 99)); return r; });
    call.init(at('mod'), { tmp: at('mod-tmp'), free: () => 10e9, every: 3600e3 }); const c3 = call.start({ terminal: 't1' }), d3 = at('mod-tmp', `yolasso-call-${c3}`);
    seen.set(1, { ok: true, lines: [{ text: 'Password', x: 0, y: 0.3 }], labels: [] });
    assert.deepEqual(await call.frameIn(jpeg(10, 10, 200, 1)), { code: 200, ok: true, saved: false, redacted: 'sensitive' }, 'a password screen: never kept');
    assert.equal(fs.readdirSync(d3).length, 0, 'nothing on disk'); assert.equal(call.status(c3).frames, 0);
    seen.set(2, { ok: true, lines: [{ text: 'Sam: lunch?', x: 0, y: 0.05 }, { text: 'Build failed: missing API key in the config file', x: 0, y: 0.5 }], labels: ['screenshot'], banners: [{}], redacted: true });
    assert.equal((await call.frameIn(jpeg(10, 10, 200, 2), { sharp: 40 })).saved, true);
    const kept3 = fs.readdirSync(d3); assert.equal(kept3.length, 1); assert.equal(fs.readFileSync(path.join(d3, kept3[0])).at(-3), 99, 'the banner-cleaned copy is what was kept');
    assert.match(call.screenNow(c3), /^Sam: lunch\? · Build failed: missing API key in the config file \(screenshot\)$/);
    assert.deepEqual(await call.frameIn(jpeg(10, 10, 200, 2)), { code: 200, ok: true, saved: false }, 'the same picture again: not read again'); assert.equal(asked, 2);
    seen.set(3, { ok: true, lines: [{ text: 'Sam: lunch?', x: 0, y: 0.05 }, { text: 'Build failed: missing API key in the config file', x: 0, y: 0.5 }], labels: ['screenshot'] });
    await call.frameIn(jpeg(10, 10, 200, 3), { sharp: 10 });
    seen.set(4, { ok: true, lines: [{ text: 'Timer 20:00', x: 0, y: 0.5 }], labels: [] });
    await call.frameIn(jpeg(10, 10, 200, 4), { sharp: 5 });
    const tl = (await call.recall('missing key')).items; assert.deepEqual(tl.map((i) => i.kind), ['seen'], 'one note for the same words twice'); assert.match(tl[0].text, /missing API key/);
    assert.ok((await call.recall('missing key')).jpeg, 'with the picture of that screen');
    call.heard(c3, 'what is this'); call.replied(c3, 'A timer, 20 minutes.');
    assert.deepEqual((await call.recall('timer')).items.map((i) => i.kind).sort(), ['agent', 'seen'], 'what was said too');
    assert.equal((await call.recall('banana')).items.length, 0);
    assert.ok(call.status(c3).frames === 3);
    // a thin note and no pointing: the frame goes; pointing: the sharpest of the last seconds; a screen its words describe: the note only
    const a3 = await call.attachFor(c3, 'and the timer'); assert.ok(a3, 'Timer 20:00 says little: the frame goes');
    await call.frameIn(jpeg(10, 10, 200, 3), { sharp: 10 }); seen.set(5, { ok: true, lines: [{ text: 'A long page of words about settings and accounts and more', x: 0, y: 0.5 }], labels: [] });
    await call.frameIn(jpeg(10, 10, 200, 5), { sharp: 1 });
    assert.equal(await call.attachFor(c3, 'and then what'), null, 'its words say enough: no frame');
    // a camera's picture (iPhone build 36 on): read, never cleaned, and marked as the camera's
    seen.set(6, { ok: true, lines: [{ text: 'Error 42 on the monitor', x: 0, y: 0.5 }], labels: [], banners: [{}], redacted: true });
    assert.equal((await call.frameIn(jpeg(10, 10, 200, 6), { source: 'camera-back' })).saved, true);
    const camFile = fs.readdirSync(d3).sort().at(-1); assert.equal(fs.readFileSync(path.join(d3, camFile)).at(-3), 6, 'a camera picture is kept as it came');
    assert.equal((await call.look()).source, 'camera-back');
    assert.match((await call.recall('monitor')).items[0].text, /^\[back camera\] Error 42/);
    assert.equal(call.sourceOf('camera-front'), 'camera-front'); assert.equal(call.sourceOf('x'), 'screen'); assert.equal(call.sourceOf(undefined), 'screen');
    const p3 = await call.attachFor(c3, 'what is this'); assert.ok(p3, 'pointing: a frame');
    assert.equal(fs.readFileSync(files.meta(p3).file).at(-3), 3, 'the sharpest of the last few seconds');
    await call.frameIn(jpeg(10, 10, 200, 6)); const k0 = call.keptCount(c3); await Promise.all([call.look(), call.look(), call.look()]);
    assert.equal(call.keptCount(c3), k0 + 1, 'three looks at once keep it once'); assert.deepEqual(call.end(c3).saw.sort(), ['camera', 'screen'], 'the card says what the call showed');
    call.setSeer(null);
  }
  call.stopAll();
  console.log('ok ring');

  // ---- registering the tools with Claude Code: a pretend `claude` that keeps its servers in a file ---------------
  const fake = `import fs from 'node:fs'; const a = process.argv.slice(2), H = process.env.HOME, f = H + '/fake-mcp.json', all = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {};
fs.appendFileSync(H + '/claude.log', JSON.stringify(a) + '\\n');
if (a[0] === 'mcp' && a[1] === 'get') { const s = all[a[2]]; if (!s) { console.error('No MCP server named "' + a[2] + '". Configured servers: '); process.exit(1); }
  console.log(a[2] + ':\\n  Scope: ' + (s.scope === 'user' ? 'User config (available in all your projects)' : 'Local config (private to you in this project)') + '\\n  Status: ✓ Connected\\n  Type: stdio\\n  Command: ' + s.command + '\\n  Args: ' + s.args.join(' ') + '\\n\\nTo remove this server, run: claude mcp remove ' + a[2] + ' -s ' + s.scope); }
if (a[0] === 'mcp' && a[1] === 'add') { const i = a.indexOf('--'); all[a[i - 1]] = { scope: a[a.indexOf('--scope') + 1], command: a[i + 1], args: a.slice(i + 2) }; }
if (a[0] === 'mcp' && a[1] === 'remove') delete all[a[2]];
fs.writeFileSync(f, JSON.stringify(all));`;
  const R = at('reg'), rbin = path.join(R, 'bin'); fs.mkdirSync(rbin, { recursive: true }); fs.writeFileSync(path.join(R, 'claude.mjs'), fake);
  fs.writeFileSync(path.join(rbin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(R, 'claude.mjs')}" "$@"\n`, { mode: 0o755 });
  const reg = (o) => register({ port: 8791, key: '/k d/phone.key', node: '/n o/node', script: '/s/mcp.mjs', home: R, dirs: [rbin], env: { PATH: rbin }, ...o }), servers = () => JSON.parse(fs.readFileSync(path.join(R, 'fake-mcp.json'), 'utf8'));
  assert.equal(await reg(), 'no-claude', 'no ~/.claude: nothing'); assert.ok(!fs.existsSync(path.join(R, 'claude.log')));
  fs.mkdirSync(path.join(R, '.claude')); assert.equal(await reg({ dirs: [path.join(R, 'none')] }), 'no-cli');
  assert.equal(await reg(), 'added'); assert.deepEqual(servers().yolasso, { scope: 'user', command: '/n o/node', args: ['/s/mcp.mjs', '--port', '8791', '--key', '/k d/phone.key'] });
  assert.equal(await reg(), 'same'); assert.equal(await reg(), 'same');
  assert.equal(await reg({ port: 9000 }), 'replaced'); assert.equal(servers().yolasso.args[2], '9000');
  const log = () => fs.readFileSync(path.join(R, 'claude.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(log().map((a) => a.slice(0, 2).join(' ')), ['mcp get', 'mcp add', 'mcp get', 'mcp get', 'mcp get', 'mcp remove', 'mcp add']);
  assert.deepEqual(log()[1], ['mcp', 'add', '--scope', 'user', 'yolasso', '--', '/n o/node', '/s/mcp.mjs', '--port', '8791', '--key', '/k d/phone.key']);
  assert.equal(await reg({ remove: true }), 'removed', 'uninstall: ours goes'); assert.deepEqual(servers(), {}); assert.equal(await reg({ remove: true }), 'none');
  fs.writeFileSync(path.join(R, 'fake-mcp.json'), JSON.stringify({ yolasso: { scope: 'user', command: 'npx', args: ['someone-elses'] } }));
  assert.equal(await reg({ remove: true }), 'not-ours', "someone else's stays");
  assert.equal(await reg(), 'not-ours'); assert.deepEqual(servers().yolasso.args, ['someone-elses'], "someone else's stays");
  // The command itself, as the apps run it: from its own place, with this node.
  fs.writeFileSync(path.join(R, 'fake-mcp.json'), '{}');
  assert.equal(execFileSync(process.execPath, [helper('mcp.mjs'), 'register', '--port', '8791', '--key', at('data/phone.key')], { env: { HOME: R, PATH: `${rbin}:/usr/bin:/bin` }, encoding: 'utf8' }).trim(), 'added');
  assert.deepEqual(servers().yolasso.args, [helper('mcp.mjs'), '--port', '8791', '--key', at('data/phone.key')]); assert.equal(servers().yolasso.command, process.execPath);
  // On Linux, server/page.mjs teach() does it in the background, when the app has mcp.mjs and Claude Code is here.
  fs.writeFileSync(path.join(R, 'fake-mcp.json'), '{}'); const app = path.join(R, '.local/share/yolasso/helpers'); fs.mkdirSync(path.join(app, 'skill'), { recursive: true });
  for (const f of ['skill/SKILL.md', 'skill/brief.md', 'skill/live.md', 'mcp.mjs']) fs.copyFileSync(helper(f), path.join(app, f));
  execFileSync(process.execPath, ['--input-type=module', '-e', `(await import(${JSON.stringify(new URL('../server/page.mjs', import.meta.url).href)})).teach()`], { env: { HOME: R, PATH: `${rbin}:/usr/bin:/bin` } });
  for (let i = 0; i < 100 && !servers().yolasso; i++) await sleep(100);
  assert.deepEqual(servers().yolasso.args, [path.join(app, 'mcp.mjs'), '--port', '8791', '--key', path.join(R, '.config/yolasso/phone.key')]);
  assert.equal(fs.readFileSync(path.join(R, '.claude/skills/yolasso-live/SKILL.md'), 'utf8'), fs.readFileSync(helper('skill/live.md'), 'utf8'), 'the live skill, for Claude Code');
  assert.match(fs.readFileSync(helper('skill/live.md'), 'utf8'), /^---\nname: yolasso-live\n[\s\S]*-lasso; the app replaces this file/);
  console.log('ok register');

  // ---- the page server, with a pretend Herdr and Claude Code ---------------------------------------------------
  const PORT = 18700 + Math.floor(Math.random() * 1000);
  const HC = `import fs from 'node:fs'; import { spawn } from 'node:child_process';
const [cmd, t, said] = process.argv.slice(2), chat = (t) => ${JSON.stringify(at('.claude/projects/p/'))} + 'chat-' + t + '.jsonl', add = (...l) => fs.appendFileSync(chat(t), l.map((e) => JSON.stringify(e) + '\\n').join(''));
if (cmd === 'ls') console.log(JSON.stringify({ terminals: [{ address: 't1', state: 'live' }] }));
if (cmd === 'get') console.log(JSON.stringify({ address: t, state: 'live', name: 'trading', cwd: '/x', status: { app: 'claude-code', state: 'idle' }, status_ms: 1, foreground: { pid: 1 } }));
if (cmd === 'send') { add({ type: 'user', timestamp: new Date().toISOString(), message: { content: said } }); spawn(process.execPath, [process.argv[1], 'answer', t, said], { detached: true, stdio: 'ignore' }).unref(); }
if (cmd === 'answer') { await new Promise((r) => setTimeout(r, 200)); add({ type: 'assistant', timestamp: new Date().toISOString(), message: { content: [{ type: 'text', text: 'I see it.' }] } }, { type: 'system', subtype: 'turn_duration' }); }`;
  fs.writeFileSync(at('hc.mjs'), HC); fs.writeFileSync(at('bin/hc'), `#!/bin/sh\nexec "${process.execPath}" "${at('hc.mjs')}" "$@"\n`, { mode: 0o755 }); fs.writeFileSync(at('bin/herdr-app'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  fs.writeFileSync(at('.claude/sessions/1.json'), JSON.stringify({ sessionId: 'chat-t1', startedAt: 1, status: 'idle' })); fs.writeFileSync(at('.claude/projects/p/chat-t1.jsonl'), '');
  fs.mkdirSync(at('tmp/yolasso-call-leftover'));
  const server = spawn(process.execPath, [helper('server.mjs'), PORT, at('data/phone.key')], { env: { HOME, TMPDIR: at('tmp'), PATH: `${at('bin')}:/usr/bin:/bin` }, stdio: 'ignore' });
  const req = (method, p, body, headers = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers }, async (res) => { const b = []; for await (const c of res) b.push(c); ok({ code: res.statusCode, headers: res.headers, buf: Buffer.concat(b), body: Buffer.concat(b).toString('utf8') }); }); r.on('error', no); r.end(body); });
  try {
    for (let i = 0; i < 50 && !(await req('GET', '/ping').catch(() => null)); i++) await sleep(100);
    const key = fs.readFileSync(at('data/phone.key'), 'utf8'), K = { 'x-yolasso-key': key }, j = (r) => JSON.parse(r.body);
    assert.ok(!fs.existsSync(at('tmp/yolasso-call-leftover')), 'leftovers go when the server starts');
    for (const r of ['POST /call/start', 'POST /call/frame', 'GET /call/status', 'POST /call/end', 'GET /call/look', 'GET /call/watch', 'GET /call/listen']) { const [m, p] = r.split(' '); assert.equal((await req(m, p)).code, 403, r); assert.equal((await req(m, p, '', { 'x-yolasso-key': 'x' })).code, 403, r); }
    assert.ok(j(await req('GET', '/herd', '', K)).can.includes('call'));
    assert.deepEqual([(await req('POST', '/call/frame', jpeg(10, 10), K)).code, j(await req('POST', '/call/frame', jpeg(10, 10), K))], [409, { ok: false, why: 'no-call' }]);
    for (const p of ['/call/look', '/call/watch', '/call/listen']) assert.equal((await req('GET', p, '', K)).code, 409, p);
    assert.equal((await req('POST', '/call/start', JSON.stringify({ terminal: '../x' }), K)).code, 400);
    const { id } = j(await req('POST', '/call/start', JSON.stringify({ terminal: 't1', name: 'trading' }), K)); assert.ok(files.isId(id));
    assert.deepEqual(j(await req('POST', '/call/frame', jpeg(10, 10, 50, 1), K)), { ok: true, saved: true });
    // Too big: turned away, and the line is closed (writing the rest of it may then fail).
    const big = await new Promise((ok) => { const r = http.request({ host: '127.0.0.1', port: PORT, method: 'POST', path: '/call/frame', headers: K }, (res) => { res.resume(); ok(res.statusCode); }); r.on('error', (e) => ok(e.code)); r.write(Buffer.alloc(2 * 1024 * 1024)); r.end(Buffer.alloc(1024 * 1024 + 1)); });
    assert.ok([413, 'ECONNRESET', 'EPIPE'].includes(big), big); assert.equal(j(await req('GET', `/call/status?id=${id}`, '', K)).frames, 1, 'not kept');
    assert.equal((await req('POST', '/call/frame', 'x', { ...K, 'content-length': String(50e6) }).catch((e) => ({ code: e.code }))).code, 413, 'too big, from its length');
    const st = j(await req('GET', `/call/status?id=${id}`, '', K)); assert.deepEqual([st.ok, st.active, st.frames, st.sharing, st.lowDisk], [true, true, 1, true, false]);
    // Your words in the call: the frame goes along once, the agent is told it's a call, and the bubble shows only your words.
    const send = async (words) => (await req('POST', '/send', JSON.stringify({ terminal: 't1', words, from: 'phone', call: id }), K)).body.split('\n\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)));
    const send2 = async (m) => (await req('POST', '/send', JSON.stringify({ terminal: 't1', from: 'phone', call: id, ...m }), K)).body.split('\n\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)));
    const lastSaid = () => JSON.parse(fs.readFileSync(at('.claude/projects/p/chat-t1.jsonl'), 'utf8').trim().split('\n').filter((l) => l.includes('"user"')).at(-1)).message.content;
    assert.ok((await send('what is this')).some((e) => e.ev === 'text' && e.text === 'I see it.'));
    let said = lastSaid(); assert.match(said, /what is this\n\n\(Attached: [^)]*\/attachments\/\d{4}-\d{2}-\d{2}\/[\w-]{12}-live-\d{6}\.jpg\)\n\n\(Live call: /); assert.ok(said.includes(LIVE_NOTE));
    await send('and now'); said = lastSaid(); assert.ok(!said.includes('(Attached: '), 'unchanged: not again'); assert.ok(said.includes('(Live call: '));
    await req('POST', '/call/frame', jpeg(10, 10, 50, 2), K); await send('this one'); assert.ok(lastSaid().includes('-live-'));
    // An older phone, without calls=1, sees the words alone, with the frame as a file.
    const plain = j(await req('GET', '/talk?t=t1', '', K)).items; assert.deepEqual(plain.filter((i) => i.kind === 'you').map((i) => i.text), ['what is this', 'and now', 'this one']);
    assert.equal(plain[0].files[0].kind, 'image'); assert.ok(!JSON.stringify(plain).includes('Live call'));
    // The agent's tools: look and watch keep what they show.
    const lookd = await req('GET', '/call/look', '', K); assert.equal(lookd.code, 200); assert.equal(lookd.headers['content-type'], 'image/jpeg'); assert.ok(+lookd.headers['x-frame-at'] > 0);
    await req('POST', '/call/frame', jpeg(10, 10, 50, 3), K);
    const w = j(await req('GET', '/call/watch?seconds=60&count=20', '', K)); assert.equal(w.frames.length, 3); assert.ok(w.frames.every((f) => f.mime === 'image/jpeg' && Buffer.from(f.data, 'base64')[0] === 0xff));
    assert.deepEqual(j(await req('GET', '/call/listen', '', K)).lines.map((l) => l.who), ['you', 'agent', 'you', 'agent', 'you', 'agent']);
    // What happened since goes as a note; the stream keeps the line alive; the call's own follower says a turn the agent
    // started itself, once, and never one with only tags; a bridge doesn't say again what it already said.
    await send2({ words: 'no the other one', note: { cut: 'Sure, the' } });
    assert.ok(lastSaid().includes("(Live call: Your last reply was cut off after: 'Sure, the'. They didn't hear the rest.)"), 'the note');
    const evs = []; const sse = http.get({ host: '127.0.0.1', port: PORT, path: `/call/events?id=${id}`, headers: K }, (res) => { assert.equal(res.statusCode, 200); res.setEncoding('utf8').on('data', (c) => { for (const l of c.split('\n\n')) if (l.startsWith('data: ')) evs.push(JSON.parse(l.slice(6))); }); });
    await sleep(700);
    const own = (uuid, text) => fs.appendFileSync(at('.claude/projects/p/chat-t1.jsonl'), JSON.stringify({ type: 'assistant', uuid, timestamp: new Date().toISOString(), message: { content: [{ type: 'text', text }] } }) + '\n');
    own('own-1', 'The tests are back, all passed.'); own('own-2', '[lasso: nothing new]'); own('own-1', 'The tests are back, all passed.'); own('own-3', 'Also the build. [lasso: voice x]');
    for (let i = 0; i < 40 && evs.filter((e) => e.ev === 'text').length < 2; i++) await sleep(100);
    await sleep(500);
    assert.deepEqual(evs.filter((e) => e.ev === 'text'), [{ ev: 'text', text: 'The tests are back, all passed.', id: 'own-1:0' }, { ev: 'text', text: 'Also the build.', id: 'own-3:0' }], 'once, nothing new says nothing, a tag goes');
    assert.ok(!evs.some((e) => e.ev === 'busy' || (e.ev === 'text' && !e.text.trim())), 'no busy lines and no empty words on the phone');
    // the tools answer only the call's own agent (mcp.mjs sends which Claude Code conversation it serves)
    assert.equal((await req('GET', '/call/listen', '', { ...K, 'x-yolasso-session': 'someone-else' })).code, 409, 'another Claude session: no call for it');
    assert.equal((await req('GET', '/call/look', '', { ...K, 'x-yolasso-session': 'someone-else' })).code, 409);
    assert.equal((await req('GET', '/call/listen', '', { ...K, 'x-yolasso-session': 'chat-t1' })).code, 200, 'its own agent');
    assert.ok(j(await req('GET', '/call/listen', '', K)).lines.some((l) => l.who === 'agent' && l.text === 'The tests are back, all passed.'), 'in the transcript');
    sse.destroy();

    // ---- the MCP server over stdio, against this server ----------------------------------------------------------
    await req('POST', '/call/frame', jpeg(10, 10, 50, 4), K);
    const mcp = spawn(process.execPath, [helper('mcp.mjs'), '--port', String(PORT), '--key', at('data/phone.key')], { stdio: ['pipe', 'pipe', 'ignore'] });
    let out = '', n = 0; const waiting = new Map();
    mcp.stdout.setEncoding('utf8').on('data', (c) => { out += c; let i; while ((i = out.indexOf('\n')) >= 0) { const m = JSON.parse(out.slice(0, i)); out = out.slice(i + 1); waiting.get(m.id)?.(m); } });
    const rpc = (method, params) => new Promise((ok) => { const id = ++n; waiting.set(id, ok); mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
    try {
      const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '1' } }); assert.equal(init.result.serverInfo.name, 'yolasso'); assert.ok(init.result.capabilities.tools);
      mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
      assert.deepEqual((await rpc('tools/list')).result.tools.map((t) => t.name), ['look', 'watch', 'listen', 'recall']);
      const before = call.kept.length, keptNow = () => JSON.parse(fs.readFileSync(at('data/calls.json'), 'utf8')).frames.length, k0 = keptNow();
      const l = (await rpc('tools/call', { name: 'look', arguments: {} })).result; assert.equal(l.isError, false); assert.equal(l.content[0].type, 'image'); assert.equal(l.content[0].mimeType, 'image/jpeg'); assert.match(l.content[1].text, /^Their screen, \d+ s ago$/);
      assert.equal(keptNow(), k0 + 1, 'looked at: kept');
      const wt = (await rpc('tools/call', { name: 'watch', arguments: { seconds: 60, count: 8 } })).result; assert.equal(wt.content.filter((c) => c.type === 'image').length, 4);
      const li = (await rpc('tools/call', { name: 'listen', arguments: {} })).result; assert.match(li.content[0].text, /^User: what is this\nYou: I see it\./);
      const rc = (await rpc('tools/call', { name: 'recall', arguments: { query: 'the tests from before' } })).result; assert.match(rc.content[0].text, /^\d+ s into the call, You said: The tests are back, all passed\.$/m);
      assert.equal((await rpc('tools/call', { name: 'recall', arguments: { query: 'zebra' } })).result.content[0].text, 'Nothing in this call matches that.');
      const hi = (await rpc('tools/call', { name: 'look', arguments: { detail: 'high' } })).result; assert.equal(hi.content[0].type, 'image');
      assert.equal((await rpc('nope')).error.code, -32601); void before;
      // The call's end: what it kept, what was said; then the tools say there's no call.
      const e = j(await req('POST', '/call/end', JSON.stringify({ id }), K)); assert.equal(e.ok, true); assert.equal(e.frames.length, keptNow()); assert.ok(e.frames.every((f) => f.src && f.kind === 'image' && f.t >= 0 && /^live-\d{6}\.jpg$/.test(f.name)));
      assert.equal(e.lines.length, 10); assert.deepEqual(j(await req('POST', '/call/end', JSON.stringify({ id }), K)), e, 'again: the same');
      assert.equal(j(await req('GET', `/call/status?id=${id}`, '', K)).active, false); assert.ok(!fs.readdirSync(at('tmp')).some((d) => d === `yolasso-call-${id}`), 'its frames folder is gone');
      assert.equal((await rpc('tools/call', { name: 'look', arguments: {} })).result.content[0].text, NO_CALL);
      // With calls=1 the call is one card where it began, and what was said in it is folded into it.
      const withCalls = j(await req('GET', '/talk?t=t1&calls=1', '', K)).items; assert.deepEqual(withCalls.map((i) => i.kind), ['call']);
      assert.equal(withCalls[0].text, 'Live call · 1 min'); assert.equal(withCalls[0].call.id, id); assert.equal(withCalls[0].call.lines[0].text, 'what is this'); assert.ok(withCalls[0].call.frames[0].src);
      assert.equal(j(await req('GET', '/talk?t=t1', '', K)).items.filter((i) => i.kind === 'you').length, 4, 'unchanged without it');
      assert.equal((await req('POST', '/send', JSON.stringify({ terminal: 't1', words: 'after', from: 'phone', call: id }), K)).code, 200); assert.ok(!lastSaid().includes('(Live call: '), 'an ended call: a plain message');
    } finally { mcp.kill(); }
  } finally { server.kill(); }
  console.log('ok server');
} finally { fs.rmSync(HOME, { recursive: true, force: true }); }
