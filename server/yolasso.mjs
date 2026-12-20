#!/usr/bin/env node
// The `yolasso` command for Linux: sets up the phone page and shows the code to scan. It starts nothing by itself:
// systemd runs helpers/server.mjs, and Tailscale gives it a private address. The Mac app does all this in its window.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import qrcode from './qrcode.mjs';
import { names } from '../helpers/voice.mjs';

const HELP = `Yo Lasso: talk to the agents you run in Rex or Herdr, from your phone.

  yolasso setup          set everything up, or finish setting up
  yolasso qr             show the code to scan with your phone
  yolasso status         what's running
  yolasso voice [name]   the voices, or pick the default one
  yolasso reset          make a new code; phones with the old one are signed out
  yolasso uninstall      remove Yo Lasso from this computer`;

const PORT = 8791, HOME = os.homedir();
const APP = path.join(HOME, '.local/share/yolasso'), DATA = path.join(HOME, '.config/yolasso'), COMMAND = path.join(HOME, '.local/bin/yolasso');
const KEY = path.join(DATA, 'phone.key'), VOICE = path.join(DATA, 'voice'), UNIT = path.join(HOME, '.config/systemd/user/yolasso.service');
const SKILLS = ['.claude', '.agents'].map((d) => path.join(HOME, d, 'skills/yolasso-converse/SKILL.md'));      // Claude Code's folder, and the one other agents share
const OLD = SKILLS.map((f) => f.replace('yolasso-', 'lasso-'));      // its name until 2026-12-19

// ---- pure ------------------------------------------------------------------------------------------------------

// What `tailscale serve status --json` says -> our address, and the https ports already in use.
export const addresses = (status, port = PORT) => {
  const all = Object.entries(status?.Web ?? {}).map(([place, what]) => ({ host: place.split(':')[0], https: +place.split(':')[1], to: what.Handlers?.['/']?.Proxy }));
  return { ours: all.find((a) => a.to === `http://127.0.0.1:${port}`), used: new Set(all.map((a) => a.https)) };
};
export const link = ({ host, https }, key) => `https://${host}${https === 443 ? '' : ':' + https}/?k=${key}`;
export const unit = (node, server, key, paths) => `[Unit]
Description=Yo Lasso: the phone page

[Service]
ExecStart="${node}" "${server}" ${PORT} "${key}"
Environment="PATH=${paths}"
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
`;
// A QR code out of half blocks: two rows of squares in each line of text, dark on light whatever the terminal's colors.
export const picture = (text) => {
  const qr = qrcode(0, 'L'); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), dark = (r, c) => r >= 0 && c >= 0 && r < n && c < n && qr.isDark(r, c), rows = [];
  for (let r = -2; r < n + 2; r += 2) {
    let line = '';
    for (let c = -2; c < n + 2; c++) line += dark(r, c) ? (dark(r + 1, c) ? '█' : '▀') : dark(r + 1, c) ? '▄' : ' ';
    rows.push(`\x1b[38;2;0;0;0;48;2;255;255;255m${line}\x1b[0m`);
  }
  return rows.join('\n');
};

// ---- effects ---------------------------------------------------------------------------------------------------

const quiet = (cmd, ...args) => { try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }); } catch { return null; } };
const shown = (cmd, ...args) => spawnSync(cmd, args, { stdio: 'inherit' }).status === 0;
const parse = (s) => { try { return JSON.parse(s); } catch { return null; } };
const read = (f) => { try { return fs.readFileSync(f, 'utf8').trim(); } catch { return ''; } };
const stop = (why) => { console.error('\n' + why); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const which = (cmd) => quiet('sh', '-c', `command -v ${cmd}`)?.trim();
const answers = () => fetch(`http://127.0.0.1:${PORT}/icon.png?k=${read(KEY)}`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
const served = () => addresses(parse(quiet('tailscale', 'serve', 'status', '--json')));

async function page() {
  const found = [which('hc'), which('rex')].filter(Boolean); if (!found.length) stop('Neither Rex nor Herdr is installed for this user. Get one at https://www.superlogical.com/rex or https://herdr.dev, then run: yolasso setup');
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 }); fs.mkdirSync(path.dirname(UNIT), { recursive: true });
  if (!read(VOICE)) fs.writeFileSync(VOICE, 'Harper');
  fs.writeFileSync(UNIT, unit(path.join(APP, 'node'), path.join(APP, 'helpers/server.mjs'), KEY, [...new Set([...found.map((f) => path.dirname(f)), path.join(HOME, '.local/bin'), '/usr/local/bin', '/usr/bin', '/bin'])].join(':')));
  quiet('systemctl', '--user', 'daemon-reload'); quiet('systemctl', '--user', 'enable', 'yolasso'); quiet('systemctl', '--user', 'restart', 'yolasso');
  for (let i = 0; i < 40 && !(await answers()); i++) await sleep(250);
  if (!(await answers())) stop('The phone page didn\'t start. To see why: journalctl --user -u yolasso -n 20');
  console.log('✓ The phone page is running');
  const me = os.userInfo().username;
  if (!/yes/.test(quiet('loginctl', 'show-user', me, '-p', 'Linger') ?? '') && quiet('loginctl', 'enable-linger') === null)
    console.log(`  To keep it running when you're logged out: sudo loginctl enable-linger ${me}`);
}

