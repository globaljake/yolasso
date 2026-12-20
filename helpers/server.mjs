#!/usr/bin/env node
// The phone page's server: the page, and what it asks for. The app starts it (on Linux, systemd does):
//   node server.mjs <port> <key file>
// It only listens on this computer; Tailscale passes the phone's requests on to it. Every route needs ?k=<key>:
//   GET / (the page), /icon.png, /herd (this computer's name and its agents), /watch?t=<terminal>&at=&id=&sub= (an agent's
//   chat, live), /talk?t= (the conversation you've had with it), /screen?t= (its terminal), /tts?text=&t= (a wav, in that agent's voice, or
//   in ?v=), /picked (who you're talking to; POST changes it), POST /voice?v=&t= (that agent's own voice, none to go back to the
//   default; without t, everyone's), and POST /send (server-sent events).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { agents, watch, talk } from './agents.mjs';
import { isTerminal, screen } from './terminals.mjs';
import { say, names } from './voice.mjs';
import * as voices from './voices.mjs';

const run = promisify(execFile);
const DIR = import.meta.dirname, BRIDGE = path.join(DIR, 'bridge.mjs');
const [PORT, KEY_FILE] = process.argv.slice(2);

const key = () => { try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { return ''; } };
if (!key()) fs.writeFileSync(KEY_FILE, crypto.randomBytes(16).toString('hex'), { mode: 0o600 });
const KEY = key(), same = (a) => { const [x, y] = [a ?? '', KEY].map((s) => crypto.createHash('sha256').update(s).digest()); return crypto.timingSafeEqual(x, y); };

process.env.YOLASSO_DATA = path.dirname(path.resolve(KEY_FILE));      // the voices you picked are beside the key too, shared with the app

// Who you're talking to, in a file beside the key: one choice for this computer and every phone. {terminal, name, machine, space}
const PICKED = path.join(path.dirname(KEY_FILE), 'agent.json');
const picked = () => { try { const p = JSON.parse(fs.readFileSync(PICKED, 'utf8')); return isTerminal(p?.terminal) ? p : null; } catch { return null; } };

// The phone (or 'mac') your last message came from, in a file beside the key: only that one speaks up later.
const LAST = path.join(path.dirname(KEY_FILE), 'last');
const write = (file, s) => { fs.writeFileSync(file + '.new', s, { mode: 0o600 }); fs.renameSync(file + '.new', file); };      // the app never reads half of it
const last = () => { try { return fs.readFileSync(LAST, 'utf8').trim(); } catch { return ''; } };

const NAME = (await run('/usr/sbin/scutil', ['--get', 'ComputerName']).then((r) => r.stdout.trim(), () => '')) || os.hostname().split('.')[0];
const send = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' }); res.end(body); };
const json = (res, o) => send(res, 200, 'application/json', JSON.stringify(o));
const readBody = async (req) => { let b = ''; for await (const c of req.setEncoding('utf8')) { b += c; if (b.length > 1e6) throw new Error('too long'); } return b; };

// The page, with its version in it, so an open page can tell when it's out of date.
const page = () => {
  const html = fs.readFileSync(path.join(DIR, 'phone.html'), 'utf8').replace('__SYNC__', () => fs.readFileSync(path.join(DIR, 'sync.js'), 'utf8')), version = crypto.createHash('sha256').update(html).digest('hex').slice(0, 12);
  return { version, html: html.replace('__PAGE__', version) };
};
const routes = {
  'GET /': (q, res) => send(res, 200, 'text/html; charset=utf-8', page().html),
  'GET /icon.png': (q, res) => send(res, 200, 'image/png', fs.readFileSync(path.join(DIR, 'icon.png'))),
  'GET /herd': async (q, res) => json(res, { machine: NAME, agents: (await agents().catch(() => [])).map((a) => ({ ...a, voice: voices.own(a.terminal) })), picked: picked(), voices: voices.list(), voice: voices.general(), page: page().version }),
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
  'GET /tts': async (q, res) => { try { const v = q('v') || voices.voiceOf(q('t')), wav = await say(q('text'), v); res.setHeader('x-voice', encodeURIComponent(v)); send(res, 200, 'audio/wav', wav); } catch { send(res, 502, 'text/plain', 'speech failed'); } },
  'GET /watch': chat((q) => watch(q('t'), +q('at') || 0, q('id'), q('sub'))),
  'GET /talk': chat(async (q) => ({ ...await talk(q('t'), q('id'), +q('at') || 0), last: last() })),
  'GET /screen': chat((q) => screen(q('t'))),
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
  const q = (k) => url.searchParams.get(k) || '';
  if (!same(url.searchParams.get('k'))) return send(res, 403, 'text/plain', 'This link no longer works. Scan the code on your computer again.');
  const route = routes[`${req.method} ${url.pathname}`];
  if (!route) return send(res, 404, 'text/plain', 'not found');
  try { await route(q, res, req); } catch { if (!res.headersSent) send(res, 500, 'text/plain', 'something went wrong'); else res.end(); }
}).listen(+PORT, '127.0.0.1');
