#!/usr/bin/env node
// The phone page's server: the page, and what it asks for. The app starts it (on Linux, systemd does):
//   node server.mjs <port> <key file>
// It only listens on this computer; Tailscale passes the phone's requests on to it. The page, its icon, its five short sounds
// (/sounds/cue-<start|send|back|reply|error>.wav) and /ping (is it ours?) need no key: the page keeps the key from the link it was opened with, for this address only, and sends it as the
// x-yolasso-key header (?k= works too). A request from another web page is turned away, except going to the page itself.
// The terminal view's xterm.js (/xterm/xterm.js, /xterm/xterm.css, /xterm/LICENSE) needs no key either: it's the same for everyone.
// Every other route needs the key:
//   /herd (this computer's name and its agents), /watch?t=<terminal>&at=&id=&sub= (an agent's
//   chat, live), /talk?t= (the conversation you've had with it), /screen?t= (its terminal), /screen/stream?t= (its terminal, live:
//   server-sent events, stream.mjs), /tts?text=&t= (a wav, in that agent's voice, or
//   in ?v=), /picked (who you're talking to; POST changes it), POST /voice?v=&t= (that agent's own voice, none to go back to the
//   default; without t, everyone's), POST /send (server-sent events), /computers (your other computers, by name and address) and,
//   from your Mac's page only, POST /visit {origin} (that computer's link, for your phone's first visit there).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { agents, watch, talk } from './agents.mjs';
import { isTerminal, screen } from './terminals.mjs';
import * as stream from './stream.mjs';
import { say, names } from './voice.mjs';
import * as voices from './voices.mjs';

const run = promisify(execFile);
const DIR = import.meta.dirname, BRIDGE = path.join(DIR, 'bridge.mjs');
const [PORT, KEY_FILE] = process.argv.slice(2);

const key = () => { try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { return ''; } };
if (!key()) fs.writeFileSync(KEY_FILE, crypto.randomBytes(16).toString('hex'), { mode: 0o600 });
if (!key()) { console.error(`no key in ${KEY_FILE}`); process.exit(1); }      // never a page that anyone can open
const KEY = key(), same = (a) => { const [x, y] = [a ?? '', KEY].map((s) => crypto.createHash('sha256').update(s).digest()); return crypto.timingSafeEqual(x, y); };

process.env.YOLASSO_DATA = path.dirname(path.resolve(KEY_FILE));      // the voices you picked are beside the key too, shared with the app

// Who you're talking to, in a file beside the key: one choice for this computer and every phone. {terminal, name, machine, space}
const PICKED = path.join(path.dirname(KEY_FILE), 'agent.json');
const picked = () => { try { const p = JSON.parse(fs.readFileSync(PICKED, 'utf8')); return isTerminal(p?.terminal) ? p : null; } catch { return null; } };

// The phone (or 'mac') your last message came from, in a file beside the key: only that one speaks up later.
const LAST = path.join(path.dirname(KEY_FILE), 'last');
const write = (file, s) => { fs.writeFileSync(file + '.new', s, { mode: 0o600 }); fs.renameSync(file + '.new', file); };      // the app never reads half of it
const last = () => { try { return fs.readFileSync(LAST, 'utf8').trim(); } catch { return ''; } };

// What this computer is called: its name on a Mac, and elsewhere the one Tailscale knows it by, which is in the link too.
const NAME = (await run('/usr/sbin/scutil', ['--get', 'ComputerName']).then((r) => r.stdout.trim(), () => ''))
  || (await run('tailscale', ['status', '--json'], { timeout: 3000, maxBuffer: 1 << 24 }).then((r) => JSON.parse(r.stdout).Self.DNSName.split('.')[0]).catch(() => '')) || os.hostname().split('.')[0];
const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); res.end(body); };
const json = (res, o) => send(res, 200, 'application/json', JSON.stringify(o));
const readBody = async (req) => { let b = ''; for await (const c of req.setEncoding('utf8')) { b += c; if (b.length > 1e6) throw new Error('too long'); } return b; };

