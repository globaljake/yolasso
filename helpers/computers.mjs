#!/usr/bin/env node
// Your other computers, for Settings > Phone: the ones in this Mac's Rex and Herdr, and the phone companion app each one can have:
// a Linux computer, or another Mac (Apple silicon) that doesn't run the Yo Lasso app itself. There it's only the page, with launchd.
// It's all done over the connection Rex or Herdr already has (or uses), as your own user there, never with sudo.
//   node computers.mjs list               every computer
//   node computers.mjs setup <id>         puts Yo Lasso on it, or finishes that
//   node computers.mjs update <id>        this Mac's version, when it has an older one
//   node computers.mjs on|off|reset|remove <id>
//   node computers.mjs follow <id>        follows a change that's under way there, and never starts one
//   node computers.mjs link <id>          its address with the key in it. Only this prints the key.
// What happens comes as JSON, one object a line:
//   {ev: 'computer', id, name, state, …}  list: one computer. A later line with the same id replaces it.
//     state: here (this Mac) | on | off | stuck (set up, but `trouble` is in the way) | none (not set up) | busy (`doing` what)
//            | cannot (`trouble` says why) | gone (can't be reached)
//     also: user, mac: true for a Mac, from: ['Rex', 'Herdr'], by: ssh | rex | herdr, version ('' before 0.6), old, address, key: a short fingerprint
//     of its key (it changes when the link does), note: what could be better, machines: what its agents' `terminal` starts
//     with, before the last /, to count them
//   {ev: 'end', missing: ['Rex']}         list: that was all. `missing` didn't answer, so its computers may not be in the list.
//   {ev: 'step', step: copy | download | start | connect, say}
//   {ev: 'done', state, …}, {ev: 'link', link} or {ev: 'error', code, say, run, url}      the last line of everything else
//     run: a command for the person to run there. url: a page for them to open. kept: the update failed, the old one is back.
// A change runs there by itself (a systemd job of its own; on a Mac a process of its own, away from the connection), so it's finished also when this is stopped or the connection goes.
// Asking for the same again follows the one that's under way.
// An id is what Rex or Herdr call that computer. What a computer says about itself only joins two ways to it that already agree.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as herdr from './herdr.mjs';
import * as rex from './rex.mjs';
import { trouble, PORT } from '../server/page.mjs';

const ROOT = path.dirname(import.meta.dirname), run = promisify(execFile);
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const PLIST = [path.join(ROOT, '../Info.plist'), path.join(ROOT, 'Resources/Info.plist')].find((f) => read(f).includes('CFBundleShortVersionString'));      // in the app, or in the source
const VERSION = read(PLIST ?? '').match(/CFBundleShortVersionString<\/key>\s*<string>([^<]*)/)?.[1] ?? '';
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);
const LIMIT = +process.env.YOLASSO_LIMIT || 8000;      // how long one computer may take to say how it is

// ---- pure ------------------------------------------------------------------------------------------------------

// Is version a older than b? One without a number is from before they were written down.
export const older = (a, b) => { const [x, y] = [a, b].map((v) => (v || '0').split('.').map((n) => parseInt(n) || 0)); for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0); return false; };
const parse = (l) => { try { const o = JSON.parse(l); return o && typeof o === 'object' ? o : null; } catch { return null; } };
const WEB = /^https:\/\/[\w.-]+(:\d+)?$/, LINK = /^https:\/\/[\w.-]+(:\d+)?\/\?k=[\w-]+$/, TAILSCALE = /^https:\/\/login\.tailscale\.com\/[\w\-./?=&%]*$/;
const text = (x, ok) => (typeof x === 'string' && ok.test(x) ? x : undefined);
// A link is believed only when it's that computer's own address, in this Mac's Tailscale network, on a port Tailscale serves on.
export const linkOk = (l, address, net) => {
  if (!text(l, LINK) || !address || !net) return false;
  const u = new URL(l), h = u.hostname.toLowerCase();
  return u.origin === address && h.endsWith('.' + net) && h.split('.').length === net.split('.').length + 1 && ['', '8443', '10443'].includes(u.port);
};
// What that computer says about itself is only believed as far as it makes sense here, and the words for it are this Mac's.
const about = (code, r, more = {}) => trouble(code, { user: r.user, on: r.name, url: text(more.url, TAILSCALE), detail: text(more.detail, /^\w+$/) });
export const stateOf = (o, r) => ({
  state: ['on', 'off', 'stuck', 'none'].includes(o?.state) ? o.state : 'stuck', version: text(o?.version, /^[\d.]+$/) ?? '', address: text(o?.address, WEB), key: text(o?.key, /^[0-9a-f]{8}$/),
  ...(o?.state === 'on' || o?.state === 'off' || o?.state === 'none' ? {} : { trouble: about(o?.code ?? 'failed', r, o) }), ...(o?.note && { note: about(o.note, r) }),
});

