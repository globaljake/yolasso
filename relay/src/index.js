// Yo Lasso's push relay: the one place that holds the APNs key, so it never ships in the Mac app.
//
//   POST /register   {token, env, topic?, secret?} -> {secret}  the phone, with its APNs device token ("sandbox" or
//                                                       "production") and its bundle id (one of APNS_TOPICS; the first by default).
//                                                       With its old secret, the same entry gets the new token.
//   POST /unregister {secret}               -> {ok}      the phone, when notifications are turned off.
//   POST /send       {secret, kind, title, body, terminal, computer, sender?, id?, choices?, text?} -> {ok} the Mac, when an
//                                                       agent needs you, replies or is done. sender: the agent's name (ask, reply);
//                                                       for an ask, its prompt id, up to 4 answers [{pick, label}] and whether
//                                                       you can type one (text): the phone answers from the notification.
//                                                       410 {gone} when Apple says the token is dead: the Mac forgets it.
//   POST /live-token, POST /live                         Live Activities: the phone's ActivityKit tokens, and the Mac's
//                                                       updates to them (live.js).
//   GET  /           -> ok                               for a quick look.
//
// The secret is 32 random bytes; only its SHA-256 is stored, so the table alone can't send anything. Nothing a notification
// says is stored or logged: the logs get the route, the status and Apple's reason, never a token, secret, title or body.
import { send, deadToken } from './apns.js';
import { live, liveToken } from './live.js';

export const LIMITS = { request: 4096, title: 120, body: 1000, terminal: 200, computer: 200, sender: 120, choices: 4, label: 60, pick: 20 };
const PROMPT_ID = /^[0-9a-f]{12}$/;
const KINDS = new Set(['ask', 'reply', 'done', 'test']);
const ENVS = new Set(['sandbox', 'production']);
const TOKEN = /^[0-9a-f]{64,200}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status, error) => json(status, { error });

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const newSecret = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
async function hash(secret) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// The body, at most LIMITS.request bytes however it's sent (no trusting content-length), as JSON.
async function body(request) {
  if (!request.body) return null;
  const reader = request.body.getReader(), parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMITS.request) { await reader.cancel(); throw Object.assign(new Error('too big'), { status: 413 }); }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(all)); } catch { return null; }
}

const str = (v, max) => typeof v === 'string' && v.length <= max;
const log = (route, status, more = {}) => console.log(JSON.stringify({ route, status, ...more }));

async function limited(limiter, key) {
  if (!limiter) return false; // not bound (a local run without it): no limit
  const { success } = await limiter.limit({ key });
  return !success;
}

async function register(request, env) {
  const ip = request.headers.get('cf-connecting-ip') ?? 'local';
  if (await limited(env.REGISTER_LIMIT, ip)) return fail(429, 'slow down');
  const b = await body(request);
  if (!b || typeof b.token !== 'string' || !TOKEN.test(b.token.toLowerCase()) || !ENVS.has(b.env)) return fail(400, 'token and env');
  const topics = String(env.APNS_TOPICS ?? '').split(',').map((t) => t.trim()).filter(Boolean), topic = b.topic ?? topics[0];
  if (!topics.includes(topic)) return fail(400, 'topic');
  const token = b.token.toLowerCase(), now = Date.now();
  if (b.secret !== undefined) {
    if (typeof b.secret !== 'string' || !SECRET.test(b.secret)) return fail(400, 'secret');
    const id = await hash(b.secret);
    const r = await env.DB.prepare('UPDATE devices SET token = ?1, env = ?2, topic = ?3, seen = ?4 WHERE id = ?5').bind(token, b.env, topic, now, id).run();
    if (r.meta.changes === 1) {
      await env.DB.prepare('DELETE FROM devices WHERE token = ?1 AND id != ?2').bind(token, id).run();
      return json(200, { secret: b.secret });
    }
    // An unknown secret (dropped after a dead token): a new one below.
  }
  // One entry per phone: a reinstalled app's old one goes.
  const secret = newSecret();
  await env.DB.prepare('DELETE FROM devices WHERE token = ?1').bind(token).run();
  await env.DB.prepare('INSERT INTO devices (id, token, env, topic, created, seen) VALUES (?1, ?2, ?3, ?4, ?5, ?5)').bind(await hash(secret), token, b.env, topic, now).run();
  return json(200, { secret });
}

