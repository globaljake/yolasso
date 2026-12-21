// The phone companion app on a Linux computer: what the `yolasso` command does, and the Mac app too, over its connection to that computer.
// This file needs nothing beside it, so the app can also lend it to a computer whose Yo Lasso is too old to have it (0.5):
// node gets it as text, followed by a call to machine(). On the Mac only the pure part is used.
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PORT = 8791, HOME = os.homedir();
export const APP = path.join(HOME, '.local/share/yolasso'), DATA = path.join(HOME, '.config/yolasso'), COMMAND = path.join(HOME, '.local/bin/yolasso');
const KEY = path.join(DATA, 'phone.key'), UNIT = path.join(HOME, '.config/systemd/user/yolasso.service');
export const VOICE = path.join(DATA, 'voice');
const SKILLS = ['.claude', '.agents'].map((d) => path.join(HOME, d, 'skills/yolasso-converse/SKILL.md'));      // Claude Code's folder, and the one other agents share
const OLD = SKILLS.map((f) => f.replace('yolasso-', 'lasso-'));      // its name until 2026-12-19

// ---- pure ------------------------------------------------------------------------------------------------------

// What `tailscale serve status --json` says -> our address, and the https ports already in use.
export const addresses = (status, port = PORT) => {
  const all = Object.entries(status?.Web ?? {}).map(([place, what]) => ({ host: place.split(':')[0], https: +place.split(':')[1], to: what.Handlers?.['/']?.Proxy }));
  return { ours: all.find((a) => a.to === `http://127.0.0.1:${port}`), used: new Set(all.map((a) => a.https)) };
};
export const address = ({ host, https }) => `https://${host}${https === 443 ? '' : ':' + https}`;
export const link = (at, key) => `${address(at)}/?k=${key}`;
// In systemd's files a quote, a backslash, % and (in a command) $ mean something.
const plain = (s) => s.replace(/[\\"]/g, '\\$&').replaceAll('%', '%%');
export const unit = (node, server, key, paths) => `[Unit]
Description=Yo Lasso: the phone companion app

[Service]
ExecStart=${[node, server].map((s) => `"${plain(s).replaceAll('$', '$$$$')}"`).join(' ')} ${PORT} "${plain(key).replaceAll('$', '$$$$')}"
Environment="PATH=${plain(paths)}"
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`;
// Everything that can be in the way: {code, say, run: a command for the person, url: a page for them}. `user` is who the agents
// run as there, `on` the computer.
export const trouble = (code, { user = os.userInfo().username, on = 'this computer', url, detail } = {}) => {
  const all = {
    mac: [`${on} is a Mac. Open Yo Lasso on it to get its own code.`],
    system: [`Yo Lasso needs 64-bit Linux, and ${on} has something else.`],
    root: [`You reach ${on} as root. Yo Lasso runs as the user your agents run as.`],
    app: [`Neither Rex nor Herdr is installed for ${user} on ${on}.`],
    systemd: [`Yo Lasso needs systemd to keep the phone companion app running, and ${on} doesn’t have it (signed in as ${user}).`],
    tools: [`Install ${detail || 'curl, tar and xz'} on ${on} first.`],
    commands: [`Yo Lasso can't run commands on ${on} over this connection.`],
    gone: [`Can't reach ${on}. It may be off or asleep.`],
    lost: [`Lost the connection to ${on}. It carries on there.`],
    busy: [`Yo Lasso is already busy on ${on}. Try again in a minute.`],
    download: [`A download didn't work on ${on}. Is it online?`],
    voice: [`The voice can't run on ${on}. It needs glibc 2.35 or later (Ubuntu 22.04, Debian 12) and, on Intel or AMD, a processor with AVX2.`],
    port: [`Something else on ${on} uses port ${PORT}, which the phone companion app needs.`],
    page: [`The phone companion app didn't start on ${on}. This shows why.`, 'journalctl --user -u yolasso -n 20'],
    stopped: [`The phone companion app isn't running on ${on}. This shows why.`, 'journalctl --user -u yolasso -n 20'],
    'no-tailscale': [`Tailscale connects your phone to ${on} privately. Install it there.`, `curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up --operator=${user}`],
    'tailscale-stopped': [`Tailscale isn't running on ${on}.`, 'sudo systemctl enable --now tailscaled'],
    'signed-out': [`Tailscale isn't connected on ${on}. Sign in there.`, `sudo tailscale up --operator=${user}`],
    'not-approved': [`${on} is waiting for your OK on Tailscale's website.`, undefined, 'https://login.tailscale.com/admin/machines'],
    operator: [`Tailscale doesn't let ${user} give out an address on ${on} yet.`, `sudo tailscale set --operator=${user}`],
    approve: ["Tailscale wants your OK on its website, once. Then try again.", undefined, url],
    ports: [`Other programs use all of Tailscale's web addresses on ${on}.`],
    address: [`The phone companion app on ${on} has no address yet.`],
    serve: [`Tailscale didn't give ${on} an address.`],
    linger: [`The phone companion app on ${on} stops when ${user} logs out. This keeps it on.`, `sudo loginctl enable-linger ${user}`],
    off: [`The phone companion app on ${on} is off.`],
    unserve: [`Tailscale on ${on} still serves the phone companion app's address. This shows what it serves.`, 'tailscale serve status'],
    none: [`Yo Lasso isn't set up on ${on}.`],
  };
  const known = Object.hasOwn(all, code) ? code : 'failed', [say, run, to] = all[known] ?? [`Something went wrong on ${on}.`];
  return { code: known, say: say.replace(/^th(is|at) /, (w) => 'T' + w.slice(1)), ...(run && { run }), ...(to && { url: to }) };
};

// ---- effects ---------------------------------------------------------------------------------------------------

export class Trouble extends Error { constructor(code, more) { super(code); this.code = code; this.more = more; } }
// `ms`: how long it may take. Saying how it is (status) only waits a little: a slow Tailscale isn't a computer that's gone.
let ms = 15000;
const quiet = (cmd, ...args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: ms }); } catch { return null; } };
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
export const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const which = (cmd) => quiet('sh', '-c', `command -v ${cmd}`)?.trim();
const systemctl = (...args) => quiet('systemctl', '--user', ...args);
// Is our page what answers on the port? Asked without the key, which only goes to a page that's ours: /ping, or (before it had
// one) the answer every page of ours gives without a key.
const asks = () => fetch(`http://127.0.0.1:${PORT}/ping`, { signal: AbortSignal.timeout(2000) }).then(async (r) => {
  const t = (await r.text()).slice(0, 80); return (r.ok && t === 'yolasso') || (r.status === 403 && t.startsWith('This link no longer works')) ? 'ours' : 'other';
}, () => '');
export const answers = async () => (await asks()) === 'ours';
export const served = () => addresses(parse(quiet('tailscale', 'serve', 'status', '--json')));
export const version = () => read(path.join(APP, 'version'));
const word = (out) => (out ?? '').trim();      // is-active and is-enabled fail when the answer is no
const isActive = () => word(systemctl('is-active', 'yolasso')) === 'active', isEnabled = () => word(systemctl('is-enabled', 'yolasso')) === 'enabled';
const lingers = () => /yes/.test(quiet('loginctl', 'show-user', os.userInfo().username, '-p', 'Linger') ?? '');

