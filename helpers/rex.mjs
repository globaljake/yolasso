// Rex, through its command `rex`. The same few things as herdr.mjs, with terminals in the shape `hc get` gives them.
//
// Its address: b<block id>, with the computer's own id in front when it's another one: <host id>/b01a2… The id stays the same
// when you rename the computer in Rex, or have it there twice.
// Everything about a computer's terminals comes from one small Lua script that Rex runs (`rex do`). Another computer is
// reached over ssh if one of its addresses in Rex is for ssh, and we share one connection that closes by itself when unused.
// Without one (a Tailscale address), it all goes through Rex, and small scripts run there in a terminal no window shows.
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { machineOf } from './terminals.mjs';

const HOME = os.homedir(), INSIDE = '/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS';      // the command that comes with the Mac app
const env = { ...process.env, PATH: [process.env.PATH, path.join(HOME, '.local/bin'), INSIDE, HOME + INSIDE].join(':') };
for (const k of Object.keys(env)) if (k.startsWith('REX_')) delete env[k];      // inside a Rex terminal these point at that terminal

// Runs a program: its output as bytes. `input` goes to it as if typed.
// It's stopped when it takes longer than `ms`, and by stopAll (when the program that asked is ending).
const live = new Set();
export const stopAll = () => { for (const p of live) p.kill(); };
const run = (program, args, { input, ms = 10000 } = {}) => new Promise((resolve, reject) => {
  const p = execFile(program, args, { env, encoding: 'buffer', maxBuffer: 2e7, timeout: ms }, (e, out, err) => { live.delete(p); if (e) reject(Object.assign(e, { said: String(err).trim().replace(/^Error: /, '') })); else resolve(out); });
  live.add(p); p.stdin.on('error', () => {}); p.stdin.end(input);
});

// ---- other computers -------------------------------------------------------------------------------------------

