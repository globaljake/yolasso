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
//   default; without t, everyone's), POST /send (server-sent events), /prompt?t= (what an agent that needs you is asking), /last?t= (what it said last), POST /answer
//   {terminal, id, answers} (your answer to it, as key presses: prompts.mjs), /events (statuses and questions as they change:
//   server-sent events, POST too; ?wait= for one long poll: events.mjs), POST /location {terminal, text} (where the phone is,
//   when that agent asked: bridge.mjs), /skills?t= (the skills and commands you can call
//   there), POST /command {terminal, action, name, args} (stop it, or type /compact, /clear, /exit or a skill: commands.mjs),
//   POST /rename {terminal, name} (a new name for an agent: its Rex block's label, or its Herdr label; /herd's `can` has 'rename'),
//   GET/POST /push-target and POST /push-test (notifications on the phone: push.mjs), /computers (your other computers, by name and address) and,
//   from your Mac's page only, POST /visit {origin} (that computer's link, for your phone's first visit there).
// Files you send (files.mjs): POST /upload?name=&type= with the file as the body (any size: it goes
// straight to disk; only a computer out of room says no), then their ids in POST /send's
// `files`. GET /file?id= gives one back (&thumb=1: its picture), in parts too (Range), for a video. Each file the server hands
// out comes with `src` and `thumb`: its /file address signed for that file alone (&s=), which needs no key, so an <img> or
// <video> can show it.
// A live call (call.mjs): the phone shares its screen while you talk hands-free. POST /call/start {terminal, name} -> {ok, id} (a
// call before it ends), POST /call/frame (a JPEG as the body, to the newest call: 200 {ok, saved}, 409 no call, 413 too big, 507
// this computer is low on room), GET /call/status?id= (its poll, which also says it's still there), POST /call/end {id} -> {ok,
// seconds, frames, lines}; POST /send with `call` (your words go in its transcript, the newest frame goes along when it changed,
// and the agent is told it's a call); /talk?calls=1 (each finished call as one card, {kind: 'call'}). For the agent's MCP tools
// (mcp.mjs): GET /call/look (the newest frame), /call/watch?seconds=&count= (some over that time), /call/listen (what was said).
// GET /call/events?id= (what the agent says on its own during the call: watch-call.mjs). /send's `note` {cut, cancelled, added}
// tells the agent what happened in the call since its last message; /send streams send ': ping' every 15 s while the agent works.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { agents, watch, talk, entry, lastReply, claudeIn } from './agents.mjs';
import { talked } from './history.mjs';
import { isTerminal, screen, getTerminal, rename, nameFor } from './terminals.mjs';
import * as stream from './stream.mjs';
import { say, names } from './voice.mjs';
import * as voices from './voices.mjs';
import * as files from './files.mjs';
import * as call from './call.mjs';
import { watchAgent } from './watch-call.mjs';
import { promptIn, answerIn } from './prompts.mjs';
import { skillsFor, commandIn } from './commands.mjs';
import * as events from './events.mjs';
import * as push from './push.mjs';
import { pick as pickBundle, webRoot } from './web-bundle.mjs';

const run = promisify(execFile);
const DIR = import.meta.dirname, BRIDGE = path.join(DIR, 'bridge.mjs');
const asking = new Map();      // terminal -> the bridge following it for a phone that can say where it is (POST /location)
const [PORT, KEY_FILE] = process.argv.slice(2);

const key = () => { try { return fs.readFileSync(KEY_FILE, 'utf8').trim(); } catch { return ''; } };
if (!key()) fs.writeFileSync(KEY_FILE, crypto.randomBytes(16).toString('hex'), { mode: 0o600 });
if (!key()) { console.error(`no key in ${KEY_FILE}`); process.exit(1); }      // never a page that anyone can open
const KEY = key(), same = (a) => { const [x, y] = [a ?? '', KEY].map((s) => crypto.createHash('sha256').update(s).digest()); return crypto.timingSafeEqual(x, y); };

