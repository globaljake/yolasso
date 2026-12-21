// A terminal, live, for the phone page's session view: GET /screen/stream?t= (server-sent events).
//   event: init  {cols, rows, lines?, data}  start again: a terminal of that size, and data written to it (the screen, with its
//          scrollback). With lines (Rex: how many rows data has), every row is drawn from here and the only places in it are ours
//          (ESC [ row ; column H), so a taller terminal can show more scrollback above the screen by moving them down.
//   event: data  {data}              write it
//   event: size  {cols, rows}        it's another size now (Herdr; Rex says init again)
//   event: gone  {}                  it isn't running anymore
// Watch only: nothing goes to the terminal. One follower per terminal, shared by everyone watching it, stopped a moment after
// the last one leaves. Each watcher gets at most RATE bytes a second; one that can't keep up starts again from an init.
//   Rex:   a small Lua script in Rex looks at the terminal four times a second and prints the rows that changed (Rex 1.0 has no
//          stream of a terminal's output for its command: `rex block stream` isn't there yet). Here we keep the rows, and turn
//          what changed into escape sequences: changed rows redrawn in place, new ones scrolled in at the bottom.
//   Herdr: `hc attach --observe` (it never types or resizes), its bytes as they come.
import { spawn, execFile } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import * as rex from './rex.mjs';
import { inRex } from './terminals.mjs';

const RATE = 512e3, BURST = 4e6, HIST = 20000, MAX = 8, LINGER = 3000, LOG = 4e6;
const groups = new Map(), running = new Set();      // address -> the follower everyone who comes now shares; and every one that's running

// The Lua script: what Rex runs. It prints {t:'init', cols, rows, modes, text, cur}, then {t:'up', d, set, cur, modes?} each time
// the terminal changes: d rows went up into the scrollback, set: [row number, row] for the rows that are new or changed, counted from
// the top of the screen as it was (rows past the bottom are the new ones). {t:'hb'} every 5 quiet seconds (a reader that's gone
// stops it), {t:'gone'} when the terminal is, and {t:'end'} after an hour or when Rex doesn't answer (it's started again).
// It reads the terminal's text from a few rows above the screen on: the scrollback above that hasn't changed when those rows haven't.
export const LUA = `-- yolasso-stream
local T, A = "com.superlogical.terminal", rex.args
local want, tick, cap, life = A.block, tonumber(A.tick) or 0.25, tonumber(A.cap) or 2000000, tonumber(A.life) or 3600
local function call(s, m, a) return rex.block.call(T, m, { session_id = s, block_id = want, args = a }) end
local id = A.session
if id then rex.call("session.attach", { session_id = id }) end
if not id or not call(id, "size") then
  id = nil
  for _, s in ipairs(rex.call("session.list").sessions) do rex.call("session.attach", { session_id = s.session_id }); if call(s.session_id, "size") then id = s.session_id; break end end
end
local function say(o) print(rex.json.encode(o)) end
if not id then say({ t = "gone" }); return end
local function ask(m, a) local r, e = call(id, m, a); if e then error(e, 0) end; if not r then error("gone", 0) end; return r end
local function fetch(from)
  local r = ask("format", { format = "vt", extra_cursor = true, extra_modes = true, max_bytes = 4096 })
  local c, p = r.content, 1
  while true do local _, e = c:find("^\\27%[%??[%d;]*[hl]", p); if not e then break end; p = e + 1 end
  local plen = p - 1; local len = (r.total or #c) - plen
  if not from then from = math.max(0, len - cap) end
  if from > len then return nil end
  local data
  if not r.id then data = c:sub(plen + from + 1) else
    local parts, at = {}, plen + from
    while true do local q = ask("blob_read", { id = r.id, offset = at, max_bytes = 983040 }); parts[#parts + 1] = q.data; at = at + #q.data; if q.eof or #q.data == 0 then break end end
    data = table.concat(parts)
  end
  return c:sub(1, plen), data, from
end
local function split(s) local out, p = {}, 1; while true do local a = s:find("\\r\\n", p, true); if not a then out[#out + 1] = s:sub(p); return out end; out[#out + 1] = s:sub(p, a - 1); p = a + 2 end end
local function cursor(rs) local l = rs[#rs]; local a = l:find("\\27%[%d+;%d+H[^\\r\\n]*$"); if not a then return "" end; rs[#rs] = l:sub(1, a - 1); return l:sub(a) end
local cols, rows, modes, so, chk, last, screen
local function keep(rs, from, data, d)
  local at, starts = 0, {}
  for i = 1, #rs do starts[i] = at; at = at + #rs[i] + 2 end
  so = from + (starts[d + 1] or at); chk = from + starts[math.max(1, d - 2)]
  last = data:sub(chk - from + 1); screen = {}
  for i = d + 1, #rs do screen[#screen + 1] = rs[i] end
end
local function init()
  local sz = ask("size"); cols, rows = sz.columns, sz.rows
  local m, data, from = fetch(nil)
  if from > 0 then local a = data:find("\\r\\n", 1, true); if a then from = from + a + 1; data = data:sub(a + 2) end end
  local rs = split(data); local cur = cursor(rs); modes = m
  while #rs < rows do table.insert(rs, 1, "") end
  keep(rs, from, data, #rs - rows)
  say({ t = "init", cols = cols, rows = rows, modes = m, text = table.concat(rs, "\\r\\n"), cur = cur })
end
local function step()
  local sz = ask("size"); if sz.columns ~= cols or sz.rows ~= rows then return init() end
  local m, data = fetch(chk); if not data then return init() end
  local k = so - chk
  if data:sub(1, k) ~= last:sub(1, k) then return init() end
  if data == last and m == modes then return false end
  local rs = split(data:sub(k + 1)); local cur = cursor(rs); local n = #rs
  if n < rows or n - rows > 3000 then return init() end
  local d, set = n - rows, {}
  for i = 1, n do if i > rows or rs[i] ~= screen[i] then set[#set + 1] = { i, rs[i] } end end
  local was, old, above, all = modes, chk, split(data:sub(1, k)), {}
  for i = 1, #above - 1 do all[#all + 1] = above[i] end
  for _, r in ipairs(rs) do all[#all + 1] = r end
  modes = m; keep(all, old, data, #above - 1 + d)
  local o = { t = "up", d = d, set = set, cur = cur }; if m ~= was then o.modes = m end
  say(o)
end
init()
local t, quiet = 0, 0
while t < life do
  rex.sleep(tick); t = t + tick
  local ok, e = pcall(step)
  if not ok then say({ t = (e == "gone" or tostring(e):find("not_found", 1, true)) and "gone" or "end", why = tostring(e) }); return end
  if e == false then quiet = quiet + tick; if quiet >= 5 then quiet = 0; say({ t = "hb" }) end else quiet = 0 end
end
say({ t = "end" })`;