// Which entries are the same computer: what its Rex says its id is, kept in a file so it's asked only once.
const IDS = path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), 'yolasso-rex-hosts.json');
let ids = {}; try { ids = JSON.parse(fs.readFileSync(IDS, 'utf8')); } catch {}
const learn = (entries, id) => { if (!/^[\w-]+$/.test(id ?? '') || entries.every((e) => ids[e.key] === id)) return; for (const e of entries) ids[e.key] = id; try { fs.writeFileSync(IDS, JSON.stringify(ids), { mode: 0o600 }); } catch {} };
// Pure: Rex's host list -> its computers, each once: {id, name, label: what rex -S takes, net: not only ssh, dest, port, socket}.
// The name is one a person chose, before a Tailscale address, of which only the first part is shown.
export const computers = (list, ids = {}) => {
  const all = new Map();
  for (const { host: h } of list) {
    const key = [h.id, ...h.endpoints].join(' '), id = h.host_id ?? ids[key], k = id ?? key; if (!all.has(k)) all.set(k, { id, entries: [] });
    const ssh = h.endpoints.map((e) => e.match(/^ssh:\/\/([^/:]+|[^/]*\[[^\]]+\])(?::(\d+))?(\/.+)?$/)).find(Boolean);
    all.get(k).entries.push({ key, label: h.label, net: h.endpoints.some((e) => !e.startsWith('ssh:')), ssh, raw: /\.ts\.net\.?$/.test(h.label) || (h.label.includes('.') && h.endpoints.some((e) => e.replace(/^\w+:\/\//, '').split(/[:/]/)[0] === h.label)) });
  }
  return [...all.values()].map(({ id, entries }) => {
    const net = entries.find((e) => e.net), [, dest, port, socket] = entries.find((e) => e.ssh)?.ssh ?? [], chosen = [net, ...entries].find((e) => e && !e.raw);
    return { id, entries, name: chosen?.label ?? entries[0].label.split('.')[0], label: (net ?? entries[0]).label, net: !!net, dest, port, socket };
  });
};
let known, read = 0;
const hosts = async (again) => {
  if (again || !known || Date.now() - read > 10000) { read = Date.now(); known = run('rex', ['--autostart=false', 'hosts', 'list', '--json'], { ms: 4000 }).then((out) => JSON.parse(out).hosts); known.catch(() => { known = null; }); }
  return computers(await known, ids);
};
async function hostOf(id) {
  const find = async (again) => (await hosts(again)).find((h) => h.id === id);
  let h = await find(); if (h) return h;
  await Promise.all((await hosts(true)).filter((x) => !x.id).map((x) => ask(x, ['do', '-e', 'return rex.call("server.status").host_id'], { quick: true }).then((out) => learn(x.entries, JSON.parse(out)), () => {})));
  h = await find(); if (!h) throw new Error("that computer isn't in Rex anymore"); return h;
}

// The shared connection. `quick`, for the list: a computer that doesn't answer holds it up once, for 2.5 seconds, and is
// then left alone for half a minute. It keeps trying by itself meanwhile.
const tag = (h) => crypto.createHash('sha256').update(`${h.dest ?? h.label}:${h.port ?? ''}`).digest('hex').slice(0, 10);
const away = (h) => path.join(os.tmpdir(), `yolasso-away-${tag(h)}`), isAway = (h) => { try { return Date.now() - fs.statSync(away(h)).mtimeMs < 30000; } catch { return false; } };
const ssh = (h) => ['-T', '-x', '-S', path.join(HOME, '.ssh', `yolasso-${tag(h)}`), ...['BatchMode=yes', 'ConnectTimeout=8', 'ClearAllForwardings=yes', 'ForwardAgent=no', 'RemoteCommand=none', 'ServerAliveInterval=10', 'ServerAliveCountMax=2'].flatMap((o) => ['-o', o]), ...(h.port ? ['-p', h.port] : [])];
const opening = new Map();
async function connect(h, quick) {
  if (await run('ssh', [...ssh(h), '-O', 'check', '--', h.dest], { ms: 2000 }).then(() => true, () => false)) return;
  if (quick && isAway(h)) throw new Error('away');
  if (!opening.has(h.dest)) opening.set(h.dest, new Promise((resolve, reject) => {
    const p = spawn('ssh', [...ssh(h), '-o', 'ControlMaster=auto', '-o', 'ControlPersist=120', '--', h.dest, 'true'], { env, stdio: 'ignore', detached: true });
    p.unref(); p.on('error', reject); p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`can't reach ${h.name}`))));
  }).finally(() => opening.delete(h.dest)));
  opening.get(h.dest).catch(() => {});
  let timer; const late = new Promise((_, no) => { timer = setTimeout(no, quick ? 2500 : 12000, new Error(`can't reach ${h.name}`)); });
  try { await Promise.race([opening.get(h.dest), late]); } catch (e) { if (quick) fs.writeFileSync(away(h), ''); throw e; } finally { clearTimeout(timer); }
}
// A server allows ten things at a time over one connection, so wait for a turn.
const turns = new Map();
async function inTurn(label, work) {
  const t = turns.get(label) ?? { now: 0, waiting: [] }; turns.set(label, t);
  if (t.now >= 8) await new Promise((r) => t.waiting.push(r)); else t.now++;
  try { return await work(); } finally { const next = t.waiting.shift(); if (next) next(); else t.now--; }
}
const quote = (s) => `'${String(s).replaceAll("'", "'\\''")}'`;
async function far(h, script, args, { quick, ...o } = {}) {
  await connect(h, quick); return inTurn(h.dest, () => run('ssh', [...ssh(h), '--', h.dest, ['sh', '-c', script, 'sh', ...args].map(quote).join(' ')], o));
}
// Can we use ssh? When it doesn't answer and Rex has another way to that computer, that's used, and ssh is left alone for a bit.
const overSsh = async (h, quick) => { if (!h.dest || !h.net) return !!h.dest; if (isAway(h)) return false; try { await connect(h, quick); return true; } catch { fs.writeFileSync(away(h), ''); return false; } };