// The probe's lines -> how a computer is.
export const understand = (out, name) => {
  const l = String(out).split('\n'), at = l.indexOf('yolasso-probe'); if (at < 0) return null;
  const p = Object.fromEntries(l.slice(at + 1).filter((x) => x.includes(' ')).map((x) => [x.slice(0, x.indexOf(' ')), x.slice(x.indexOf(' ') + 1).trim()]));
  const r = { user: text(p.user, /^[\w.][\w.-]{0,31}\$?$/) ?? 'you', name, who: hash([p.machine, p.os === 'Linux' ? p.host : '', p.uid, p.user].join('\n')), host: text(p.host, /^[\w.-]{1,64}$/) ?? '' }, cannot = (code) => ({ ...r, state: 'cannot', trouble: about(code, r) });
  // A Mac: Apple silicon, and one that doesn't already have the app (that has its own page and code).
  if (p.os === 'Darwin') { if (p.arch !== 'arm64') return cannot('intel'); r.mac = true; if (p.macapp && !p.installed && !p.job) return cannot('mac'); }
  if (p.job) return { ...r, state: 'busy', doing: p.job === 'uninstall' ? 'remove' : text(p.job, /^[a-z]+$/), installed: !!p.installed };
  if (p.installed) { const s = { ...r, installed: true, ...stateOf(parse(p.status), r) }; return { ...s, old: older(s.version, VERSION) }; }
  if (!r.mac && (p.os !== 'Linux' || !/^(x86_64|aarch64)$/.test(p.arch))) return cannot('system');
  return p.uid === '0' ? cannot('root') : !p.app ? cannot('app') : !r.mac && !p.systemd ? cannot('systemd') : { ...r, state: 'none' };
};

// Which ways to a computer are the same computer. Each answer: {route, is (what it said) or code (why it didn't)}.
// A route keeps the id it had (`keys`: a way -> id), or gets one from what Rex or Herdr call it. Two ways join only when they
// already agree: the same id, or the same ssh address. And when both answered, what each says it is must be the same too.
export const groups = (answers, keys = {}) => {
  const id0 = (r) => r.keys.map((k) => keys[k]).find(Boolean) ?? hash(r.keys[0]), out = [];
  const agree = (c, r) => c.routes.some((x) => id0(x) === id0(r) || (x.dest && x.dest === r.dest));
  for (const a of answers.filter((a) => a.is)) {
    let c = out.find((c) => c.is.who === a.is.who && agree(c, a.route));
    if (!c) { let id = id0(a.route); if (out.some((x) => x.id === id)) id = hash(a.route.keys[0] + a.is.who); c = { id, is: a.is, routes: [] }; out.push(c); }      // another computer where one used to be
    c.routes.push(a.route);
  }
  for (const a of answers.filter((a) => !a.is)) {
    const is = { state: a.code === 'commands' ? 'cannot' : 'gone', code: a.code }, c = out.find((c) => agree(c, a.route));
    if (!c) out.push({ id: id0(a.route), is, routes: [a.route] }); else { if (c.is.state === 'gone') c.is = is; c.routes.push(a.route); }
  }
  for (const c of out) c.name = [...c.routes].sort((a, b) => b.chosen - a.chosen || (b.from === 'Rex') - (a.from === 'Rex'))[0].name;
  const next = { ...keys }; for (const c of out) for (const r of c.routes) for (const k of r.keys) next[k] = c.id;
  return { computers: out, keys: next };
};

