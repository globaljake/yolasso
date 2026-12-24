// Live Activities: the phone's ActivityKit push tokens, and the Mac's updates sent to them as `liveactivity` pushes.
//
//   POST /live-token {secret, kind: "start"|"update", token: hex|null, computer?, terminal?} -> {ok}
//        the phone: its push-to-start token ("start"), or one activity's update token for an agent ("update", with the
//        agent's computer and terminal). token null forgets it.
//   POST /live {secret, computer, terminal, event: "update"|"end", state, alert?, stale?, dismissal?, start?} -> {ok}
//        the Mac: the agent's activity gets `state` (its content-state; see the app's Shared/AgentActivity.swift). With no
//        activity for it and `start` ({name, machine}), one is started with the push-to-start token (iOS 17.2+), for an
//        event "update". 404 {none} when there's no activity to update; 410 when Apple says that token is dead (it's dropped).
//
// Same rules as /send: the secret's hash finds the phone; nothing a push says is stored or logged.
import { HOSTS, providerToken, forgetToken } from './apns.js';

const TOKEN = /^[0-9a-f]{64,200}$/;
const KINDS = new Set(['start', 'update']), EVENTS = new Set(['update', 'end']);
const STATES = new Set(['working', 'listening', 'replied', 'needs', 'done']);
const str = (v, max) => typeof v === 'string' && v.length <= max;
export const LIVE = { computer: 200, terminal: 200, text: 400, choice: 40, choices: 4, title: 120, body: 400, name: 120 };
export const ATTRIBUTES_TYPE = 'AgentActivityAttributes';

// The content-state as the app decodes it, from what the Mac sent: only known fields, trimmed. null: not a state.
export function contentState(s) {
  if (!s || typeof s !== 'object' || !STATES.has(s.state)) return null;
  const choices = Array.isArray(s.choices) ? s.choices.filter((c) => typeof c === 'string').slice(0, LIVE.choices).map((c) => c.slice(0, LIVE.choice)) : [];
  return {
    state: s.state,
    text: typeof s.text === 'string' ? s.text.slice(0, LIVE.text) : '',
    since: Number.isFinite(s.since) ? s.since : Date.now() / 1000,
    prompt: typeof s.prompt === 'string' && /^[0-9a-f]{0,32}$/.test(s.prompt) ? s.prompt : '',
    choices,
    answered: '',
  };
}

// The aps for one push. https://developer.apple.com/documentation/activitykit/starting-and-updating-live-activities-with-activitykit-push-notifications
export function aps({ event, state, alert, stale, dismissal, attributes }, now = Date.now()) {
  const a = { timestamp: Math.floor(now / 1000), event, 'content-state': state };
  if (Number.isFinite(stale)) a['stale-date'] = Math.floor(stale);
  if (event === 'end' && Number.isFinite(dismissal)) a['dismissal-date'] = Math.floor(dismissal);
  if (alert) a.alert = { title: alert.title, body: alert.body ?? '', sound: 'default' };
  if (attributes) { a['attributes-type'] = ATTRIBUTES_TYPE; a.attributes = attributes; }
  return { aps: a };
}