// The rex command, about the terminals on one computer.
const THERE = `PATH="$HOME/.local/bin:$PATH:/usr/local/bin:/opt/homebrew/bin:${INSIDE}" exec rex --autostart=false "$@"`;
async function ask(h, args, o = {}) {
  if (await overSsh(h, o.quick)) return far(h, THERE, [...(h.socket ? ['-S', `unix://${h.socket}`] : []), ...args], o);
  const { quick, ...rest } = o, net = { label: h.label }; if (quick && isAway(net)) throw new Error('away');
  // A list is many small questions, and each would travel: ask them all over there.
  if (!o.input) try { return await hidden(h, undefined, THERE, args, quick && 5000); } catch (e) { if (e.killed) { if (quick) fs.writeFileSync(away(net), ''); throw e; } }
  try { return await run('rex', ['--autostart=false', '-S', h.label, ...args], { ...rest, ...(quick && { ms: 4000 }) }); } catch (e) { if (quick) fs.writeFileSync(away(net), ''); throw e; }
}
const rex = async (machine, args, o) => (machine ? ask(await hostOf(machine), args, o) : run('rex', ['--autostart=false', ...args], o));

// Runs scripts through Rex, in a terminal that no window shows and that closes by itself. Starting one takes a moment, so
// everything asked at the same time goes in one. Each script's output comes back as a line, packed, with its exit code at the end.
const HIDDEN = `local T, id, A = "com.superlogical.terminal", rex.args.session, rex.args
id = id or rex.call("session.list").sessions[1].session_id; rex.call("session.attach", { session_id = id })
local b, e = rex.call("session.new_block", { session_id = id, flavor = T .. ".shell", label = "yo-lasso", options = { shell = "none", command = { "sh", "-c", A.script }, size = { columns = 1000, rows = 50 }, exit = { on_completion = true, quick_exit_threshold_ms = 0 } } })
if e then error(e, 0) end
local function ask(m, a) local r, e = rex.block.call(T, m, { session_id = id, block_id = b.block_id, args = a }); if e then error(e, 0) end; return r end
local out = {}
local ok, why = pcall(function()
  local n = 0; while ask("title").title ~= "yo-lasso done" do n = n + 1; if n > 400 then error("it took too long", 0) end; rex.sleep(0.02) end
  local r = ask("format", { trim = true, unwrap = true, max_bytes = 900000 }); out[1] = r.content
  local at, id = #r.content, r.id; while id and not r.eof do r = ask("blob_read", { id = id, offset = at, max_bytes = 900000 }); out[#out + 1] = r.data; at = at + #r.data end
end)
rex.call("block.close", { session_id = id, block_id = b.block_id })
if not ok then error(why, 0) end
return table.concat(out)`;
const waiting = new Map(), sessions = new Map();      // sessions: block -> its session, which is where its hidden terminal goes
function hidden(h, session, script, args, ms) {
  const key = `${h.label} ${session}`; let w = waiting.get(key);
  if (!w) {
    waiting.set(key, w = []);
    setTimeout(async () => {
      waiting.delete(key);
      const all = w.map((x) => `{ ${['sh', '-c', x.script, 'sh', ...x.args].map(quote).join(' ')} </dev/null 2>/dev/null; printf 'X%d' $?; } | gzip -c | base64 | tr -d '\\n'; echo`).join('\n') + `\nprintf '\\033]2;yo-lasso done\\007'; sleep 5`;
      try {
        const lines = JSON.parse(await run('rex', ['--autostart=false', '-S', h.label, 'do', '--args', '-', '-e', HIDDEN], { input: JSON.stringify({ script: all, session }), ms: ms || 15000 })).split('\n');
        w.forEach((x, i) => {
          const out = zlib.gunzipSync(Buffer.from(lines[i] ?? '', 'base64'), { maxOutputLength: 2e7 }), at = out.lastIndexOf(88), code = +out.subarray(at + 1);      // 88: the X
          if (code === 0) x.resolve(out.subarray(0, at)); else x.reject(Object.assign(new Error(`exit ${code}`), { code }));
        });
      } catch (e) { for (const x of w) x.reject(e); }      // those that have their answer already don't mind
    }, 10);
  }
  return new Promise((resolve, reject) => w.push({ script, args, resolve, reject }));
}
// For computers.mjs: the other computers, each once, and a script on one of them. A connection that doesn't answer isn't waited
// for long when there's another way to it.
export const others = () => hosts(true);
export const runOn = async (h, script, args, ms) => ((await overSsh(h, h.net)) ? far(h, script, args, { ms }) : hidden(h, undefined, script, args, ms));
// Runs a small script on the computer that terminal is on: its output, as bytes.
export async function sh(address, script, ...args) { const h = await hostOf(machineOf(address)); return (await overSsh(h)) ? far(h, script, args) : hidden(h, sessions.get(idOf(address)), script, args); }
// A file on that computer, over ssh in one go. False when there's no ssh to it.
export async function put(address, file, buf) {
  const h = await hostOf(machineOf(address)); if (!(await overSsh(h))) return false;
  await far(h, 'mkdir -p "$(dirname "$1")" && cat > "$1.part" && mv -f "$1.part" "$1"', [file], { input: buf, ms: 180000 }); return true;
}

