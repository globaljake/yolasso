#!/usr/bin/env node
// The Mac's copy of the phone app's conversation page, kept current the way the iPhone app keeps its own: from
// https://yolasso.app/phone/, signed. The chat (server.mjs /app/) serves the newest bundle here that checks out, else the
// one that came with the app (helpers/app).
//   node web-bundle.mjs        fetch a newer bundle, if there is one, into <data>/web/<version>/ (the app runs it at start
//                              and every few hours; <data> is YOLASSO_DATA)
// A bundle is taken only if manifest.sig is the Ed25519 signature of manifest.json's exact bytes by the key below, its
// `shell` is one this app supports, it's newer than what we have, and every file matches its size and sha256. The manifest
// and its signature are kept beside the files, and everything is checked again before it's served: a file that changed
// on disk means that bundle isn't used. Anything wrong (offline, a 404, a bad signature) keeps what we have.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SOURCE = 'https://yolasso.app/phone/';
// The public half of the key the phone's bundles are signed with (raw 32 bytes, base64): the same one the iPhone app has.
export const PUBLIC_KEY = 'Rn4EWJ09JBmA9oHcaxso00a8CPqa6WLnvI8VU2w42s0=';
// The page's contract with whatever hosts it: bundles made for another shell are ignored.
export const SHELL = 1;
const MAX_BYTES = 10_000_000, PATH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
// An Ed25519 public key from its raw 32 bytes: the fixed DER header of an SPKI, then the key.
const keyOf = (b64) => crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(b64, 'base64')]), format: 'der', type: 'spki' });

/** The manifest's bytes against its signature, then its shell, version and entries. Throws when anything is off. */
export function checkManifest(bytes, sig, { publicKey = PUBLIC_KEY, shell = SHELL, above = 0 } = {}) {
  let ok = false; try { ok = crypto.verify(null, bytes, keyOf(publicKey), Buffer.from(String(sig).trim(), 'base64')); } catch {}
  if (!ok) throw new Error('bad signature');
  const m = JSON.parse(Buffer.from(bytes).toString('utf8'));
  if (m.shell !== shell) throw new Error(`shell ${m.shell}, this app supports ${shell}`);
  if (!Number.isSafeInteger(m.version) || m.version <= above) throw new Error(`version ${m.version} is not above ${above}`);
  if (!Array.isArray(m.files)) throw new Error('no files');
  const seen = new Set(); let total = 0;
  for (const f of m.files) {
    if (typeof f?.path !== 'string' || !PATH.test(f.path) || f.path.split('/').some((c) => c === '.' || c === '..' || c.startsWith('.'))) throw new Error(`bad path ${f?.path}`);
    if (['manifest.json', 'manifest.sig'].includes(f.path) || seen.has(f.path)) throw new Error(`bad entry ${f.path}`);
    if (typeof f.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(f.sha256) || !Number.isInteger(f.size) || f.size < 0) throw new Error(`bad entry ${f.path}`);
    seen.add(f.path); total += f.size;
  }
  if (!seen.has('index.html')) throw new Error('no index.html');
  if (total > MAX_BYTES) throw new Error(`${total} bytes is over ${MAX_BYTES}`);
  return m;
}

/** One file against its manifest entry. */
export const checkFile = (entry, bytes) => bytes.length === entry.size && sha256(bytes) === entry.sha256;

/** A bundle folder on disk, checked all over again: its manifest, then every file. The manifest, or null. */
export function checkFolder(dir, opts = {}) {
  try {
    const m = checkManifest(fs.readFileSync(path.join(dir, 'manifest.json')), fs.readFileSync(path.join(dir, 'manifest.sig'), 'utf8'), opts);
    if (String(m.version) !== path.basename(dir)) return null;
    return m.files.every((f) => checkFile(f, fs.readFileSync(path.join(dir, f.path)))) ? m : null;
  } catch { return null; }
}

const versionOf = (dir) => { try { const v = JSON.parse(fs.readFileSync(path.join(dir, 'bundle.json'), 'utf8')).version; return Number.isSafeInteger(v) ? v : 0; } catch { return 0; } };

/** Which bundle to serve: the newest downloaded one that checks out and is newer than the built-in one, else the built-in.
 *  {version, dir, files: the served names}. */
export function pick(root, builtIn, opts = {}) {
  const base = versionOf(builtIn);
  const names = (() => { try { return fs.readdirSync(root); } catch { return []; } })().filter((n) => /^\d+$/.test(n) && +n > base).sort((a, b) => b - a);
  for (const n of names) {
    const m = checkFolder(path.join(root, n), opts);
    if (m) return { version: m.version, dir: path.join(root, n), files: m.files.map((f) => f.path).filter((p) => !p.includes('/')), downloaded: true };
  }
  return { version: base, dir: builtIn, files: (() => { try { return fs.readdirSync(builtIn); } catch { return []; } })(), downloaded: false };
}

/** The manifest and every file from `base`, checked, into root/<version>/. The new version, or null when there's nothing
 *  newer. Older downloads are removed once it's in. `get(url)` gives a Buffer (tests use their own). */
export async function fetchBundle(root, { base = SOURCE, above = 0, get = getHttps, ...opts } = {}) {
  const bytes = await get(new URL('manifest.json', base).href), sig = await get(new URL('manifest.sig', base).href);
  let m; try { m = checkManifest(bytes, sig.toString('utf8'), { ...opts, above }); } catch (e) { if (/not above/.test(e.message)) return null; throw e; }
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const incoming = path.join(root, `.incoming-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  try {
    for (const f of m.files) {
      const data = await get(new URL(f.path, base).href);
      if (!checkFile(f, data)) throw new Error(`${f.path} doesn't match the manifest`);
      fs.mkdirSync(path.dirname(path.join(incoming, f.path)), { recursive: true });
      fs.writeFileSync(path.join(incoming, f.path), data);
    }
    fs.writeFileSync(path.join(incoming, 'manifest.json'), bytes); fs.writeFileSync(path.join(incoming, 'manifest.sig'), sig);
    const final = path.join(root, String(m.version));
    fs.rmSync(final, { recursive: true, force: true }); fs.renameSync(incoming, final);
  } finally { fs.rmSync(incoming, { recursive: true, force: true }); }
  for (const n of fs.readdirSync(root)) if (n !== String(m.version)) fs.rmSync(path.join(root, n), { recursive: true, force: true });
  return m.version;
}

// HTTPS only, no redirects off it, never from a cache, at most MAX_BYTES.
async function getHttps(url) {
  if (!url.startsWith('https://')) throw new Error(`not https: ${url}`);
  const r = await fetch(url, { cache: 'no-store', headers: { 'cache-control': 'no-cache', 'user-agent': 'Yo Lasso' }, signal: AbortSignal.timeout(30000) });
  if (r.status !== 200 || !r.url.startsWith('https://')) throw new Error(`${path.basename(new URL(url).pathname)}: HTTP ${r.status}`);
  const b = Buffer.from(await r.arrayBuffer()); if (b.length > MAX_BYTES) throw new Error(`${url} is too big`);
  return b;
}

export const webRoot = (data = process.env.YOLASSO_DATA) => data && path.join(data, 'web');

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const root = webRoot(); if (!root) { console.error('no YOLASSO_DATA'); process.exit(2); }
  const have = pick(root, path.join(import.meta.dirname, 'app'));
  try {
    const v = await fetchBundle(root, { above: have.version });
    console.log(v ? `bundle ${v} downloaded` : `nothing newer than ${have.version}`);
  } catch (e) { console.log(`no update: ${e.message}`); }
}
