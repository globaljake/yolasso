// Live Activities on the phone (iOS ActivityKit): the agent you talked to, in the Dynamic Island and on the Lock Screen,
// kept up to date from here while the phone's app is closed. The app starts one when you talk or send to an agent, gives
// its push token to the push relay (relay/src/live.js), and tells this computer (POST /push-target {phone, live:
// {terminal, on}}: push.mjs keeps the list per phone). From then on, as that agent's status changes, this sends the relay
// the activity's new state (the app's Shared/AgentActivity.swift `ContentState`):
//   working                 {state: working, since}
//   a question / blocked    {state: needs, text: the question, prompt: its id, choices: up to 4} with an alert; with no
//                           activity left, the relay may start one (the phone's push-to-start token, iOS 17.2+)
//   the turn ended          {state: replied, text: its newest bubble} (or done), and LINGER later the activity ends
// An activity is followed at most 8 hours (iOS ends them then); one the relay no longer has (404) is dropped here too.
const LINGER = +process.env.YOLASSO_LIVE_LINGER || 10 * 60e3, MAX_AGE = 8 * 3600e3, HOUR = 3600;
const LOOKS = (process.env.YOLASSO_PUSH_LOOKS ?? '0,1500,4000,10000').split(',').map(Number);
const TEXT = 400, CHOICE = 40, CHOICES = 4;

const was = new Map();          // terminal -> its last status
const workingSince = new Map(); // terminal -> ms its turn started
const lastPrompt = new Map();   // terminal -> the question id last sent
const enders = new Map();       // `${phone} ${terminal}` -> timer

const cut = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const now = () => Date.now() / 1000;

export function reset() { was.clear(); workingSince.clear(); lastPrompt.clear(); for (const t of enders.values()) clearTimeout(t); enders.clear(); }

// The phones following this agent's activity: [id]. Entries older than MAX_AGE are dropped.
function followers(ctx, terminal) {
  const out = [];
  for (const [id, p] of Object.entries(ctx.phones())) {
    const at = p?.live?.[terminal];
    if (!at) continue;
    if (Date.now() - at > MAX_AGE) { ctx.forget(id, terminal); continue; }
    out.push(id);
  }
  return out;
}

// What a question offers one tap for (prompts.mjs's prompt): {prompt, choices} or {}.
export function oneTap(p) {
  const q = p?.questions;
  if (!/^[0-9a-f]{12}$/.test(p?.id ?? '') || !['choice', 'permission'].includes(p.kind) || !Array.isArray(q) || q.length !== 1 || q[0]?.many) return {};
  const opts = Array.isArray(q[0].options) ? q[0].options : [], labels = [];
  for (const o of opts) { if (o?.other) break; labels.push(cut(o?.label, CHOICE)); }
  return labels.length && labels.every(Boolean) ? { prompt: p.id, choices: labels.slice(0, CHOICES) } : {};
}

async function post(ctx, id, terminal, m) {
  const p = ctx.phones()[id]; if (!p) return;
  let res;
  try {
    res = await ctx.send(`${p.relay}/live`, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(10000),
      body: JSON.stringify({ secret: p.secret, computer: p.computer, terminal, ...m }) });
  } catch { return; }
  // The relay has no activity for it (it ended on the phone) or Apple said its token is dead: stop following it.
  if ((res.status === 404 || res.status === 410) && ctx.phones()[id]) { let b = {}; try { b = await res.json(); } catch {} if (b.none || b.gone) ctx.forget(id, terminal); }
}

const cancelEnd = (id, terminal) => { const k = `${id} ${terminal}`; clearTimeout(enders.get(k)); enders.delete(k); };

async function working(ctx, terminal) {
  workingSince.set(terminal, Date.now()); lastPrompt.delete(terminal);
  for (const id of followers(ctx, terminal)) {
    cancelEnd(id, terminal);
    await post(ctx, id, terminal, { event: 'update', state: { state: 'working', since: now() }, stale: now() + HOUR });
  }
}

async function needs(ctx, terminal) {
  const ids = followers(ctx, terminal); if (!ids.length) return;
  const [{ name }, p] = await Promise.all([ctx.about(terminal, 'reply').catch(() => ({ name: '' })), ctx.prompt(terminal).catch(() => null)]);
  const tap = oneTap(p), key = tap.prompt ?? p?.id ?? 'blocked';
  if (lastPrompt.get(terminal) === key) return;
  lastPrompt.set(terminal, key);
  const question = cut(p?.questions?.[0]?.question || p?.title || p?.summary || 'It needs you.', TEXT), who = cut(name || 'An agent', 120);
  for (const id of ids) {
    cancelEnd(id, terminal);
    await post(ctx, id, terminal, { event: 'update', state: { state: 'needs', text: question, since: now(), ...tap }, alert: { title: who, body: question },
      start: { name: name || '', machine: '' }, stale: now() + HOUR });
  }
}

async function finished(ctx, terminal) {
  const from = workingSince.get(terminal) ?? 0; workingSince.delete(terminal); lastPrompt.delete(terminal);
  if (!followers(ctx, terminal).length) return;
  let said = '';
  for (const ms of LOOKS) {
    if (ms) await new Promise((r) => setTimeout(r, ms).unref?.());
    const b = (await ctx.bubbles(terminal).catch(() => [])).filter((x) => x?.at >= from && String(x.text ?? '').trim()).at(-1);
    if (b) { said = cut(b.text, TEXT); break; }
  }
  const state = { state: said ? 'replied' : 'done', text: said, since: now() };
  for (const id of followers(ctx, terminal)) {
    await post(ctx, id, terminal, { event: 'update', state, stale: now() + HOUR });
    cancelEnd(id, terminal);
    const t = setTimeout(() => { enders.delete(`${id} ${terminal}`); post(ctx, id, terminal, { event: 'end', state, dismissal: now() + HOUR }).catch(() => {}); }, LINGER);
    t.unref?.(); enders.set(`${id} ${terminal}`, t);
  }
}

// An event from events.mjs. ctx: {phones(): push.mjs's phones, forget(id, terminal), send: fetch, about, bubbles, prompt}.
export async function heard(ev, ctx) {
  if (ev.type === 'status') {
    const before = was.get(ev.terminal); was.set(ev.terminal, ev.status);
    if (ev.status === 'working' && before !== 'working') return working(ctx, ev.terminal);
    if (ev.status === 'blocked' && before !== 'blocked') return needs(ctx, ev.terminal);
    if ((before === 'working' || before === 'blocked') && ['done', 'idle'].includes(ev.status)) return finished(ctx, ev.terminal);
  }
  if (ev.type === 'ask') return needs(ctx, ev.terminal);
}