// ---- terminals -------------------------------------------------------------------------------------------------

// A terminal's screen and the end of its scrollback (300 KB at most). Rex answers one call with at most 1 MiB, so a terminal
// with more than that can't be read in one go: `format` gives its start and how long it all is, and `blob_read` the end.
export const SCREEN = `local function screenOf(T, id, k)
  local f = rex.block.call(T, "format", { session_id = id, block_id = k, trim = true, max_bytes = 262144 }) or {}
  local c = f.content or ""
  if f.id and (f.total or 0) > #c then
    local parts, at = {}, math.max(0, f.total - 300000)
    while at < f.total do
      local r = rex.block.call(T, "blob_read", { session_id = id, block_id = k, args = { id = f.id, offset = at, max_bytes = 262144 } })
      if not r or type(r.data) ~= "string" or #r.data == 0 then break end
      parts[#parts + 1] = r.data; at = at + #r.data
      if r.eof then break end
    end
    c = (table.concat(parts):gsub("^[^\\n]*\\n", ""))
  end
  return c
end`;
const LUA = `local T, out, want = "com.superlogical.terminal", {}, rex.args.block
${SCREEN}
local function ask(s, b, m, a) return (rex.block.call(T, m, { session_id = s, block_id = b, args = a })) end
for _, s in ipairs(rex.call("session.list").sessions) do
  local id = s.session_id
  local got = (not want or rex.args.session == id or not rex.args.session) and rex.call("session.attach", { session_id = id })
  for _, w in ipairs(got and got.view.windows or {}) do for _, l in ipairs(w.layers or {}) do for _, b in ipairs(l.blocks or {}) do
    local k = b.block_id
    if b.creator_name == T and (not want or want == k) then
      local x = { id = k, label = b.label, session = s.label, window = w.label, session_id = id, program = ask(id, k, "process"), status = ask(id, k, "program_status"), title = ask(id, k, "title"), size = ask(id, k, "size"), resume = ask(id, k, "program_resume_records") }
      if rex.args.screen then x.screen = screenOf(T, id, k) end
      out[#out + 1] = x
    end
  end end end
end
return { host = rex.call("server.status").host_id, blocks = out }`;
const many = (x) => (Array.isArray(x) ? x : []);      // Lua writes an empty list as {}
// Where it says a terminal is: its session, or its tab when they're all in the session Rex starts with.
export const placeOf = (b) => (b.session === 'default' && b.window && !/^Window [0-9a-f]{8}$/.test(b.window) ? b.window : b.session ?? '');
const seen = (out) => { const r = JSON.parse(out), blocks = many(r.blocks); for (const b of blocks) sessions.set(b.id, b.session_id); return { host: r.host, blocks }; };
const LOOK = ['do', '-e', LUA];

