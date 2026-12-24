// Checks the chat page's own updates (helpers/web-bundle.mjs) and what the page server then serves at /app/:
//   node checks/webbundle.mjs
// With a test key: a good signature is taken, a bad one, a file that doesn't match its hash, another shell and an older
// version are not, nothing is left behind from those, a file changed on disk afterwards means that bundle isn't served,
// and without a download it's the built-in one. Then the server with a bundle in its data folder, and (online only) the
// live bundle from yolasso.app with the app's real key.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { checkManifest, fetchBundle, pick, PUBLIC_KEY } from '../helpers/web-bundle.mjs';

const repo = new URL('..', import.meta.url).pathname, builtIn = path.join(repo, 'helpers/app');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'yolasso-web-')), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const testKey = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64'), opts = { publicKey: testKey };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
// A bundle as the phone's publish makes one: its files, a manifest, the manifest's signature. `get` serves it.
function bundle(version, { shell = 1, files = { 'index.html': '<html>new page</html>', 'main.js': 'console.log(1)', 'bundle.json': JSON.stringify({ version, shell: 1 }) }, key = privateKey } = {}) {
  const site = Object.fromEntries(Object.entries(files).map(([p, b]) => [p, Buffer.from(b)]));
  const manifest = Buffer.from(JSON.stringify({ version, shell, files: Object.entries(site).map(([p, b]) => ({ path: p, sha256: sha(b), size: b.length })) }, null, 1));
  site['manifest.json'] = manifest; site['manifest.sig'] = Buffer.from(crypto.sign(null, manifest, key).toString('base64'));
  return { site, get: async (url) => { const b = site[new URL(url).pathname.slice(1)]; if (!b) throw new Error('404 ' + url); return b; } };
}
const base = 'https://test.invalid/';
let failed = false;
const check = async (name, f) => { try { await f(); console.log('✓', name); } catch (e) { failed = true; console.log('✗', name, '\n ', e.message.split('\n').join('\n  ')); } };
const ls = (d) => { try { return fs.readdirSync(d).sort(); } catch { return []; } };
const builtInVersion = JSON.parse(fs.readFileSync(path.join(builtIn, 'bundle.json'), 'utf8')).version;

