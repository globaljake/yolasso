// Checks your other computers in Settings > Phone, with pretend ones: a folder each, behind a pretend Rex, Herdr and ssh, with a
// pretend systemd (or launchd, on a pretend Mac) and Tailscale in it. Installs for real, in those folders, from a copy of this source that downloads nothing.
//   node checks/computers.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { older, understand, stateOf, sshSays, FILES } from '../helpers/computers.mjs';
import { agent, unit, trouble } from '../server/page.mjs';

// ---- pure ------------------------------------------------------------------------------------------------------

for (const [a, b, is] of [['0.5', '0.6', true], ['0.6', '0.6', false], ['', '0.5', true], ['0.10', '0.9', false], ['0.9', '0.10', true], ['1', '1.0', false], ['0.6.1', '0.6', false]]) assert.equal(older(a, b), is, `${a} ${b}`);
assert.match(unit(`/a "b"/100%/$x/node`, 's', 'k', '/a "b"'), /ExecStart="\/a \\"b\\"\/100%%\/\$\$x\/node" "s" \d+ "k"\nEnvironment="PATH=\/a \\"b\\""/);
assert.match(agent('n', 's', 'k', 'p', 'l'), /<string>Background<\/string>/, 'also with nobody at its screen'); assert.equal(understand('Welcome!\n', 'x'), null); assert.equal(trouble('__proto__', {}).code, 'failed');
// What another computer says is only believed when it makes sense.
const odd = stateOf({ state: 'on', version: '<b>', address: 'javascript:1' }, { user: 'me', name: 'box' }); assert.deepEqual([odd.version, odd.address], ['', undefined]);
for (const [err, code] of [['ssh: connect to host m port 22: Connection refused', 'remote-login'], ['dev@m: Permission denied (publickey).', 'ssh-key'], ['ssh: Could not resolve hostname m', '']]) assert.equal(sshSays(err), code);
// Every helper another computer runs comes with it: a file one of them imports, or a skill it installs, missing from FILES stops the update there.
const SENT = FILES.filter((f) => f.startsWith('helpers/')).map((f) => f.slice(8));
for (const f of SENT.filter((f) => /\.m?js$/.test(f))) {
  const text = fs.readFileSync(new URL(`../helpers/${f}`, import.meta.url), 'utf8');
  for (const [, r] of text.matchAll(/(?:from|import\()\s*'\.\/([^']+)'/g)) assert.ok(SENT.includes(r), `${f} imports ${r}, which isn't sent`);
}
for (const [, r] of fs.readFileSync(new URL('../server/page.mjs', import.meta.url), 'utf8').matchAll(/'helpers\/(skill\/[\w-]+\.md)'/g)) assert.ok(SENT.includes(r), `page.mjs installs ${r}, which isn't sent`);
// Macs: Apple silicon only, and not one with the app on it.
const mac = (more) => understand(`yolasso-probe\nos Darwin\narch arm64\nuid 501\nuser me\napp yes\n${more}`, 'm');
assert.deepEqual([mac('').state, mac('').mac], ['none', true]); assert.equal(mac('macapp yes').trouble.code, 'mac'); assert.equal(understand('yolasso-probe\nos Darwin\narch x86_64\nuid 501\nuser me\napp yes', 'm').trouble.code, 'intel');
assert.equal(mac('').trouble, undefined); assert.equal(understand('yolasso-probe\nos Darwin\narch arm64\nuid 501\nuser me', 'm').trouble.code, 'app');
const lie = stateOf({ state: 'stuck', code: 'approve', url: 'https://login.tailscale.com.evil.example/x', run: 'rm -rf ~' }, { user: 'me', name: 'box' }).trouble; assert.ok(!lie.url && !lie.run);

// What's sent to another computer has every module the page server and the bridge import (0.8.16: live.mjs and web-bundle.mjs
// were missing, so Update on Linux failed and rolled back).
{
  const ROOT = path.join(import.meta.dirname, '..'), want = new Set(), todo = FILES.filter((f) => f.endsWith('.mjs'));
  while (todo.length) {
    const f = todo.pop(); if (want.has(f)) continue; want.add(f)
    for (const [, rel] of fs.readFileSync(path.join(ROOT, f), 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|^import\s*)['"](\.{1,2}\/[^'"]+)['"]/gm)) todo.push(path.normalize(path.join(path.dirname(f), rel)));
  }
  assert.ok(want.has('helpers/server.mjs') && want.has('helpers/live.mjs'), [...want].join(' '));
  for (const f of want) assert.ok(FILES.includes(f), `${f} is imported but not sent to other computers`);
}

// ---- pretend computers -----------------------------------------------------------------------------------------

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-check-'))), at = (...p) => path.join(TMP, ...p), PORT = 19700 + Math.floor(Math.random() * 1000), LOG = at('ran.log');
const write = (f, s, mode = 0o644) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s, { mode }); fs.chmodSync(f, mode); }, read = (f) => fs.readFileSync(f, 'utf8').trim(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const script = (f, js) => { write(f + '.mjs', `import fs from 'node:fs'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process';\nconst args = process.argv.slice(2); fs.appendFileSync(${JSON.stringify(LOG)}, JSON.stringify([${JSON.stringify(path.basename(f))}, ...args]) + '\\n');\n${js}`); write(f, `#!/bin/sh\nexec "${process.execPath}" '${f.replaceAll("'", "'\\''")}.mjs' "$@"\n`, 0o755); };
// This source, with a port and paths that aren't the real ones, and nothing to download.
const ROOT = at("the app's copy"), real = path.dirname(import.meta.dirname);
for (const f of ['helpers', 'server', 'install.sh', 'voice.sha256', 'Resources/Info.plist']) fs.cpSync(path.join(real, f), path.join(ROOT, f), { recursive: true });
const edit = (f, ...pairs) => { let s = fs.readFileSync(path.join(ROOT, f), 'utf8'); for (const [a, b] of pairs) { assert.ok(s.includes(a), `${f}: ${a}`); s = s.replaceAll(a, b); } fs.writeFileSync(path.join(ROOT, f), s); };
edit('server/page.mjs', ['PORT = 8791', `PORT = ${PORT}`], ["'/usr/local/bin', '/usr/bin', '/bin'", "'/nowhere'"]); edit('helpers/computers.mjs', [':/usr/local/bin:', ':/nowhere:'], [':/opt/homebrew/bin"', ':/nowhere"']);
const version = (v) => fs.writeFileSync(path.join(ROOT, 'Resources/Info.plist'), `<key>CFBundleShortVersionString</key>\n\t<string>${v}</string>\n`); version('0.6');
const FETCH = `#!/bin/bash\nset -e\nNODE=1.2.3\n[ ! -e .build/voice/ptts ] || exit 0\necho "Getting Node…"; echo fetched >> '${at('fetched')}'\nmkdir -p .build/node-$NODE/bin .build/voice/voices\nprintf '#!/bin/sh\\nexec "${process.execPath}" "$@"\\n' > .build/node-$NODE/bin/node; chmod +x .build/node-$NODE/bin/node; echo L > .build/node-$NODE/LICENSE\nprintf '#!/bin/sh\\n' > .build/voice/ptts; chmod +x .build/voice/ptts; touch .build/voice/voices/Harper.safetensors\n`;
write(path.join(ROOT, 'fetch.sh'), FETCH, 0o755); write(path.join(ROOT, 'helpers/voice/model'), "a Mac's");

const TOOLS = 'sh bash cat grep sed tail head cut tr find ps rm mkdir mv cp tar xz base64 sha256sum shasum curl chmod cmp mktemp dirname basename whoami printf sleep touch ls gzip env kill nohup'.split(' ');
const where = (c) => { try { return execFileSync('/bin/sh', ['-c', `PATH="$PATH:/sbin:/opt/homebrew/bin"; command -v ${c}`], { encoding: 'utf8' }).trim(); } catch { return ''; } };
const found = Object.fromEntries(TOOLS.map((c) => [c, where(c)]));
function computer(name, { os: system = 'Linux', arch = 'x86_64', host = name, user = 'dev', uid = 1002, without = [], app = false } = {}) {
  const home = at('far', name), bin = (c) => path.join(home, 'bin', c);
  for (const c of TOOLS) if (found[c].startsWith('/')) { fs.mkdirSync(path.join(home, 'bin'), { recursive: true }); fs.symlinkSync(found[c], bin(c)); } else write(bin(c), '#!/bin/sh\nexit 0\n', 0o755);      // xz, say: the pretend fetch.sh doesn't use it
  write(bin('uname'), `#!/bin/sh\ncase "$1" in -m) echo ${arch};; -n) echo '${host}';; *) echo ${system};; esac\n`, 0o755);
  write(bin('id'), `#!/bin/sh\ncase "$1" in -u) echo ${uid};; *) echo '${user}';; esac\n`, 0o755);
  write(bin('setsid'), '#!/bin/sh\nexec "$@"\n', 0o755); write(bin('hc'), '#!/bin/sh\nexit 1\n', 0o755);
  script(bin('loginctl'), `if (args[0] === 'show-user') console.log('Linger=' + (fs.existsSync(process.env.HOME + '/lingers') ? 'yes' : 'no')); else process.exit(1);`);
  // A change runs as a job of its own: systemd-run starts it, and systemctl knows if it still runs.
  script(bin('systemd-run'), `const H = process.env.HOME, i = args.indexOf('--'), unit = args.find((a) => a.startsWith('--unit=')).slice(7), cwd = args.find((a) => a.startsWith('--working-directory=')).slice(20);
const p = spawn(args[i + 1], args.slice(i + 2), { cwd, env: { HOME: H, PATH: process.env.PATH }, detached: true, stdio: 'ignore' }); p.unref(); fs.mkdirSync(H + '/units', { recursive: true }); fs.writeFileSync(H + '/units/' + unit, String(p.pid));`);
  script(bin('systemctl'), `const H = process.env.HOME, job = args.find((a) => a.startsWith('yolasso-job-')); if (job) { let up = false; try { process.kill(+fs.readFileSync(H + '/units/' + job, 'utf8'), 0); up = true; } catch {} process.exit(up ? 0 : 3); }
const what = args.filter((a) => !a.startsWith('-') && a !== 'yolasso')[0], U = H + '/.config/systemd/user/yolasso.service', pid = () => { try { const p = +fs.readFileSync(H + '/active', 'utf8'); process.kill(p, 0); return p; } catch { return 0; } };
const stop = () => { const p = pid(); if (p) process.kill(p); fs.rmSync(H + '/active', { force: true }); }, plain = (s) => s.replace(/\\\\(.)/g, '$1').replaceAll('%%', '%').replaceAll('$$', '$');
if (what === 'is-active') { const p = pid(); if (!args.includes('--quiet')) console.log(p ? 'active' : 'inactive'); process.exit(p ? 0 : 3); }
if (what === 'is-enabled') { const on = fs.existsSync(H + '/enabled'); console.log(on ? 'enabled' : 'disabled'); process.exit(on ? 0 : 1); }
if (what === 'enable') fs.writeFileSync(H + '/enabled', ''); if (what === 'disable') { fs.rmSync(H + '/enabled', { force: true }); if (args.includes('--now')) stop(); }
if (what === 'restart') { stop(); const u = fs.readFileSync(U, 'utf8'), words = [...u.match(/^ExecStart=(.*)$/m)[1].matchAll(/"((?:[^"\\\\]|\\\\.)*)"|(\\S+)/g)].map((m) => plain(m[1] ?? m[2])), PATH = plain(u.match(/^Environment="PATH=(.*)"$/m)[1]);
  const p = spawn(words[0], words.slice(1), { env: { HOME: H, PATH }, detached: true, stdio: 'ignore' }); p.unref(); fs.writeFileSync(H + '/active', String(p.pid)); }`);
  // Its file `tailscale` says what's wrong with it.
  script(bin('tailscale'), `const H = process.env.HOME, F = H + '/serve.json', all = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : { Web: {} }, is = fs.existsSync(H + '/tailscale') ? fs.readFileSync(H + '/tailscale', 'utf8') : '', save = () => fs.writeFileSync(F, JSON.stringify(all));
if (args[0] === 'status') { if (is === 'down') process.exit(1); console.log(JSON.stringify({ BackendState: { out: 'NeedsLogin', wait: 'NeedsMachineAuth' }[is] ?? 'Running' })); }
else if (args[1] === 'status') console.log(JSON.stringify(all));
else { const at = 'box.tail1.ts.net:' + args.find((a) => a.startsWith('--https=')).slice(8);
  if (is === 'operator') { console.error("sending serve config: Access denied: serve config denied\\n\\nUse 'sudo tailscale serve'.\\nTo not require root, use 'sudo tailscale set --operator=$USER' once."); process.exit(1); }
  if (is === 'approve') { console.log('\\nServe is not enabled on your tailnet.\\nTo enable, visit:\\n\\n         https://login.tailscale.com/f/serve?node=abc123\\n'); setTimeout(() => {}, 60000); }
  else if (is === 'broken') process.exit(1);
  else if (args.at(-1) === 'off') { if (!args.includes('--set-path=/')) process.exit(1); if (is === 'sticky') process.exit(0); delete all.Web[at].Handlers['/']; if (!Object.keys(all.Web[at].Handlers).length) delete all.Web[at]; save(); }
  else { (all.Web[at] ??= { Handlers: {} }).Handlers['/'] = { Proxy: args.at(-1) }; save(); } }`);
  // A Mac: no systemd, but launchd, which starts what its LaunchAgent says. Its file `app`: the Yo Lasso app runs there.
  if (system === 'Darwin') {
    for (const c of ['systemd-run', 'systemctl', 'loginctl']) for (const f of [bin(c), bin(c) + '.mjs']) fs.rmSync(f, { force: true });
    write(bin('pgrep'), '#!/bin/sh\n[ "$2" = YoLasso ] && [ -e "$HOME/app" ]\n', 0o755); if (app) write(path.join(home, 'app'), '');
    script(bin('launchctl'), `const H = process.env.HOME, pid = () => { try { const p = +fs.readFileSync(H + '/active', 'utf8'); process.kill(p, 0); return p; } catch { return 0; } }, loaded = H + '/loaded';
const stop = () => { const p = pid(); if (p) process.kill(p); fs.rmSync(H + '/active', { force: true }); }, un = (s) => s.replace(/&#(\\d+);/g, (_, n) => String.fromCharCode(n));
if (args[0] === 'print') { if (/^(gui|user)\\/\\d+$/.test(args[1])) process.exit(0); if (args[1].endsWith('/app.yolasso.host') && fs.existsSync(loaded)) { console.log('\\tstate = ' + (pid() ? 'running' : 'not running')); process.exit(0); } process.exit(113); }
if (args[0] === 'bootout') { const was = fs.existsSync(loaded); stop(); fs.rmSync(loaded, { force: true }); process.exit(was ? 0 : 3); }
if (args[0] === 'bootstrap') { if (fs.existsSync(loaded)) process.exit(5); const x = fs.readFileSync(args[2], 'utf8'); if (!/<key>KeepAlive<\\/key><true\\/>/.test(x) || !/<key>RunAtLoad<\\/key><true\\/>/.test(x)) process.exit(1);
  const words = [...x.match(/<key>ProgramArguments<\\/key>\\s*<array>([\\s\\S]*?)<\\/array>/)[1].matchAll(/<string>([^<]*)<\\/string>/g)].map((m) => un(m[1])), PATH = un(x.match(/<key>PATH<\\/key><string>([^<]*)</)[1]);
  const p = spawn(words[0], words.slice(1), { env: { HOME: H, PATH }, detached: true, stdio: 'ignore' }); p.unref(); fs.writeFileSync(H + '/active', String(p.pid)); fs.writeFileSync(loaded, ''); }`);
  }
  for (const c of without) fs.rmSync(bin(c));
  return home;
}
// What a command gets there: its own home folder and programs, and nothing of ours.
const THERE = `const far = (name, cmd, o = {}) => { const home = ${JSON.stringify(at('far'))} + '/' + name; return spawnSync('/usr/bin/env', ['-i', 'HOME=' + home, 'PATH=' + home + '/bin', ...cmd], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'inherit'], ...o }); };
// The same, and as Herdr does: what the command left running is stopped as the connection closes, unless it's in a session of its own.
const over = async (name, cmd) => { const home = ${JSON.stringify(at('far'))} + '/' + name, p = spawn('/usr/bin/env', ['-i', 'HOME=' + home, 'PATH=' + home + '/bin', ...cmd], { detached: true, stdio: ['ignore', 'pipe', 'inherit'] }); let stdout = '';
  p.stdout.on('data', (d) => (stdout += d)); const status = await new Promise((f) => p.on('exit', f)); try { process.kill(-p.pid, 'SIGKILL'); } catch {} await new Promise((f) => (p.stdout.readableEnded ? f() : p.stdout.on('end', f))); return { stdout, status }; };\n`;
script(at('bin/ssh'), `${THERE}const i = args.indexOf('--'), dest = args[i + 1], cmd = args[i + 2], up = ${JSON.stringify(at('connected '))} + dest.replaceAll('/', '_');
if (args.includes('-O')) process.exit(fs.existsSync(up) ? 0 : 255);
if (/^shut/.test(dest)) { console.error('ssh: connect to host shut port 22: Connection refused'); process.exit(255); }
if (/^off/.test(dest)) await new Promise((r) => setTimeout(r, 20000)); if (cmd === 'true') { fs.writeFileSync(up, ''); process.exit(0); }
if (dest === 'menu') { console.log('Welcome! Pick 1 or 2.'); process.exit(0); }
const r = await over(dest.split('@').at(-1), ['sh', '-c', cmd]); fs.writeSync(1, r.stdout); process.exit(r.status ?? 1);`);
script(at('bin/hc'), `${THERE}if (args[0] === 'machine') console.log(fs.readFileSync(${JSON.stringify(at('machines.json'))}, 'utf8'));
if (args[0] === 'exec') { const m = JSON.parse(fs.readFileSync(${JSON.stringify(at('machines.json'))}, 'utf8')).machines.find((m) => m.name === args[2]); if (m.state !== 'connected') { await new Promise((r) => setTimeout(r, 20000)); process.exit(1); }
  const r = await over(m.target.split('@').at(-1), args.slice(5)); fs.writeSync(1, r.stdout); process.exit(r.status ?? 1); }`);
script(at('bin/rex'), `${THERE}if (args.includes('hosts')) { console.log(fs.readFileSync(${JSON.stringify(at('hosts.json'))}, 'utf8')); process.exit(0); }
const label = args[args.indexOf('-S') + 1]; if (label === 'locked') { console.error('Error: starting a terminal is not allowed here'); process.exit(1); } if (!label.startsWith('net')) { console.error('Error: failed to dial: no such host'); process.exit(4); }
let s = ''; for await (const c of process.stdin) s += c; const r = far('net box', ['sh', '-c', JSON.parse(s).script.replace(/\\n[^\\n]*sleep 5$/, '')]); console.log(JSON.stringify(String(r.stdout)));`);

const HOME_BOX = `o'brien "big" box`, home = computer(HOME_BOX, { host: 'box' });
computer('other user', { host: 'box', user: 'ann' }); computer('mini', { os: 'Darwin', user: 'someone-else' }); computer('air', { os: 'Darwin', arch: 'arm64', user: 'jo', app: true }); computer('net box', { arch: 'aarch64' });
computer('root', { uid: 0, user: 'root' }); computer('no-agents', { without: ['hc'] }); computer('no-systemd', { without: ['systemctl'] }); computer('arm32', { arch: 'armv7l' });
const host = (label, endpoints, host_id) => ({ host: { id: 'host:' + label, label, endpoints, ...(host_id && { host_id }) } });
write(at('hosts.json'), JSON.stringify({ hosts: [host('home "server" \'1\'', ['box-rex.tail1.ts.net'], 'aa-1'), host('box-ssh', [`ssh://dev@${HOME_BOX}`], 'aa-1'), host('studio', ['ssh://off-studio']), host('off-net', ['off-net.tail1.ts.net']), host('mini', ['ssh://mini']), host('menu', ['ssh://menu']),
  host('locked', ['locked.tail1.ts.net']), host('net', ['net.tail1.ts.net'], 'bb-2'), ...['root', 'no-agents', 'no-systemd', 'arm32'].map((n) => host(n, [`ssh://${n}`]))] }));
const machine = (name, target, state = 'connected') => ({ name, id: 'id ' + name, target, state, via: false });
write(at('machines.json'), JSON.stringify({ machines: [machine('$(touch x); box', `dev@${HOME_BOX}`), machine('home "server" \'1\'', 'ann@other user'), machine('my studio', 'off-studio', 'lost'), machine('mini', 'mini')] }));

let all = '', secrets = new Set();      // everything the helper ever said, but for `link`
// This Mac's Tailscale: the network it's in decides which links count.
script(at('bin/tailscale'), `console.log(JSON.stringify({ Self: { DNSName: (fs.existsSync(${JSON.stringify(at('mac-net'))}) ? fs.readFileSync(${JSON.stringify(at('mac-net'))}, 'utf8') : 'mac.tail1.ts.net') + '.' } }));`);
const bare = ({ key, ...o }) => o;
const env = { HOME: at('mac'), TMPDIR: at('tmp'), PATH: `${at('bin')}:/usr/bin:/bin`, YOLASSO_DATA: at('data'), YOLASSO_LIMIT: '7000' }; for (const d of ['mac/.ssh', 'tmp', 'data']) fs.mkdirSync(at(d), { recursive: true });
const ask = (...args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, 'helpers/computers.mjs'), ...args], { env }); let out = '', err = '';
  p.stdout.setEncoding('utf8').on('data', (d) => (out += d)); p.stderr.setEncoding('utf8').on('data', (d) => (err += d));
  p.on('close', (code) => { all += err + (args[0] === 'link' ? '' : out); resolve(Object.assign(out.split('\n').filter(Boolean).map((l) => JSON.parse(l)), { code, err })); });
});
const list = async () => { const l = await ask('list'), c = new Map(l.filter((x) => x.ev === 'computer').map((x) => [x.id, x])); return Object.assign([...c.values()], { end: l.at(-1) }); };
const KEY = path.join(home, '.config/yolasso/phone.key'), key = () => { const k = read(KEY); secrets.add(k); return k; }, page = (k) => fetch(`http://127.0.0.1:${PORT}/icon.png?k=${k}`).then((r) => r.status, () => 0);
const tailscale = (is) => fs.writeFileSync(path.join(home, 'tailscale'), is), installed = (f) => path.join(home, '.local/share/yolasso', f);