// Pure: one terminal from the script -> what hc get would say.
export const shape = (b, machine, name) => {
  const all = many(b.status?.records), resumes = many(b.resume?.records), s = all.findLast((r) => r.app === 'claude-code') ?? all.at(-1), r = resumes.find((x) => x.chosen) ?? resumes[0], p = b.program?.foreground ?? b.program?.child ?? {};
  const title = (b.title?.title ?? '').replace(/^[^\p{L}\p{N}/~.]+\s/u, '');      // without the spinner in front
  return {
    via: 'Rex', address: (machine ? machine + '/' : '') + b.id.replace('block:', 'b'), state: 'live',
    ...(machine && { machine: name }), name: b.label && b.label !== 'shell' ? b.label : null, title: title === 'Claude Code' ? '' : title, cwd: p.cwd, cols: b.size?.columns, labels: { where: placeOf(b) },
    status: s && { app: s.effective_app ?? s.app, state: s.state, title: s.title }, status_ms: Date.parse(s?.updated_at) || 0,
    foreground: { pid: s?.owner?.pid ?? r?.owner?.pid ?? p.pid, cwd: r?.cwd ?? p.cwd, argv: [r?.program ?? p.argv0 ?? ''] },
  };
};
const idOf = (address) => 'block:' + address.slice(address.lastIndexOf('/') + 2);
async function one(address, ...more) {
  const m = machineOf(address), b = seen(await rex(m, [...LOOK, `block=${idOf(address)}`, ...more])).blocks[0]; if (!b) throw new Error("it isn't running anymore");
  return { ...shape(b, m, m && (await hostOf(m)).name), screen: b.screen };
}
export const get = (address) => one(address);
// A new name for it: its block's label, which Rex shows too (POST /rename). Rex finds a block only within its session.
export async function rename(address, label) {
  const id = idOf(address); if (!sessions.has(id)) await one(address);
  await rex(machineOf(address), ['block', 'rename', '-s', sessions.get(id), id, label]);
}
// Every terminal in Rex, here and on your other computers: session by session, window by window, pane by pane.
export async function list() {
  const [here, all] = await Promise.all([run('rex', ['--autostart=false', ...LOOK]).then(seen).catch((e) => (e.code === 'ENOENT' ? null : { blocks: [] })), hosts(true).catch(() => [])]);
  if (!here) return [];
  const there = await Promise.all(all.filter((h) => !h.id || h.id !== here.host).map(async (h) => { try { const r = seen(await ask(h, LOOK, { quick: true })); learn(h.entries, r.host); return r; } catch { return null; } }));
  const once = new Map(there.filter(Boolean).map((r) => [r.host, r])), named = new Map((await hosts()).map((h) => [h.id, h.name])); once.delete(here.host);
  return [...here.blocks.map((b) => shape(b)), ...[...once].flatMap(([id, r]) => r.blocks.map((b) => shape(b, id, named.get(id))))];
}
// Pastes the text, then presses enter, unless the agent is waiting for an answer to something else.
const TYPE = `local T, k = "com.superlogical.terminal", rex.args.block
for _, s in ipairs(rex.args.session and { { session_id = rex.args.session } } or rex.call("session.list").sessions) do
  local id = s.session_id; rex.call("session.attach", { session_id = id })
  local st = rex.block.call(T, "program_status", { session_id = id, block_id = k })
  if st then
    for _, r in ipairs(st.records or {}) do if r.state == "blocked" then return "blocked" end end
    local _, e = rex.call("block.event", { session_id = id, block_id = k, event = { type = "paste", payload = { text = rex.args.text } } }); if e then error(e, 0) end
    rex.sleep(0.15); _, e = rex.block.call(T, "write", { session_id = id, block_id = k, args = { data = "\\r" } }); if e then error(e, 0) end
    return "sent"
  end
end
return "gone"`;
export async function send(address, text) {
  const how = JSON.parse(await rex(machineOf(address), ['do', '--args', '-', '-e', TYPE], { input: JSON.stringify({ block: idOf(address), session: sessions.get(idOf(address)), text: text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '') }) }));
  if (how !== 'sent') throw Object.assign(new Error("it isn't running anymore"), { said: how === 'blocked' ? JSON.stringify({ error: { kind: 'blocked' } }) : '' });
}
// Presses keys (an answer to a question it's waiting on, so it may be blocked): each step is bytes to write, or words to paste.
const PRESS = `local T, k = "com.superlogical.terminal", rex.args.block
for _, s in ipairs(rex.args.session and { { session_id = rex.args.session } } or rex.call("session.list").sessions) do
  local id = s.session_id; rex.call("session.attach", { session_id = id })
  if rex.block.call(T, "program_status", { session_id = id, block_id = k }) then
    for _, d in ipairs(rex.args.steps) do
      local _, e
      if d.paste then _, e = rex.call("block.event", { session_id = id, block_id = k, event = { type = "paste", payload = { text = d.paste } } })
      else _, e = rex.block.call(T, "write", { session_id = id, block_id = k, args = { data = d.data } }) end
      if e then error(e, 0) end
      rex.sleep(d.wait or 0.08)
    end
    return "sent"
  end
end
return "gone"`;
export const BYTES = { enter: '\r', esc: '\x1b', up: '\x1b[A', down: '\x1b[B', left: '\x1b[D', right: '\x1b[C', tab: '\t', space: ' ' };
const press = async (address, steps) => {
  const how = JSON.parse(await rex(machineOf(address), ['do', '--args', '-', '-e', PRESS], { input: JSON.stringify({ block: idOf(address), session: sessions.get(idOf(address)), steps }) }));
  if (how !== 'sent') throw new Error("it isn't running anymore");
};
// Keys by name: enter, esc, up, down, tab, space, or one letter or digit.
export const keys = (address, names) => press(address, names.map((n) => { const data = BYTES[n] ?? (/^[\w]$/.test(n) ? n : null); if (data === null) throw new Error(`no key ${n}`); return { data }; }));
// Types words where it's waiting for them, then presses enter.
export const typeIn = (address, text) => press(address, [{ paste: text.replace(/[\x00-\x1f\x7f]/g, ' ') , wait: 0.15 }, { data: '\r' }]);
export async function screen(address) { const t = await one(address, 'screen=1'); return { cols: t.cols, text: t.screen.trimEnd(), status: t.status?.state }; }
// Runs a Lua script about one terminal, in Rex on the computer it's on, and lets it run: the process, whose output is what it
// prints as it goes. Its rex.args: `args`, with the terminal's block and session. stopAll stops it too.
export async function follow(address, script, args) {
  const m = machineOf(address), DO = ['do', '--args', '-', '-e', script]; let p;
  if (!m) p = spawn('rex', ['--autostart=false', ...DO], { env });
  else {
    const h = await hostOf(m);
    p = (await overSsh(h)) ? spawn('ssh', [...ssh(h), '--', h.dest, ['sh', '-c', THERE, 'sh', ...(h.socket ? ['-S', `unix://${h.socket}`] : []), ...DO].map(quote).join(' ')], { env })
      : spawn('rex', ['--autostart=false', '-S', h.label, ...DO], { env });
  }
  live.add(p); p.on('close', () => live.delete(p)); p.on('error', () => {}); p.stdin.on('error', () => {});
  p.stdin.end(JSON.stringify({ ...args, block: idOf(address), session: sessions.get(idOf(address)) })); return p;
}