// Starts the page, or starts it again. Where Rex and Herdr are is written in its unit; one from before knows it best.
export async function start() {
  const before = /^Environment="PATH=(.*)"$/m.exec(read(UNIT))?.[1]; if (before) process.env.PATH += ':' + before;
  const found = [which('hc'), which('rex')].filter(Boolean); if (!found.length) throw new Trouble('app');
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 }); fs.mkdirSync(path.dirname(UNIT), { recursive: true });
  if (!read(VOICE)) fs.writeFileSync(VOICE, 'Harper');
  fs.writeFileSync(UNIT, unit(path.join(APP, 'node'), path.join(APP, 'helpers/server.mjs'), KEY, [...new Set([...found.map((f) => path.dirname(f)), path.join(HOME, '.local/bin'), '/usr/local/bin', '/usr/bin', '/bin'])].join(':')));
  systemctl('daemon-reload'); systemctl('enable', 'yolasso'); systemctl('restart', 'yolasso');
  let got; for (let i = 0; i < 40 && (got = await asks()) !== 'ours'; i++) await sleep(250);
  if (got !== 'ours') throw new Trouble(got === 'other' ? 'port' : 'page');
  if (!lingers()) quiet('loginctl', 'enable-linger');
}

const ours = (f) => read(f).includes('-lasso; the app replaces this file'), has = (d) => fs.existsSync(path.join(HOME, d));
// Takes a skill of ours away, if nothing else was put in its folder.
const forget = (files) => { for (const f of files) if (ours(f) && fs.readdirSync(path.dirname(f)).length === 1) fs.rmSync(path.dirname(f), { recursive: true }); };
// The skill, for the agents you have. A file with that name that isn't ours stays as it is.
export function teach() {
  const want = [has('.claude'), ['.agents', '.codex', '.gemini', '.pi', '.qwen', '.config/opencode'].some(has)];
  for (const f of SKILLS.filter((f, i) => want[i] && (!read(f) || ours(f)))) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(path.join(APP, 'helpers/skill/SKILL.md'), f); }
  forget(OLD);
}

