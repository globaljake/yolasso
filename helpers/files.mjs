// Files you send from your phone: photos, videos, PDFs, anything. They're kept on this computer for 30 days, in the folder the
// server keeps its files in (YOLASSO_DATA), one folder a day:
//   attachments/<YYYY-MM-DD>/<id>-<name>          what you sent. id: 12 random letters, digits, - and _
//   attachments/<YYYY-MM-DD>/<id>.json            what it is: {id, name, type, size, kind, file, at, jpeg?, poster?, stills?, duration?, ready}
//   attachments/<YYYY-MM-DD>/<id>-<name>.jpg      a HEIC photo as a JPEG, for agents and pages that can't read HEIC
//   attachments/<YYYY-MM-DD>/<id>-poster.jpg, <id>-frame-1.jpg …   a video's poster, and up to 4 stills spread over it
// The agent gets their paths in one line after your words: "(Attached: <path>, <video path> (stills: <p1>, <p2>))". The same
// line, read back from its chat, is the files in the conversation (attachedIn).
//
// Shape: small pure functions (names, kinds, the line) and a thin effectful shell (saving, looking up, pictures, clean-up).
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
// No size limit: a file goes straight to disk as it comes in, never whole in memory. The only limit is this computer's free
// room: a file that wouldn't leave SPARE free is turned away (TOO_BIG), at once from its length, or when it gets there.
export const MOST = 10, DAYS = 30, SPARE = 256 * 1024 * 1024;
export const TOO_BIG = 'Not enough room on your computer for that file';

// ---- pure ------------------------------------------------------------------------------------------------------

const TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff', tiff: 'image/tiff', bmp: 'image/bmp', svg: 'image/svg+xml',
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm', '3gp': 'video/3gpp',
  pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', html: 'text/html', zip: 'application/zip',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  rtf: 'application/rtf', pages: 'application/vnd.apple.pages', numbers: 'application/vnd.apple.numbers', key: 'application/vnd.apple.keynote',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac',
};
const EXTS = Object.fromEntries(Object.entries(TYPES).reverse().map(([e, t]) => [t, e]));      // a type's usual extension: the first one listed
EXTS['image/jpeg'] = 'jpg';
const IMAGES = /^(jpe?g|png|gif|webp|heic|heif|tiff?|bmp|svg)$/, VIDEOS = /^(mp4|mov|m4v|webm|3gp)$/;
export const extOf = (name) => (String(name).match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? '').toLowerCase();
// The type the phone said, if it looks like one; else from the name.
export const typeFor = (name, type) => (/^[\w.+-]+\/[\w.+-]+$/.test(type ?? '') && type !== 'application/octet-stream' ? type.toLowerCase() : TYPES[extOf(name)] ?? 'application/octet-stream');
// image | video | pdf | file: from the type, then the name.
export const kindOf = (type, name) => {
  if (/^image\//.test(type)) return 'image'; if (/^video\//.test(type)) return 'video'; if (type === 'application/pdf') return 'pdf';
  const e = extOf(name); return IMAGES.test(e) ? 'image' : VIDEOS.test(e) ? 'video' : e === 'pdf' ? 'pdf' : 'file';
};
// A name that's safe in a path and in the line: letters, digits, space, dot, dash and underscore. Its extension is kept, or
// guessed from the type.
export const safeName = (name, type) => {
  let n = String(name ?? '').normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[ .-]+|[ .]+$/g, '');
  const own = n.match(/\.([a-z0-9]{1,8})$/i)?.[1], e = own ?? EXTS[type] ?? '', base = own ? n.slice(0, -(own.length + 1)) : n;
  return `${base.slice(0, 80).trim() || 'file'}${e ? '.' + e : ''}`;
};
export const newId = () => crypto.randomBytes(9).toString('base64url');
export const isId = (id) => /^[A-Za-z0-9_-]{12}$/.test(id ?? '');
const day = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

