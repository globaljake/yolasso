// The iPhone app's side of the port protocol (src/Protocol.elm). Inside the app every message Elm sends goes to the native
// YoLasso plugin (ios/App/App/Lasso/YoLassoPlugin.swift), and what it tells comes back to Elm unchanged: the same JSON as
// `wire` in ports.js. Only `edit.focus`, `edit.phrase` and `feed.follow` stay here (it's the page's own caret), and
// uploads (the File is the page's: web/files.js copies it into the app, which sends it from there; an older app gets it
// through its yolasso-net scheme in one piece). In a browser none of this runs.
//
// Also here: where the page's lasso is, so the native talk button sits right over it (the page's own is hidden, and keeps
// its place in the layout), and hidden while a sheet covers the bottom bar (or Go live's call screen: src/Call.elm); the
// answer sheet's own lasso gets it instead.

import { editFocus, editPhrase } from './editable.js';
import { follow } from './pin.js';
import { makeFiles } from './files.js';

export const isNative = () => !!globalThis.Capacitor?.isNativePlatform?.();

// Capacitor's plugin object is a proxy that answers every name, `then` too: never return it from an async function or
// await it, or `await` calls `then()` on it and the call is "not implemented".
let plugin = null;
/** The YoLasso plugin, once `boot` has loaded it (null in a browser). For custom elements that talk to the app themselves
 * (web/emoji.js). */
export const nativePlugin = () => plugin;
async function loadPlugin() {
  if (plugin) return;
  if (!globalThis.capacitorExports) {
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'capacitor.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
  }
  plugin = globalThis.capacitorExports.registerPlugin('YoLasso');
}

// Elm's flags, from the app: the server is the app's own `yolasso-net://here`, and no key (it stays in the Keychain).
// Added here for the settings sheet's version line: this page's bundle.json (`live` in a downloaded bundle) and the
// phone's offset from UTC. The app's own `version` and `build` come with `boot` from the build after 20.
export async function boot() {
  document.documentElement.classList.add('native');
  await loadPlugin();
  const [flags, bundle] = await Promise.all([plugin.boot(), bundleInfo()]);
  demo = !!flags.demo;
  diskUploads = flags.uploadsFromDisk === true;   // build 31 on: the app sends files from disk (Net.swift `Uploads`)
  const fromApp = flags.saved ?? {};
  const page = demo ? {} : Object.fromEntries(PAGE_KEPT.filter((k) => !(k in fromApp)).map((k) => [k, pageKept(k)]).filter(([, v]) => v !== null));
  return { ...flags, saved: { ...page, ...fromApp }, bundle, utcOffset: -new Date().getTimezoneOffset() };
}

// Kept twice: the app's `store` takes only the names it knows (YoLassoPlugin.swift `kept`), and reactions came after
// builds 20 and 21 (build 22 keeps them). So they go to the app, which keeps them if it can, and to this page's own
// storage too, by the same name as in a browser. At boot the app's saved value wins; the page's is the fallback (an older
// build, or the first boot on a newer one). The demo keeps nothing, as in the app.
// `replies` (Settings › Notifications › An agent replies) came with no build at all: the page alone keeps it.
const PAGE_KEPT = ['reactions', 'replies', 'quick'];
let demo = false;
let diskUploads = false;
const DEMO_LIMIT = 100 * 1024 * 1024;   // the demo's pretend computer keeps files in memory (Demo.swift)
function pageKept(key) {
  try { const v = localStorage.getItem('yl.' + key); return v === null ? null : JSON.parse(v); } catch { return null; }
}
function pageKeep(key, value) {
  if (demo) return;
  try { localStorage.setItem('yl.' + key, JSON.stringify(value)); } catch {}
}

