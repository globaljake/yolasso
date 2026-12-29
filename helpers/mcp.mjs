#!/usr/bin/env node
// The live call's tools for agents (MCP, over stdio): what's on the user's phone screen while they're in a live call with you
// (call.mjs), and what's been said in it.
//   look()                 the newest frame (the long side at most 1024 px)
//   watch(seconds, count)  up to 8 frames spread over the last `seconds` (10 by default, at most 600), each with its time
//   listen()               the call's transcript so far
// Each asks this computer's Yo Lasso server (server.mjs) at 127.0.0.1:<port>, with the key read from its file at that moment, so
// the key itself is never in an agent's settings. What an agent looks at is kept as an attachment (call.mjs).
//   node mcp.mjs --port <port> --key <key file>
//   node mcp.mjs register --port <port> --key <key file>     for Claude Code, at user scope, once (register below)
// JSON-RPC 2.0, one message a line; written here rather than with the MCP SDK, so the app needs nothing more.
//
// Shape: pure answers to each message (reply), and a thin shell (stdin, the server, the claude command).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const NAME = 'yolasso', VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'], DEFAULT = '2025-06-18';

// ---- pure ------------------------------------------------------------------------------------------------------

export const TOOLS = [
  { name: 'look', description: "See the user's phone screen right now, during a Yo Lasso live call: the newest frame they shared. Use it when what they're showing matters.", inputSchema: { type: 'object', properties: {} } },
  { name: 'watch', description: "Several frames of the user's phone screen over the last few seconds of a Yo Lasso live call, oldest first, to see what changed or what they did.", inputSchema: { type: 'object', properties: { seconds: { type: 'number', description: 'How far back, in seconds (default 10, at most 600)' }, count: { type: 'integer', description: 'How many frames (default 4, at most 8)' } } } },
  { name: 'listen', description: 'The transcript of the current Yo Lasso live call so far: what the user said and what you answered.', inputSchema: { type: 'object', properties: {} } },
];
export const NO_CALL = "There's no live call right now. The user isn't sharing their screen.";
const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], isError });
const ago = (at, now) => `${Math.max(0, Math.round((now - at) / 1000))} s ago`;
// What the server said -> the tool's result. `r`: {code, type, headers, body: Buffer}.
export const resultOf = (tool, r, now = Date.now()) => {
  if (r.code === 409) return text(NO_CALL);
  if (r.code === 404 && tool === 'look') return text("They're in a live call but haven't shared their screen yet.");
  if (r.code === 403) return text("Yo Lasso didn't accept this computer's key. Open the Yo Lasso app once so it sets this up again.", true);
  if (r.code !== 200) return text(`Yo Lasso answered ${r.code}.`, true);
  if (tool === 'look') {
    const at = +r.headers['x-frame-at'] || now;
    return { content: [{ type: 'image', data: r.body.toString('base64'), mimeType: 'image/jpeg' }, { type: 'text', text: `Their screen, ${ago(+r.headers['x-frame-seen'] || at, now)}` }], isError: false };
  }
  const o = JSON.parse(r.body.toString('utf8'));
  if (tool === 'watch') {
    if (!o.frames?.length) return text('Nothing was shared in that time.');
    return { content: o.frames.flatMap((f) => [{ type: 'text', text: `${f.t} s into the call (${ago(f.at, now)}):` }, { type: 'image', data: f.data, mimeType: f.mime }]), isError: false };
  }
  return text(o.lines?.length ? o.lines.map((l) => `${l.who === 'you' ? 'User' : 'You'}: ${l.text}`).join('\n') : 'Nothing has been said in this call yet.');
};
// One message -> its reply, or null (a notification). `ask(tool, args)` -> a promise of the tool's result.
export async function reply(m, ask) {
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result }), no = (code, message) => ({ jsonrpc: '2.0', id: m?.id ?? null, error: { code, message } });
  if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return no(-32600, 'Invalid Request');
  if (m.id === undefined) return null;
  if (m.method === 'initialize') {
    const v = m.params?.protocolVersion;
    return ok({ protocolVersion: VERSIONS.includes(v) ? v : DEFAULT, capabilities: { tools: { listChanged: false } }, serverInfo: { name: NAME, title: 'Yo Lasso', version: '1' },
      instructions: "During a Yo Lasso live call the user's phone screen is shared: look shows it now, watch over the last seconds, listen gives the transcript." });
  }
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS });
  if (m.method === 'tools/call') {
    const { name, arguments: a = {} } = m.params ?? {};
    if (!TOOLS.some((t) => t.name === name)) return no(-32602, `Unknown tool: ${name}`);
    return ok(await ask(name, a ?? {}).catch((e) => text(`Couldn't reach Yo Lasso on this computer (${e.message}). Is the app running?`, true)));
  }
  return no(-32601, `Method not found: ${m.method}`);
}
// What `claude mcp get yolasso` says -> {there: false} or {there, scope, command, args (one line)}.
export const parseGet = (out, code) => {
  if (code !== 0) return { there: !/No MCP server named/i.test(out), unknown: !/No MCP server named/i.test(out) };
  const f = (k) => out.match(new RegExp(`^\\s*${k}: (.*)$`, 'm'))?.[1]?.trim() ?? '';
  return { there: true, scope: f('Scope'), command: f('Command'), args: f('Args') };
};
// Is what's there ours (this file, with a port and key), and is it what we'd add?
export const ours = (got) => got.there && /^User/i.test(got.scope) && /(^|\/)mcp\.mjs --port \d+ --key /.test(got.args);
export const same = (got, want) => got.command === want[0] && got.args === want.slice(1).join(' ');