process.env.YOLASSO_DATA = path.dirname(path.resolve(KEY_FILE));      // the voices you picked are beside the key too, shared with the app
files.clean();      // files you sent more than 30 days ago
call.init(process.env.YOLASSO_DATA);      // a live call's frames left from before go
// Notifications on the phone when its app isn't in front (push.mjs): an agent's name, what it asks, and its bubbles in your
// Yo Lasso conversation with it (talk: the phone's own chat), for an agent you talked to through Yo Lasso (history.mjs: every
// message, from the phone or the Mac; answers from the phone here). Others have no conversation, so nothing is read for them.
const answeredAt = new Map(), yours = (t) => answeredAt.has(t) || talked().some((l) => l.terminal === t);
const bubbles = async (t) => (yours(t) ? ((await talk(t)).items ?? []).filter((i) => i.kind === 'say' && i.at > 0).map(({ text, at }) => ({ text, at })) : []);
push.init(process.env.YOLASSO_DATA, {
  bubbles,
  prompt: (t) => promptIn(t),
  quiet: (t) => call.inCall(t),      // a live call's replies are spoken, not pushed      // a Live Activity's question and its choices (live.mjs)
  about: async (t, kind) => {
    if (kind === 'reply') return { name: await getTerminal(t).then((x) => entry(x).name, () => '') };
    const [name, p] = await Promise.all([getTerminal(t).then((x) => entry(x).name, () => ''), promptIn(t).catch(() => null)]);
    return { name, question: p?.questions?.[0]?.question || p?.title || p?.summary || '', prompt: p && { kind: p.kind, id: p.id, questions: p.questions } };
  },
});