// The line the agent gets: [{path, stills}] -> "(Attached: a, b (stills: c, d))". After your words, with a blank line.
export const attachedLine = (files) => `(Attached: ${files.map((f) => (f.stills?.length ? `${f.path} (stills: ${f.stills.join(', ')})` : f.path)).join(', ')})`;
export const withFiles = (words, line) => [words, line].filter(Boolean).join('\n\n');
// Text -> the text without our line, and the paths in it, in order (stills left out). Only paths in an attachments folder count.
const LINE = /(^|\s+)\(Attached: ((?:[^()\n]|\([^()\n]*\))+)\)(?=[ \t]*(?:\n|$|<\/))/;
const OURS = /\/attachments\/\d{4}-\d{2}-\d{2}\/([A-Za-z0-9_-]{12})-([^/]+)$/;
export const pathsIn = (text) => {
  const m = String(text).match(LINE); if (!m) return { text, paths: [] };
  const paths = m[2].replace(/ \(stills: [^()]*\)/g, '').split(/, (?=[/~])/).map((p) => p.trim());
  return paths.length && paths.every((p) => OURS.test(p)) ? { text: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).trim(), paths } : { text, paths: [] };
};
// A path in the line -> a file in the conversation: what this computer knows of it, or only its name from the path.
export const fileOf = (p, known = meta) => {
  const [, id, rest] = p.match(OURS), m = known(id);
  if (m) return { id, name: m.name, kind: m.kind, type: m.type, size: m.size, ...(m.duration && { duration: m.duration }) };
  const name = rest.replace(/^(poster|frame-\d)\.jpg$/, 'video.jpg'), type = typeFor(name);
  return { id, name, kind: kindOf(type, name), type, size: 0 };
};
export const attachedIn = (text, known = meta) => { const { text: t, paths } = pathsIn(text); return { text: t, files: paths.map((p) => fileOf(p, known)) }; };

// Range: "bytes=a-b" -> {start, end}, null for the whole file, false when it can't be met.
export const rangeOf = (h, size) => {
  const m = /^bytes=(\d*)-(\d*)$/.exec(h ?? ''); if (!m || (!m[1] && !m[2])) return null;
  let start = m[1] ? +m[1] : Math.max(0, size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  return start > end || start >= size ? false : { start, end };
};

// An MP4 or MOV's length in seconds, from its mvhd box: no program needed. 0 when it can't tell.
export function mp4Seconds(file) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return 0; }
  try {
    const size = fs.fstatSync(fd).size, b = Buffer.alloc(32), read = (at, n) => fs.readSync(fd, b, 0, n, at);
    const walk = (from, to) => {
      for (let at = from; at + 8 <= to;) {
        if (read(at, 16) < 8) return 0; let n = b.readUInt32BE(0), head = 8; const type = b.toString('latin1', 4, 8);
        if (n === 1) { n = Number(b.readBigUInt64BE(8)); head = 16; } else if (n === 0) n = to - at; if (n < head) return 0;
        if (type === 'moov') return walk(at + head, at + n);
        if (type === 'mvhd') { read(at + head, 32); const v1 = b[0] === 1, scale = b.readUInt32BE(v1 ? 20 : 12), d = v1 ? Number(b.readBigUInt64BE(24)) : b.readUInt32BE(16); return scale ? d / scale : 0; }
        at += n;
      }
      return 0;
    };
    return walk(0, size);
  } catch { return 0; } finally { fs.closeSync(fd); }
}

// ---- effects ---------------------------------------------------------------------------------------------------

export const folder = () => path.join(process.env.YOLASSO_DATA || '.', 'attachments');
const PATH = `${process.env.PATH ?? ''}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin`;
const tool = (cmd, args, ms = 30000) => run(cmd, args, { timeout: ms, env: { ...process.env, PATH } });
const has = async (cmd) => (await run('/bin/sh', ['-c', 'command -v "$1"', 'sh', cmd], { env: { ...process.env, PATH } }).then(() => true, () => false));
const writeMeta = (m) => { const f = path.join(path.dirname(m.file), `${m.id}.json`); fs.writeFileSync(f + '.new', JSON.stringify(m)); fs.renameSync(f + '.new', f); };