const ours = (f) => read(f).includes('-lasso; the app replaces this file'), has = (d) => fs.existsSync(path.join(HOME, d));
// Takes a skill of ours away, if nothing else was put in its folder.
const forget = (files) => { for (const f of files) if (ours(f) && fs.readdirSync(path.dirname(f)).length === 1) fs.rmSync(path.dirname(f), { recursive: true }); };
// The skill, for the agents you have. A file with that name that isn't ours stays as it is.
function teach() {
  const want = [has('.claude'), ['.agents', '.codex', '.gemini', '.pi', '.qwen', '.config/opencode'].some(has)];
  for (const f of SKILLS.filter((f, i) => want[i] && (!read(f) || ours(f)))) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.copyFileSync(path.join(APP, 'helpers/skill/SKILL.md'), f); }
  forget(OLD);
  console.log('✓ Your agents know conversation mode');
}

function connect() {
  const me = os.userInfo().username, again = 'then run: yolasso setup';
  if (!which('tailscale')) stop(`Last step: Tailscale connects your phone to this computer privately. Install it, ${again}

  curl -fsSL https://tailscale.com/install.sh | sh
  sudo tailscale up --operator=${me}`);
  if (parse(quiet('tailscale', 'status', '--json'))?.BackendState !== 'Running') stop(`Tailscale isn't connected. Sign in, ${again}\n\n  sudo tailscale up --operator=${me}`);
  const { ours, used } = served(); if (ours) return;
  const https = [443, 8443, 10443].find((p) => !used.has(p)); if (!https) stop('Other programs use all of Tailscale\'s web addresses on this computer.');
  // The first time, Tailscale may print a link to allow this on its website, and waits for you.
  if (!shown('tailscale', 'serve', '--bg', '--yes', `--https=${https}`, `http://127.0.0.1:${PORT}`) || !served().ours)
    stop(`Tailscale didn't give this computer an address. If it said "access denied", run this, ${again}\n\n  sudo tailscale set --operator=${me}`);
}

function show() {
  const { ours } = served(), key = read(KEY); if (!ours || !key) stop('Your phone isn\'t connected yet. Run: yolasso setup');
  const url = link(ours, key);
  console.log(`\nScan this with your phone's camera. The phone needs Tailscale too, signed in to the same account.\n\n${picture(url)}\n\n${url}\n\nThis link is a key to your agents: don't share it.`);
}

const commands = {
  async setup() {
    await page();
    teach();
    connect(); console.log('✓ Connected with Tailscale'); show();
  },
  qr: show,
  async status() {
    const { ours: at } = served();
    console.log(`Phone page   ${(await answers()) ? 'running' : 'not running'}\nAddress      ${at ? link(at, '…') : 'none yet'}\nVoice        ${read(VOICE) || 'Harper'}`);
  },
  voice(...words) {
    const VOICES = names(), name = words.join(' ');
    const v = VOICES.find((x) => x.toLowerCase() === name.toLowerCase());
    if (name && !v) stop(`No voice called ${name}. There are: ${VOICES.join(', ')}`);
    if (v) fs.writeFileSync(VOICE, v);
    console.log(v ? `✓ ${v} reads your replies now, except for agents with a voice of their own` : VOICES.map((x) => `${x === (read(VOICE) || 'Harper') ? '●' : ' '} ${x}`).join('\n'));
  },
  async reset() { fs.rmSync(KEY, { force: true }); await page(); show(); },
  uninstall() {
    const { ours: at } = served(); if (at) quiet('tailscale', 'serve', `--https=${at.https}`, 'off');
    quiet('systemctl', '--user', 'disable', '--now', 'yolasso'); fs.rmSync(UNIT, { force: true }); quiet('systemctl', '--user', 'daemon-reload');
    forget([...SKILLS, ...OLD]);
    for (const p of [APP, DATA, COMMAND]) fs.rmSync(p, { recursive: true, force: true });
    console.log('✓ Yo Lasso is gone from this computer');
  },
};
if (import.meta.main) {
  const [name, ...args] = process.argv.slice(2), run = Object.hasOwn(commands, name ?? '') ? commands[name] : null;
  if (run) await run(...args); else console.log(HELP);
}
