// Herdr, through its command `hc`. The same few things as rex.mjs; terminals.mjs picks between them.
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
// A new name for it (POST /rename): hc has no pane names to change, so it's the label Yo Lasso takes its name from.
export const rename = (t, name) => run('hc', ['label', t, `voice.name=${name}`], { timeout: 8000 });
export const get = async (t) => JSON.parse((await run('hc', ['get', t, '--json'], { timeout: 8000 })).stdout);
// Every terminal that's running, here and on the other machines in this computer's Herdr. None if there's no Herdr here.
export async function list() {
  const out = await run('hc', ['ls', '--json'], { maxBuffer: 1e7, timeout: 8000 }).catch((e) => { if (e.code === 'ENOENT') return null; throw e; });
  const { terminals = [] } = out ? JSON.parse(out.stdout) : {};
  return (await Promise.all(terminals.filter((t) => t.state === 'live').map((t) => get(t.address).catch(() => null)))).filter(Boolean);
}
// The workspaces in its window, in order. None without a window, like on a server.
export const spaces = () => run('herdr-app', ['ls'], { timeout: 3000, maxBuffer: 1e7 }).then((r) => JSON.parse(r.stdout).spaces, () => []);
// Types the text and presses enter. Fails with what Herdr said.
export const send = (t, text, force) => new Promise((resolve, reject) => {
  const p = spawn('hc', ['send', ...(force ? ['--force'] : []), t, text], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = '';
  p.stderr.on('data', (d) => (err += d)); p.on('error', reject);
  p.on('exit', (code) => (code === 0 ? resolve() : reject(Object.assign(new Error(`exit ${code}`), { said: err }))));
});
// Presses keys by name: enter, esc, up, down, tab, space, or one letter or digit.
const KEYS = new Set(['enter', 'esc', 'up', 'down', 'left', 'right', 'tab', 'space']);
export const keys = async (t, names) => { for (const n of names) if (!KEYS.has(n) && !/^\w$/.test(n)) throw new Error(`no key ${n}`); await run('hc', ['keys', t, ...names], { timeout: 8000 }); };
// Types words where it's waiting for them, then presses enter.
export const typeIn = (t, text) => send(t, text.replace(/[\x00-\x1f\x7f]/g, ' '), true);      // into its question: it's blocked, and that's the point
export async function screen(t) {
  const [got, read] = await Promise.all([get(t), run('hc', ['read', t, '--json'])]);
  return { cols: got.cols, text: JSON.parse(read.stdout).text.trimEnd(), status: got.status?.state };
}
// Runs a small script on another machine, over Herdr's own connection: its output, as bytes. shWithin stops it after `ms`;
// stopAll stops every one still running (when the program that asked is ending).
const live = new Set();
export const stopAll = () => { for (const p of live) p.kill(); };
export const shWithin = (machine, script, args, ms = 12000) => new Promise((resolve, reject) => {
  const p = execFile('hc', ['exec', '--on', machine, '--timeout', String(Math.max(1, Math.ceil(ms / 1000) - 1)), 'sh', '-c', script, 'sh', ...args.map(String)], { encoding: 'buffer', maxBuffer: 2e7, timeout: ms }, (e, out) => { live.delete(p); if (e) reject(e); else resolve(out); });
  live.add(p);
});
export const sh = async (machine, script, ...args) => (await run('hc', ['exec', '--on', machine, '--timeout', '10', 'sh', '-c', script, 'sh', ...args.map(String)], { encoding: 'buffer', maxBuffer: 2e7, timeout: 12000 })).stdout;
// The other machines in this computer's Herdr. None if there's no Herdr here.
export const machines = () => run('hc', ['machine', 'ls', '--json'], { timeout: 4000 }).then((r) => JSON.parse(r.stdout).machines, (e) => { if (e.code === 'ENOENT') return []; throw e; });