// One file's notes, by id; null when it isn't on this computer. Read once (and again when a video's pictures are in).
const known = new Map();
export function meta(id) {
  if (!isId(id)) return null; const had = known.get(id); if (had && had.ready !== false) return had;
  let days = []; try { days = fs.readdirSync(folder()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse(); } catch {}
  for (const d of days) {
    try { const m = JSON.parse(fs.readFileSync(path.join(folder(), d, `${id}.json`), 'utf8')); known.set(id, m); if (known.size > 500) known.delete(known.keys().next().value); return m; } catch {}
  }
  return null;
}

// The room left for files here, in bytes, past SPARE (Infinity when it can't tell).
export function room() {
  let at = folder(); while (!fs.existsSync(at) && path.dirname(at) !== at) at = path.dirname(at);
  try { const s = fs.statfsSync(at); return s.bavail * s.bsize - SPARE; } catch { return Infinity; }
}
// Saves what's coming in as a file, a piece at a time (only a piece is ever in memory). When the computer runs out of room it
// stops and throws {big: true}, and nothing is kept. A HEIC photo gets its JPEG before this answers; a video's poster and stills
// come after (meta(id).ready).
export async function save(input, name, type) {
  const id = newId(), dir = path.join(folder(), day()), safe = safeName(name, type), file = path.join(dir, `${id}-${safe}`), part = path.join(dir, `.${id}.part`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const full = () => Object.assign(new Error(TOO_BIG), { big: true });
  const out = fs.createWriteStream(part, { mode: 0o600 }); let size = 0, left = room(), failed = null;
  out.on('error', (e) => { failed = e; });      // its error comes in save's own way
  try {
    for await (const c of input) {
      size += c.length;
      if (size > left) { left = size + room(); if (size > left) throw full(); }      // the room is looked at again before saying no
      if (failed) throw failed;
      if (!out.write(c)) await new Promise((r) => { const go = () => { out.off('drain', go); out.off('error', go); r(); }; out.on('drain', go); out.on('error', go); });
    }
    await new Promise((ok, no) => out.end((e) => (e ? no(e) : ok())));
    if (failed) throw failed;
    if (input.aborted || input.readableAborted) throw new Error('cut off');
  } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e?.code === 'ENOSPC' ? full() : e; }
  fs.renameSync(part, file);
  return keep(id, file, safe, type, size);
}
// A file already on this computer, dropped on the Mac's bar: a copy goes in the attachments folder, so from here on it's like one
// from the phone (the agent gets it the same way, and it's still there if the original is moved). On APFS the copy is a clone:
// instant, and it takes no room. `as`: the name it gets (a live call's frame: call.mjs), else its own.
export async function add(from, as = path.basename(from)) {
  const st = fs.statSync(from); if (!st.isFile()) throw new Error("Folders can't go yet. Drop the files in it instead.");
  const id = newId(), dir = path.join(folder(), day()), type = typeFor(as), safe = safeName(as, type), file = path.join(dir, `${id}-${safe}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  await fs.promises.copyFile(from, file, fs.constants.COPYFILE_FICLONE).catch((e) => { fs.rmSync(file, { force: true }); throw e.code === 'ENOSPC' ? new Error(TOO_BIG) : e; });
  return keep(id, file, safe, type, st.size);
}
// Its notes, and what it needs: a HEIC photo its JPEG at once, a video its poster and stills after (meta(id).ready).
async function keep(id, file, safe, type, size) {
  const kind = kindOf(type, safe), m = { id, name: safe, type, size, kind, file, at: Date.now(), ready: kind !== 'video' };
  if (/^image\/hei[cf]$/.test(type) || /^hei[cf]$/.test(extOf(safe))) m.jpeg = await jpeg(file, `${file}.jpg`);
  writeMeta(m); known.set(id, m);
  if (kind === 'video') pictures(m).catch(() => {}).finally(() => { m.ready = true; writeMeta(m); known.set(id, m); });
  return m;
}
// A HEIC photo as a JPEG beside it: its path, or undefined when there's no way here.
async function jpeg(from, to) {
  try { if (process.platform === 'darwin') await tool('/usr/bin/sips', ['-s', 'format', 'jpeg', from, '--out', to], 15000); else if (await has('heif-convert')) await tool('heif-convert', [from, to], 15000); else return; } catch { return; }
  return fs.existsSync(to) ? to : undefined;
}
// A video's length, poster and stills. With ffmpeg: a poster near the start and up to 4 stills spread over it. Without it on a
// Mac, Quick Look's picture of it is the poster, and the only still.
async function pictures(m) {
  const dir = path.dirname(m.file), at = (n) => path.join(dir, `${m.id}-${n}.jpg`);
  m.duration = (await has('ffprobe') && +(await tool('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', m.file], 15000).catch(() => ({ stdout: '' }))).stdout.trim()) || mp4Seconds(m.file) || undefined;
  if (await has('ffmpeg')) {
    const grab = (t, to) => tool('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', m.file, '-frames:v', '1', '-vf', "scale='min(1280,iw)':-2", '-q:v', '3', '-y', to]).then(() => fs.existsSync(to) && to, () => false);
    const d = m.duration ?? 0;
    m.poster = await grab(Math.min(1, d / 10), at('poster')) || undefined; writeMeta(m);
    const n = d >= 2 ? 4 : d > 0 ? 1 : 0, stills = [];
    for (let i = 0; i < n; i++) { const s = await grab((d * (i + 0.5) / n).toFixed(2), at(`frame-${i + 1}`)); if (s) stills.push(s); }
    m.stills = stills.length ? stills : m.poster ? [m.poster] : [];
  } else if (process.platform === 'darwin') {
    const tmp = fs.mkdtempSync(path.join(dir, '.ql-'));
    try {
      await tool('/usr/bin/qlmanage', ['-t', '-s', '1280', '-o', tmp, m.file], 20000).catch(() => {});
      const png = fs.readdirSync(tmp).find((f) => f.endsWith('.png'));
      if (png) m.poster = await jpeg(path.join(tmp, png), at('poster'));
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    m.stills = m.poster ? [m.poster] : [];
  }
}
// The picture to show for it: a video's poster, a HEIC photo's JPEG, a photo itself. Null when there's none (yet).
export const thumbOf = (m) => (m.kind === 'video' ? m.poster : m.kind === 'image' ? m.jpeg ?? (/^image\/hei[cf]$/.test(m.type) ? null : m.file) : null) ?? null;
// Days older than 30 go, when the server starts.
export function clean(now = Date.now()) {
  let days = []; try { days = fs.readdirSync(folder()); } catch { return; }
  for (const d of days) if (/^\d{4}-\d{2}-\d{2}$/.test(d) && now - new Date(`${d}T00:00:00`).getTime() > (DAYS + 1) * 86400e3) fs.rmSync(path.join(folder(), d), { recursive: true, force: true });
}
// Waits up to `ms` for a video's poster and stills, then gives what there is.
export async function ready(id, ms = 8000) {
  for (const until = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 250))) { const m = meta(id); if (!m || m.ready !== false || Date.now() > until) return m; }
}

// For the Mac app, files dropped on it:  node files.mjs add <path>…
// One line each as it's in, {id, name, kind, type, size} or {error, name}. It ends once a video's poster and stills are made.
if (import.meta.main && process.argv[2] === 'add') {
  for (const p of process.argv.slice(3)) {
    const m = await add(p).catch((e) => ({ error: e.code === 'ENOENT' ? "That file isn't there anymore." : e.message }));
    console.log(JSON.stringify(m.error ? { error: m.error, name: path.basename(p) } : { id: m.id, name: m.name, kind: m.kind, type: m.type, size: m.size }));
  }
}