try {
  // Every computer once, and the dead ones hold nobody up.
  const began = Date.now(), first = await list(); if (process.env.DEBUG) console.log(first.map((c) => [c.name, c.from, c.state, c.user].join(' ')).join('\n')); assert.ok(Date.now() - began < 12000, `${Date.now() - began} ms`);
  const by = (name) => first.find((c) => c.name === name) ?? assert.fail(`${name} isn't in ${first.map((c) => c.name)}`), told = (name) => [by(name).state, by(name).trouble?.code];
  assert.deepEqual(first.end, { ev: 'end', missing: [] }); assert.equal(first.length, 13); assert.deepEqual([first[0].id, first[0].state, first[0].version], ['mac', 'here', '0.6']);
  const box = by('home "server" \'1\' (dev)'); assert.deepEqual([box.from.sort(), box.state, box.user], [['Herdr', 'Rex'], 'none', 'dev']); assert.deepEqual(box.machines.sort(), ['$(touch x); box', 'aa-1']); assert.equal(by('home "server" \'1\' (ann)').user, 'ann');
  assert.deepEqual(by('studio').from.sort(), ['Herdr', 'Rex']);
  for (const [name, ...is] of [['studio', 'gone', 'gone'], ['off-net', 'gone', 'gone'], ['mini', 'cannot', 'intel'], ['menu', 'cannot', 'commands'], ['locked', 'cannot', 'commands'], ['root', 'cannot', 'root'], ['no-agents', 'cannot', 'app'], ['no-systemd', 'cannot', 'systemd'], ['arm32', 'cannot', 'system'], ['net', 'none', undefined]]) assert.deepEqual(told(name), is, name);
  assert.ok(first.every((c) => !c.trouble || c.trouble.say)); assert.deepEqual((await list()).map((c) => c.id).sort(), first.map((c) => c.id).sort());      // the same ids the next time
  const is = async () => (await list()).find((c) => c.id === box.id), last = async (...a) => (await ask(...a)).at(-1);
  for (const [a, b, code] of [['link', box.id, 'none'], ['on', box.id, 'none'], ['remove', box.id, 'none'], ['setup', by('mini').id, 'intel'], ['setup', by('studio').id, 'gone'], ['link', 'nobody', 'gone']]) assert.equal((await last(a, b)).code, code, `${a} ${code}`);

  // The dead ones are only in the way from here. The first look, at all of them at once, got longer.
  env.YOLASSO_LIMIT = '4000';
  for (const [f, k] of [['hosts.json', 'hosts'], ['machines.json', 'machines']]) { const o = JSON.parse(read(at(f))); o[k] = o[k].filter((x) => /o'brien|aa-1|net\.tail1/.test(JSON.stringify(x)) && !/off-net/.test(JSON.stringify(x))); write(at(f), JSON.stringify(o)); }
  // Setting up, with everything Tailscale can have against it. The page runs meanwhile, and asking again goes on from there.
  fs.mkdirSync(path.join(home, '.claude')); fs.mkdirSync(path.join(home, '.gemini')); fs.renameSync(path.join(home, 'bin/tailscale'), path.join(home, 'bin/away'));
  let l = await ask('setup', box.id); assert.deepEqual(l.filter((x) => x.ev === 'step').map((x) => x.step), ['copy', 'download', 'start', 'connect'], JSON.stringify(l)); assert.ok(l.every((x) => x.ev !== 'step' || x.say));
  assert.deepEqual([l.at(-1).ev, l.at(-1).code, l.code], ['error', 'no-tailscale', 1]); assert.match(l.at(-1).run, /--operator=dev$/); assert.equal(await page(key()), 200);
  assert.ok(read(path.join(home, '.claude/skills/yolasso-converse/SKILL.md')).includes('/start-yolasso-converse')); assert.match(read(path.join(home, '.claude/skills/start-yolasso-converse/SKILL.md')), /^---\nname: start-yolasso-converse\n/); assert.match(read(path.join(home, '.gemini/commands/yolasso/converse.toml')), /^# installed by yo-lasso[\s\S]*\{\{args\}\}/); assert.ok(read(path.join(home, '.agents/skills/yolasso-converse/SKILL.md'))); assert.ok(!fs.existsSync(path.join(home, '.config/opencode'))); assert.ok(!fs.existsSync(installed('helpers/voice/model'))); assert.equal(fs.statSync(KEY).mode & 0o77, 0);
  let now = await is(); assert.deepEqual([now.state, now.trouble.code, now.version, now.old, now.note.code], ['stuck', 'no-tailscale', '0.6', false, 'linger']); assert.match(now.note.run, /^sudo loginctl enable-linger dev$/);
  fs.renameSync(path.join(home, 'bin/away'), path.join(home, 'bin/tailscale'));
  for (const [how, code, run, url] of [['down', 'tailscale-stopped', /tailscaled/], ['out', 'signed-out', /tailscale up/], ['wait', 'not-approved', undefined, /admin/], ['operator', 'operator', /set --operator=dev/], ['broken', 'serve'], ['approve', 'approve', undefined, /^https:\/\/login\.tailscale\.com\/f\/serve\?node=abc123$/]]) {
    tailscale(how); const e = await last('setup', box.id); assert.deepEqual([e.ev, e.code], ['error', code]); if (run) assert.match(e.run, run); else assert.ok(!e.run); if (url) assert.match(e.url, url); else assert.ok(!e.url);
  }
  assert.equal((await is()).trouble.code, 'address'); assert.equal((await last('link', box.id)).code, 'address');
  tailscale(''); fs.writeFileSync(path.join(home, 'lingers'), ''); fs.writeFileSync(path.join(home, 'serve.json'), JSON.stringify({ Web: { 'box.tail1.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } }));
  write(path.join(ROOT, 'helpers/stray.txt'), 'not for there'); const done = await last('setup', box.id); assert.match(done.key, /^[0-9a-f]{8}$/);
  assert.deepEqual(bare(done), { ev: 'done', state: 'on', version: '0.6', address: 'https://box.tail1.ts.net:8443' }); assert.ok(!fs.existsSync(installed('helpers/stray.txt')), 'only the files it needs go there'); fs.rmSync(path.join(ROOT, 'helpers/stray.txt')); now = await is(); assert.deepEqual([now.state, now.address, now.note], ['on', 'https://box.tail1.ts.net:8443', undefined]);
  assert.equal(read(at('fetched')).split('\n').length, 1);      // set up once, however often it was asked
  l = await ask('link', box.id); assert.deepEqual([...l], [{ ev: 'link', link: `https://box.tail1.ts.net:8443/?k=${key()}` }]); assert.equal(l.err, '');
  // A link counts only in this Mac's Tailscale network, at that computer's own address.
  fs.writeFileSync(at('mac-net'), 'mac.tail2.ts.net'); assert.equal((await last('link', box.id)).code, 'failed'); fs.rmSync(at('mac-net'));
  // Nothing under way: following says how it is, and starts nothing.
  assert.deepEqual([(await last('follow', box.id)).state, fs.existsSync(path.join(home, '.local/share/yolasso.job'))], ['on', false]);

  // An installed 0.5: no version, and a command that only talks to people. Everything works with it.
  const old = key(); fs.rmSync(installed('version')); fs.rmSync(installed('server/page.mjs')); write(installed('server/yolasso.mjs'), 'console.log("Phone page   running")');
  now = await is(); assert.deepEqual([now.state, now.version, now.old], ['on', '', true]); assert.equal((await last('link', box.id)).link.split('=')[1], old);
  assert.equal((await last('off', box.id)).state, 'off'); assert.equal(await page(old), 0); assert.equal((await is()).state, 'off'); assert.equal((await last('on', box.id)).state, 'on'); assert.equal(await page(old), 200);
  // An update that can't download, or doesn't start: the old one is as it was. Then one that's fine.
  write(path.join(ROOT, 'fetch.sh'), '#!/bin/bash\necho "curl: (6) no host" >&2; exit 6\n', 0o755); let e = await last('update', box.id); assert.deepEqual([e.code, e.detail], ['download', 'curl: (6) no host']); assert.equal((await is()).state, 'on');
  write(path.join(ROOT, 'fetch.sh'), FETCH, 0o755); const server = fs.readFileSync(path.join(ROOT, 'helpers/server.mjs'), 'utf8'), was = read(path.join(home, '.config/systemd/user/yolasso.service'));
  edit('helpers/server.mjs', ["const run = promisify(execFile);", 'process.exit(1);']); e = await last('update', box.id); assert.deepEqual([e.code, e.kept], ['page', true]); await sleep(500);
  assert.equal(await page(old), 200); now = await is(); assert.deepEqual([now.state, now.version, now.old], ['on', '', true]); assert.equal(read(path.join(home, '.config/systemd/user/yolasso.service')), was); assert.deepEqual(fs.readdirSync(path.join(home, '.local/share')), ['yolasso']);
  fs.writeFileSync(path.join(ROOT, 'helpers/server.mjs'), server); l = await ask('update', box.id); assert.deepEqual(l.map((x) => x.step ?? x.ev), ['copy', 'download', 'start', 'done']); assert.deepEqual([l.at(-1).state, l.at(-1).version, key()], ['on', '0.6', old]); assert.equal(await page(old), 200);
  // Nothing is downloaded twice, and a page that's off stays off.
  const times = read(at('fetched')); version('0.7'); assert.equal((await is()).old, true); await last('off', box.id); l = await ask('update', box.id); assert.deepEqual(l.map((x) => x.step ?? x.ev), ['copy', 'download', 'done']); assert.deepEqual([l.at(-1).state, l.at(-1).version], ['off', '0.7']);
  assert.equal(await page(old), 0); assert.equal(read(at('fetched')), times); assert.equal((await last('link', box.id)).code, 'address');
  // Two at once: the second follows the first, or waits its turn.
  assert.equal((await last('on', box.id)).state, 'on'); version('0.8'); const one = ask('update', box.id); for (let i = 0; i < 100 && !fs.existsSync(path.join(home, '.local/share/yolasso.job/unit')); i++) await sleep(50);
  const [other, twice, follows] = await Promise.all([last('off', box.id), last('update', box.id), last('follow', box.id)]); assert.equal(other.code, 'busy'); assert.equal((await one).at(-1).version, '0.8'); assert.equal(twice.version, '0.8', JSON.stringify(twice));
  assert.equal(follows.version, '0.8', JSON.stringify(follows)); assert.equal(await page(old), 200); assert.ok(!fs.existsSync(path.join(home, '.local/share/yolasso.job')), 'whoever opened it closed it');
  // A new link: the old one is out.
  const print = (await is()).key; assert.equal((await last('reset', box.id)).state, 'on'); assert.notEqual(key(), old); assert.notEqual((await is()).key, print, 'the fingerprint changes with the key'); assert.equal(await page(old), 403); assert.equal((await last('link', box.id)).link.split('=')[1], key());
  // Gone, with what's ours, and nothing else.
  // Off is checked: a Tailscale that still serves it says so.
  tailscale('sticky'); assert.equal((await last('off', box.id)).code, 'unserve'); tailscale(''); assert.equal((await last('off', box.id)).state, 'off'); assert.equal((await last('on', box.id)).state, 'on');
  assert.deepEqual(bare(await last('remove', box.id)), { ev: 'done', state: 'none', version: '' }); assert.equal(await page(old), 0); assert.equal((await is()).state, 'none');
  for (const f of ['.local/share/yolasso', '.config/yolasso', '.local/bin/yolasso', '.config/systemd/user/yolasso.service', '.claude/skills/yolasso-converse', '.claude/skills/start-yolasso-converse', '.local/share/yolasso.job']) assert.ok(!fs.existsSync(path.join(home, f)), f);
  assert.deepEqual(JSON.parse(read(path.join(home, 'serve.json'))), { Web: { 'box.tail1.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:3000' } } } } });
  // Through Rex only, where every script runs in a hidden terminal.
  // A first setup that doesn't start leaves nothing switched on. Then it works.
  const net = by('net').id; assert.equal(by('net').by, 'rex'); edit('helpers/server.mjs', ["const run = promisify(execFile);", 'process.exit(1);']); assert.equal((await last('setup', net)).code, 'page'); assert.ok(!fs.existsSync(at('far/net box/enabled')), 'not left on');
  fs.writeFileSync(path.join(ROOT, 'helpers/server.mjs'), server); l = await ask('setup', net); assert.equal(l.at(-1).state, 'on', JSON.stringify(l)); assert.match((await last('link', net)).link, /\?k=[0-9a-f]{32}$/); secrets.add(read(at('far/net box/.config/yolasso/phone.key'))); assert.equal((await last('remove', net)).state, 'none');

  // Another Mac, once its app is gone: the same, but launchd keeps it running, and the words are a Mac's. Nothing else of ours runs by now.
  { const o = JSON.parse(read(at('hosts.json'))); o.hosts.push(host('air', ['ssh://air']), host('shut', ['ssh://shut-mac'])); write(at('hosts.json'), JSON.stringify(o)); }
  const macs = await list(), [has, shut] = ['air', 'shut'].map((n) => macs.find((c) => c.name === n)); assert.deepEqual([has.state, has.mac, has.trouble.code], ['cannot', true, 'mac']); assert.match(has.trouble.say, /runs the Yo Lasso app itself/);
  assert.deepEqual([shut.state, shut.trouble.code], ['gone', 'remote-login']); assert.match(shut.trouble.say, /Remote Login: System Settings → General → Sharing/); assert.deepEqual([(await last('setup', has.id)).code, (await last('setup', shut.id)).code], ['mac', 'remote-login']);
  const air = has.id, AIR = at('far/air'), AGENT = path.join(AIR, 'Library/LaunchAgents/app.yolasso.host.plist'); fs.rmSync(path.join(AIR, 'app'));
  assert.deepEqual([(await list()).find((c) => c.id === air).state, (await list()).find((c) => c.id === air).mac], ['none', true]);
  fs.writeFileSync(path.join(AIR, 'tailscale'), 'down'); e = await last('setup', air); assert.deepEqual([e.code, e.url], ['tailscale-mac', undefined], JSON.stringify(e)); assert.ok(fs.existsSync(AGENT));
  fs.rmSync(path.join(AIR, 'tailscale')); l = await ask('setup', air); assert.deepEqual(bare(l.at(-1)), { ev: 'done', state: 'on', version: '0.8', address: 'https://box.tail1.ts.net' }, JSON.stringify(l));
  const airKey = read(path.join(AIR, '.config/yolasso/phone.key')); secrets.add(airKey); assert.equal(await page(airKey), 200); assert.ok(fs.existsSync(path.join(AIR, '.local/bin/yolasso'))); assert.ok(!fs.existsSync(path.join(AIR, '.config/systemd')));
  now = (await list()).find((c) => c.id === air); assert.deepEqual([now.state, now.mac, now.note], ['on', true, undefined]); assert.equal((await last('link', air)).link, `https://box.tail1.ts.net/?k=${airKey}`);
  const fetched = read(at('fetched')); version('0.9'); l = await ask('update', air); assert.deepEqual(l.map((x) => x.step ?? x.ev), ['copy', 'download', 'start', 'done']); assert.deepEqual([l.at(-1).state, l.at(-1).version], ['on', '0.9']); assert.equal(await page(airKey), 200); assert.equal(read(at('fetched')), fetched, 'nothing downloaded again');
  assert.equal((await last('off', air)).state, 'off'); assert.ok(!fs.existsSync(AGENT)); assert.equal(await page(airKey), 0); assert.equal((await last('on', air)).state, 'on'); assert.equal(await page(airKey), 200);
  assert.deepEqual(bare(await last('remove', air)), { ev: 'done', state: 'none', version: '' }); assert.equal(await page(airKey), 0);
  for (const f of ['.local/share/yolasso', '.config/yolasso', '.local/bin/yolasso', 'Library/LaunchAgents/app.yolasso.host.plist', 'Library/Logs/Yo Lasso', '.local/share/yolasso.job']) assert.ok(!fs.existsSync(path.join(AIR, f)), f);

  // The key is only in what `link` says: not in anything else, nor in any command that was run. Nothing asked for sudo.
  const ran = read(LOG); assert.ok(secrets.size >= 3); for (const k of secrets) { assert.match(k, /^[0-9a-f]{32}$/); assert.ok(!all.includes(k)); assert.ok(!ran.includes(k)); assert.ok(!read(at('data/computers.json')).includes(k)); }
  assert.ok(!/"sudo/.test(ran)); assert.ok(!fs.existsSync('x')); assert.ok(!fs.readdirSync(at('tmp')).some((f) => f.startsWith('yolasso-send')));
  console.log('ok');
} finally {
  for (const b of fs.readdirSync(at('far'))) try { process.kill(+read(at('far', b, 'active'))); } catch {}
  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
