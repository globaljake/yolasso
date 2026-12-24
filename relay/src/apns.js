// Apple Push Notification service: the provider token (an ES256 JWT signed with the .p8 key) and one notification.
// https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
// https://developer.apple.com/documentation/usernotifications/establishing-a-token-based-connection-to-apns

export const HOSTS = { production: 'https://api.push.apple.com', sandbox: 'https://api.sandbox.push.apple.com' };

// Apple wants a new token no more than once every 20 minutes and no less than once an hour. Kept per isolate: it's a
// cache of something derived from the secret, not anything from a request.
const TOKEN_AGE_MS = 50 * 60 * 1000;
let cached = null; // { id, jwt, at }

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const text = (s) => b64url(new TextEncoder().encode(s));

// The .p8 file as Apple gives it (PEM, PKCS #8), or just its base64 body: `wrangler secret put` may lose the line breaks.
export function pkcs8(p8) {
  const body = String(p8).replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\\n/g, '').replace(/\s+/g, '');
  const raw = atob(body);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function providerToken(env, now = Date.now()) {
  const id = `${env.APNS_TEAM_ID}.${env.APNS_KEY_ID}`;
  if (cached && cached.id === id && now - cached.at < TOKEN_AGE_MS) return cached.jwt;
  const key = await crypto.subtle.importKey('pkcs8', pkcs8(env.APNS_KEY_P8), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = text(JSON.stringify({ alg: 'ES256', kid: env.APNS_KEY_ID }));
  const claims = text(JSON.stringify({ iss: env.APNS_TEAM_ID, iat: Math.floor(now / 1000) }));
  // WebCrypto's ECDSA signature is r || s (IEEE P1363), the form JWS wants, so no DER to undo.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(`${head}.${claims}`));
  const jwt = `${head}.${claims}.${b64url(sig)}`;
  cached = { id, jwt, at: now };
  return jwt;
}

export function forgetToken() { cached = null; }

// What the phone gets. `terminal`, `computer` and `kind` ride along for the tap that opens the app on that agent.
// An ask or a reply has a category (the phone's buttons and its Messages-style look) and mutable-content (its Notification
// Service Extension rewrites it); `sender`, `id`, `choices` and `text` ride along only when given.
const CATEGORIES = { ask: 'yl.ask', reply: 'yl.message' };
export function payload({ kind, title, body, terminal, computer, sender, id, choices, text }) {
  const category = CATEGORIES[kind];
  return {
    aps: { alert: { title, body }, sound: 'default', 'thread-id': terminal || 'yolasso', ...(category && { category, 'mutable-content': 1 }) },
    yolasso: { kind, terminal, computer, ...(sender !== undefined && { sender }), ...(id !== undefined && { id }), ...(choices !== undefined && { choices }), ...(text !== undefined && { text }) },
  };
}

// One notification. Returns { status, reason }: 200 is sent; Apple's reasons are in the body when it isn't.
export async function send(env, device, note, { retried = false } = {}) {
  const jwt = await providerToken(env);
  const res = await fetch(`${HOSTS[device.env]}/3/device/${device.token}`, {
    method: 'POST',
    headers: {
      authorization: `bearer ${jwt}`,
      'apns-topic': device.topic,
      'apns-push-type': 'alert',
      'apns-priority': '10',
      'apns-expiration': String(Math.floor(Date.now() / 1000) + 3600),
      'content-type': 'application/json',
    },
    body: JSON.stringify(payload(note)),
  });
  if (res.ok) { await res.body?.cancel(); return { status: 200, reason: '' }; }
  let reason = '';
  try { reason = (await res.json())?.reason ?? ''; } catch { /* not JSON */ }
  // A token Apple no longer takes (it was made more than an hour ago in another isolate, or the key changed): once more, fresh.
  if (res.status === 403 && (reason === 'ExpiredProviderToken' || reason === 'InvalidProviderToken') && !retried) {
    forgetToken();
    return send(env, device, note, { retried: true });
  }
  return { status: res.status, reason };
}

// The phone's token is gone for good: forget it, and tell the Mac to forget its target.
export const deadToken = ({ status, reason }) =>
  status === 410 || (status === 400 && (reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic'));