async function unregister(request, env) {
  const b = await body(request);
  if (!b || typeof b.secret !== 'string' || !SECRET.test(b.secret)) return fail(400, 'secret');
  await env.DB.prepare('DELETE FROM devices WHERE id = ?1').bind(await hash(b.secret)).run();
  return json(200, { ok: true });
}

// An ask's answers, for the notification's buttons: [{pick: 1..20, label}], 4 at most.
const choicesOk = (c) => Array.isArray(c) && c.length <= LIMITS.choices
  && c.every((x) => x && typeof x === 'object' && Number.isInteger(x.pick) && x.pick >= 1 && x.pick <= LIMITS.pick && str(x.label, LIMITS.label) && x.label.trim() !== '');

async function sendOne(request, env) {
  const b = await body(request);
  if (!b || typeof b.secret !== 'string' || !SECRET.test(b.secret)) return fail(400, 'secret');
  if (!KINDS.has(b.kind)) return fail(400, 'kind');
  if (!str(b.title, LIMITS.title) || !b.title.trim()) return fail(400, 'title');
  if (!str(b.body ?? '', LIMITS.body)) return fail(400, 'body');
  if (b.terminal !== undefined && !str(b.terminal, LIMITS.terminal)) return fail(400, 'terminal');
  if (b.computer !== undefined && !str(b.computer, LIMITS.computer)) return fail(400, 'computer');
  if (b.sender !== undefined && !str(b.sender, LIMITS.sender)) return fail(400, 'sender');
  if (b.id !== undefined && (typeof b.id !== 'string' || !PROMPT_ID.test(b.id))) return fail(400, 'id');
  if (b.choices !== undefined && !choicesOk(b.choices)) return fail(400, 'choices');
  if (b.text !== undefined && typeof b.text !== 'boolean') return fail(400, 'text');
  const id = await hash(b.secret);
  if (await limited(env.SEND_LIMIT, id)) return fail(429, 'slow down');
  const device = await env.DB.prepare('SELECT token, env, topic FROM devices WHERE id = ?1').bind(id).first();
  if (!device) return fail(404, 'unknown');
  const out = await send(env, device, { kind: b.kind, title: b.title, body: b.body ?? '', terminal: b.terminal, computer: b.computer,
    sender: b.sender, id: b.id, choices: b.choices?.map(({ pick, label }) => ({ pick, label })), text: b.text });
  if (out.status === 200) {
    await env.DB.prepare('UPDATE devices SET seen = ?1 WHERE id = ?2').bind(Date.now(), id).run();
    return json(200, { ok: true });
  }
  log('/send', out.status, { reason: out.reason, env: device.env });
  if (deadToken(out)) {
    await env.DB.prepare('DELETE FROM devices WHERE id = ?1').bind(id).run();
    return json(410, { gone: true, reason: out.reason });
  }
  return json(502, { error: 'apns', status: out.status, reason: out.reason });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (request.method === 'GET' && pathname === '/') return new Response('ok\n');
      if (request.method !== 'POST') return fail(405, 'POST');
      if (!(request.headers.get('content-type') ?? '').startsWith('application/json')) return fail(415, 'json');
      if (pathname === '/register') return await register(request, env);
      if (pathname === '/unregister') return await unregister(request, env);
      if (pathname === '/send') return await sendOne(request, env);
      if (pathname === '/live-token') return await liveToken(await body(request), env, { json, fail, hash, SECRET });
      if (pathname === '/live') return await live(await body(request), env, { json, fail, hash, SECRET, limited, log });
      return fail(404, 'no such route');
    } catch (e) {
      if (e.status === 413) return fail(413, 'too big');
      log(pathname, 500, { error: String(e?.name ?? 'Error') });
      return fail(500, 'relay');
    }
  },
};