// Only the modes that change how it looks go to the page: the cursor shown (25), wrapping (7) and blinking (12). Not the mouse,
// focus or paste ones, which would only change what a tap does there.
const SHOWN = new Set(['7', '12', '25']);
const modesOf = (s) => (s ?? '').match(/\x1b\[\?[\d;]*[hl]/g)?.filter((m) => SHOWN.has(m.slice(3, -1))) ?? [];
const flip = (m) => m.slice(0, -1) + (m.endsWith('h') ? 'l' : 'h');

// Pure: the Rex follower's model of the terminal, and the escape sequences that take a terminal showing it to the next one.
export const model = (o) => { const all = o.text.split('\r\n'); return { cols: o.cols, rows: o.rows, hist: all.slice(0, -o.rows).slice(-HIST), screen: all.slice(-o.rows), cur: o.cur ?? '', modes: modesOf(o.modes) }; };
export const drawn = (m) => '\x1b[0m' + m.modes.join('') + [...m.hist, ...m.screen].join('\r\n') + '\x1b[0m' + m.cur;
export function update(m, o) {
  const R = m.rows, tail = [...m.screen], set = Array.isArray(o.set) ? o.set : [];
  let s = '\x1b[?2026h';
  for (const [i, row] of set) { tail[i - 1] = row; s += i <= R ? `\x1b[${i};1H\x1b[0m\x1b[2K${row}` : `\x1b[${R};1H\x1b[0m\r\n\x1b[2K${row}`; }
  for (let i = R + 1; i <= R + o.d; i++) if (!set.some(([j]) => j === i)) { tail[i - 1] ??= ''; s += `\x1b[${R};1H\x1b[0m\r\n\x1b[2K${tail[i - 1]}`; }      // never left out, but just in case
  m.hist.push(...tail.slice(0, o.d)); if (m.hist.length > HIST) m.hist.splice(0, m.hist.length - HIST);
  m.screen = tail.slice(o.d, o.d + R); m.cur = o.cur ?? m.cur;
  if (o.modes != null) { const now = modesOf(o.modes); s += m.modes.filter((x) => !now.includes(x)).map(flip).join('') + now.join(''); m.modes = now; }
  return s + '\x1b[0m' + m.cur + '\x1b[?2026l';
}

// ---- watchers -----------------------------------------------------------------------------------------------------

const line = (ev, o) => `event: ${ev}\ndata: ${JSON.stringify(o)}\n\n`;
function put(v, ev, o) {
  if (v.behind || v.res.destroyed) return;
  const s = line(ev, o);
  if (ev !== 'init' && (v.tokens < s.length || v.res.writableLength > 1e6)) { v.behind = true; return; }
  v.tokens -= s.length; v.res.write(s);
}
const all = (g, ev, o) => { for (const v of g.viewers) put(v, ev, o); };

// GET /screen/stream?t=: follows it for as long as `res` is open.
export async function watch(address, req, res) {
  let g = groups.get(address);
  if (!g) {
    if (running.size >= MAX) { res.writeHead(503, { 'content-type': 'text/plain' }); return res.end('too many at once'); }
    g = start(address); groups.set(address, g); running.add(g);
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); res.write(': hi\n\n');
  const v = { res, tokens: BURST, behind: false };
  g.viewers.add(v); clearTimeout(g.leaving);
  if (g.ready()) g.welcome(v);
  let n = 0; const beat = setInterval(() => {      // the allowance fills up again; a comment every 15 seconds keeps the connection
    v.tokens = Math.min(BURST, v.tokens + RATE * 0.5); if (++n % 30 === 0) res.write(': hi\n\n'); if (!v.behind) return;
    if (res.writableLength === 0 && v.tokens >= BURST / 2) { v.behind = false; if (g.ready()) g.welcome(v); }
  }, 500);
  res.on('close', () => {
    clearInterval(beat); g.viewers.delete(v);
    if (!g.viewers.size) g.leaving = setTimeout(() => { if (!g.viewers.size) { g.stop(); drop(address, g); } }, LINGER);
  });
}

const drop = (address, g) => { running.delete(g); if (groups.get(address) === g) groups.delete(address); };
// It's over: everyone's connection ends. When it's `gone` they're told; otherwise the page tries again by itself.
const over = (address, g, gone) => { if (gone) all(g, 'gone', {}); drop(address, g); for (const v of g.viewers) v.res.end(); };
const start = (address) => (inRex(address) ? rexGroup(address) : herdrGroup(address));
function rexGroup(address) {
  const g = { viewers: new Set(), m: null, p: null, stopped: false, tries: 0 };
  g.ready = () => !!g.m; g.welcome = (v) => put(v, 'init', { cols: g.m.cols, rows: g.m.rows, lines: g.m.hist.length + g.m.rows, data: drawn(g.m) });
  g.stop = () => { g.stopped = true; g.p?.kill(); };
  const run = async () => {
    let p; try { p = g.p = await rex.follow(address, LUA, { tick: 0.25, cap: 2e6 }); } catch { return ended(false); }      // that computer can't be reached
    if (g.stopped) return p.kill();
    let buf = '', gone = false, done = false;
    p.stdout.setEncoding('utf8').on('data', (c) => {
      buf += c; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const l = buf.slice(0, i); buf = buf.slice(i + 1); let o; try { o = JSON.parse(l); } catch { continue; }
        if (o.t === 'init') { g.tries = 0; g.m = model(o); for (const v of g.viewers) g.welcome(v); }
        else if (o.t === 'up' && g.m) all(g, 'data', { data: update(g.m, o) });
        else if (o.t === 'gone') gone = true;
      }
      if (buf.length > 5e7) buf = '';
    });
    p.stderr.resume(); for (const e of ['error', 'close']) p.on(e, () => { if (!done) { done = true; ended(gone); } });
  };
  // After an hour, or when the connection went: again, a few times.
  const ended = (gone) => { if (g.stopped) return; if (gone || ++g.tries > 3) { g.stopped = true; over(address, g, gone); } else setTimeout(() => { if (!g.stopped) run(); }, 1000); };
  run(); return g;
}

