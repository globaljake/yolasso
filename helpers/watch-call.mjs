// While a live call is on, the agent's chat is followed all the time, not only while a message of yours is out (bridge.mjs
// follows those): an agent that finishes background work starts a turn of its own, with nothing sent behind it, and on a call
// that has to be heard too. One follower per call (server.mjs GET /call/events). It passes on, from where the chat ends when it
// starts:
//   text {text, id}   a block of its words, each once (`id`: its line's uuid and place; server.mjs and call.mjs `told` say each
//                     one once across this and the bridges). Words with a [lasso: …] tag are left to the bridge that sent your
//                     message (it acts on the tag); a turn of its own with only tags ([lasso: nothing new]) says nothing.
//   tool {text, id}   a tool it started, for the phone's "checking …" line
//   done              its turn ended
// Claude Code's chat is read here (bridge.mjs eventsFor); the other agents' through chats.mjs.
//
// Shape: a pure filter (spoken) and a thin effectful loop.
import { claudeIn } from './agents.mjs';
import { eventsFor } from './bridge.mjs';
import { appOf, chatOf, readChat, unmark } from './chats.mjs';
import { placeFor } from './places.mjs';
import { getTerminal, machineOf } from './terminals.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- pure ------------------------------------------------------------------------------------------------------

// An event the follower found -> what goes to the call, or null. Text with a tag, or only tags, isn't said from here.
export const spoken = (e) => {
  if (e.ev === 'text') { const t = String(e.text ?? ''); return unmark(t) !== t || !t.trim() ? null : { ev: 'text', text: t.trim(), ...(e.id && { id: e.id }) }; }
  if (e.ev === 'tool' || e.ev === 'done') return e;
  return null;
};

// ---- effects ---------------------------------------------------------------------------------------------------

// Follows `terminal`'s agent until stop() is called: each event goes to `on`. io: {getTerminal, every}, for the checks.
export function watchAgent(terminal, on, io = {}) {
  const { get = getTerminal, every = machineOf(terminal) ? 600 : 250 } = io;
  let live = true;
  (async () => {
    let file = '', pos = -1, chat = null, at = -1;
    const seen = new Set();
    for (let n = 0; live; n++, await sleep(every)) {
      try {
        const t = await get(terminal).catch(() => null); if (!t) continue;
        if (appOf(t) === 'claude-code') {
          // Which file, every few seconds: Claude Code can go on in a new one (a compaction, --resume)
          if (!file || n % 16 === 0) {
            const c = await claudeIn(t).catch(() => null);
            if (c?.file && c.file !== file) { const fresh = !!file; file = c.file; pos = fresh ? 0 : -1; }
          }
          if (!file) continue;
          const p = placeFor(terminal);
          if (pos < 0) { const end = await p.tail(file, Number.MAX_SAFE_INTEGER, 1); pos = end.start + end.buf.length; continue; }      // from where it ends now
          const got = await p.tail(file, pos, 8 * 1024 * 1024); const end = got.buf.lastIndexOf(10) + 1; pos = got.start + end;
          for (const l of got.buf.subarray(0, end).toString('utf8').split('\n')) {
            let e; try { e = JSON.parse(l); } catch { continue; }
            for (const ev of eventsFor(e, seen)) { const s = live && spoken(ev); if (s) on(s); }
          }
        } else {
          if (!chat || n % 16 === 0) { const c = await chatOf(t).catch(() => null); if (c && c.id !== chat?.id) { chat = c; at = -1; } }
          if (!chat) continue;
          if (at < 0) { at = (await readChat(chat, 0)).at; continue; }
          const r = await readChat(chat, at); at = r.at;
          for (const x of r.items) {
            const ev = x.kind === 'say' ? { ev: 'text', text: x.text, id: x.id } : x.kind === 'do' ? { ev: 'tool', text: x.text.split('\n')[0], id: x.id } : x.kind === 'end' ? { ev: 'done' } : null;
            const s = ev && live && spoken(ev); if (s) on(s);
          }
        }
      } catch {}
    }
  })();
  return () => { live = false; };
}