// A file's own address: signed with the key, for that file only.
const sign = (id) => crypto.createHmac('sha256', KEY).update('file ' + id).digest('base64url').slice(0, 22);
const signed = (id, s) => { if (!files.isId(id)) return false; const [x, y] = [sign(id), s].map((v) => Buffer.from(v)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// A file as the phone gets it: with its addresses, when it's on this computer.
const linked = (f) => {
  const m = files.meta(f.id); if (!m) return f; const at = `/file?id=${f.id}&s=${sign(f.id)}`;
  return { ...f, src: at, ...((m.kind === 'video' || files.thumbOf(m)) && { thumb: at + '&thumb=1' }) };
};
const linkedId = (id) => { const m = files.meta(id); return m && linked({ id, name: m.name, type: m.type, size: m.size, kind: m.kind }); };
// One line from a follower of a live call's agent (a bridge, or the call's own: watch-call.mjs) -> whether it goes to the phone.
// Each of its words once per call (call.mjs tell: two bridges, or a bridge and the call's follower, see the same turn), and into
// the call's transcript once.
const PING_MS = +process.env.YOLASSO_PING_MS || 15000;
// -> whether the phone gets this line. Not: words said already, words that are empty ([lasso: nothing new] leaves none), and
// `busy` (the call's follower saying the agent is at work: the call isn't idle then, call.mjs).
const onCall = (id, l) => {
  let e; try { e = JSON.parse(l); } catch { return true; }
  if (e?.ev === 'busy') { call.busy(id); return false; }
  if (e?.ev === 'tool') call.busy(id);
  if (e?.ev !== 'text') return true;
  if (!call.tell(id, e.id)) return false;
  if (!String(e.text ?? '').trim()) return false;
  call.replied(id, e.text); return true;
};
// The agent's tools (mcp.mjs) see the call only from its own agent: any Claude Code on this computer has them (user scope).
// -> true when it may; else it answered 409 other-agent (to that agent there's no call).
const agentOf = new Map();      // call id -> {at, agent}: claudeIn of its terminal, looked up at most every 5 s
const mine = async (req, res) => {
  const asker = String(req.headers['x-yolasso-session'] ?? ''), c = call.newest(); if (!asker || !c) return true;
  let a = agentOf.get(c.id);
  if (!a || Date.now() - a.at > 5000) { const t = await getTerminal(c.terminal).catch(() => null); a = { at: Date.now(), agent: t ? await claudeIn(t).catch(() => null) : null }; agentOf.set(c.id, a); if (agentOf.size > 20) agentOf.delete(agentOf.keys().next().value); }
  if (call.sameAgent(asker, a.agent)) return true;
  send(res, 409, 'application/json', JSON.stringify({ ok: false, why: 'other-agent' })); return false;
};
// The call's own follower of its agent (watch-call.mjs), shared by everyone listening at GET /call/events: id -> {stop, subs}.
const callWatch = new Map();
const withLinks = (r) => (r?.items ? { ...r, items: r.items.map((i) => (i.files ? { ...i, files: i.files.map(linked) } : i)) } : r);

// Who you're talking to, in a file beside the key: one choice for this computer and every phone. {terminal, name, machine, space}
const PICKED = path.join(path.dirname(KEY_FILE), 'agent.json');
const picked = () => { try { const p = JSON.parse(fs.readFileSync(PICKED, 'utf8')); return isTerminal(p?.terminal) ? p : null; } catch { return null; } };
const pickedOf = (m) => Object.fromEntries(['terminal', 'name', 'machine', 'space'].map((k) => [k, String(m[k] ?? '').slice(0, 200)]));
// An agent moved you ([lasso: agent …], bridge.mjs): that's who you're talking to now, written down before the phone hears of it.
// Without it, the phone's next look at /picked would find the agent you left and take you back there.
const movedBy = (line) => { let e; try { e = JSON.parse(line); } catch { return; } if (e?.ev === 'switch' && isTerminal(e.to?.terminal)) write(PICKED, JSON.stringify(pickedOf(e.to))); };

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
// The phone app's conversation (built from the private yolasso-phone repo; only its built files are here), for the Mac's chat
// window (Sources/YoLasso/Chat.swift): the newest signed bundle from yolasso.app/phone that checks out (web-bundle.mjs,
// checked again at each page load), else the one that came with the app in helpers/app. `?mac=1` adds the Mac's own
// touches: helpers/mac-chat.css and .js. Only the bundle's own top-level page files are served, never its manifest.
const APP_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const MAC = { 'mac.css': path.join(DIR, 'mac-chat.css'), 'mac.js': path.join(DIR, 'mac-chat.js') };
let bundle; const choose = () => (bundle = pickBundle(webRoot(process.env.YOLASSO_DATA), path.join(DIR, 'app')));
choose();
const appFileOf = (name) => {
  if (MAC[name]) return MAC[name];
  if (!/^[\w.-]+$/.test(name) || name.startsWith('.') || !APP_TYPES[path.extname(name)] || ['manifest.json', 'capacitor.js'].includes(name) || !bundle.files.includes(name)) return null;
  return path.join(bundle.dir, name);
};
const appPage = (html, mac) => (mac ? html.replace('</head>', '<link rel="stylesheet" href="mac.css">\n<script type="module" src="mac.js"></script>\n</head>') : html);
const appFile = (name, q, res) => {
  if (name === '') choose();      // a page load: the newest bundle from here on
  const f = appFileOf(name || 'index.html'); if (!f) return send(res, 404, 'text/plain', 'not found');
  let body; try { body = fs.readFileSync(f, 'utf8'); } catch { return send(res, 404, 'text/plain', 'not found'); }
  send(res, 200, APP_TYPES[path.extname(f)] + '; charset=utf-8', name === '' ? appPage(body, q('mac') === '1') : body);
};
const isApp = (at) => /^GET \/app\/[^/]*$/.test(at);
const OPEN = ['GET /', 'GET /icon.png', 'GET /ping', ...SOUNDS.map((p) => `GET ${p}`), ...Object.keys(XTERM).map((p) => `GET ${p}`)];
const routes = {
  'GET /': (q, res) => send(res, 200, 'text/html; charset=utf-8', page().html),
  'GET /icon.png': (q, res) => send(res, 200, 'image/png', fs.readFileSync(path.join(DIR, 'icon.png'))),
  ...Object.fromEntries(SOUNDS.map((p) => [`GET ${p}`, (q, res) => send(res, 200, 'audio/wav', fs.readFileSync(path.join(DIR, p)))])),
  ...Object.fromEntries(Object.entries(XTERM).map(([p, type]) => [`GET ${p}`, (q, res) => { res.writeHead(200, { 'content-type': type + '; charset=utf-8', 'cache-control': 'max-age=31536000, immutable', 'referrer-policy': 'no-referrer' }); res.end(fs.readFileSync(path.join(DIR, p))); }])),
  'GET /ping': (q, res) => send(res, 200, 'text/plain', 'yolasso'),
  'GET /herd': async (q, res) => json(res, { machine: NAME, agents: (await agents().catch(() => [])).map((a) => ({ ...a, voice: voices.own(a.terminal) })), picked: picked(), voices: voices.list(), voice: voices.general(), page: page().version, can: ['rename', 'call'] }),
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
    write(PICKED, JSON.stringify(pickedOf(m))); json(res, {});
  },
  'POST /voice': (q, res) => {
    const v = q('v'), t = q('t'); if (v ? !names().includes(v) : !t) return send(res, 400, 'text/plain', 'which voice?');
    if (t && !isTerminal(t)) return send(res, 400, 'text/plain', 'which terminal?');
    if (t) voices.pick(t, v); else voices.pickAll(v); json(res, {});
  },
  // A reply is read out up to 2,000 characters.
  'GET /tts': async (q, res) => { try { const v = q('v') || voices.voiceOf(q('t')), wav = await say(q('text').slice(0, 2000), v); res.setHeader('x-voice', encodeURIComponent(v)); send(res, 200, 'audio/wav', wav); } catch { send(res, 502, 'text/plain', 'speech failed'); } },
  'GET /watch': chat(async (q) => withLinks(await watch(q('t'), +q('at') || 0, q('id'), q('sub')))),
  // calls=1: finished live calls as cards, with what was said in them folded in (call.mjs fold). A call that ended lately is news
  // the chat itself doesn't know of, so the conversation is sent whole for 2 minutes after.
  'GET /talk': chat(async (q) => {
    const t = q('t'), calls = q('calls') === '1' ? call.finished(t) : [], lately = calls.some((c) => Date.now() - c.end < 120e3);
    const r = withLinks(await talk(t, lately ? '' : q('id'), +q('at') || 0, q('lines') === '1'));
    return { ...(calls.length && r.items ? { ...r, items: call.fold(r.items, calls.map((c) => ({ start: c.start, end: c.end, card: call.cardOf(c, linkedId) }))) } : r), last: last() };
  }),
  'GET /screen': chat((q) => screen(q('t'))),
  // An agent that needs you: what it's asking (prompts.mjs), and your answer, as key presses. The answer goes only if it's
  // still asking the same thing (`id`); then the screen is read again to see that it's gone.
  'GET /prompt': chat((q) => promptIn(q('t'))),
  // What an agent said last, for the phone's banner when another agent finishes: {terminal, name, said, at, lately}. `lately`:
  // it has a new bubble in your Yo Lasso conversation (in the last 2 minutes; `said` is that), as a notification would
  // (push.mjs). Its words can come a moment after its status says it's done: looked at up to three times.
  'GET /last': chat(async (q) => {
    const t = q('t'), r = await lastReply(t), fresh = (b) => b && Date.now() - b.at < 120e3;
    let b = await push.newest(t);
    for (let i = 0; yours(t) && !fresh(b) && i < 2; i++) { await new Promise((ok) => setTimeout(ok, 1200)); b = await push.newest(t); }
    return fresh(b) ? { ...r, said: b.text, at: b.at, lately: true } : { ...r, lately: false };
  }),
  'POST /answer': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'text/plain', 'bad request'); }
    if (!isTerminal(m?.terminal) || typeof m.id !== 'string' || !/^[0-9a-f]{12}$/.test(m.id) || !Array.isArray(m.answers) || !m.answers.length || m.answers.length > 10) return send(res, 400, 'text/plain', 'terminal, id and answers needed');
    answeredAt.set(m.terminal, Date.now()); if (answeredAt.size > 200) answeredAt.delete(answeredAt.keys().next().value);
    const r = await answerIn(m.terminal, m.id, m.answers).catch(() => ({ code: 502, ok: false, why: "Couldn't reach it. Look at its terminal.", prompt: null }));
    send(res, r.code, 'application/json', JSON.stringify({ ok: r.ok, ...(r.why && { why: r.why }), prompt: r.prompt }));
  },
  // A new name for an agent (terminals.mjs rename): {ok, name} with the name it has now, or {ok: false, why}.
  'POST /rename': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'bad request' })); }
    if (!isTerminal(m?.terminal)) return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'which terminal?' }));
    const name = nameFor(m.name); if (!name) return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'A name is 1 to 40 characters.' }));
    try { await rename(m.terminal, name); } catch { return send(res, 502, 'application/json', JSON.stringify({ ok: false, why: "Couldn't rename it there. It may not be running anymore." })); }
    json(res, { ok: true, terminal: m.terminal, name: name.toLowerCase() });
  },
  // Session commands (commands.mjs): what you can call there, and stopping it or typing one of them.
  'GET /skills': async (q, res) => {
    if (!isTerminal(q('t'))) return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'which terminal?' }));
    try { json(res, { terminal: q('t'), ...(await skillsFor(q('t'))) }); } catch { send(res, 404, 'application/json', JSON.stringify({ ok: false, why: "Couldn't read that terminal. It may not be running anymore." })); }
  },
  'POST /command': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'bad request' })); }
    if (!isTerminal(m?.terminal)) return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'which terminal?' }));
    const { code, ...r } = await commandIn(m.terminal, { action: m.action, name: m.name, args: m.args });
    send(res, code, 'application/json', JSON.stringify(r));
  },
  // What changes, pushed: agents' statuses and their questions, as they happen (events.mjs). POST too, for the iPhone app.
  'GET /events': (q, res, req) => events.route(q, res, req),
  'POST /events': (q, res, req) => events.route(q, res, req),
  // Notifications (push.mjs): where to send them for a phone, whether it's open now, and a test.
  'GET /push-target': (q, res) => json(res, push.target(q('phone'))),
  'POST /push-target': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'bad request' })); }
    const [code, r] = push.setTarget(m); send(res, code, 'application/json', JSON.stringify(r));
  },
  'POST /push-test': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'bad request' })); }
    const r = await push.test(String(m?.phone ?? ''), NAME); send(res, r.ok ? 200 : 502, 'application/json', JSON.stringify(r));
  },
  'GET /screen/stream': (q, res, req) => (isTerminal(q('t')) ? stream.watch(q('t'), req, res) : send(res, 400, 'text/plain', 'which terminal?')),
  // Words, files, or both.
  'POST /send': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'text/plain', 'bad request'); }
    let ids = m?.files ?? [];
    if (!Array.isArray(ids) || ids.length > files.MOST) return send(res, 400, 'text/plain', `${files.MOST} files at most`);
    if (!ids.every((id) => files.meta(id))) return send(res, 400, 'text/plain', "That file isn't here anymore. Pick it again.");
    if (!isTerminal(m?.terminal) || typeof m.words !== 'string' || (!m.words && !ids.length)) return send(res, 400, 'text/plain', 'terminal and words needed');
    const from = String(m.from ?? 'phone').slice(0, 60); let left = false; write(LAST, from);
    // In a live call: your words go in its transcript, and its newest frame goes along when it changed (call.mjs attachFor).
    const live = typeof m.call === 'string' && call.heard(m.call, m.words) ? m.call : '';
    // Round 3: the frame only when you point at something or the screen changed and its words say little; else its note.
    // `sees` (iPhone build 36 on): what the agent sees now, voice (nothing), screen, camera-front or camera-back. Voice only:
    // no frame and no note of one, whatever was shown before.
    const sees = live && typeof m.sees === 'string' ? m.sees : '', blind = sees === 'voice';
    if (live && !blind && ids.length < files.MOST) { const f = await call.attachFor(live, m.words).catch(() => null); if (f) ids = [...ids, f]; }
    const screen = live && !blind ? call.screenNow(live) : '';
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    // `location`: the phone can say where it is (iPhone build 29 on), with POST /location while this follows.
    // `note` (a live call's, iPhone build 34 on): what happened in the call since its last message (chats.mjs liveNote).
    const said = live && m.note && typeof m.note === 'object' ? { cut: typeof m.note.cut === 'string' ? m.note.cut.slice(0, 600) : undefined, cancelled: m.note.cancelled === true, added: m.note.added === true, continues: m.note.continues === true } : {};
    const seeing = sees && sees !== 'screen' ? sees : '';
    const note = live && (Object.values(said).some((v) => v !== undefined && v !== false) || screen || seeing) ? { ...said, ...(screen && { screen }), ...(seeing && { seeing }) } : null;
    const child = spawn(process.execPath, [BRIDGE, m.terminal, m.words, ...(m.speak ? ['--speak'] : []), ...(m.location === true ? ['--location'] : []), ...(live ? ['--live'] : []), ...(note ? [`--note=${JSON.stringify(note)}`] : []), ...(ids.length ? [`--files=${ids.join(',')}`] : [])]);
    // A comment line every 15 s, so a long tool run doesn't look like a dead connection to the phone (or anything between).
    const beat = setInterval(() => { if (!res.destroyed) res.write(': ping\n\n'); }, PING_MS); beat.unref();
    if (live) call.sending(live, 1);
    if (m.location === true) { asking.set(m.terminal, child); child.on('close', () => { if (asking.get(m.terminal) === child) asking.delete(m.terminal); }); }
    child.stdin.on('error', () => {});
    let buf = '';
    child.stdout.setEncoding('utf8').on('data', (c) => {
      const lines = (buf + c).split('\n'); buf = lines.pop();
      if (!left && last() !== from) { left = true; res.write('data: {"ev":"elsewhere"}\n\n'); }      // you've since talked on another device: show the answer, don't say it
      for (const l of lines) if (l.trim()) { movedBy(l); if (live && !onCall(live, l)) continue; if (!res.destroyed) res.write(`data: ${l}\n\n`); }
    });
    child.on('close', () => { clearInterval(beat); if (live) call.sending(live, -1); if (!res.destroyed) { res.write('data: {"ev":"end"}\n\n'); res.end(); } });
    // The phone went away (a notification's reply leaves as soon as it hears sent): stop following a little later, so the
    // bridge can still send your words again the plain way if the agent didn't know the skill. The agent keeps working.
    res.on('close', () => setTimeout(() => child.kill(), 20000).unref());
  },
  // The phone's answer to an agent's [lasso: location]: {terminal, text}, to the bridge following that agent for it (only that
  // agent's, and only while it waits: bridge.mjs).
  'POST /location': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'text/plain', 'bad request'); }
    const child = isTerminal(m?.terminal) && typeof m.text === 'string' ? asking.get(m.terminal) : null;
    if (!child || child.exitCode !== null) return send(res, 409, 'text/plain', 'not asked');
    child.stdin.write(JSON.stringify({ location: m.text.slice(0, 400) }) + '\n'); send(res, 200, 'text/plain', 'ok');
  },
  // A file from the phone, of any size: saved as it comes in, and what it is. When this computer hasn't the room it stops
  // reading and says so.
  'POST /upload': async (q, res, req) => {
    const big = () => { res.writeHead(413, { 'content-type': 'text/plain', 'cache-control': 'no-store', connection: 'close' }); res.end(files.TOO_BIG, () => req.destroy()); };
    if (+(req.headers['content-length'] ?? 0) > files.room()) return big();
    const name = q('name').slice(0, 300), type = files.typeFor(name, q('type'));
    let m; try { m = await files.save(req, name, type); } catch (e) { return e.big ? big() : send(res, 400, 'text/plain', 'The file was cut off. Try again.'); }
    json(res, linked({ id: m.id, name: m.name, type: m.type, size: m.size, kind: m.kind }));
  },
  // A live call (call.mjs).
  'POST /call/start': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'bad request' })); }
    if (!isTerminal(m?.terminal)) return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'which terminal?' }));
    json(res, { ok: true, id: call.start({ terminal: m.terminal, name: m.name ?? '' }), events: true, notes: true });      // events: GET /call/events; notes: /send's `note`
  },
  // One frame, whole in memory (it's small), and only one: anything bigger is turned away before it's read.
  'POST /call/frame': async (q, res, req) => {
    const no = (code, why) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', connection: 'close' }); res.end(JSON.stringify({ ok: false, why }), () => req.destroy()); };
    if (!call.newest()) return no(409, 'no-call');
    if (+(req.headers['content-length'] ?? 0) > call.LIMITS.frameBytes) return no(413, 'too-big');
    if (call.lowDisk()) return no(507, 'low-disk');
    const body = await new Promise((ok) => {
      const parts = []; let n = 0;
      req.on('data', (c) => { n += c.length; if (n <= call.LIMITS.frameBytes) parts.push(c); else { req.pause(); ok(null); } }).on('end', () => ok(Buffer.concat(parts))).on('error', () => ok(undefined));
    });
    if (body === null) return no(413, 'too-big'); if (!body?.length) return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'no-frame' }));
    // read and cleaned before it's kept (call.mjs frameIn): sensitive screens never are, notification banners blacked out
    // `x-frame-source` (iPhone build 36 on): screen, camera-front or camera-back
    const { code, ...r } = await call.frameIn(body, { sharp: +(req.headers['x-frame-sharpness'] ?? 0) || 0, source: String(req.headers['x-frame-source'] ?? '') }); send(res, code, 'application/json', JSON.stringify(r));
  },
  'GET /call/status': (q, res) => json(res, call.status(q('id'))),
  // What the agent says on the call that no message of yours is waiting for (a turn of its own, when background work is done):
  // server-sent events, `text` {text, id}, `tool` {text, id}, `done`; each text once across this and /send (onCall). Ends when
  // the call does ({"ev":"end"}). iPhone build 34 on.
  'GET /call/events': (q, res, req) => {
    const id = q('id'); if (!call.isActive(id)) return send(res, 409, 'application/json', JSON.stringify({ ok: false, why: 'no-call' }));
    const terminal = call.terminalOf(id);
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); res.write(': hi\n\n');
    let w = callWatch.get(id);
    if (!w) {
      w = { subs: new Set() }; callWatch.set(id, w);
      w.stop = watchAgent(terminal, (e) => { const l = JSON.stringify(e); if (!onCall(id, l)) return; for (const r of w.subs) if (!r.destroyed) r.write(`data: ${l}\n\n`); });
      w.timer = setInterval(() => {
        for (const r of w.subs) if (!r.destroyed) r.write(': ping\n\n');
        if (!call.isActive(id)) { w.stop(); clearInterval(w.timer); callWatch.delete(id); for (const r of w.subs) if (!r.destroyed) { r.write('data: {"ev":"end"}\n\n'); r.end(); } }
      }, Math.min(PING_MS, 5000)); w.timer.unref();
    }
    w.subs.add(res);
    req.on('close', () => { w.subs.delete(res); if (!w.subs.size) setTimeout(() => { if (!w.subs.size && callWatch.get(id) === w) { w.stop(); clearInterval(w.timer); callWatch.delete(id); } }, 30000).unref(); });
  },
  'POST /call/end': async (q, res, req) => {
    let m; try { m = JSON.parse(await readBody(req)); } catch { return send(res, 400, 'application/json', JSON.stringify({ ok: false, why: 'bad request' })); }
    const s = typeof m?.id === 'string' && call.end(m.id, 'ended'); if (!s) return send(res, 404, 'application/json', JSON.stringify({ ok: false, why: 'no-call' }));
    json(res, { ok: true, seconds: s.seconds, saw: s.saw ?? [], frames: s.frames.flatMap((f) => { const l = linkedId(f.id); return l ? [{ ...l, t: f.t }] : []; }), lines: s.lines.map(({ who, text, at }) => ({ who, text, at })) });
  },
  // For the agent's tools (mcp.mjs): what it sees is kept (call.mjs).
  'GET /call/look': async (q, res, req) => {
    if (!(await mine(req, res))) return;
    const r = await call.look({ detail: q('detail'), band: q('band') }); if (!r) return send(res, 409, 'application/json', JSON.stringify({ ok: false, why: 'no-call' }));
    if (!r.jpeg) return send(res, 404, 'application/json', JSON.stringify({ ok: false, why: 'no-frame' }));
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-frame-at': String(r.at), 'x-frame-seen': String(r.seen), 'x-frame-note': encodeURIComponent(r.note ?? ''), 'x-frame-source': r.source ?? 'screen' }); res.end(r.jpeg);
  },
  'GET /call/watch': async (q, res, req) => {
    if (!(await mine(req, res))) return;
    const r = await call.watch(q('seconds') || 10, q('count') || 3); if (!r) return send(res, 409, 'application/json', JSON.stringify({ ok: false, why: 'no-call' }));
    json(res, { ok: true, frames: r.map((f) => ({ t: f.t, at: f.at, mime: 'image/jpeg', data: f.jpeg.toString('base64'), note: f.note, source: f.source })), notes: r.notes ?? [] });
  },
  // recall(query), for the agent's tool: what was said and seen in the call that matches, and the best screen's picture.
  'GET /call/recall': async (q, res, req) => {
    if (!(await mine(req, res))) return;
    const r = await call.recall(q('q')); if (!r) return send(res, 409, 'application/json', JSON.stringify({ ok: false, why: 'no-call' }));
    json(res, { ok: true, items: r.items, ...(r.jpeg && { frame: { at: r.at, mime: 'image/jpeg', data: r.jpeg.toString('base64') } }) });
  },
  'GET /call/listen': async (q, res, req) => {
    if (!(await mine(req, res))) return;
    const l = call.listen(); if (!l) return send(res, 409, 'application/json', JSON.stringify({ ok: false, why: 'no-call' }));
    json(res, { ok: true, active: true, lines: l.map(({ who, text, at }) => ({ who, text, at })) });
  },
  'GET /file': (q, res, req) => {
    const m = files.meta(q('id')), file = m && (q('thumb') ? files.thumbOf(m) : m.file); let st;
    try { st = fs.statSync(file); } catch { return send(res, 404, 'text/plain', m?.kind === 'video' ? 'not ready' : 'not found'); }
    const r = files.rangeOf(req.headers.range, st.size), type = file === m.file ? m.type : 'image/jpeg';
    // Opened on its own, a page or a picture that someone sent can't run anything here, or see the key.
    const head = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=604800', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
      'content-security-policy': "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'", 'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(m.name)}` };
    if (r === false) { res.writeHead(416, { ...head, 'content-range': `bytes */${st.size}` }); return res.end(); }
    const { start, end } = r ?? { start: 0, end: st.size - 1 };
    res.writeHead(r ? 206 : 200, { ...head, 'content-length': end - start + 1, ...(r && { 'content-range': `bytes ${start}-${end}/${st.size}` }) });
    if (!st.size) return res.end();
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  },
};
function chat(get) {
  return async (q, res) => {
    if (!isTerminal(q('t')) || !/^(agent-[\w-]+)?$/.test(q('sub'))) return send(res, 400, 'text/plain', 'which terminal?');
    try { json(res, await get(q)); } catch { send(res, 404, 'text/plain', 'no chat there'); }
  };
}

