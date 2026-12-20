// Which voice an agent speaks in. Everyone has the default one, new agents too: a word in the file `voice`. Only you give an
// agent its own. Those are in `voices.json` beside it, by chat, so a voice stays with its chat when you resume that in another
// pane; and what's in each pane, because a chat that's cleared gets a new id: {chats: {chat: voice}, panes: {terminal: {chat,
// run}}}. An agent without a chat yet goes by its terminal.
// The app reads and writes the same two files (Voice.swift). They're in the folder YOLASSO_DATA.
//
//   node voices.mjs get <name>      downloads a voice to try (the folder `trying`). Adding it moves it to the folder `voices`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { names } from './voice.mjs';

// Phonon's English voices (catalog.json; our model speaks English), the ones that come with the app first.
export const catalog = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'catalog.json'), 'utf8'));
const FROM = 'https://huggingface.co/gradium/phonon-voices/resolve/48cc4f312168a83651a71485b58640f09ad4bc36/voices/';      // the same version as in fetch.sh
export const list = () => { const have = names(), known = catalog.filter((v) => have.includes(v.name)); return [...known.map(({ name, about }) => ({ name, about })), ...have.filter((n) => !known.some((v) => v.name === n)).map((name) => ({ name, about: 'Yours' }))]; };

// ---- pure ------------------------------------------------------------------------------------------------------

const keyIn = (s, t) => s.panes[t]?.chat ?? t;
export const ownIn = (s, t) => s.chats[keyIn(s, t)] ?? '';
// An agent's own voice, or '' for the default again.
export const give = (s, t, voice) => {
  const key = keyIn(s, t), { [key]: _, ...chats } = s.chats, { [t]: pane, ...panes } = s.panes;
  return voice ? { chats: { ...chats, [key]: voice }, panes: { ...panes, [t]: pane ?? { chat: key } } } : { chats, panes };
};
// What's in each pane now: [{terminal, chat, run}]. A voice picked before the chat was known moves to the chat. When you clear a
// chat, the same program (`run`) goes on with a new one, and keeps its voice. Anyone else who is new has the default voice.
export const settle = (s, agents) => {
  const chats = { ...s.chats }, panes = { ...s.panes };
  for (const { terminal: t, chat, run } of agents) {
    if (!chat) continue;
    const was = panes[t];
    if (chats[t]) { chats[chat] = chats[t]; delete chats[t]; } else if (was && run && was.run === run) chats[chat] ??= chats[was.chat];
    if (chats[chat]) panes[t] = { chat, run }; else { delete chats[chat]; delete panes[t]; }
  }
  const kept = new Set(Object.values(panes).map((p) => p.chat)), all = Object.entries(chats);
  return { chats: Object.fromEntries(all.length > 500 ? all.filter(([c]) => kept.has(c)) : all), panes };
};
// What a voice tag asks for: "Miles here", "Miles everywhere", "Zoey for calendar", "default here", or only "Miles".
const HERE = /[\s,]+(?:just |only )?(?:for )?(?:just |only )?(?:here|me|this(?: one| agent)?)$/i, ALL = /[\s,]+(?:for )?(?:everywhere|everyone|everybody|all(?: of them| agents)?)$/i;
export const wish = (to) => {
  const s = to.trim().replace(/[.!]+$/, ''), where = HERE.test(s) ? 'here' : ALL.test(s) ? 'everywhere' : '';
  const [name, who = ''] = where ? [s.replace(where === 'here' ? HERE : ALL, '')] : s.split(/\s+for\s+(.+)$/i);
  return { name: /^(the )?(general|normal|default|usual|same|shared)( (one|voice))?$/i.test(name) ? '' : name, where, who };      // '': the default
};

// ---- effects ---------------------------------------------------------------------------------------------------

const at = (f) => path.join(process.env.YOLASSO_DATA, f);
const read = (f) => { try { return fs.readFileSync(at(f), 'utf8').trim(); } catch { return ''; } };
const write = (f, s) => { const tmp = at(`${f}.${process.pid}`); fs.writeFileSync(tmp, s, { mode: 0o600 }); fs.renameSync(tmp, at(f)); };
const only = (o, ok) => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => ok(v)));      // a file that's damaged counts as far as it makes sense
const load = () => { let s = {}; try { s = JSON.parse(read('voices.json')) ?? {}; } catch {} return { chats: only(s.chats, (v) => v && typeof v === 'string'), panes: only(s.panes, (p) => typeof p?.chat === 'string') }; };
const save = (was, now) => { if (JSON.stringify(was) !== JSON.stringify(now)) write('voices.json', JSON.stringify(now)); };

const here = (v) => (names().includes(v) ? v : '');      // not one you've since removed
export const general = () => here(read('voice')) || 'Harper';
export const own = (t) => here(ownIn(load(), t));
export const voiceOf = (t) => own(t) || general();
export const pick = (t, voice) => { const s = load(); save(s, give(s, t, voice)); };
// Every agent the same: none keeps its own. Without a voice, they all go back to the default.
export const pickAll = (voice) => { save(load(), { chats: {}, panes: {} }); if (voice) write('voice', voice); };
// Only a name, the way older copies of the skill say it: the voice you hear now changes, the agent's own or the default.
export const pickHeard = (t, voice) => { if (own(t) || !voice) pick(t, voice); else write('voice', voice); };
export const seen = (agents) => { if (!process.env.YOLASSO_DATA) return; const s = load(); try { save(s, settle(s, agents)); } catch {} };      // a full disk must not cost you the list

async function get(name) {
  const v = catalog.find((x) => x.name === name); if (!v) throw new Error('no such voice');
  const r = await fetch(`${FROM}${v.id}.safetensors`, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`error ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer()); if (crypto.createHash('sha256').update(b).digest('hex') !== v.sha) throw new Error('not the voice we know');
  fs.mkdirSync(at('trying'), { recursive: true }); write(path.join('trying', `${name}.safetensors`), b);
}
if (import.meta.main && process.argv[2] === 'get') await get(process.argv[3]).catch((e) => { console.error(e.message); process.exitCode = 1; });