async function push(env, device, token, body, priority, retried = false) {
  const jwt = await providerToken(env);
  const res = await fetch(`${HOSTS[device.env]}/3/device/${token}`, {
    method: 'POST',
    headers: {
      authorization: `bearer ${jwt}`,
      'apns-topic': `${device.topic}.push-type.liveactivity`,
      'apns-push-type': 'liveactivity',
      'apns-priority': String(priority),
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 3600),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (res.ok) { await res.body?.cancel(); return { status: 200, reason: '' }; }
  let reason = '';
  try { reason = (await res.json())?.reason ?? ''; } catch { /* not JSON */ }
  if (res.status === 403 && (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') && !retried) {
    forgetToken();
    return push(env, device, token, body, priority, true);
  }
  return { status: res.status, reason };
}

const dead = ({ status, reason }) => status === 410 || (status === 400 && (reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic'));

export async function liveToken(b, env, { json, fail, hash, SECRET }) {
  if (!b || typeof b.secret !== 'string' || !SECRET.test(b.secret)) return fail(400, 'secret');
  if (!KINDS.has(b.kind)) return fail(400, 'kind');
  if (b.token !== null && (typeof b.token !== 'string' || !TOKEN.test(b.token.toLowerCase()))) return fail(400, 'token');
  const computer = b.kind === 'update' ? b.computer : '', terminal = b.kind === 'update' ? b.terminal : '';
  if (b.kind === 'update' && (!str(computer, LIVE.computer) || !computer || !str(terminal, LIVE.terminal) || !terminal)) return fail(400, 'computer and terminal');
  const id = await hash(b.secret);
  const device = await env.DB.prepare('SELECT id FROM devices WHERE id = ?1').bind(id).first();
  if (!device) return fail(404, 'unknown');
  if (b.token === null) {
    await env.DB.prepare('DELETE FROM live_tokens WHERE device = ?1 AND kind = ?2 AND computer = ?3 AND terminal = ?4').bind(id, b.kind, computer, terminal).run();
  } else {
    await env.DB.prepare('INSERT OR REPLACE INTO live_tokens (device, kind, computer, terminal, token, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, b.kind, computer, terminal, b.token.toLowerCase(), Date.now()).run();
  }
  return json(200, { ok: true });
}

export async function live(b, env, { json, fail, hash, SECRET, limited, log }) {
  if (!b || typeof b.secret !== 'string' || !SECRET.test(b.secret)) return fail(400, 'secret');
  if (!EVENTS.has(b.event)) return fail(400, 'event');
  if (!str(b.computer, LIVE.computer) || !b.computer || !str(b.terminal, LIVE.terminal) || !b.terminal) return fail(400, 'computer and terminal');
  const state = contentState(b.state);
  if (!state) return fail(400, 'state');
  let alert = null;
  if (b.alert !== undefined) {
    if (!b.alert || !str(b.alert.title, LIVE.title) || !b.alert.title.trim() || !str(b.alert.body ?? '', LIVE.body)) return fail(400, 'alert');
    alert = { title: b.alert.title, body: b.alert.body ?? '' };
  }
  let start = null;
  if (b.start !== undefined) {
    if (!b.start || !str(b.start.name ?? '', LIVE.name) || !str(b.start.machine ?? '', LIVE.name)) return fail(400, 'start');
    start = { origin: b.computer, terminal: b.terminal, name: b.start.name || b.terminal, machine: b.start.machine ?? '' };
  }
  const id = await hash(b.secret);
  if (await limited(env.SEND_LIMIT, id)) return fail(429, 'slow down');
  const device = await env.DB.prepare('SELECT token, env, topic FROM devices WHERE id = ?1').bind(id).first();
  if (!device) return fail(404, 'unknown');
  const row = (kind, c, t) => env.DB.prepare('SELECT token FROM live_tokens WHERE device = ?1 AND kind = ?2 AND computer = ?3 AND terminal = ?4').bind(id, kind, c, t).first();
  let target = await row('update', b.computer, b.terminal), kind = 'update', attributes = null;
  if (!target && start && b.event === 'update') { target = await row('start', '', ''); kind = 'start'; attributes = start; }
  if (!target) return json(404, { none: true });
  const body = aps({ event: kind === 'start' ? 'start' : b.event, state, alert: alert ?? (kind === 'start' ? { title: start.name, body: state.text } : null), stale: b.stale, dismissal: b.dismissal, attributes });
  // Priority 10 is budgeted by iOS: for what you'd want to see now (a question, a reply, the end); 5 for the rest.
  const out = await push(env, device, target.token, body, alert || b.event === 'end' || kind === 'start' || state.state !== 'working' ? 10 : 5);
  if (out.status === 200) return json(200, { ok: true, ...(kind === 'start' && { started: true }) });
  log('/live', out.status, { reason: out.reason, env: device.env, kind });
  if (dead(out)) {
    await env.DB.prepare('DELETE FROM live_tokens WHERE device = ?1 AND token = ?2').bind(id, target.token).run();
    return json(410, { gone: true, reason: out.reason });
  }
  return json(502, { error: 'apns', status: out.status, reason: out.reason });
}
