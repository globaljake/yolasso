#!/usr/bin/env node
// The `yolasso` command for a computer that only hosts (Linux, or another Mac): sets up the phone companion app and shows the code to scan. It starts nothing by itself:
// systemd (launchd on a Mac) runs helpers/server.mjs, and Tailscale gives it a private address. What it does is in page.mjs, which the Mac app uses too:
// with --json after it, a command answers in JSON (machine() there).
import fs from 'node:fs';
import * as page from './page.mjs';
import { trouble, link, read, served, VOICE } from './page.mjs';
import qrcode from './qrcode.mjs';
import { names } from '../helpers/voice.mjs';

const HELP = `Yo Lasso: talk to the agents you run in Rex or Herdr, from your phone.

  yolasso setup          set everything up, or finish setting up
  yolasso qr             show the code to scan with your phone
  yolasso status         what's running
  yolasso voice [name]   the voices, or pick the default one
  yolasso on, off        turn the phone companion app on or off
  yolasso reset          make a new code; phones with the old one are signed out
  yolasso uninstall      remove Yo Lasso from this computer`;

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

const stop = (code, more, again = 'yolasso setup') => { const t = trouble(code, more); console.error(`\n${t.say}${again ? ` Then run: ${again}` : ''}${t.run || t.url ? `\n\n  ${t.run ?? t.url}` : ''}`); };
function show() { console.log(`\nScan this with your phone's camera. The phone needs Tailscale too, signed in to the same account.\n\n${picture(page.code(page.secret()))}\n\n${page.secret()}\n\nThis link is a key to your agents: don't share it.`); }

const commands = {
  async setup() {
    await page.start(); console.log('✓ The phone companion app is running');
    page.teach(); console.log('✓ Your agents know how to talk with you');
    await page.connect(true); console.log('✓ Connected with Tailscale'); show();
    const { note } = await page.status(); if (note) stop(note, {}, '');
  },
  qr: show,
  async status() {
    const { ours: at } = served();
    console.log(`Phone companion  ${(await page.answers()) ? 'running' : 'not running'}\nAddress          ${at ? link(at, '…') : 'none yet'}\nVoice            ${read(VOICE) || 'Harper'}`);
  },
  voice(...words) {
    const VOICES = names(), name = words.join(' ');
    const v = VOICES.find((x) => x.toLowerCase() === name.toLowerCase());
    if (name && !v) { console.error(`No voice called ${name}. There are: ${VOICES.join(', ')}`); process.exit(1); }
    if (v) fs.writeFileSync(VOICE, v);
    console.log(v ? `✓ ${v} reads your replies now, except for agents with a voice of their own` : VOICES.map((x) => `${x === (read(VOICE) || 'Harper') ? '●' : ' '} ${x}`).join('\n'));
  },
  async on() { await page.on(true); console.log('✓ The phone companion app is on'); },
  async off() { await page.off(); console.log('✓ The phone companion app is off. Its link stays the same'); },
  async reset() { await page.reset(); show(); },
  async uninstall() { await page.remove(); console.log('✓ Yo Lasso is gone from this computer'); },
};
if (import.meta.main) {
  const [name, ...args] = process.argv.slice(2), run = Object.hasOwn(commands, name ?? '') ? commands[name] : null;
  if (args.includes('--json')) await page.machine(name);
  else if (!run) console.log(HELP);
  else try { await run(...args); } catch (e) { if (!(e instanceof page.Trouble)) throw e; stop(e.code, e.more); process.exitCode = page.exitOf(e.code); }
}
