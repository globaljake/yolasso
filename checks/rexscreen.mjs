// Reading a Rex terminal's screen (helpers/rex.mjs's SCREEN), against a pretend Rex in Lua: one call answers with 256 KB at
// most, like the real one's 1 MiB limit. A terminal with more scrollback than that once came back empty (the phone's
// session view showed nothing). Needs a Lua (lua or luajit); without one it says so and passes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SCREEN } from '../helpers/rex.mjs';

const lua = ['lua', 'luajit', 'lua5.4', 'lua5.1'].find((l) => { try { execFileSync(l, ['-v'], { stdio: 'ignore' }); return true; } catch { return false; } });
if (!lua) { console.log('rexscreen: no Lua here, skipped'); process.exit(0); }

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rexscreen-'));
const PRETEND = `
local text = io.read("*a")
local CAP = 262144
rex = { block = { call = function(T, m, a)
  local args = a.args or a
  if m == "format" then
    if not args.max_bytes and #text > CAP then return nil, "control response exceeds 1048576 bytes" end
    return { content = text:sub(1, args.max_bytes or #text), id = 7, total = #text }
  elseif m == "blob_read" then
    assert(args.id == 7, "which blob?")
    local n = math.min(args.max_bytes or CAP, CAP, 100000)      -- less than asked for: it has to go on until the end
    local data = text:sub(args.offset + 1, args.offset + n)
    return { id = 7, data = data, total = #text, eof = args.offset + #data >= #text }
  end
end } }
${SCREEN}
io.write(screenOf("com.superlogical.terminal", "s1", "block:1"))`;
fs.writeFileSync(path.join(dir, 'screen.lua'), PRETEND);
const read = (text) => execFileSync(lua, [path.join(dir, 'screen.lua')], { input: text, maxBuffer: 2e7 }).toString('utf8');

try {
  // small: all of it
  const small = '$ claude\n⏺ Bash(cd ~/repo && echo "hi")\n  ⎿  hi\n';
  assert.equal(read(small), small);

  // big (2 MB, with lines of every length, quotes and wide characters): its end, from the start of a line, 300 KB at most
  const lines = Array.from({ length: 30000 }, (_, i) => `${i} ⏺ Bash(cd ~/repo/yolasso && S="$(mktemp)" || { echo 'no'; }) ${'é'.repeat(i % 40)}`);
  const big = lines.join('\n') + '\n  ⏺ main\n  ◯ working… 1m 8s';
  assert.ok(Buffer.byteLength(big) > 1048576);
  const got = read(big);
  assert.ok(got.length > 0, 'not empty');
  assert.ok(Buffer.byteLength(got) <= 300000, 'at most 300 KB');
  assert.ok(big.endsWith(got), 'the end of it, whole');
  assert.equal(big[big.length - got.length - 1], '\n', 'from the start of a line');
  assert.ok(got.endsWith('◯ working… 1m 8s'));
  console.log('rexscreen: ok');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