// The page, with its version in it, so an open page can tell when it's out of date.
const page = () => {
  const html = fs.readFileSync(path.join(DIR, 'phone.html'), 'utf8').replace('__SYNC__', () => fs.readFileSync(path.join(DIR, 'sync.js'), 'utf8')), version = crypto.createHash('sha256').update(html).digest('hex').slice(0, 12);
  return { version, html: html.replace('__PAGE__', version) };
};
// Your other computers' pages, for the phone to go to: only from the Mac app, over this server's input, and only ever in memory.
// null: nobody said yet (a Linux computer has no list; the phone keeps the one it has). The app is asked again at most once a minute.
// The phone only ever gets their names and addresses, with a short fingerprint of each key (so it knows when one changed). A link
// goes out only for /visit.
let computers = null, asked = 0; const FED = (() => { try { const s = fs.fstatSync(0); return s.isFIFO() || s.isSocket(); } catch { return false; } })();
const OTHER = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?\/\?k=[\w-]+$/i, ORIGIN = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/i;
const print = (k) => crypto.createHash('sha256').update(k).digest('hex').slice(0, 8);
if (FED) {
  let buf = ''; process.stdin.setEncoding('utf8'); process.stdin.on('error', () => {}); process.stdout.on('error', () => {});
  process.stdin.on('data', (c) => {
    buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i); buf = buf.slice(i + 1); let o; try { o = JSON.parse(l); } catch { continue; }
      if (Array.isArray(o?.computers)) computers = o.computers.filter((c) => typeof c?.name === 'string' && ORIGIN.test(c?.origin ?? '') && (!c.link || (OTHER.test(c.link) && new URL(c.link).origin === c.origin))).slice(0, 20)
        .map((c) => ({ name: c.name.slice(0, 80), origin: c.origin, ...(c.link && { link: c.link }) }));
    }
    if (buf.length > 1e5) buf = '';
  });
}
const SOUNDS = ['start', 'send', 'back', 'reply', 'error'].map((c) => `/sounds/cue-${c}.wav`);
const XTERM = { '/xterm/xterm.js': 'text/javascript', '/xterm/xterm.css': 'text/css', '/xterm/LICENSE': 'text/plain' };      // it changes only with the app: the page asks for it by version
const OPEN = ['GET /', 'GET /icon.png', 'GET /ping', ...SOUNDS.map((p) => `GET ${p}`), ...Object.keys(XTERM).map((p) => `GET ${p}`)];
const routes = {
  'GET /': (q, res) => send(res, 200, 'text/html; charset=utf-8', page().html),
  'GET /icon.png': (q, res) => send(res, 200, 'image/png', fs.readFileSync(path.join(DIR, 'icon.png'))),
  ...Object.fromEntries(SOUNDS.map((p) => [`GET ${p}`, (q, res) => send(res, 200, 'audio/wav', fs.readFileSync(path.join(DIR, p)))])),
  ...Object.fromEntries(Object.entries(XTERM).map(([p, type]) => [`GET ${p}`, (q, res) => { res.writeHead(200, { 'content-type': type + '; charset=utf-8', 'cache-control': 'max-age=31536000, immutable', 'referrer-policy': 'no-referrer' }); res.end(fs.readFileSync(path.join(DIR, p))); }])),
  'GET /ping': (q, res) => send(res, 200, 'text/plain', 'yolasso'),
  'GET /herd': async (q, res) => json(res, { machine: NAME, agents: (await agents().catch(() => [])).map((a) => ({ ...a, voice: voices.own(a.terminal) })), picked: picked(), voices: voices.list(), voice: voices.general(), page: page().version }),
  'GET /computers': (q, res) => {
    if (FED && Date.now() - asked > 60000) { asked = Date.now(); process.stdout.write('want-computers\n'); }
    json(res, { here: NAME, computers: computers && computers.map(({ name, origin, link }) => ({ name, origin, ...(link && { key: print(new URL(link).searchParams.get('k')) }) })) });
  },
  'POST /visit': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch {}
    const c = computers?.find((c) => c.origin === m?.origin); if (!c?.link) return send(res, 404, 'text/plain', 'not known');
    json(res, { link: c.link });
  },
  'GET /picked': (q, res) => { const p = picked(); json(res, { picked: p, voice: p ? voices.voiceOf(p.terminal) : voices.general() }); },
  'POST /picked': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch {}
    if (!isTerminal(m?.terminal)) return send(res, 400, 'text/plain', 'which terminal?');
    const p = Object.fromEntries(['terminal', 'name', 'machine', 'space'].map((k) => [k, String(m[k] ?? '').slice(0, 200)]));
    write(PICKED, JSON.stringify(p)); json(res, {});
  },
  'POST /voice': (q, res) => {
    const v = q('v'), t = q('t'); if (v ? !names().includes(v) : !t) return send(res, 400, 'text/plain', 'which voice?');
    if (t && !isTerminal(t)) return send(res, 400, 'text/plain', 'which terminal?');
    if (t) voices.pick(t, v); else voices.pickAll(v); json(res, {});
  },
  // A reply is read out up to 2,000 characters.
  'GET /tts': async (q, res) => { try { const v = q('v') || voices.voiceOf(q('t')), wav = await say(q('text').slice(0, 2000), v); res.setHeader('x-voice', encodeURIComponent(v)); send(res, 200, 'audio/wav', wav); } catch { send(res, 502, 'text/plain', 'speech failed'); } },
  'GET /watch': chat((q) => watch(q('t'), +q('at') || 0, q('id'), q('sub'))),
  'GET /talk': chat(async (q) => ({ ...await talk(q('t'), q('id'), +q('at') || 0), last: last() })),
  'GET /screen': chat((q) => screen(q('t'))),
  'GET /screen/stream': (q, res, req) => (isTerminal(q('t')) ? stream.watch(q('t'), req, res) : send(res, 400, 'text/plain', 'which terminal?')),
  'POST /send': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'text/plain', 'bad request'); }
    if (!isTerminal(m?.terminal) || typeof m.words !== 'string' || !m.words) return send(res, 400, 'text/plain', 'terminal and words needed');
    const from = String(m.from ?? 'phone').slice(0, 60); let left = false; write(LAST, from);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    const child = spawn(process.execPath, [BRIDGE, m.terminal, m.words, ...(m.speak ? ['--speak'] : [])]);
    let buf = '';
    child.stdout.setEncoding('utf8').on('data', (c) => {
      const lines = (buf + c).split('\n'); buf = lines.pop();
      if (!left && last() !== from) { left = true; res.write('data: {"ev":"elsewhere"}\n\n'); }      // you've since talked on another device: show the answer, don't say it
      for (const l of lines) if (l.trim()) res.write(`data: ${l}\n\n`);
    });
    child.on('close', () => { res.write('data: {"ev":"end"}\n\n'); res.end(); });
    res.on('close', () => child.kill());   // the phone went away: stop following (the agent keeps working)
  },
};
function chat(get) {
  return async (q, res) => {
    if (!isTerminal(q('t')) || !/^(agent-[\w-]+)?$/.test(q('sub'))) return send(res, 400, 'text/plain', 'which terminal?');
    try { json(res, await get(q)); } catch { send(res, 404, 'text/plain', 'no chat there'); }
  };
}