// The loaded web bundle's bundle.json, or null (bundles published before it was there have none).
async function bundleInfo() {
  try {
    const r = await fetch('bundle.json', { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

// Synchronous, right after Elm starts, so not even the first message (the lasso's colour) is missed: `boot` has already
// loaded the plugin.
export function connectNative(app, boxNow = () => {}) {
  const yl = plugin;
  let n = 0;   // Capacitor may run two calls out of order (audio.play before its audio.load): the app puts them back in order
  const tell = (m) => app.ports.fromHost.send(m);
  const post = (m) => yl.post({ ...m, n: n++ }).catch((e) => console.warn('yolasso native', m.t, e));
  // An app without `uploadsFromDisk` (before build 31) never hears `upload.send`: the bytes go the old way.
  const files = makeFiles(tell, { native: true, disk: diskUploads && !demo, post, limit: demo ? DEMO_LIMIT : 0 });
  yl.addListener('fromHost', (m) => {
    if (m?.t === 'upload.sent' || m?.t === 'upload.answer') return files.fromApp(m);
    if (m?.t === 'press.down' || m?.t === 'press.up') boxNow();   // the native send button: what the box has now (ports.js)
    tell(m);
  });
  app.ports.toHost.subscribe((list) => (Array.isArray(list) ? list : [list]).forEach((m) => {   // one update's, in order
    if (m.t === 'edit.focus') return editFocus();
    if (m.t === 'edit.phrase') return editPhrase(m);
    if (m.t === 'feed.follow') return follow(m.on);
    if (m.t === 'store' && PAGE_KEPT.includes(m.key)) pageKeep(m.key, m.value);   // and on to the app, below
    if (m.t === 'upload.start') return files.start(m.id, m.url, m.file);
    if (m.t === 'upload.stop') return files.stop(m.id);
    // the File can't cross to the app: the page shares its own copy, else the app fetches the file and shares that
    if (m.t === 'file.share') return files.share(m, (f) => post({ t: 'file.share', url: f.url, name: f.name, type: f.type }));
    post(m);
  }));
  place(yl);
  // Elm is up: the app keeps this web bundle (a downloaded one that never says so is rolled back).
  yl.ready().catch(() => {});
}


// Where the native button goes must follow the page's button wherever it moves, or the button you see is not over the bar
// (the keyboard came up, the box grew) and a tap there can miss it until something else moves it again. So it's measured on
// every change to the page (the <html> too: its `keys` class tightens the bar for the keyboard), on every resize and scroll
// of the page or what's visible of it, when the text box gains or loses the focus, and every quarter second as well, for
// whatever moves it with none of those (WebKit scrolling the page for the keyboard, then put back). Measured in the page's
// own coordinates (with any scroll the page is about to have put back added in): the page never scrolls as a whole
// (web/pin.js, Shell.swift), so that's where the bar is. A place is told again a little after it changes, once things have
// settled, so a move told mid-way is never the last word.
function place(yl) {
  let last = '', queued = false, settle = 0, force = false;
  const tell = () => {
    queued = false;
    // the answer sheet has a talk button of its own: the native one goes there while it's open
    const inSheet = document.querySelector('#sheet .lasso'), b = inSheet ?? document.querySelector('.lasso'), r = b?.getBoundingClientRect();
    const shown = !!b && (inSheet || !document.querySelector('#sheet')) && !document.querySelector('#peek, #viewer, #dropzone, #call') && r.width > 0;
    const at = shown ? { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height, shown } : { shown: false };
    const key = JSON.stringify(at), moved = key !== last;
    if (!moved && !force) return;
    last = key; force = false;
    yl.place(at).catch(() => { last = ''; });      // not placed: told again at the next look
    if (moved) { clearTimeout(settle); settle = setTimeout(again, 350); }
  };
  const soon = () => { if (!queued) { queued = true; requestAnimationFrame(tell); } };
  const again = () => { force = true; soon(); };      // the same place, told again
  new MutationObserver(soon).observe(document.documentElement, { childList: true, subtree: true, attributes: true });
  addEventListener('resize', soon); addEventListener('scroll', soon, { passive: true });
  addEventListener('transitionend', soon);      // a sheet slides up: its button moves with it
  globalThis.visualViewport?.addEventListener('resize', soon); globalThis.visualViewport?.addEventListener('scroll', soon);
  document.addEventListener('focusin', () => { soon(); setTimeout(again, 400); });
  document.addEventListener('focusout', () => { soon(); setTimeout(again, 400); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) again(); });
  setInterval(() => { if (!document.hidden) soon(); }, 250);
  soon();
}