// ---- over there ------------------------------------------------------------------------------------------------

// Every script that needs it gets page.mjs first, for a Yo Lasso that's too old to have it. It travels packed, so no shell changes a thing in it.
// yo <what>: the `yolasso` command, answering in JSON (what to do is an argument, never part of the code).
// busy: is a change of ours under way? It runs as a systemd job of its own (on a Mac a process: `pid`); one that's just been opened
// counts for a minute.
const LENT = fs.readFileSync(path.join(ROOT, 'server/page.mjs')).toString('base64');
const START = `LENT=$1; shift
export PATH="$HOME/.local/bin:$PATH:/usr/local/bin:/home/linuxbrew/.linuxbrew/bin:/opt/homebrew/bin"
[ -n "$XDG_RUNTIME_DIR" ] || [ ! -d "/run/user/$(id -u)" ] || export XDG_RUNTIME_DIR="/run/user/$(id -u)"
A=$HOME/.local/share/yolasso J=$HOME/.local/share/yolasso.job
yo() { if [ -e "$A/version" ]; then "$A/node" "$A/server/yolasso.mjs" "$1" --json; else "$A/node" --input-type=module -e "$(printf %s "$LENT" | base64 -d; echo; echo 'await machine(process.argv[1])')" "$1"; fi; }
runs() { if [ -e "$J/pid" ]; then kill -0 "$(cat "$J/pid")" 2>/dev/null; else [ -e "$J/unit" ] && systemctl --user is-active --quiet "$(cat "$J/unit")" 2>/dev/null; fi; }
young() { [ ! -e "$J/pid" ] && [ -n "$(find "$J" -prune -mmin -1 2>/dev/null)" ]; }
busy() { [ -e "$J" ] && [ ! -e "$J/code" ] && { runs || young; }; }
`;
// On a Mac, `macapp`: the Yo Lasso app runs there, or something of ours answers that isn't this.
const PROBE = `echo yolasso-probe
echo "os $(uname -s)"; echo "arch $(uname -m)"; echo "host $(uname -n)"; echo "uid $(id -u)"; echo "user $(id -un)"
echo "machine $(cat /etc/machine-id 2>/dev/null || /usr/sbin/ioreg -rd1 -c IOPlatformExpertDevice 2>/dev/null | grep IOPlatformUUID)"
if command -v hc >/dev/null || command -v rex >/dev/null; then echo "app yes"; fi
if [ "$(uname -s)" = Darwin ]; then
  if pgrep -x YoLasso >/dev/null 2>&1 || { [ ! -x "$A/node" ] && [ "$(curl -s -m 2 http://127.0.0.1:${PORT}/ping 2>/dev/null)" = yolasso ]; }; then echo "macapp yes"; fi
elif systemctl --user show-environment >/dev/null 2>&1; then echo "systemd yes"; fi
! busy || echo "job $(cat "$J/what")"
if [ -x "$A/node" ]; then echo "installed yes"; busy || printf 'status %s\\n' "$(yo status 2>/dev/null)"; fi
exit 0`;
// A change: a folder of its own, what it needs in there (in pieces: a command can only be so long), and then it runs by itself.
const OPEN = `umask 077; if busy; then if [ "$(cat "$J/what" 2>/dev/null)" = "$1" ]; then echo same; else echo busy; fi; exit 0; fi
rm -rf "$J"; mkdir -p "$J" && echo "$1" > "$J/what" && echo ready`;
const PUT = `printf %s "$1" >> "$J/files" && echo ok`;
const GO = `umask 077; cd "$J" || exit 1
if [ -n "$2" ]; then base64 -d < files > files.tgz; [ "$({ sha256sum 2>/dev/null || shasum -a 256; } < files.tgz | cut -c1-64)" = "$2" ] && mkdir src && tar -xzf files.tgz -C src || { rm -rf "$J"; exit 1; }; fi
u=yolasso-job-$(date +%s)-$$; echo "$u" > unit
if [ "$(uname -s)" = Darwin ]; then      # no systemd: a session of its own. Herdr stops all of its own one as the connection closes, also after nohup.
  /usr/bin/perl -MPOSIX -e 'pipe(R, W); my $p = fork; defined $p or exit 1; if ($p) { close W; <R>; print "$p\\n"; exit } close R; setsid(); close W; exec @ARGV or exit 1' sh -c "$3" yolasso.job "$LENT" "$1" "$2" </dev/null >pid 2>/dev/null || { rm -rf "$J"; exit 1; }
else systemd-run --user --collect --quiet --unit="$u" --working-directory="$J" -- sh -c "$3" yolasso.job "$LENT" "$1" "$2" || { rm -rf "$J"; exit 1; }; fi
echo ok`;
const WORK = `${START}exec >log 2>err
if [ -n "$2" ]; then (cd src && bash ./install.sh --json "$1"); else yo "$1"; fi
echo $? > code`;
const LOOK = `cd "$J" 2>/dev/null || { echo gone; exit 0; }
if [ -e code ]; then echo over; elif runs || young; then echo running; else echo gone; fi
tail -c "+$1" log 2>/dev/null; exit 0`;
const CLOSE = `tail -n 3 "$J/err" 2>/dev/null | cut -c1-300; rm -rf "$J"; exit 0`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits at most that long. What it ran is stopped then too (and when this program ends: see the end).
const within = (ms, p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(no, ms, Object.assign(new Error('late'), { killed: true })); })]).finally(() => clearTimeout(t)); };
const there = async (route, script, { lent = false, ms = 20000 } = {}, ...args) => String(await within(ms, route.sh(START + script, [lent ? LENT : '', ...args], ms)));

