// Checks that what's on screen follows the agent's log, with a made-up page.
//   node checks/sync.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { mark, sync, speaker, speaking } = new Function(fs.readFileSync(new URL('../helpers/sync.js', import.meta.url), 'utf8') + '; return { mark, sync, speaker, speaking };')();

const page = () => {
  const box = { children: [], insertBefore(e, at) { e.remove(); box.children.splice(box.children.indexOf(at), 0, e); } };
  const add = (text) => { const e = { text, remove() { const i = box.children.indexOf(e); if (i >= 0) box.children.splice(i, 1); } }; box.children.push(e); return e; };
  return { own: (kind, text) => mark(add(text), kind, text, true), step: add, log: (...all) => sync(box, all.map((t) => ({ kind: t.endsWith('?') ? 'you' : 'say', text: t })), (i) => add(i.text)), is: (...want) => assert.deepEqual(box.children.map((e) => e.text), want) };
};
// Said somewhere else: it comes after what's there, and looking again changes nothing.
let p = page(); assert.ok(p.log('a?', 'A')); p.log('a?', 'A', 'b?'); p.is('a?', 'A', 'b?'); p.log('a?', 'A', 'b?', 'B'); p.is('a?', 'A', 'b?', 'B'); assert.ok(!p.log('a?', 'A', 'b?', 'B'));
// Said here: shown once, with its steps. A log read before it was written changes nothing, and neither does half of it.
p.own('you', 'c?'); p.step('step'); p.own('say', 'C!'); assert.ok(!p.log('a?', 'A', 'b?', 'B')); assert.ok(!p.log('a?', 'A', 'b?', 'B', 'c?')); assert.ok(!p.log('a?', 'A', 'b?', 'B', 'c?', 'C')); p.is('a?', 'A', 'b?', 'B', 'c?', 'step', 'C!');
p.log('a?', 'A', 'b?', 'B', 'c?', 'C', 'news', 'd?', 'D'); p.is('a?', 'A', 'b?', 'B', 'c?', 'step', 'C!', 'news', 'd?', 'D');
// Said here before anything of the log was on screen: what came before goes above it.
p = page(); p.own('you', 'b?'); p.own('say', "I can't find that."); p.log('a?', 'A'); p.is('a?', 'A', 'b?', "I can't find that."); p.log('a?', 'A', 'b?', 'B'); p.is('a?', 'A', 'b?', "I can't find that.");
p = page(); p.own('you', 'b?'); p.own('say', 'B'); p.log('a?', 'A', 'b?', 'B'); p.is('a?', 'A', 'b?', 'B');
// Asked twice, with the same words. Then the log moves on, and the oldest ones drop off.
p = page(); p.log('a?', 'A'); p.own('you', 'a?'); p.own('say', 'A'); p.log('a?', 'A', 'a?', 'A'); p.is('a?', 'A', 'a?', 'A'); p.log('A', 'a?', 'A', 'b?'); p.is('A', 'a?', 'A', 'b?'); p.log('x?', 'X'); p.is('x?', 'X');
// The same words again, with a log that's a moment behind: the first time stays, and the second isn't taken for it.
p = page(); p.log('yes?', 'A'); p.own('you', 'yes?'); p.own('say', 'B'); p.log('yes?', 'A'); p.is('yes?', 'A', 'yes?', 'B'); p.log('yes?', 'A', 'yes?', 'B'); p.is('yes?', 'A', 'yes?', 'B');
// Two pages and one log, with few different words, at random. Once the log has it all, both show just that.
let seed = 1; const any = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff, (seed >> 8) % n);
for (let round = 0; round < 3000; round++) {
  const log = [], both = [page(), page()], upTo = [0, 0], look = (i, to) => { upTo[i] = Math.max(upTo[i], to); both[i].log(...log.slice(0, upTo[i]).slice(-20)); };
  for (let n = 0; n < 10; n++) {
    const i = any(2); if (any(2)) { look(i, log.length - 2 * any(2)); continue; }
    const said = [['yes?', 'no?', 'go back?'][any(3)], any(2) ? 'Done.' : `R${n}`]; look(i, log.length); both[i].own('you', said[0]); both[i].own('say', said[1]); log.push(...said);
  }
  for (const i of [0, 1]) { look(i, log.length); both[i].is(...(log.length ? log.slice(-20) : [])); }
}
// Never sent (no mark): an error stays with it, and goes with it.
p = page(); p.log('a?', 'A'); delete p.own('you', 'b?').k; p.step('error'); p.log('a?', 'A', 'c?'); p.is('a?', 'A', 'b?', 'error', 'c?');
// The speaker on a reply: it hands over that reply, says what it does, and isn't taken for part of the conversation.
globalThis.document = { createElement: () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }) };
const reply = { on: false, append(b) { this.button = b; }, querySelector() { return this.button; }, classList: { toggle(_, on) { reply.on = on; } } }, taps = [];
speaker(reply, 'A', (r, text) => taps.push([r, text])); reply.button.onclick({ stopPropagation() {} }); assert.deepEqual(taps, [[reply, 'A']]);
assert.equal(reply.button.attrs['aria-label'], 'Say this again'); speaking(reply, true); assert.equal(reply.button.attrs['aria-label'], 'Stop'); assert.ok(reply.on); speaking(reply, false); assert.ok(!reply.on);
console.log('ok');
