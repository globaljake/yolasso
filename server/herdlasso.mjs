#!/usr/bin/env node
// The `herdlasso` command for Linux: sets up the phone page and shows the code to scan. It starts nothing by itself:
// systemd runs helpers/server.mjs, and Tailscale gives it a private address. The Mac app does all this in its window.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import qrcode from './qrcode.mjs';
import { VOICES } from '../helpers/voice.mjs';

const HELP = `Herd Lasso: talk to the agents you run in Herdr, from your phone.

  herdlasso setup          set everything up, or finish setting up
  herdlasso qr             show the code to scan with your phone
  herdlasso status         what's running
  herdlasso voice [name]   the voices, or pick one
  herdlasso skill on|off   teach Claude Code to give short answers that sound natural
  herdlasso reset          make a new code; phones with the old one are signed out
  herdlasso uninstall      remove Herd Lasso from this computer`;

const PORT = 8791, HOME = os.homedir();
const APP = path.join(HOME, '.local/share/herdlasso'), DATA = path.join(HOME, '.config/herdlasso'), COMMAND = path.join(HOME, '.local/bin/herdlasso');
const KEY = path.join(DATA, 'phone.key'), VOICE = path.join(DATA, 'voice'), UNIT = path.join(HOME, '.config/systemd/user/herdlasso.service');
const SKILL = path.join(HOME, '.claude/skills/lasso/SKILL.md');

// ---- pure ------------------------------------------------------------------------------------------------------

// What `tailscale serve status --json` says -> our address, and the https ports already in use.
export const addresses = (status, port = PORT) => {
  const all = Object.entries(status?.Web ?? {}).map(([place, what]) => ({ host: place.split(':')[0], https: +place.split(':')[1], to: what.Handlers?.['/']?.Proxy }));
  return { ours: all.find((a) => a.to === `http://127.0.0.1:${port}`), used: new Set(all.map((a) => a.https)) };
};
export const link = ({ host, https }, key) => `https://${host}${https === 443 ? '' : ':' + https}/?k=${key}`;
export const unit = (node, server, key, paths) => `[Unit]
Description=Herd Lasso: the phone page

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
async function yes(question) {
  if (!process.stdin.isTTY) return false;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try { return !/^n/i.test(await rl.question(`${question} [Y/n] `)); } finally { rl.close(); }
}

async function page() {
  const hc = which('hc'); if (!hc) stop('Herdr isn\'t installed for this user. Get it at https://herdr.dev, then run: herdlasso setup');
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 }); fs.mkdirSync(path.dirname(UNIT), { recursive: true });
  if (!read(VOICE)) fs.writeFileSync(VOICE, 'Harper');
  fs.writeFileSync(UNIT, unit(path.join(APP, 'node'), path.join(APP, 'helpers/server.mjs'), KEY, [...new Set([path.dirname(hc), path.join(HOME, '.local/bin'), '/usr/local/bin', '/usr/bin', '/bin'])].join(':')));
  quiet('systemctl', '--user', 'daemon-reload'); quiet('systemctl', '--user', 'enable', 'herdlasso'); quiet('systemctl', '--user', 'restart', 'herdlasso');
  for (let i = 0; i < 40 && !(await answers()); i++) await sleep(250);
  if (!(await answers())) stop('The phone page didn\'t start. To see why: journalctl --user -u herdlasso -n 20');
  console.log('✓ The phone page is running');
  const me = os.userInfo().username;
  if (!/yes/.test(quiet('loginctl', 'show-user', me, '-p', 'Linger') ?? '') && quiet('loginctl', 'enable-linger') === null)
    console.log(`  To keep it running when you're logged out: sudo loginctl enable-linger ${me}`);
}

const ours = () => /herd-lasso/.test(read(SKILL));
function teach(on) {
  if (read(SKILL) && !ours()) return console.log('  You already have a skill of your own called "lasso", so I left it alone.');
  if (on) { fs.mkdirSync(path.dirname(SKILL), { recursive: true }); fs.copyFileSync(path.join(APP, 'helpers/skill/SKILL.md'), SKILL); }
  else if (ours()) { fs.rmSync(SKILL); try { fs.rmdirSync(path.dirname(SKILL)); } catch {} }
  console.log(on ? '✓ Claude Code knows how to talk back' : '✓ The skill is off');
}

function connect() {
  const me = os.userInfo().username, again = 'then run: herdlasso setup';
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
  const { ours } = served(), key = read(KEY); if (!ours || !key) stop('Your phone isn\'t connected yet. Run: herdlasso setup');
  const url = link(ours, key);
  console.log(`\nScan this with your phone's camera. The phone needs Tailscale too, signed in to the same account.\n\n${picture(url)}\n\n${url}\n\nThis link is a key to your agents: don't share it.`);
}

const commands = {
  async setup() {
    await page();
    if (ours()) teach(true);       // keeps it up to date
    else if (fs.existsSync(path.join(HOME, '.claude')) && !read(SKILL) && await yes('Teach Claude Code to give short answers that sound natural? Adds a small skill to ~/.claude/skills.')) teach(true);
    connect(); console.log('✓ Connected with Tailscale'); show();
  },
  qr: show,
  async status() {
    const { ours: at } = served();
    console.log(`Phone page   ${(await answers()) ? 'running' : 'not running'}\nAddress      ${at ? link(at, '…') : 'none yet'}\nVoice        ${read(VOICE) || 'Harper'}\nSkill        ${ours() ? 'on' : 'off'}`);
  },
  voice(name) {
    const v = VOICES.find((x) => x.toLowerCase() === name?.toLowerCase());
    if (name && !v) stop(`No voice called ${name}. There are: ${VOICES.join(', ')}`);
    if (v) fs.writeFileSync(VOICE, v);
    console.log(v ? `✓ ${v} reads your replies now` : VOICES.map((x) => `${x === (read(VOICE) || 'Harper') ? '●' : ' '} ${x}`).join('\n'));
  },
  skill(on) { if (!['on', 'off'].includes(on)) stop('Use: herdlasso skill on, or herdlasso skill off'); teach(on === 'on'); },
  async reset() { fs.rmSync(KEY, { force: true }); await page(); show(); },
  uninstall() {
    const { ours: at } = served(); if (at) quiet('tailscale', 'serve', `--https=${at.https}`, 'off');
    quiet('systemctl', '--user', 'disable', '--now', 'herdlasso'); fs.rmSync(UNIT, { force: true }); quiet('systemctl', '--user', 'daemon-reload');
    if (ours()) teach(false);
    for (const p of [APP, DATA, COMMAND]) fs.rmSync(p, { recursive: true, force: true });
    console.log('✓ Herd Lasso is gone from this computer');
  },
};
if (import.meta.main) {
  const [name, arg] = process.argv.slice(2), run = Object.hasOwn(commands, name ?? '') ? commands[name] : null;
  if (run) await run(arg); else console.log(HELP);
}
