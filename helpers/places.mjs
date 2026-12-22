// Where an agent's files are: on this computer, or on another machine in your Herdr or Rex. Another machine is read over their
// connection to it (sh in terminals.mjs), so nothing has to be installed on it. Both have the same few reads:
//   read(file)               its text, or null
//   recent(dir, since, end)  files under dir ending in `end`, changed after `since` (ms): [{file, size, touched, born, head}]
//   tail(file, from, most)   its bytes from `from` on, but never more than the last `most`: {buf, start}
//   began(pid)               when a program started (ms), 0 if unknown
//   under(pid)               the programs a program started, and theirs, all the way down: [pid]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { machineOf, inRex, sh as over } from './terminals.mjs';

const run = promisify(execFile), HEAD = 4096;
const etime = (s) => { const m = s.trim().match(/^(?:(?:(\d+)-)?(\d+):)?(\d+):(\d+)$/); return m ? Date.now() - 1000 * (+(m[1] ?? 0) * 86400 + +(m[2] ?? 0) * 3600 + +m[3] * 60 + +m[4]) : 0; };

// Pure: `ps -A -o pid=,ppid=` and a pid -> every pid below it.
export const below = (ps, pid) => {
  const kids = new Map();
  for (const l of ps.split('\n')) { const [c, p] = l.trim().split(/\s+/).map(Number); if (c && p) kids.set(p, [...(kids.get(p) ?? []), c]); }
  const out = [], todo = [+pid];
  while (todo.length && out.length < 500) for (const k of kids.get(todo.shift()) ?? []) { out.push(k); todo.push(k); }
  return out;
};
const HOME = os.homedir();
const here = {
  home: async () => HOME,
  env: (k) => process.env[k],
  read: (file) => fs.promises.readFile(file, 'utf8').catch(() => null),
  async recent(dir, since, end) {
    const names = (await fs.promises.readdir(dir, { recursive: true }).catch(() => [])).filter((f) => f.endsWith(end));
    const all = await Promise.all(names.map(async (n) => {
      try {
        const file = path.join(dir, n), s = await fs.promises.stat(file); if (s.mtimeMs < since) return null;
        const fh = await fs.promises.open(file), b = Buffer.alloc(HEAD);
        try { return { file, size: s.size, touched: s.mtimeMs, born: s.birthtimeMs, head: b.toString('utf8', 0, (await fh.read(b, 0, HEAD, 0)).bytesRead) }; } finally { await fh.close(); }
      } catch { return null; }
    }));
    return all.filter(Boolean);
  },
  async tail(file, from, most) {
    const fh = await fs.promises.open(file);
    try {
      const { size } = await fh.stat(), start = Math.max(0, Math.min(from, size), size - most), buf = Buffer.alloc(size - start);
      await fh.read(buf, 0, buf.length, start);
      return { buf, start };
    } finally { await fh.close(); }
  },
  has: (file, words) => run('grep', ['-qE', words, file]).then(() => true, () => false),
  began: async (pid) => etime((await run('ps', ['-o', 'etime=', '-p', String(pid)]).catch(() => ({ stdout: '' }))).stdout),
  under: async (pid) => below((await run('ps', ['-A', '-o', 'pid=,ppid=']).catch(() => ({ stdout: '' }))).stdout, pid),
};

// find's -mmin is in whole minutes, so the exact time is checked again here.
const RECENT = `find "$1" -type f -name "*$2" -mmin "-$3" 2>/dev/null | while IFS= read -r f; do
  s=$(stat -c '%s %Y %W' "$f" 2>/dev/null || stat -f '%z %m %B' "$f") || continue
  printf '%s\\t%s\\t%s\\n' "$s" "$(head -c ${HEAD} "$f" | base64 | tr -d '\\n')" "$f"; done`;
const TAIL = `s=$(($(wc -c < "$1"))) || exit 1; a=$2; m=$((s-$3)); [ $a -lt $m ] && a=$m; [ $a -gt $s ] && a=$s
echo "$s $a"; [ $a -ge $s ] || tail -c +$((a+1)) "$1" | head -c $((s-a))`;
function there(address) {
  const sh = (script, ...args) => over(address, script, ...args);
  let home; const kept = new Map();      // file -> {buf, start}: what we have of it already, so only new bytes travel
  return {
    home: () => (home ??= sh('printf %s "$HOME"').then(String).catch((e) => { home = null; throw e; })),
    env: () => undefined,
    read: (file) => sh('cat "$1"', file).then(String, () => null),
    async recent(dir, since, end) {
      const out = String(await sh(RECENT, dir, end, Math.ceil((Date.now() - since) / 60000) + 1).catch(() => ''));
      return out.split('\n').filter(Boolean).map((l) => {
        const [nums, head, ...name] = l.split('\t'), [size, touched, born] = nums.split(' ').map(Number);
        return { file: name.join('\t'), size, touched: touched * 1000, born: born * 1000, head: Buffer.from(head, 'base64').toString('utf8') };
      }).filter((f) => f.touched + 1000 > since);
    },
    async tail(file, from, most) {
      const ask = async (at) => { const out = await sh(TAIL, file, at, most), nl = out.indexOf(10), [size, start] = String(out.subarray(0, nl)).split(' ').map(Number); return { size, start, buf: out.subarray(nl + 1) }; };
      const have = kept.get(file), end = have && have.start + have.buf.length;
      let got = await ask(have ? end : from);
      const want = Math.max(0, Math.min(from, got.size), got.size - most);
      if (have && got.start === end && got.size >= end && have.start <= want) got = { ...got, start: have.start, buf: Buffer.concat([have.buf, got.buf]) };
      else if (have) got = await ask(from);
      const cut = Math.max(0, got.buf.length - most), all = { start: got.start + cut, buf: got.buf.subarray(cut) };
      kept.delete(file); kept.set(file, all); if (kept.size > 30) kept.delete(kept.keys().next().value);
      const skip = Math.max(0, Math.min(from, got.size) - all.start);
      return { buf: all.buf.subarray(skip), start: all.start + skip };
    },
    has: (file, words) => sh('grep -qE "$1" "$2" && echo yes', words, file).then((b) => String(b).trim() === 'yes', () => false),
    began: async (pid) => etime(String(await sh('ps -o etime= -p "$1"', pid).catch(() => ''))),
    under: async (pid) => below(String(await sh('ps -A -o pid=,ppid=').catch(() => '')), pid),
  };
}
const places = new Map([['', here]]);
export function placeFor(address) {
  const m = machineOf(address), key = m && (inRex(address) ? 'rex/' : '') + m; if (!places.has(key)) places.set(key, there(address));
  return places.get(key);
}