// What's wrong with Tailscale here, or ''.
const tailscale = () => {
  if (!which('tailscale')) return 'no-tailscale';
  const up = parse(quiet('tailscale', 'status', '--json', '--peers=false'))?.BackendState;
  return up === 'Running' ? '' : !up ? 'tailscale-stopped' : up === 'NeedsMachineAuth' ? 'not-approved' : 'signed-out';
};
// Gets the address. The first time, Tailscale may want your OK on its website, and waits for it: `wait` (the command, where you
// read along) waits too; otherwise that's a Trouble with the link, and you try again after.
export async function connect(wait) {
  const bad = tailscale(); if (bad) throw new Trouble(bad);
  const { ours, used } = served(); if (ours) return;
  const https = [443, 8443, 10443].find((p) => !used.has(p)); if (!https) throw new Trouble('ports');
  const said = await new Promise((resolve) => {
    let out = ''; const p = spawn('tailscale', ['serve', '--bg', '--yes', `--https=${https}`, `http://127.0.0.1:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
    const late = wait ? undefined : setTimeout(() => p.kill(), 30000), over = () => { clearTimeout(late); resolve(out); };
    const hear = (s) => {
      out += s; if (wait) return process.stdout.write(s);
      if (/https:\/\/login\.tailscale\.com\/\S+\s/.test(out)) { p.kill(); over(); }
    };
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', hear);
    p.on('error', over); p.on('close', over);
  });
  if (served().ours) return;
  const url = said.match(/https:\/\/login\.tailscale\.com\/\S+/)?.[0];
  throw url ? new Trouble('approve', { url }) : new Trouble(/access denied|operator/i.test(said) ? 'operator' : 'serve');
}

// How it is: {state: on | off | stuck, version, address, code: what's wrong when it's stuck, note: what could be better}. Without the key.
// key: a short fingerprint of the key, so the app can tell when the link changed. Not the key.
export async function status() {
  const was = ms; ms = 3000;
  try {
    const on = isActive(), { ours: at } = served(), k = read(KEY), is = { version: version(), ...(at && { address: address(at) }), ...(k && { key: crypto.createHash('sha256').update(k).digest('hex').slice(0, 8) }) };
    if (!on && !isEnabled()) return { state: 'off', ...is };
    let up = await answers(); for (let i = 0; on && !up && i < 8; i++) { await sleep(250); up = await answers(); }      // it may have just started
    const code = !up ? 'stopped' : tailscale() || (at ? '' : 'address');
    return { state: code ? 'stuck' : 'on', ...is, ...(code && { code }), ...(!lingers() && { note: 'linger' }) };
  } finally { ms = was; }
}
// The address with its key, for a phone.
export function secret() { const { ours: at } = served(), key = read(KEY); if (!at || !key) throw new Trouble('address'); return link(at, key); }
export async function on(wait) { if (!isActive() || !(await answers())) await start(); await connect(wait); }
// Only our own path goes: something else may be on the same address.
// Afterwards it's checked: what Tailscale serves, and that nothing of ours answers.
const unserve = () => { const { ours: at } = served(); if (at) quiet('tailscale', 'serve', `--https=${at.https}`, '--set-path=/', 'off'); };
const gone = async () => { if (served().ours) throw new Trouble('unserve'); if (isActive() || (await answers())) throw new Trouble('failed'); };
export async function off() { unserve(); systemctl('disable', '--now', 'yolasso'); await gone(); }
// A new key. The page makes it when it starts; one that's off does that later.
export async function reset() { const on = isActive() || isEnabled(); fs.rmSync(KEY, { force: true }); if (on) await start(); }
export async function remove() {
  unserve(); systemctl('disable', '--now', 'yolasso'); fs.rmSync(UNIT, { force: true }); systemctl('daemon-reload'); await gone();
  forget([...SKILLS, ...OLD]);
  for (const p of [APP, APP + '.old', APP + '.new', DATA, COMMAND]) fs.rmSync(p, { recursive: true, force: true });
}

// ---- for programs ----------------------------------------------------------------------------------------------

// `yolasso <what> --json`: one JSON object a line. {ev: 'step', step: 'start' | 'connect'} on the way, and at the end
// {ev: 'done', ...status()}, {ev: 'link', link} or {ev: 'error', code, say, run, url}. The exit code is 2 when the page is fine and
// only Tailscale needs something, 1 for other errors.
const say = (o) => fs.writeSync(1, JSON.stringify(o) + '\n');
export const exitOf = (code) => (['no-tailscale', 'tailscale-stopped', 'signed-out', 'not-approved', 'operator', 'approve', 'ports', 'serve', 'address'].includes(code) ? 2 : 1);
const step = (name) => say({ ev: 'step', step: name });
const does = {
  status() {}, on: () => on(), off, reset,
  async setup() { step('start'); await start(); teach(); step('connect'); await connect(); },
  // A page that's off stays off.
  async update() { if (isActive() || isEnabled()) { step('start'); await start(); } teach(); },
};
export async function machine(what) {
  try {
    if (what === 'link') say({ ev: 'link', link: secret() });
    else if (what === 'uninstall') { await remove(); say({ ev: 'done', state: 'none' }); }
    else if (Object.hasOwn(does, what)) { await does[what](); say({ ev: 'done', ...(await status()) }); }
    else throw new Trouble('failed');
  } catch (e) {
    const t = trouble(e instanceof Trouble ? e.code : 'failed', e.more); say({ ev: 'error', ...t });
    process.exitCode = exitOf(t.code);
  }
}