// Herdr: its bytes. A watcher who comes later gets everything since it started, up to LOG bytes; after that, a new follower.
function herdrGroup(address) {
  const g = { viewers: new Set(), log: [], size: 0, cols: 0, rows: 0, stopped: false };
  const p = spawn('hc', ['attach', '--observe', '--history', '3000', address], { stdio: ['pipe', 'pipe', 'ignore'] }); p.on('error', () => {});
  const sized = () => new Promise((r) => execFile('hc', ['get', address, '--json'], { timeout: 8000 }, (e, out) => { try { const t = JSON.parse(out); r(e ? null : t); } catch { r(null); } }));
  let pending = '', timer = null; const dec = new StringDecoder('utf8');
  const flush = () => { timer = null; if (!pending) return; const data = pending; pending = ''; if (g.log) { g.log.push(data); g.size += data.length; if (g.size > LOG) { g.log = null; if (groups.get(address) === g) groups.delete(address); } } all(g, 'data', { data }); };
  g.ready = () => g.cols > 0; g.welcome = (v) => (g.log ? put(v, 'init', { cols: g.cols, rows: g.rows, data: g.log.join('') }) : v.res.end());      // too much to say again: the page asks anew
  g.stop = () => { g.stopped = true; clearInterval(look); p.kill(); };
  sized().then((t) => { if (g.stopped) return; if (!t?.cols) return p.kill(); g.log.push(pending); g.size += pending.length; pending = ''; g.cols = t.cols; g.rows = t.rows; for (const v of g.viewers) g.welcome(v); });
  const look = setInterval(async () => { const t = await sized(); if (t?.cols && (t.cols !== g.cols || t.rows !== g.rows)) { g.cols = t.cols; g.rows = t.rows; all(g, 'size', { cols: t.cols, rows: t.rows }); } }, 3000);
  p.stdout.on('data', (c) => { pending += dec.write(c); if (g.ready()) timer ??= setTimeout(flush, 40); });
  p.on('close', () => { clearInterval(look); if (g.stopped) return; g.stopped = true; if (g.ready()) flush(); sized().then((t) => over(address, g, !!t && t.state !== 'live')); });      // its program ended, or only the connection did
  return g;
}
export const stopAll = () => { for (const g of running) g.stop(); running.clear(); groups.clear(); };