// ---- effects ---------------------------------------------------------------------------------------------------

const argOf = (args, k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] ?? '' : ''; };
function serve(port, keyFile) {
  const key = () => { try { return fs.readFileSync(keyFile, 'utf8').trim(); } catch { return ''; } };
  const get = (p) => new Promise((ok, no) => {
    const r = http.get({ host: '127.0.0.1', port, path: p, headers: { 'x-yolasso-key': key() } }, async (res) => { const b = []; for await (const c of res) b.push(c); ok({ code: res.statusCode, headers: res.headers, body: Buffer.concat(b) }); });
    r.on('error', no); r.setTimeout(30000, () => r.destroy(new Error('it took too long')));
  });
  const ask = async (tool, a) => {
    const p = tool === 'watch' ? `/call/watch?seconds=${encodeURIComponent(+a.seconds || 10)}&count=${encodeURIComponent(+a.count || 4)}` : `/call/${tool}`;
    return resultOf(tool, await get(p));
  };
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  let buf = ''; process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => {
    buf += c; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l) continue;
      let m; try { m = JSON.parse(l); } catch { out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
      for (const one of Array.isArray(m) ? m : [m]) reply(one, ask).then((r) => r && out(r));
    }
  });
  process.stdin.on('end', () => setTimeout(() => process.exit(0), 100));
}

// Registers this file for Claude Code, at user scope, once: only when Claude Code is here (~/.claude, and its `claude` command).
// One that's ours but different (a new port, key file or place) is put back as it should be; someone else's `yolasso` stays.
// It never writes Claude Code's settings itself. -> what it did: no-claude | no-cli | same | added | replaced | not-ours | unknown.
export async function register({ port, key, node = process.execPath, script = import.meta.filename, home = process.env.HOME ?? '', dirs, env = process.env } = {}) {
  if (!home || !fs.existsSync(path.join(home, '.claude'))) return 'no-claude';
  const places = dirs ?? [...String(env.PATH ?? '').split(':').filter(Boolean), path.join(home, '.local/bin'), path.join(home, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin'];
  const cli = places.map((d) => path.join(d, 'claude')).find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } });
  if (!cli) return 'no-cli';
  const claude = (...a) => run(cli, a, { cwd: home, timeout: 60000, env: { ...env, HOME: home } }).then((r) => ({ code: 0, out: r.stdout + r.stderr }), (e) => ({ code: e.code ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }));
  const want = [node, script, '--port', String(port), '--key', key], r = await claude('mcp', 'get', NAME), got = parseGet(r.out, r.code);
  if (got.unknown) return 'unknown';
  if (got.there && !ours(got)) return 'not-ours';
  if (got.there && same(got, want)) return 'same';
  if (got.there && (await claude('mcp', 'remove', NAME, '--scope', 'user')).code !== 0) return 'unknown';
  return (await claude('mcp', 'add', '--scope', 'user', NAME, '--', ...want)).code === 0 ? (got.there ? 'replaced' : 'added') : 'unknown';
}

if (import.meta.main) {
  const args = process.argv.slice(2), port = +argOf(args, '--port'), key = argOf(args, '--key');
  if (!port || !key) { console.error('usage: mcp.mjs [register] --port <port> --key <key file>'); process.exit(2); }
  if (args[0] === 'register') console.log(await register({ port, key: path.resolve(key) }).catch(() => 'unknown'));
  else serve(port, key);
}