// requestTimeout 0: a big video on a slow line takes longer than Node's 5 minutes to come in (the phone gives up after its own).
http.createServer({ maxHeaderSize: 1 << 18, requestTimeout: 0 }, async (req, res) => {      // a long reply to read out is in the address
  let url; try { url = new URL(req.url, 'http://x'); } catch { return send(res, 400, 'text/plain', 'bad request'); }
  const q = (k) => url.searchParams.get(k) || '', at = `${req.method} ${url.pathname}`, site = req.headers['sec-fetch-site'];
  // Another web page may only go to this page, or ask if it's there: it can't use anything (ts.net addresses count as one site).
  // A file's signed address is for that file only, from anywhere.
  const mine = at === 'GET /file' && url.searchParams.has('s') && signed(q('id'), q('s'));
  const open = at === 'GET /ping' || (at === 'GET /' && req.headers['sec-fetch-mode'] === 'navigate') || mine;
  if (site && !['same-origin', 'none'].includes(site) && !open) return send(res, 403, 'text/plain', 'not from here');
  const k = req.headers['x-yolasso-key'] ?? url.searchParams.get('k');
  if (!mine && (!(OPEN.includes(at) || isApp(at)) || url.searchParams.has('k') ? !same(k) : false)) return send(res, 403, 'text/plain', 'This link no longer works. Scan the code on your computer again.');
  const route = isApp(at) ? (q, res) => appFile(url.pathname.slice(5), q, res) : routes[at];
  if (!route) return send(res, 404, 'text/plain', 'not found');
  try { await route(q, res, req); } catch { if (!res.headersSent) send(res, 500, 'text/plain', 'something went wrong'); else res.end(); }
}).listen(+PORT, '127.0.0.1');
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { stream.stopAll(); events.stopAll(); process.exit(0); });      // the terminals it follows stop with it