// ---- which computers -------------------------------------------------------------------------------------------

// Every way to another computer that Rex and Herdr know: {keys, name, chosen: a person picked that name, machine, from, by, dest, sh}
async function routes() {
  const [r, h] = await Promise.allSettled([rex.others().catch((e) => { if (e.code === 'ENOENT') return []; throw e; }), herdr.machines()]);
  return {
    missing: [...(r.reason ? ['Rex'] : []), ...(h.reason ? ['Herdr'] : [])],
    all: [
      ...(r.value ?? []).map((c) => ({ keys: [...(c.id ? [`rex id ${c.id}`] : []), ...c.entries.map((e) => `rex ${e.key}`)], name: c.name, chosen: c.entries.some((e) => !e.raw), machine: c.id, from: 'Rex', by: c.dest ? 'ssh' : 'rex', dest: c.dest && `${c.dest}:${c.port ?? ''}`, sh: (script, args, ms) => rex.runOn(c, script, args, ms) })),
      ...(h.value ?? []).map((m) => ({ keys: [`herdr ${m.id}`], name: m.name, chosen: true, machine: m.name, from: 'Herdr', by: 'herdr', dest: !m.via && m.target && (/:\d+$/.test(m.target) ? m.target : m.target + ':'), sh: (script, args, ms) => herdr.shWithin(m.name, script, args, ms) })),
    ],
  };
}
// The ids, kept: a way to a computer -> its id. Never a key.
const FILE = path.join(process.env.YOLASSO_DATA || process.env.XDG_RUNTIME_DIR || os.tmpdir(), 'computers.json');
let keys = { ...parse(read(FILE))?.keys };
const save = () => { try { fs.writeFileSync(`${FILE}.${process.pid}`, JSON.stringify({ keys }), { mode: 0o600 }); fs.renameSync(`${FILE}.${process.pid}`, FILE); } catch {} };