http.createServer({ maxHeaderSize: 1 << 18 }, async (req, res) => {      // a long reply to read out is in the address
  let url; try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, 'text/plain', 'bad request'); }
  const q = (k) => url.searchParams.get(k) || '', at = `${req.method} ${url.pathname}`, site = req.headers['sec-fetch-site'];
  // Another web page may only go to this page, or ask if it's there: it can't use anything (ts.net addresses count as one site).
  const open = at === 'GET /ping' || (at === 'GET /' && req.headers['sec-fetch-mode'] === 'navigate');
  if (site && !['same-origin', 'none'].includes(site) && !open) return send(res, 403, 'text/plain', 'not from here');
  const k = req.headers['x-yolasso-key'] ?? url.searchParams.get('k');
  if (!OPEN.includes(at) || url.searchParams.has('k') ? !same(k) : false) return send(res, 403, 'text/plain', 'This link no longer works. Scan the code on your computer again.');
  const route = routes[at];
  if (!route) return send(res, 404, 'text/plain', 'not found');
  try { await route(q, res, req); } catch { if (!res.headersSent) send(res, 500, 'text/plain', 'something went wrong'); else res.end(); }
}).listen(+PORT, '127.0.0.1');
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { stream.stopAll(); process.exit(0); });      // the terminals it follows stop with it
