#!/usr/bin/env node
// Turns a reply into speech, on this computer, with Phonon (helpers/voice holds the model and the voices).
//   node voice.mjs <voice> <text>      says it
// say(text, voice) gives the wav instead, for the phone.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = path.join(import.meta.dirname, 'voice'), PTTS = path.join(DIR, 'ptts');
// Voices come with the app, and the ones you added are with your own files (voices.mjs). One you're only trying is in `trying`.
const places = () => [path.join(DIR, 'voices'), ...(process.env.YOLASSO_DATA ? ['voices', 'trying'].map((d) => path.join(process.env.YOLASSO_DATA, d)) : [])];
const inside = (d) => { try { return fs.readdirSync(d).filter((f) => f.endsWith('.safetensors')).map((f) => f.slice(0, -12)).sort(); } catch { return []; } };
export const names = () => [...new Set(places().slice(0, 2).flatMap(inside))];
const fileOf = (voice) => places().map((d) => path.join(d, voice + '.safetensors')).find((f) => fs.existsSync(f));

// ---- pure: a reply as it should be said -----------------------------------------------------------------------

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '  twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
export const inWords = (n) => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '')
  : n < 1000 ? ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' and ' + inWords(n % 100) : '')
  : n < 1e6 ? inWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + inWords(n % 1000) : '')
  : n < 1e9 ? inWords(Math.floor(n / 1e6)) + ' million' + (n % 1e6 ? ' ' + inWords(n % 1e6) : '') : String(n);
// Words the voice gets wrong as written, spelled the way they sound.
const SOUNDS = [[/\bPostgres(QL)?\b/gi, (m, ql) => 'Post gress' + (ql ? ' Q L' : '')], [/\bRedis\b/gi, 'Reddis']];
const MAX_WORDS = 70;
// An address is never read out: the words of a link are, and one on its own is "a link". On the last line by itself it's there to be
// opened, and isn't mentioned at all.
const URL_ = String.raw`https?:\/\/(?:[^\s()<>"]|\([^\s()<>"]*\))+`;
const LINK = new RegExp(String.raw`!?\[([^\[\]\n]+)\]\(\s*<?${URL_}>?(?:\s+"[^"\n]*")?\s*\)`, 'gi');
const ONLY = new RegExp(String.raw`^\s*(?:(?:[-•]|\*\s)\s*)?[*\x60<]*(?:${LINK.source}|https?:\/\/\S+)[*\x60>.]*\s*$|^\s*$`, 'i');
const noLast = (text) => { const l = text.trim().split('\n'); while (l.length > 1 && ONLY.test(l.at(-1))) l.pop(); return l.join('\n'); };
const ADDRESS = /<?(?:https?:\/\/|www\.)[^\s<>"`]+>?|(?<![\w@/.-])(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|app|ai|co|gov|edu|me|sh)(?::\d+)?\/[^\s<>"`]*/gi;
const after = (a) => { let n = a.length; for (; n; n--) { const c = a[n - 1], u = a.slice(0, n); if (!(c === ')' ? u.split(')').length > u.split('(').length : /[.,;:!?'*\]}…’”]/.test(c))) break; } return a.slice(n); };

export const spoken = (text) => {
  let t = noLast(text.replace(/```[\s\S]*?(```|$)/g, ' '))                                 // code isn't read out
    .replace(LINK, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(ADDRESS, (a) => 'a link' + after(a)).replace(/^\s*(?:[-*•]|\d+\.)\s+/gm, '').replace(/^\s*(?:#+|>)\s*/gm, '').replace(/[`*]/g, '')
    .replace(/(?<!\w)(?:~|\/)?[\w.-]+(?:\/[\w.-]+){2,}/g, 'a file path')
    .replace(/→|->/g, ' to ').replace(/≈|~\s*(?=\d)/g, 'about ').replace(/±/g, ' plus or minus ').replace(/×/g, ' times ').replace(/&/g, ' and ').replace(/_/g, ' ')
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, '')
    // "212" came out as "2112": three digits without a zero in the middle, and numbers with commas, go in words.
    .replace(/(?<![\d.,$:-])(?:[1-9][1-9]\d|\d{1,3}(?:,\d{3})+)(?![\d:]|[.,]\d)/g, (m) => inWords(+m.replace(/,/g, '')))
    .replace(/\s*\(([^)]*)\)/g, ', $1,').replace(/,\s*([.,!?])/g, '$1');
  for (const [from, to] of SOUNDS) t = t.replace(from, to);
  t = t.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => l.replace(/[,;]+$/, '')).map((l) => (/[.!?:]$/.test(l) ? l : l + '.')).join(' ').replace(/\s+/g, ' ').trim();
  if (t.split(' ').length <= MAX_WORDS) return t;
  const start = (t.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? [t]).slice(0, 3).join('').trim().split(' ');      // a "sentence" can go on for pages
  return (start.length > 2 * MAX_WORDS ? start.slice(0, MAX_WORDS).join(' ') + '.' : start.join(' ')) + " There's more on screen.";
};

// ---- effects ---------------------------------------------------------------------------------------------------

let child = null;
const run = (cmd, args) => new Promise((ok, no) => { child = spawn(cmd, args, { stdio: 'ignore' }); child.on('error', no); child.on('exit', (c) => (c === 0 ? ok() : no(new Error(`${path.basename(cmd)} ${c}`)))); });

async function withWav(text, voice, use) {
  const t = spoken(text); if (!t) return null;
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'yolasso-')), wav = path.join(dir, 'say.wav');
  try {
    await run(PTTS, ['--device', 'cpu', '--threads', '4', '--lang', 'en', '--quant', 'q8', '-m', DIR, '--voice', (/^[^/\\]+$/.test(voice) && fileOf(voice)) || fileOf('Harper'), '-o', wav, '--', t]);
    return await use(wav);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
export const say = (text, voice) => withWav(text, voice, (wav) => fs.promises.readFile(wav));

if (import.meta.main) {
  let stopped = false;
  process.on('SIGTERM', () => { stopped = true; child?.kill(); });    // stopping this stops the sound
  try { await withWav(process.argv[3] ?? '', process.argv[2], (wav) => (stopped ? null : run('/usr/bin/afplay', [wav]))); } catch { process.exitCode = stopped ? 0 : 1; }
}