// Why ssh can't get in, when it says so at once: nothing listens (on a Mac, Remote Login is off), or the key isn't taken. Else ''.
// Asked plainly, without the shared connection, and never for long.
export const sshSays = (err) => (/connection refused/i.test(err) ? 'remote-login' : /permission denied/i.test(err) ? 'ssh-key' : '');
async function why(dest) {
  const at = dest.lastIndexOf(':'), host = dest.slice(0, at), port = dest.slice(at + 1);
  try { await run('ssh', ['-T', '-x', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=3', '-o', 'ControlPath=none', ...(port ? ['-p', port] : []), '--', host, 'true'], { timeout: 3500 }); return ''; }
  catch (e) { return e.killed ? '' : sshSays(String(e.stderr ?? '')); }
}
async function probe(route) {
  const began = Date.now(); let out; try { out = await there(route, PROBE, { lent: true, ms: LIMIT }); } catch (e) {
    // Rex got there, and it wouldn't run anything.
    const no = route.by === 'rex' && !e.killed && e.said && !/connect|dial|reach|timed? ?out|resolve|no such host|away/i.test(e.said);
    // Turned away at once, over ssh: maybe it says why.
    const said = !no && route.dest && route.by === 'ssh' && Date.now() - began < 2000 ? await why(route.dest) : '';
    throw Object.assign(new Error('no'), { code: no ? 'commands' : said || 'gone' });
  }
  const r = understand(out, route.name); if (!r) throw Object.assign(new Error('no'), { code: 'commands' }); return r;
}
// What this Mac says it is: a way that leads here is left out.
let mine; const me = () => (mine ??= run('/bin/sh', ['-c', START + PROBE, 'sh', LENT]).then(({ stdout }) => understand(stdout, '')?.who, () => ''));
// This Mac's Tailscale network, like tail1234.ts.net: every link must be in it.
const TS = ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/opt/homebrew/bin/tailscale', '/usr/local/bin/tailscale'];
let net; const NET = () => (net ??= (async () => {
  for (const t of TS) {
    try {
      const { stdout } = await run(t, ['status', '--json', '--peers=false'], { timeout: 5000, maxBuffer: 1 << 24, env: { ...process.env, TAILSCALE_BE_CLI: '1' } });
      const n = JSON.parse(stdout).Self?.DNSName?.toLowerCase().replace(/\.$/, '').split('.').slice(1).join('.'); if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(n ?? '')) return n;
    } catch {}
  }
  return '';
})());

// Asks them all at the same time. `found(computers)` hears as soon as one answers, and again at the end.
async function look(all, found) {
  const answers = [], mac = await me(), tell = () => { const g = groups(answers, keys); keys = g.keys; save(); found(g.computers); };
  await Promise.all(all.map(async (route) => {
    let is, code; try { is = await probe(route); } catch (e) { code = e.code; }
    if (is && mac && is.who === mac) return;
    answers.push({ route, is, code }); if (is) tell();
  }));
  tell();
}
// A computer as the app gets it. Two with the same name also say whose, or which.
const card = (c, computers) => {
  const { who, host, installed, code, name: _, ...is } = c.is, twins = computers.filter((x) => x !== c && x.name === c.name), other = (k) => twins.every((t) => t.is[k] !== c.is[k]) && c.is[k];
  const name = twins.length ? `${c.name} (${other('user') || other('host') || c.id.slice(0, 4)})` : c.name;
  const words = (t) => t && { ...t, ...trouble(t.code, { user: is.user, on: name, url: t.url, detail: t.detail }) };
  return { ev: 'computer', id: c.id, name, ...is, ...(code && { trouble: trouble(code, { on: name }) }), ...(is.trouble && { trouble: words(is.trouble) }), ...(is.note && { note: words(is.note) }),
    from: [...new Set(c.routes.map((r) => r.from))], by: c.routes[0].by, machines: [...new Set(c.routes.map((r) => r.machine).filter(Boolean))] };
};

const say = (o) => fs.writeSync(1, JSON.stringify(o) + '\n');
async function list() {
  say({ ev: 'computer', id: 'mac', name: 'This Mac', state: 'here', version: VERSION, machines: [''] });
  const { all, missing } = await routes(), told = new Map();
  await look(all, (computers) => { for (const c of computers) { const now = card(c, computers), s = JSON.stringify(now); if (told.get(c.id) !== s) { told.set(c.id, s); say(now); } } });
  say({ ev: 'end', missing });
}

// ---- one computer ----------------------------------------------------------------------------------------------

class Stop extends Error { constructor(o) { super(o.code); this.o = o; } }
const stop = (code, c, more) => { throw new Stop(about(code, { user: c?.is.user ?? 'you', name: c?.name ?? 'that computer' }, more)); };
// The first way that gets there and turns out to be that computer.
async function find(id) {
  const { all } = await routes(), mine = all.filter((r) => r.keys.some((k) => keys[k] === id) || hash(r.keys[0]) === id);
  return new Promise((resolve, reject) => {
    let last; look(mine.length ? mine : all, (computers) => { const c = computers.find((c) => c.id === id); if (c) { last = c; if (c.is.who) resolve(c); } })
      .then(() => { if (last?.is.code) stop(last.is.code, last); stop('gone', last); }).catch(reject);
  });
}

const SAY = { copy: 'Copying Yo Lasso over', download: 'Downloading what it needs', start: 'Starting the phone companion app', connect: 'Connecting with Tailscale' };
const step = (name) => Object.hasOwn(SAY, name) && say({ ev: 'step', step: name, say: SAY[name] });
// What install.sh needs, packed: these files of this app's own copy, and nothing else (checks/computers.mjs: every module they import is here). Not the voice: fetch.sh gets the one for there.
export const FILES = ['agents.mjs', 'bridge.mjs', 'call.mjs', 'catalog.json', 'chats.mjs', 'commands.mjs', 'events.mjs', 'files.mjs', 'herdr.mjs', 'history.mjs', 'icon.png', 'live.mjs', 'mcp.mjs', 'phone.html', 'places.mjs', 'prompts.mjs', 'push.mjs', 'rex.mjs', 'server.mjs', 'stream.mjs', 'sync.js', 'terminals.mjs', 'voice.mjs', 'voices.mjs', 'watch-call.mjs', 'web-bundle.mjs', 'skill/SKILL.md', 'skill/brief.md', 'skill/live.md', 'xterm/xterm.js', 'xterm/xterm.css', 'xterm/LICENSE', 'xterm/README', ...['start', 'send', 'back', 'reply', 'error'].map((c) => `sounds/cue-${c}.wav`)]
  .map((f) => `helpers/${f}`).concat(['server/page.mjs', 'server/qrcode.mjs', 'server/yolasso.mjs', 'install.sh', 'fetch.sh', 'voice.sha256']);
async function packed() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-send-')), src = path.join(dir, 'src'), file = path.join(dir, 'files.tgz');
  try {
    for (const f of FILES) { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), path.join(src, f)); fs.chmodSync(path.join(src, f), fs.statSync(path.join(ROOT, f)).mode & 0o755); }
    fs.mkdirSync(path.join(src, 'Resources')); fs.copyFileSync(PLIST, path.join(src, 'Resources/Info.plist'));
    await run('/usr/bin/tar', ['-czf', file, '-C', src, '.'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
    const b = fs.readFileSync(file); return { sum: crypto.createHash('sha256').update(b).digest('hex'), pieces: b.toString('base64').match(/.{1,60000}/g) };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// `what` there, or (with `follow`) only what's under way. Whoever opened the job closes it.
async function change(c, what, files, follow = false) {
  const route = c.routes[0], ask = (script, o, ...args) => there(route, script, o, ...args).then((s) => s.trim());
  let open = 'same';
  if (!follow) {
    open = await ask(OPEN, {}, what).catch(() => ''); if (open === 'busy') stop('busy', c); if (open !== 'same' && open !== 'ready') stop('failed', c);
    if (open === 'ready') {
      let sum = '';
      try {
        if (files) { step('copy'); const p = await packed(); sum = p.sum; for (const x of p.pieces) if ((await ask(PUT, {}, x)) !== 'ok') throw new Error('no'); }
        if ((await ask(GO, { lent: true }, what, sum, WORK)) !== 'ok') throw new Error('no');
      } catch { await ask(CLOSE).catch(() => {}); stop('failed', c); }
    }
  }
  // Follow it. The connection may go for a minute. Through Rex alone each look is a terminal of its own, so less often.
  let at = 1, heard = Date.now(), end, back = false, how = ''; const began = Date.now();
  for (;;) {
    let out; try { out = await there(route, LOOK, {}, at); heard = Date.now(); } catch { if (Date.now() - heard > 60000) stop('lost', c); await sleep(2000); continue; }
    const nl = out.indexOf('\n'), log = out.slice(nl + 1), whole = log.slice(0, log.lastIndexOf('\n') + 1); how = out.slice(0, nl); at += Buffer.byteLength(whole);
    for (const o of whole.split('\n').map(parse).filter(Boolean)) { if (o.ev === 'step') step(o.step); else if (o.ev === 'back') back = true; else if (o.ev === 'done' || o.ev === 'error') end = o; }
    if (how !== 'running') break;
    if (Date.now() - began > 20 * 60000) stop('lost', c);
    await sleep(route.by === 'rex' ? 2500 : 700);
  }
  const why = open === 'ready' ? (await ask(CLOSE).catch(() => '')).replace(/[0-9a-f]{32,}/gi, '…').split('\n').filter(Boolean).at(-1) : '', r = { user: c.is.user, name: c.name };
  if (!end) {      // whoever started it heard how it went, or it's gone: how it is now. Ours only goes without a word when it was stopped.
    const is = (await find(c.id)).is; if (open === 'ready' && ['setup', 'update', 'on'].includes(what) && is.state !== 'on') stop('failed', c); return { ev: 'done', ...is };
  }
  if (end.ev === 'done') return { ev: 'done', ...stateOf(end, r) };
  const t = about(end.code ?? 'failed', r, end); throw new Stop({ ...t, ...(why && ['failed', 'download'].includes(t.code) && { detail: why }), ...(back && { kept: true, say: `${t.say} The version it had still works.` }) });
}

const actions = {
  async setup(c) {
    if (c.is.state === 'cannot') throw new Stop(c.is.trouble);
    if (c.is.doing === 'setup') return change(c, 'setup', true);
    // One that's set up and new enough is only turned on. One that's off may be a first setup that didn't work: that's done again.
    return c.is.installed && !c.is.old && c.is.state !== 'off' ? change(c, 'on') : change(c, 'setup', true);
  },
  update: (c) => (c.is.state !== 'busy' && !c.is.old ? { ev: 'done', ...c.is } : change(c, 'update', true)),
  on: (c) => change(c, 'on'), off: (c) => change(c, 'off'), reset: (c) => change(c, 'reset'), remove: (c) => change(c, 'uninstall'),
  follow: (c) => (c.is.state === 'busy' ? change(c, c.is.doing, false, true) : { ev: 'done', ...c.is }),
  async link(c) {
    const o = String(await there(c.routes[0], 'yo link; exit 0', { lent: true }).catch(() => stop('gone', c))).split('\n').map(parse).find((o) => o?.ev);
    if (o?.link !== undefined) { if (linkOk(o.link, c.is.address, await NET())) return { ev: 'link', link: o.link }; stop('failed', c); }
    stop(o?.code ?? 'failed', c, o);
  },
};
async function act(what, id) {
  const c = await find(id); if (!['setup', 'follow'].includes(what) && !c.is.installed && c.is.state !== 'busy') throw new Stop(c.is.trouble ?? about('none', { user: c.is.user, name: c.name }));
  const { who, host, installed, user, name, ...end } = await actions[what](c); return end;
}
if (import.meta.main) {
  const [what, id] = process.argv.slice(2); let code = 0;
  process.on('exit', () => { rex.stopAll(); herdr.stopAll(); });      // what's still running for us goes too
  try {
    if (what === 'list') await list(); else if (Object.hasOwn(actions, what ?? '') && id) say(await act(what, id)); else { console.error('usage: computers.mjs list | setup|update|on|off|reset|remove|follow|link <id>'); code = 2; }
  } catch (e) { say({ ev: 'error', ...(e instanceof Stop ? e.o : trouble('failed', { user: 'you', on: 'that computer' })) }); code = 1; }
  process.exit(code);      // a computer that still hasn't answered isn't waited for
}