try {
  await check('a good signature is taken, with its manifest kept beside it, and served from then on', async () => {
    const root = path.join(HOME, 'good'), b = bundle(builtInVersion + 1);
    assert.equal(await fetchBundle(root, { base, get: b.get, ...opts }), builtInVersion + 1);
    assert.deepEqual(ls(path.join(root, String(builtInVersion + 1))), ['bundle.json', 'index.html', 'main.js', 'manifest.json', 'manifest.sig']);
    const p = pick(root, builtIn, opts); assert.equal(p.version, builtInVersion + 1); assert.ok(p.downloaded);
    assert.equal(await fetchBundle(root, { base, get: b.get, above: builtInVersion + 1, ...opts }), null, 'nothing newer');
    const b2 = bundle(builtInVersion + 2); assert.equal(await fetchBundle(root, { base, get: b2.get, ...opts }), builtInVersion + 2);
    assert.deepEqual(ls(root), [String(builtInVersion + 2)], 'only the newest is kept');
  });
  await check('a bad signature: refused, nothing written', async () => {
    const root = path.join(HOME, 'badsig'), other = crypto.generateKeyPairSync('ed25519').privateKey;
    await assert.rejects(fetchBundle(root, { base, get: bundle(builtInVersion + 1, { key: other }).get, ...opts }), /bad signature/);
    const b = bundle(builtInVersion + 1); b.site['manifest.json'] = Buffer.from(b.site['manifest.json'].toString().replace('"shell": 1', '"shell":1'));
    await assert.rejects(fetchBundle(root, { base, get: b.get, ...opts }), /bad signature/, 'the exact bytes are signed');
    b.site['manifest.sig'] = Buffer.from('not base64 at all!'); await assert.rejects(fetchBundle(root, { base, get: b.get, ...opts }), /bad signature/);
    await assert.rejects(fetchBundle(root, { base, get: bundle(builtInVersion + 1).get }), /bad signature/, 'the real key never signed a test bundle');
    assert.deepEqual(ls(root), []);
  });
  await check('a file that doesn\'t match its hash: refused, nothing left', async () => {
    const root = path.join(HOME, 'badhash'), b = bundle(builtInVersion + 1); b.site['main.js'] = Buffer.from('console.log(2)');
    await assert.rejects(fetchBundle(root, { base, get: b.get, ...opts }), /main.js doesn't match/);
    assert.deepEqual(ls(root), [], 'no half-made folder');
    assert.equal(pick(root, builtIn, opts).dir, builtIn);
  });
  await check('another shell, an older version, a path out of the bundle: not taken', async () => {
    assert.throws(() => checkManifest(bundle(builtInVersion + 1, { shell: 2 }).site['manifest.json'], bundle(builtInVersion + 1, { shell: 2 }).site['manifest.sig'], opts), /shell 2/);
    const old = bundle(5); assert.equal(await fetchBundle(path.join(HOME, 'old'), { base, get: old.get, above: builtInVersion, ...opts }), null);
    for (const bad of ['../x.js', '.incoming/x.js', 'a//b.js', '/abs.js', 'manifest.sig']) {
      const b = bundle(builtInVersion + 1, { files: { 'index.html': 'x', [bad]: 'y' } });
      assert.throws(() => checkManifest(b.site['manifest.json'], b.site['manifest.sig'], opts), /bad (path|entry)/, bad);
    }
  });
  await check('the fallback: the built-in bundle without a download, or when a downloaded file changed on disk', async () => {
    assert.equal(pick(path.join(HOME, 'none'), builtIn, opts).dir, builtIn);
    assert.equal(pick(path.join(HOME, 'none'), builtIn, opts).version, builtInVersion);
    const root = path.join(HOME, 'changed'), v = builtInVersion + 1; await fetchBundle(root, { base, get: bundle(v).get, ...opts });
    fs.appendFileSync(path.join(root, String(v), 'main.js'), ';alert(1)');
    assert.equal(pick(root, builtIn, opts).dir, builtIn);
    const r2 = path.join(HOME, 'renamed'); await fetchBundle(r2, { base, get: bundle(v).get, ...opts }); fs.renameSync(path.join(r2, String(v)), path.join(r2, String(v + 9)));
    assert.equal(pick(r2, builtIn, opts).dir, builtIn, 'a folder must be named for its signed version');
    const r3 = path.join(HOME, 'older'); await fetchBundle(r3, { base, get: bundle(builtInVersion - 1).get, ...opts });
    assert.equal(pick(r3, builtIn, opts).dir, builtIn, 'a download older than the built-in one');
  });

  // The page server, with a data folder that has a download in it.
  const data = path.join(HOME, 'data'), PORT = 19700 + Math.floor(Math.random() * 200); fs.mkdirSync(data);
  const live = await fetchBundle(path.join(data, 'web'), {}).catch((e) => { console.log('- the live bundle: offline? ' + e.message); return null; });
  const server = spawn(process.execPath, [path.join(repo, 'helpers/server.mjs'), PORT, path.join(data, 'phone.key')], { env: { HOME, TMPDIR: os.tmpdir(), PATH: '/usr/bin:/bin' }, stdio: 'ignore' });
  const ask = (p) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port: PORT, path: p }, async (res) => { let b = ''; for await (const c of res.setEncoding('utf8')) b += c; ok({ code: res.statusCode, body: b }); }).on('error', no));
  try {
    for (let i = 0; i < 50 && !(await ask('/ping').catch(() => null)); i++) await sleep(100);
    const served = async () => JSON.parse((await ask('/app/bundle.json')).body).version;
    if (live) await check(`the server: the live bundle ${live}, checked with the app's key, at /app/`, async () => {
      assert.ok(PUBLIC_KEY);
      assert.equal((await ask('/app/?mac=1')).code, 200); assert.equal(await served(), live);
      for (const p of ['/app/manifest.json', '/app/manifest.sig', '/app/capacitor.js', '/app/.incoming', '/app/nope.js']) assert.equal((await ask(p)).code, 404, p);
      assert.equal((await ask('/app/mac.js')).code, 200);
    });
    await check('the server: a download changed on disk goes back to the built-in one at the next page load', async () => {
      for (const d of ls(path.join(data, 'web'))) fs.appendFileSync(path.join(data, 'web', d, 'index.html'), '<script>alert(1)</script>');
      const page = await ask('/app/?mac=1'); assert.equal(page.code, 200); assert.doesNotMatch(page.body, /alert/);
      assert.equal(await served(), builtInVersion);
    });
  } finally { server.kill(); await sleep(100); }
} finally { fs.rmSync(HOME, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
