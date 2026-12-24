# Yo Lasso push relay

A Cloudflare Worker that sends Yo Lasso's phone notifications. It's the only place that holds the APNs key (the `.p8` file),
so the key never ships in the public Mac app. It runs on Cloudflare's free plan.

```
phone ──POST /register {token, env}──────────▶ relay ── stores sha256(secret) → token in D1
phone ◀──────────────────────── {secret} ─────
phone ──POST /push-target {secret,…}──▶ Mac      (over the phone's existing keyed link to its Mac)
Mac ────POST /send {secret, kind, title, body, terminal, computer}──▶ relay ──HTTP/2 + ES256 JWT──▶ APNs ──▶ phone
```

| Route | From | Body | Answer |
|---|---|---|---|
| `POST /register` | phone | `{token, env: "sandbox"\|"production", topic?, secret?}` (topic: the bundle id, one of `APNS_TOPICS`) | `{secret}`. With its old secret: the same entry, new token. |
| `POST /unregister` | phone | `{secret}` | `{ok}` |
| `POST /live-token` | phone | `{secret, kind: "start"\|"update", token: hex\|null, computer?, terminal?}`: its Live Activity push-to-start token, or one activity's update token for an agent; null forgets it | `{ok}`; `404` unknown secret |
| `POST /live` | Mac | `{secret, computer, terminal, event: "update"\|"end", state, alert?, stale?, dismissal?, start?: {name, machine}}`: the agent's Live Activity, as a `liveactivity` push (topic `<bundle>.push-type.liveactivity`); with no activity and `start`, one is started with the push-to-start token | `{ok}` (`started` when it started one); `404 {none}` no activity; `410` its token is dead (dropped) |
| `POST /send` | Mac | `{secret, kind: "ask"\|"reply"\|"done"\|"test", title ≤120, body ≤1000, terminal?, computer?}` | `{ok}`; `410 {gone}` when Apple says the token is dead (it's dropped); `404` unknown secret; `429` too many; `502` another Apple error, with its reason |

Rules: requests ≤ 4 KB; JSON only; 30 sends a minute per secret and 10 registrations a minute per address (Workers Rate
Limiting: approximate, per Cloudflare location); the secret is 32 random bytes and only its SHA-256 is stored; one entry per
device token; nothing a notification says is stored or logged (logs hold the route, the status and Apple's reason only); the
provider token is made again after 50 minutes (Apple: no more than once every 20, no less than once an hour) and once more
on `ExpiredProviderToken`.

## Threat model, in short

- **The `.p8` key**: only in the Worker's secrets. Whoever has it can send to any Yo Lasso phone, so it never goes in this repo,
  the Mac app or the phone. Revoke it on developer.apple.com if it leaks.
- **A phone's secret**: on the phone (Keychain) and on each of its Macs (`push.json`, mode 600). Whoever has it can send that
  one phone notifications (30 a minute at most) and point its entry at another token, nothing else. Turning notifications
  off on the phone unregisters it. The database alone can't send anything: it has hashes.
- **The relay sees** the device token and each notification's words as they pass (a question's answers to tap too). The phone
  can choose "<agent> needs you" only, and then no question text or answers leave the Mac.
- **Floods**: registrations are limited per address, sends per secret. D1's free plan allows 100,000 writes a day.
- **Not covered**: a stolen Mac (it already has the key to your agents), Cloudflare itself, Apple itself.

## Setting it up (deployed at push.yolasso.app; these are the steps for a fresh account)

1. On developer.apple.com: Certificates, Identifiers & Profiles → Identifiers → `app.yolasso.phone` → turn on Push
   Notifications. Keys → + → Apple Push Notifications service (APNs) → download the `.p8` (once only) and note its Key ID.
   The Team ID is on the Membership page.
2. `npm install`, then `npx wrangler login` (the Cloudflare account that has yolasso.app).
3. `npx wrangler d1 create yolasso-push`, and put the `database_id` it prints in `wrangler.jsonc`.
4. `npx wrangler d1 migrations apply yolasso-push --remote` (again after a new file in migrations/: 0002 adds the Live Activity tokens)
5. `npx wrangler secret put APNS_KEY_P8` (paste the whole .p8), `… APNS_KEY_ID`, `… APNS_TEAM_ID`.
6. The `routes` line in `wrangler.jsonc` puts it at `push.yolasso.app` (a custom domain on the yolasso.app zone).
7. `npx wrangler deploy`, then `curl https://push.yolasso.app/` says `ok`.

`npm test` runs the tests (node:test, with node:sqlite for D1 and a pretend APNs); `npm run check` builds it without deploying.
