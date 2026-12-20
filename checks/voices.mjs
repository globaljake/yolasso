// Checks who speaks in which voice, and who you talked to before, with files in a folder of its own.
//   node checks/voices.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { give, ownIn, settle, wish, catalog } from '../helpers/voices.mjs';
import { visit, before, times } from '../helpers/history.mjs';

// What a voice tag asks for.
for (const [to, name, where, who = ''] of [['Miles here', 'Miles', 'here'], ['Miles for me', 'Miles', 'here'], ['Miles for this one', 'Miles', 'here'], ['Miles just for this agent', 'Miles', 'here'], ['Miles everywhere', 'Miles', 'everywhere'], ['Miles for everyone', 'Miles', 'everywhere'], ['Miles for all agents', 'Miles', 'everywhere'],
  ['Zoey for calendar', 'Zoey', '', 'calendar'], ['Zoey for the notes app on server', 'Zoey', '', 'the notes app on server'], ['Zoey for this week', 'Zoey', '', 'this week'], ['Miles', 'Miles', ''], ['The Snow Queen here', 'The Snow Queen', 'here'], ['Morwenna of the Deep', 'Morwenna of the Deep', ''], ['default here', '', 'here'], ['general here', '', 'here'], ['the usual voice everywhere', '', 'everywhere'], ['general for calendar', '', '', 'calendar']])
  assert.deepEqual(wish(to), { name, where, who }, to);

// Everyone has the default voice. An agent's own is kept by its chat, in whichever pane that is.
const none = { chats: {}, panes: {} }, on = (...a) => a.map(([terminal, chat, run]) => ({ terminal, chat, run }));
assert.deepEqual(settle(none, on(['t1', 'a', 1], ['t2', 'b', 2])), none);                                  // new agents: nothing of their own
let s = settle(give(none, 't1', 'Miles'), on(['t1', 'a', 1], ['t2', 'b', 2])); assert.equal(ownIn(s, 't1'), 'Miles'); assert.equal(ownIn(s, 't2'), '');
s = settle(s, on(['t1', '', 9], ['t3', 'a', 3])); assert.equal(ownIn(s, 't3'), 'Miles');                    // resumed in another pane
s = settle(s, on(['t1', 'c', 4], ['t3', 'a', 3])); assert.equal(ownIn(s, 't1'), ''); assert.equal(ownIn(s, 't3'), 'Miles');      // and a new agent in the old one
s = settle(s, on(['t3', 'd', 3])); assert.equal(ownIn(s, 't3'), 'Miles');                                  // cleared: the same agent, a new chat
assert.equal(ownIn(settle(s, on(['t3', 'e', 5])), 't3'), '');                                              // a new agent in the same pane
s = settle(give(s, 't3', 'Zoey'), on(['t3', 'd', 3])); assert.equal(ownIn(s, 't3'), 'Zoey'); s = settle(give(s, 't3', ''), on(['t3', 'd', 3])); assert.equal(ownIn(s, 't3'), '');
assert.equal(ownIn(settle({ chats: { a: 'Miles', t5: 'Zoey' }, panes: {} }, on(['t5', 'a', 1])), 't5'), 'Zoey');      // the newest choice wins

// Who you talked to before: a line for each visit, and "go back" twice brings you where you were.
const herd = [{ terminal: 't1', chat: 'a', name: 'trading' }, { terminal: 't2', chat: 'b', name: 'notes' }, { terminal: 't3', chat: 'c', name: 'calendar' }], say = (l, i, at) => visit(l, { ...herd[i], at });
let l = say(say(say([], 0, 1), 1, 2), 1, 3); assert.deepEqual(l.map((x) => [x.name, x.at]), [['notes', 3], ['trading', 1]]);
assert.equal(before(l, herd, 't2').it.name, 'trading'); l = say(l, 0, 4); assert.equal(before(l, herd, 't1').it.name, 'notes'); assert.equal(l.length, 3);
assert.equal(before(say(l, 2, 5), [herd[1], herd[2]], 't3').gone, 'trading'); assert.equal(before(say(l, 2, 5), [herd[1], herd[2]], 't3').it.name, 'notes');
assert.deepEqual(before(say([], 0, 1), herd, 't1'), { it: undefined, gone: '', none: true }); assert.equal(before(l, [herd[0]], 't1').it, undefined);
assert.equal(before(l, [{ terminal: 't9', chat: 'b', name: 'notes' }, herd[0]], 't1').it.terminal, 't9');   // it moved
assert.equal(before(l, [{ terminal: 't1', chat: 'z', name: 'new' }, { terminal: 't7', chat: 'a', name: 'trading' }], 't1').it.terminal, 't7');   // it moved, and you're with a new one in its old pane
assert.deepEqual([...times(l, herd)], [['t1', 4], ['t2', 3]]); for (let i = 0; i < 80; i++) l = say(l, i % 2, i); assert.equal(l.length, 50);

// The files.
process.env.YOLASSO_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-check-'));
try {
  const v = await import('../helpers/voices.mjs'), have = v.list().map((x) => x.name);
  if (have.length) {      // only where the voices are: in the app, or after ./build.sh in what it made
    v.pickAll('Delia'); v.pick('t1', 'Miles'); assert.deepEqual(['t1', 't2'].map(v.voiceOf), ['Miles', 'Delia']);
    v.pickHeard('t1', 'Zoey'); v.pickHeard('t2', 'Maeve'); assert.deepEqual(['t1', 't2', 't3'].map(v.voiceOf), ['Zoey', 'Maeve', 'Maeve']);
    v.pick('t1', 'Imogen'); assert.equal(v.voiceOf('t1'), 'Maeve');      // a voice that isn't here
    v.pickAll(''); assert.deepEqual([v.own('t1'), v.general()], ['', 'Maeve']);
  }
  // Damaged files count as far as they make sense, and never get in the way.
  const put = (f, s) => fs.writeFileSync(path.join(process.env.YOLASSO_DATA, f), s), seen = () => v.seen(on(['t1', 'a', 1]));
  for (const bad of ['', 'null', '[]', '{bad', '{"chats":null}', '{"chats":{"a":5},"panes":{"t9":null,"t1":3}}']) { put('voices.json', bad); seen(); assert.equal(v.own('t1'), ''); }
  fs.rmSync(path.join(process.env.YOLASSO_DATA, 'voices.json')); fs.mkdirSync(path.join(process.env.YOLASSO_DATA, 'voices.json')); v.seen(on(['t1', 'a', 1])); fs.rmdirSync(path.join(process.env.YOLASSO_DATA, 'voices.json'));
  const h = await import('../helpers/history.mjs'); for (const bad of ['{', 'null', '[null,1,{}]']) { put('talked.json', bad); assert.deepEqual(h.talked(), []); } fs.rmSync(path.join(process.env.YOLASSO_DATA, 'talked.json')); h.remember({ ...herd[0], said: 'secret' }); assert.deepEqual(Object.keys(h.talked()[0]).sort(), ['at', 'chat', 'name', 'terminal']);
} finally { fs.rmSync(process.env.YOLASSO_DATA, { recursive: true }); }
assert.equal(catalog.length, 42); assert.equal(new Set(catalog.map((v) => v.name)).size, 42); assert.ok(catalog.every((v) => /^[0-9a-f]{64}$/.test(v.sha)));
const ours = fs.readFileSync(new URL('../voice.sha256', import.meta.url), 'utf8').matchAll(/^(\w+)  voices\/(.+)\.safetensors$/gm); for (const [, sha, name] of ours) assert.equal(catalog.find((v) => v.name === name).sha, sha);
console.log('ok');
