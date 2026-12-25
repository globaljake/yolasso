// Checks the phone page (helpers/phone.html) in WebKit, the engine of the iPhone's browser: talking, fixing your words, sending,
// files and photos, talk back, what you can select and copy, the links, and that the conversation stands still while you select. The server is pretend, the window is far off the screen, and it never
// touches the clipboard, the microphone or the sound.
//   mkdir -p .build/w && swiftc -swift-version 5 -parse-as-library checks/phonepage.swift -o .build/w/phonepage && .build/w/phonepage [folder]
// With a folder, it also puts pictures of going to your other computers there.
import AppKit
import WebKit

let server = """
const X = 'https://example.com/a/b', bot = (text) => ({ kind: 'say', text }), you = (text) => ({ kind: 'you', text });
window.S = { items: [you('Where is it? ' + X), bot(`**Here** it is: [the page](${X}?a=1&b=2), or ${X}.`)], watch: [], text: 'line one ' + X, sent: [], sends: [], tts: [], recs: [], running: [], long: 30, copied: [], sid: 'c1', events: [] };
// The sound engine, as iOS has it: it can be running, suspended (resume() may never answer: S.stuck) or closed. Sounds end by
// themselves after S.long ms, unless S.mute (an iPhone that never says so).
window.AudioContext = class {
  constructor() { (S.ctxs ??= []).push(this); this.state = S.startAs ?? 'running'; this.currentTime = 0; this.destination = {}; }
  resume() { return S.stuck ? new Promise(() => {}) : ((this.state = this.state === 'closed' ? 'closed' : 'running'), Promise.resolve()); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); } close() { this.state = 'closed'; return Promise.resolve(); }
  createBuffer() { return { duration: 0 }; } decodeAudioData(b) { return Promise.resolve(typeof b === 'string' && b.startsWith('/sounds/cue-') ? { duration: .3, cue: b.slice(12, -4) } : { duration: S.long / 1000 }); }
  createBufferSource() { return { connect() {}, stop() { this.stopped = true; }, start() { if (this.buffer?.cue) return void (S.cues ??= []).push(this.buffer.cue); S.played = (S.played ?? 0) + 1; if (!S.mute) this.t = setTimeout(() => this.onended?.(), S.long); } }; }
  createOscillator() { return { frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x) => x, start() {}, stop() {} }; }
  createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x) => x }; }
  createAnalyser() { const context = this; return { context, connect() {}, getByteTimeDomainData(d) { const t = performance.now(), v = Math.abs(Math.sin(t / 70) * Math.sin(t / 230)); for (let i = 0; i < d.length; i++) d[i] = 128 + Math.round(40 * v * Math.sin(i / 3)); } }; }      // a voice that comes and goes
};
if (localStorage.getItem('sounds') === null) localStorage.setItem('sounds', '0');      // the short sounds stay out of the way until their own part, near the end
Object.defineProperty(navigator, 'audioSession', { value: localStorage.getItem('test-no-session') ? undefined : { type: 'auto', was: [] } });      // an iPhone before iOS 17 has none
if (navigator.audioSession) { let t = 'auto'; Object.defineProperty(navigator.audioSession, 'type', { get: () => t, set: (v) => { t = v; navigator.audioSession.was.push(v); } }); }
window.requestAnimationFrame = (f) => setTimeout(() => f(performance.now()), 16); window.cancelAnimationFrame = (t) => clearTimeout(t);      // a window nobody sees draws nothing: xterm.js would wait forever
window.webkitSpeechRecognition = window.SpeechRecognition = class { constructor() { S.recs.push(this); } start() {} stop() { this.stopped = true; } abort() { this.aborted = true; } audio() { this.onaudiostart?.(); } hear(...parts) { this.onresult?.({ results: parts.map((t) => [{ transcript: t }]) }); } };
const press = (type) => $('orb').dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true })), tap = () => { press('pointerdown'); press('pointerup'); }, hear = (...w) => S.recs.at(-1).hear(...w), ends = (...all) => S.events.push({ ev: 'sent' }, ...all, { ev: 'done' }, null);
Object.defineProperty(document, 'hidden', { get: () => !!S.hidden });      // the window can't be seen: S.hidden says if the page is
// Uploads: they go up when S.holdUploads lets them (x.finish()), with S.uploadStatus, and say what the computer would.
window.XMLHttpRequest = class {
  constructor() { (S.xhrs ??= []).push(this); this.upload = {}; this.headers = {}; }
  open(m, u) { this.url = new URL(u, 'http://x'); } setRequestHeader(k, v) { this.headers[k] = v; } abort() { this.aborted = true; this.onabort?.(); }
  send(body) { this.body = body; this.upload.onprogress?.({ lengthComputable: true, loaded: 3, total: 10 }); if (!S.holdUploads) setTimeout(() => this.finish(), 20); }
  finish() {
    if (this.aborted || this.status) return; const q = (k) => this.url.searchParams.get(k), type = q('type'), n = S.ups = (S.ups ?? 0) + 1, src = URL.createObjectURL(this.body);
    const kind = type.startsWith('image/') ? 'image' : type.startsWith('video/') ? 'video' : type === 'application/pdf' ? 'pdf' : 'file';
    this.status = S.uploadStatus ?? 200; this.responseText = JSON.stringify({ id: 'file' + String(n).padStart(8, '0'), name: q('name'), type, size: this.body.size, kind, src, ...(kind === 'image' && { thumb: src }) }); this.onload();
  }
};
Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { if (S.locked) throw 1; S.copied.push(t); } } });
const A = { terminal: 't1', name: 'calendar', app: 'Claude Code', machine: '', space: 'main', status: 'idle', hello: 'Calendar.' }, B = { ...A, terminal: 't2', name: 'web shop', status: 'blocked', last: 'Which colour?', hello: 'Web shop, and it needs you.' }; let P = A; const ok = (o) => ({ ok: true, status: 200, json: async () => o });
window.fetch = async (u, o) => {
  if (S.down) throw new TypeError('gone');
  const p = new URL(u, 'http://x'), at = +p.searchParams.get('at') || 0; (S.calls ??= []).push(String(u));
  if (p.hostname !== 'x') { if ((S.asleep ?? []).includes(p.hostname)) throw new TypeError('gone'); return ok({}); }      // is another computer there?
  if (p.pathname.startsWith('/xterm/')) return S.noXterm ? { ok: false, status: 404 } : { ok: true, status: 200, text: async () => XT[p.pathname.slice(7)] };      // the real one, from helpers/xterm
  if (p.pathname === '/screen/stream') {      // what S.termStart says, then what's pushed to S.streams.at(-1).q, until it's called off
    const st = { q: [...(S.termStart ?? [])], aborted: false, key: o?.headers?.['x-yolasso-key'] }; (S.streams ??= []).push(st); o?.signal?.addEventListener('abort', () => { st.aborted = true; });
    return { ok: true, status: 200, body: { getReader: () => ({ read: async () => { while (!st.q.length) { if (st.aborted) throw new DOMException('aborted', 'AbortError'); await new Promise((r) => setTimeout(r, 20)); } const [ev, d] = st.q.shift(); return { done: false, value: new TextEncoder().encode(`event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`) }; } }) } };
  }
  if (p.pathname.startsWith('/sounds/')) { (S.soundAsks ??= []).push([p.pathname, o?.headers?.['x-yolasso-key'] ?? '']); return { ok: true, status: 200, arrayBuffer: async () => p.pathname }; }      // decoded by the pretend engine
  (S.keys ??= []).push(o?.headers?.['x-yolasso-key'] ?? '');
  if (localStorage.getItem('test-reset') && p.pathname !== '/ping') return { ok: false, status: 403 };      // its key was reset
  if (p.pathname === '/computers') return ok({ here: 'Mac', computers: location.hostname.startsWith('studio') ? S.computers ?? null : null });
  if (p.pathname === '/visit') { const l = (S.links ?? {})[JSON.parse(o.body).origin]; return l ? ok({ link: l }) : { ok: false, status: 404 }; }
  if (p.pathname === '/herd') return ok({ machine: S.machine ?? 'Mac', agents: S.agents ?? [A, B], picked: S.nobody ? null : P, voices: [{ name: 'Harper', about: 'Warm' }, { name: 'Miles', about: 'Deep' }], voice: 'Harper', page: '__PAGE__' });
  if (p.pathname === '/talk' && (S.empty ?? []).includes(p.searchParams.get('t'))) return ok({ id: '', at: 0, items: [], said: '', last: '' });
  if (p.pathname === '/talk') return ok({ id: S.sid, at: S.items.length, items: S.items, said: '', last: '' });
  if (p.pathname === '/watch') return ok({ id: S.sid, at: S.watch.length, items: S.watch.slice(at), fresh: !at, running: S.running, status: S.status });
  if (p.pathname === '/tts') S.tts.push(p.searchParams.get('text'));
  if (p.pathname === '/picked' && o?.body) P = JSON.parse(o.body);
  if (p.pathname === '/screen') return ok({ text: S.text, cols: 80 });
  // Session commands: a computer whose Yo Lasso is older (S.oldMac) has neither route, and says "not found".
  const notFound = () => { const r = { ok: false, status: 404, text: async () => 'not found' }; r.clone = () => r; return r; };
  if (p.pathname === '/skills') return S.oldMac ? notFound() : ok({ terminal: p.searchParams.get('t'), app: 'claude-code', skills: [{ name: 'review', description: 'Review the diff for bugs' }, { name: 'tldr', description: 'A short, scannable brief' }] });
  if (p.pathname === '/command') { if (S.oldMac) return notFound(); const b = JSON.parse(o.body); (S.cmds ??= []).push(b); return ok({ ok: true, action: b.action, sent: b.action === 'stop' ? 'esc' : '/' + (b.name || b.action) }); }
  if (p.pathname === '/prompt') { const t = p.searchParams.get('t'); return ok((S.prompts ?? {})[t] ?? { terminal: t, kind: 'none', id: '', summary: '', title: '', command: '', detail: '', questions: [] }); }
  if (p.pathname === '/answer') { (S.answers ??= []).push(JSON.parse(o.body)); const [status, body] = S.answerReply ?? [200, { ok: true, prompt: { kind: 'none', questions: [] } }]; return { ok: status < 300, status, json: async () => body }; }
  if (p.pathname === '/send') { S.sends.push(JSON.parse(o.body)); S.sent.push(S.sends.at(-1).words); const n = S.sends.length; return { ok: true, body: { getReader: () => ({ read: async () => { if (o?.signal?.aborted) throw new DOMException('aborted', 'AbortError'); while (!S.events.length || (S.latest && n !== S.sends.length)) if (o?.signal?.aborted) throw new DOMException('aborted', 'AbortError'); else if (S.cut) { S.cut = false; throw new TypeError('gone'); } else await new Promise((r) => setTimeout(r, 20)); const e = S.events.shift(); return e ? { done: false, value: new TextEncoder().encode(`data: ${JSON.stringify(e)}\\n\\n`) } : { done: true }; } }) } }; }
  return { ...ok({ picked: P, voice: 'Harper' }), headers: { get: () => 'Harper' }, arrayBuffer: async () => 0 };
};
"""

@main @MainActor struct Check {
  static var failed = false, page: WKWebView!
  static func expect(_ ok: Bool, _ what: String) { if !ok { failed = true; print("✗ \(what)") } }
  static func wait(_ s: Double) { RunLoop.main.run(until: Date() + s) }
  static func js(_ code: String) -> Any? {
    var out: Any?, done = false
    page.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { r in if case .success(let v) = r { out = v } else if case .failure(let e) = r { print("✗ \(code): \((e as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? e)"); failed = true }; done = true }
    while !done { wait(0.01) }; return out
  }
  static func yes(_ code: String) -> Bool { js("return !!(\(code))") as? Bool ?? false }
  // Speech refused: what to turn on, for this browser, and it stays until you try again.
  static func refused() {
    let ios = "Mozilla/5.0 (iPhone) AppleWebKit/605 ", first = { (ua: String, why: String, home: Bool) in text("refused('\(ua)', '\(why)', \(home))[0]") }
    for (ua, why, home, want) in [(ios + "CriOS/149 Safari/604", "Speech recognition service permission check has failed", false, "turn on Chrome"), (ios + "Version/26 Safari/604", "", false, "turn on Safari"), (ios + "FxiOS/1 Safari/604", "", false, "turn on Firefox"), (ios + "EdgiOS/1 Safari/604", "", false, "turn on Edge"),
      (ios + "CriOS/149 Safari/604", "Speech recognition service is not available", false, "Enable Dictation"), (ios, "", true, "Yo Lasso or Safari"), ("Mozilla/5.0 (Linux; Android 16) Chrome/149 Mobile", "", false, "Apps → Chrome")] { expect(first(ua, why, home).contains(want), "refused, \(want): \(first(ua, why, home))") }
    _ = js("tap()"); expect(until("S.recs.at(-1) && turn?.r"), "listening"); _ = js("S.recs.at(-1).onerror({ error: 'service-not-allowed', message: 'x' }); S.recs.at(-1).onend()")
    expect(until("document.querySelectorAll('.err.fix li').length === 4") && !yes("mode"), "the steps are there"); shot("refused"); _ = js("document.querySelector('.err.fix .retry').click()"); expect(until("mode === 'listen'") && yes("!document.querySelector('.err.fix')"), "try again listens"); _ = js("never()"); wait(0.2)
  }
  static func text(_ code: String) -> String { js("return String(\(code))") as? String ?? "" }
  static func until(_ code: String) -> Bool { for _ in 0..<120 { if yes(code) { return true }; wait(0.05) }; return false }
  // What "Copy" would put on the clipboard.
  static func copied() -> String { text("(() => { const d = new DataTransfer(), e = new ClipboardEvent('copy', { clipboardData: d, bubbles: true, cancelable: true }); getSelection().anchorNode.parentElement.dispatchEvent(e); return e.defaultPrevented ? d.getData('text/plain') : 'not ours' })()") }

  static func main() {
    _ = NSApplication.shared; NSApp.setActivationPolicy(.accessory)
    let conf = WKWebViewConfiguration(); conf.websiteDataStore = .nonPersistent()
    let xt = try! JSONSerialization.data(withJSONObject: ["xterm.js", "xterm.css"].reduce(into: [String: String]()) { $0[$1] = try! String(contentsOfFile: "helpers/xterm/" + $1, encoding: .utf8) })
    conf.userContentController.addUserScript(.init(source: "window.XT = " + String(data: xt, encoding: .utf8)!, injectionTime: .atDocumentStart, forMainFrameOnly: true)); conf.userContentController.addUserScript(.init(source: server, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    let window = NSWindow(contentRect: .init(x: -30000, y: 0, width: 390, height: 780), styleMask: [.borderless], backing: .buffered, defer: false)
    page = WKWebView(frame: .init(x: 0, y: 0, width: 390, height: 780), configuration: conf); window.contentView = page; window.alphaValue = 0; window.orderFrontRegardless()
    let read = { (f: String) in try! String(contentsOfFile: "helpers/" + f, encoding: .utf8) }
    page.loadHTMLString(read("phone.html").replacingOccurrences(of: "__SYNC__", with: read("sync.js")), baseURL: URL(string: "https://phone.example/?k=x")!)
    wait(0.5); guard until("document.querySelectorAll('#feed .reply').length === 1") else { print("✗ the page doesn't start"); exit(1) }

    // What can be selected.
    _ = js("document.head.insertAdjacentHTML('beforeend', '<style>* { transition: none !important; }</style>')")      // they stand still in a window nobody can see
    let can = { (s: String) in text("getComputedStyle(document.querySelector('\(s)')).webkitUserSelect") }
    for s in ["#feed .you", "#feed .reply", "#stream", "#t"] { expect(can(s) == "text", "\(s) can be selected") }
    for s in ["#feed .again", "#feed .copy", "#orb", "#who", "#gear", "#back", "#drop"] { expect(can(s) == "none", "\(s) can't") }
    let menu = { (s: String) in yes("document.querySelector('\(s)').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))") }
    for s in ["#feed .you", "#feed .reply", "#feed a", "#stream", "#t"] { expect(menu(s), "a long press on \(s) is the phone's") }; expect(!menu("#orb"), "but not on the talk button")
    // Copying.
    _ = js("getSelection().selectAllChildren(document.querySelector('#feed .reply'))"); expect(copied() == "Here it is: the page, or https://example.com/a/b.", "only the words: \(copied())")
    _ = js("getSelection().selectAllChildren(document.querySelector('#feed .you'))"); expect(copied() == "Where is it? https://example.com/a/b", "yours too: \(copied())")
    _ = js("getSelection().removeAllRanges(); document.querySelector('#feed .copy').click()"); wait(0.1)
    expect(text("S.copied") == "Here it is: the page (https://example.com/a/b?a=1&b=2), or https://example.com/a/b.", "the whole reply: \(text("S.copied"))"); expect(yes("document.querySelector('.copy.ok')"), "and it says so"); expect(yes("document.querySelector('.copy.ok svg path[d^=\"M3 8.5\"]') && getComputedStyle(document.querySelector('.copy.ok')).color === getComputedStyle(document.documentElement).getPropertyValue('--yel').trim().replace(/^#(..)(..)(..)$/, (_, r, g, b) => `rgb(${parseInt(r, 16)}, ${parseInt(g, 16)}, ${parseInt(b, 16)})`)"), "with a yellow check: \(text("getComputedStyle(document.querySelector('.copy.ok')).color"))"); wait(1.7); expect(yes("!document.querySelector('.copy.ok') && document.querySelector('#feed .copy').getAttribute('aria-label') === 'Copy'"), "for a moment, then the copy icon again")
    _ = js("S.locked = true; document.querySelector('#feed .copy').click()"); wait(0.1); expect(yes("selecting()"), "not allowed: it's selected instead"); _ = js("S.locked = false; document.querySelector('#who').parentElement.click()"); expect(yes("!selecting()"), "a tap elsewhere ends that")
    // Links.
    expect(text("[...document.querySelectorAll('#feed a')].map((a) => a.href + ' ' + a.target + ' ' + a.rel).join('|')") == ["https://example.com/a/b", "https://example.com/a/b?a=1&b=2", "https://example.com/a/b"].map { $0 + " _blank noopener noreferrer" }.joined(separator: "|"), "links")
    expect(text("getComputedStyle(document.querySelector('#feed a')).color") == "rgb(157, 185, 255)", "that look like links"); expect(yes("[...document.querySelectorAll('#feed a')].every((a) => a.getClientRects()[0].height >= 36)"), "with room to tap")
    // The conversation stands still while you select, and then catches up.
    let grow = "const more = (n) => Array.from({ length: n }, (_, i) => [you('Q' + i), bot('Answer ' + i + ' that is long enough to need a second line in here.')]).flat();"
    _ = js("\(grow) S.items = more(12)"); expect(until("document.querySelectorAll('#feed .reply').length === 12"), "more of it"); wait(0.8)
    _ = js("\(grow) const r = document.querySelectorAll('#feed .reply')[10]; document.querySelector('#feed').scrollTop -= 60; getSelection().setBaseAndExtent(r.firstChild, 2, r.firstChild, 9); window.was = [String(getSelection()), $('feed').scrollTop]; S.items = more(14).slice(6)")
    wait(4); expect(yes("String(getSelection()) === was[0] && was[0].length === 7"), "still selected"); expect(yes("$('feed').scrollTop === was[1] && document.querySelectorAll('#feed .reply').length === 12"), "and nothing moved")
    _ = js("getSelection().removeAllRanges()"); expect(until("document.querySelectorAll('#feed .reply').length === 11"), "then it catches up")
    // Also when the answer to what you just said comes in meanwhile, and a second one after it.
    _ = js("$('t').value = 'Hi ' + X; $('type').requestSubmit(); S.events.push({ ev: 'sent' }, { ev: 'text', text: 'First ' + X })"); expect(until("[...document.querySelectorAll('#feed .reply')].at(-1).textContent.startsWith('First')"), "an answer"); wait(0.5)
    expect(text("[...document.querySelectorAll('#feed .you')].at(-1).querySelector('a').href") == "https://example.com/a/b", "your own link, at once")
    _ = js("\(grow) getSelection().selectAllChildren([...document.querySelectorAll('#feed .reply')].at(-1)); window.was = String(getSelection()); S.items = [...more(14).slice(6), you('Hi ' + X), bot('Second.')]; S.sid = 'c1'; S.events.push({ ev: 'text', text: 'Second.' }, { ev: 'done' }, null)"); wait(2.5)
    expect(yes("String(getSelection()) === was"), "still selected, with a new answer in"); _ = js("getSelection().removeAllRanges()"); wait(2.5); expect(text("[...document.querySelectorAll('#feed > *')].slice(-2).map((e) => e.textContent)") == "Hi https://example.com/a/b,Second.", "then that one: \(text("[...document.querySelectorAll('#feed > *')].slice(-2).map((e) => e.textContent)"))")
    // Talking again ends a selection.
    _ = js("getSelection().selectAllChildren(document.querySelector('#feed .reply')); $('t').value = 'Go'; $('type').requestSubmit(); S.events.push({ ev: 'done' }, null)"); wait(0.3); expect(yes("!selecting() && S.sent.at(-1) === 'Go'"), "sending ends it")
    // Pasting: into the box, and into words you said and are fixing.
    let paste = "const t = $('t'); t.focus(); t.setRangeText('https://example.com/pasted', t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }));"
    _ = js("\(paste)"); expect(yes("$('t').value === 'https://example.com/pasted'"), "pasted"); expect(yes("$('t').dispatchEvent(new ClipboardEvent('paste', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true }))"), "nothing stops a paste")
    _ = js("$('t').value = ''; $('t').oninput(); tap(); hear('look at'); live.click(); const s = getSelection(); s.getRangeAt(0).insertNode(document.createTextNode(' https://example.com/pasted')); $mine().dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))"); expect(yes("$mine().innerText === 'look at https://example.com/pasted'"), "into what you said"); _ = js("$('drop').click()")
    refused()
    // The terminal.
    // The terminal, as text once a second, where the page server has no xterm.js (an older one).
    _ = js("S.noXterm = true; look()"); expect(until("document.querySelector('#stream pre a')"), "a link in the terminal"); _ = js("getSelection().setBaseAndExtent($('stream').querySelector('pre').firstChild, 0, $('stream').querySelector('pre').firstChild, 8); S.text = 'changed'"); wait(2.2)
    expect(copied() == "line one", "copied from it, while it changes: \(copied())"); _ = js("getSelection().removeAllRanges()"); expect(until("$('stream').textContent === 'changed'"), "then it goes on"); _ = js("$('peekx').click(); S.noXterm = false")
    // The terminal, live, in xterm.js: in its colours, only to look at, still while you select, following the bottom unless you scroll
    // up, again from the start when the page comes back, and the stream ends when the view closes.
    let tpush = "const tpush = (ev, d) => S.streams.at(-1).q.push([ev, d]);", rowsText = "$('xt').querySelector('.xterm-rows').textContent"
    _ = js("S.termStart = [['init', { cols: 40, rows: 5, data: 'line one\\r\\n\\x1b[31mred\\x1b[0m text\\r\\nb' }]]; look()")
    expect(until("document.querySelector('#xt .xterm-rows')?.textContent.includes('red text')"), "the terminal, live: \(text("$('stream').className + ' ' + $('stream').textContent.slice(0, 80)"))")
    expect(yes("[...document.querySelectorAll('#xt .xterm-rows span')].some((s) => s.textContent.startsWith('red') && s.classList.contains('xterm-fg-1'))"), "in its colours")
    expect(yes("term_.options.disableStdin && term_.textarea.readOnly && term_.textarea.getAttribute('inputmode') === 'none'"), "only to look at, and no keyboard")
    expect(yes("S.streams.at(-1).key === 'x'"), "with the key"); expect(can("#xt .xterm-rows") == "text", "it can be selected")
    _ = js("getSelection().selectAllChildren($('xt').querySelector('.xterm-rows').firstElementChild)"); expect(copied() == "line one", "copied from it: \(copied())")
    _ = js("\(tpush) tpush('data', { data: '\\r\\nchanged' })"); wait(0.5); expect(yes("!\(rowsText).includes('changed')"), "it stands still while you select")
    _ = js("getSelection().removeAllRanges()"); expect(until("\(rowsText).includes('changed')"), "then it goes on")
    _ = js("\(tpush) tpush('data', { data: Array.from({ length: 60 }, (_, i) => '\\r\\nrow ' + i).join('') })"); expect(until("term_.buffer.active.baseY > 50 && term_.buffer.active.viewportY === term_.buffer.active.baseY && \(rowsText).includes('row 59')"), "it follows the bottom")
    expect(yes("!$('latest').classList.contains('on')"), "no chip at the bottom")
    _ = js("$('stream').scrollTop -= 200; $('stream').dispatchEvent(new Event('scroll'))"); expect(until("$('latest').classList.contains('on') && term_.buffer.active.viewportY < term_.buffer.active.baseY"), "scrolled up: Jump to latest"); _ = js("window.was = term_.buffer.active.viewportY; \(tpush) tpush('data', { data: '\\r\\nmore' })"); wait(0.5)
    expect(yes("term_.buffer.active.viewportY === was && term_.buffer.active.viewportY < term_.buffer.active.baseY"), "new lines don't move you"); _ = js("$('latest').click()"); expect(until("term_.buffer.active.viewportY === term_.buffer.active.baseY && !$('latest').classList.contains('on')"), "back to the bottom")
    // From Rex, with how many rows it sends: a tall phone shows more of the scrollback above the agent's screen, whose rows are then lower.
    _ = js("\(tpush) tpush('init', { cols: 40, rows: 3, lines: 5, data: 'one\\r\\ntwo\\r\\nthree\\r\\nfour\\r\\nfive\\x1b[0m\\x1b[2;3H' })"); expect(until("term_.rows > 10 && term_.buffer.active.getLine(term_.rows - 1).translateToString(true) === 'five' && term_.buffer.active.cursorY === term_.rows - 2 && term_.buffer.active.cursorX === 2"), "the screen's at the bottom, with more above it: \(text("[term_.rows, term_.buffer.active.cursorY, term_.buffer.active.length].join()"))")
    _ = js("\(tpush) tpush('data', { data: '\\x1b[3;1H\\x1b[0m\\x1b[2KFIVE\\x1b[3;1H\\x1b[0m\\r\\n\\x1b[2Ksix\\x1b[2;1H' })"); expect(until("(() => { const b = term_.buffer.active, l = (i) => b.getLine(b.baseY + term_.rows - i).translateToString(true); return l(1) === 'six' && l(2) === 'FIVE' && l(3) === 'four'; })()"), "changes land in the right rows")
    _ = js("window.n = S.streams.length; S.hidden = true; document.dispatchEvent(new Event('visibilitychange'))"); expect(until("S.streams.at(-1).aborted"), "out of sight: it stops")
    _ = js("S.hidden = false; document.dispatchEvent(new Event('visibilitychange'))"); expect(until("S.streams.length === n + 1 && !S.streams.at(-1).aborted && !\(rowsText).includes('changed')"), "back: again, from the start")
    _ = js("$('peekx').click()"); expect(until("S.streams.at(-1).aborted && !window.term_"), "closing it ends the stream")
    // A speaker and a copy button stay beside the last word.
    expect(yes("[...document.querySelectorAll('#feed .reply')].every((r) => r.querySelector('.tail .again + .copy'))"), "the small buttons are with the last word")

    // Talking. Tap, talk, tap: it's sent at once, with the last words, which come in after the second tap.
    let soon = { (code: String, what: String) in expect(until(code), what + ": " + text("JSON.stringify([mode, words, $('hint').textContent, S.sent.slice(-2), document.body.className])")) }
    _ = js("S.items = [you('Hi'), bot('Howdy.')]; S.sid = 'c2'; S.sent = []; S.tts = []"); soon("document.querySelectorAll('#feed > *').length === 2", "a new chat"); wait(0.5)
    let orb = { text("[...$('orb').classList].filter((c) => c !== 'lasso') + ' ' + $('orb').getAttribute('aria-label')") }
    expect(orb() == "idle Talk", "at rest: \(orb())"); _ = js("tap(); hear('run the')"); expect(orb() == "listen Send" && yes("mode === 'listen' && live.textContent === 'run the' && $('drop').checkVisibility() && !$('t').checkVisibility()"), "your words, in a bubble: \(orb())")
    _ = js("tap()"); wait(0.1); expect(orb() == "sent Send" && yes("S.sent.length === 0 && S.recs.at(-1).stopped"), "the second tap ends it: \(orb())"); _ = js("hear('run the tests')"); soon("S.sent.at(-1) === 'run the tests' && !live", "sent, with the last word"); expect(yes("S.sends.at(-1).speak === true"), "for a short answer")
    _ = js("S.events.push({ ev: 'sent' }); S.long = 1500"); soon("document.querySelector('#feed .wait')", "three dots while it works"); expect(orb() == "work Talk", "working: \(orb())"); _ = js("S.events.push({ ev: 'text', text: 'They pass.' })"); soon("document.querySelector('.saying')?.raw === 'They pass.' && !document.querySelector('.wait')", "read out loud"); expect(orb() == "talk Talk", "speaking: \(orb())")
    expect(yes("$('orb').hasAttribute('data-voiced')"), "its bars follow the voice (below)")
    _ = js("tap()"); expect(orb() == "listen Send" && yes("!waiting"), "talking wins, and it's silent: \(orb())"); expect(yes("!$('orb').hasAttribute('data-voiced') && [...$('orb').querySelectorAll('.b')].every((b) => !b.style.transform)"), "and the bars stop following it"); _ = js("$('drop').click(); S.events.push({ ev: 'done' }, null); S.items = [...S.items, you('run the tests'), bot('They pass.')]"); soon("!busy && !mode", "never mind"); expect(yes("S.sent.length === 1 && S.recs.at(-1).aborted"), "sends nothing")
    _ = js("S.recs.at(-1).hear('too late')"); expect(yes("!live && !mode"), "and nothing comes of what it hears later")
    _ = js("S.long = 2000; $('t').value = 'Say it'; $('type').requestSubmit(); ends({ ev: 'text', text: 'Saying it.' })"); soon("$('hint').dataset.act === 'stop'", "a way to stop it"); _ = js("$('hint').click()"); expect(yes("!waiting && !document.querySelector('.saying')"), "stopped"); soon("!busy", "done"); _ = js("S.long = 30; S.items = [...S.items, you('Say it'), bot('Saying it.')]")
    // Fixing. The last words still come in, but never over what you changed.
    _ = js("tap(); hear('book for too'); live.click()"); expect(yes("mode === 'edit' && document.activeElement === $mine() && S.recs.at(-1).stopped && live.classList.contains('edit')"), "a tap on your words fixes them"); expect(orb() == "idle Send", "the arrow, on yellow: \(orb())"); _ = js("hear('book for too people')"); expect(yes("$mine().textContent === 'book for too people' && getSelection().focusOffset === $mine().textContent.length || getSelection().focusNode === $mine()"), "the last word, and you're behind it")
    _ = js("$mine().textContent = 'book for two'; $mine().oninput(); hear('book for too people at'); S.recs.at(-1).onend()"); expect(yes("$mine().textContent === 'book for two' && mode === 'edit'"), "what you changed stays"); _ = js("tap()"); soon("S.sent.at(-1) === 'book for two'", "then the arrow sends it"); _ = js("ends()"); soon("!busy", "done")
    // Holding, and an iPhone that says nothing when it stops.
    _ = js("press('pointerdown'); hear('held')"); wait(0.4); expect(yes("mode === 'hold'"), "holding"); _ = js("press('pointerup')"); soon("S.sent.at(-1) === 'held'", "letting go sends"); _ = js("ends()"); soon("!busy", "done")
    _ = js("tap()"); wait(0.1); _ = js("tap()"); soon("!mode && $('hint').textContent.startsWith('I didn')", "nothing heard, and it says so")
    _ = js("tap(); S.recs.at(-1).onerror({ error: 'not-allowed' }); S.recs.at(-1).onend()"); soon("!mode && $('hint').textContent.startsWith('The microphone is blocked')", "no microphone")
    _ = js("tap(); hear('half a'); S.recs.at(-1).onerror({ error: 'network' }); S.recs.at(-1).onend()"); soon("mode === 'edit' && $mine().textContent === 'half a'", "it stopped by itself: your words are kept, not sent"); _ = js("$('drop').click()")
    _ = js("tap(); hear('one'); window.n = S.recs.length; S.recs.at(-1).onend()"); soon("S.recs.length === n + 1 && mode === 'listen'", "the phone stops listening now and then: it goes on"); _ = js("hear('two')"); expect(yes("live.textContent === 'one two'"), "with both"); _ = js("$('drop').click()")
    // Talk back off: the same short answers, silent. An agent can turn it off too, after its reply was read out.
    _ = js("S.tts = []; $('back').click(); $('t').value = 'Quietly'; $('t').oninput()"); expect(orb() == "idle Send" && yes("!back && $('back').getAttribute('aria-checked') === 'false' && localStorage.speak === '0'"), "talk back is off"); _ = js("tap(); ends({ ev: 'text', text: 'Sure.' })"); soon("S.sent.at(-1) === 'Quietly' && !busy", "typed"); expect(yes("S.sends.at(-1).speak === true && !S.tts.length && [...document.querySelectorAll('.reply')].at(-1).raw === 'Sure.'"), "short, and silent")
    _ = js("document.querySelector('.reply .again').click()"); soon("S.tts.length === 1", "you can still hear one"); _ = js("hush(); $('back').click(); S.tts = []; $('t').value = 'Be quiet'; $('type').requestSubmit(); ends({ ev: 'set', what: 'conversation', to: false }, { ev: 'text', text: 'Going quiet.' })"); soon("!back && S.tts.length === 1", "asked for"); _ = js("setBack(true); note('')")
    // Still working on one, you talk or type again: its dots stay whole in their own row, below your words while you say them;
    // once sent, your words go above them, so the dots are always last: you, you, dots (build 17 had them side by side).
    let lastRows = "[...$('feed').children].filter((e) => !e.matches('.status')).slice(-3).map((e) => e.matches('.wait') ? (e.querySelectorAll('.dots i').length === 3 ? 'dots' : 'broken') : e === live ? 'mine:' + e.textContent : e.textContent).join(' | ')"
    _ = js("S.latest = true; $('t').value = 'Slow one'; $('type').requestSubmit(); S.events.push({ ev: 'sent' })"); soon("document.querySelector('#feed .wait') && S.sent.at(-1) === 'Slow one'", "its dots")
    _ = js("tap(); hear('and more')"); expect(until("live?.textContent === 'and more'") && text(lastRows) == "Slow one | dots | mine:and more", "talking meanwhile: your words below its dots: \(text(lastRows))")
    _ = js("tap(); hear('and more then')"); soon("S.sent.at(-1) === 'and more then' && !live", "sent by voice"); _ = js("S.events.push({ ev: 'sent' })"); wait(0.2)
    expect(text(lastRows) == "Slow one | and more then | dots", "sent: above its dots, which stay last: \(text(lastRows))")
    _ = js("$('t').value = 'typed too'; $('type').requestSubmit(); S.events.push({ ev: 'sent' })"); soon("S.sent.at(-1) === 'typed too'", "typed meanwhile"); wait(0.2)
    expect(text("[...$('feed').children].filter((e) => !e.matches('.status')).slice(-4).map((e) => e.matches('.wait') ? 'dots' : e.textContent).join(' | ')") == "Slow one | and more then | typed too | dots", "typed: above its dots too: \(text(lastRows))")
    expect(yes("!('born' in [...$('feed').children].findLast((e) => e.textContent === 'typed too'))"), "typed: your words come in filled, no rope")
    // How your newest words are doing, under them, as in Messages: only the newest, the dots below it.
    expect(text("[...$('feed').children].slice(-3).map((e) => e.matches('.wait') ? 'dots' : e.textContent).join(' | ')") == "typed too | Delivered | dots", "under your newest words: Delivered, then its dots: \(text("[...$('feed').children].slice(-3).map((e) => e.textContent).join(' | ')"))")
    expect(yes("document.querySelectorAll('#feed .status').length === 1"), "only the newest says how it's doing")
    _ = js("S.events.push({ ev: 'thinking' })"); soon("document.querySelector('#feed .status')?.textContent === 'Read'", "it has started on them: Read")
    // Its answer comes: it takes the dots' place, above what you sent meanwhile. What went last was typed, so it comes in
    // filled: not grown out of the dots, not thrown in a rope.
    _ = js("window.dotsW = document.querySelector('#feed .wait').offsetWidth; S.events.push({ ev: 'text', text: 'Got all three of them.' })"); soon("answer?.raw === 'Got all three of them.'", "its answer")
    expect(text("[...$('feed').children].filter((e) => !e.matches('.status')).slice(-4).map((e) => e.matches('.wait') ? 'dots' : e.raw ?? e.textContent).join(' | ')") == "Slow one | Got all three of them. | and more then | typed too", "in the dots' place: \(text("[...$('feed').children].filter((e) => !e.matches('.status')).slice(-4).map((e) => e.raw ?? e.textContent).join(' | ')"))")
    expect(yes("!answer.classList.contains('roped') && !answer.growing && !('born' in answer)"), "typed: its answer is filled at once: \(text("answer.className"))")
    _ = js("S.events.push({ ev: 'done' }, null); S.items = [...S.items, you('Slow one'), bot('Got all three of them.'), you('and more then'), you('typed too')]"); soon("!busy && !document.querySelector('#feed .wait') && !S.events.length", "and done"); _ = js("S.latest = false"); wait(1)
    // Said with the talk button: your words are thrown in a rope, and its answer grows out of the dots: the dots' rope, from
    // their size to the answer's (not thrown in anew), then the fill.
    _ = js("S.latest = true; tap(); hear('Say it')"); _ = js("tap(); hear('Say it now')"); soon("S.sent.at(-1) === 'Say it now' && !live", "said"); expect(yes("[...$('feed').children].findLast((e) => e.textContent === 'Say it now')?.born > 0"), "said: your words in a rope")
    _ = js("S.events.push({ ev: 'sent' })"); soon("document.querySelector('#feed .wait')", "its dots")
    _ = js("window.dotsW = document.querySelector('#feed .wait').offsetWidth; S.events.push({ ev: 'text', text: 'Said and done, every bit of it.' })"); soon("answer?.raw === 'Said and done, every bit of it.'", "its answer")
    expect(yes("answer.classList.contains('roped') && !answer.classList.contains('thrown') && answer.growing && answer.querySelector('.rope path').getBBox().width < answer.offsetWidth - 8"), "growing out of the dots: \(text("[answer.className, answer.growing, Math.round(answer.querySelector('.rope path').getBBox().width), dotsW, answer.offsetWidth]"))")
    expect(until("!answer.growing && Math.abs(answer.querySelector('.rope path').getBBox().width - answer.offsetWidth) < 4"), "grown to the answer's size")
    _ = js("S.events.push({ ev: 'done' }, null); S.items = [...S.items, you('Say it now'), bot('Said and done, every bit of it.')]"); soon("!busy && !document.querySelector('#feed .wait') && !S.events.length", "and done"); _ = js("S.latest = false"); wait(1)
    // The rope fades into the fill the moment it's drawn (`DRAW`), not on a timer after; an active one keeps it until it isn't;
    // one read out while it's still being drawn waits for the draw; the dots keep theirs. The line and the fill cross-fade together.
    let b = { (n: String, cls: String) in "window.\(n) = document.createElement('div'); \(n).className = '\(cls)'; \(n).textContent = 'x'; $('feed').append(\(n));" }
    _ = js("\(b("rd", "reply")) \(b("rl", "reply")) \(b("rs", "reply")) \(b("rw", "reply wait")) light(rl, rs); [rd, rl, rs, rw].forEach((d) => roped(d)); light(rl); settle(rs)")
    wait(0.3); expect(yes("[rd, rl, rs, rw].every((d) => d.classList.contains('roped'))"), "still being drawn: all ropes")
    wait(0.35); expect(yes("!rd.classList.contains('roped') && !rs.classList.contains('roped')"), "drawn: they fade into the fill at once, the one read out too"); expect(yes("rl.classList.contains('roped') && rw.classList.contains('roped')"), "the active one and the dots keep theirs")
    _ = js("light(); settle(rl)"); wait(0.05); expect(yes("!rl.classList.contains('roped') && rw.classList.contains('roped')"), "no longer active: it fades; the dots still don't")
    let css = read("phone.html"), fade = { (k: String) in css.range(of: "\n  .\(k) {[^}]*transition: opacity ([^;]*);", options: .regularExpression).map { String(css[$0]).components(separatedBy: "transition: opacity ").last! } ?? "none" }
    expect(fade("back") == fade("rope") && fade("rope") == ".3s ease;", "the line out and the fill in: one .3s cross-fade: \(fade("back")) \(fade("rope"))")
    _ = js("[rd, rl, rs, rw].forEach((d) => d.remove())")
    // The connection.
    _ = js("$('t').value = 'Lost?'; $('type').requestSubmit(); S.events.push({ ev: 'sent' }); setTimeout(() => S.cut = true, 200)"); soon("document.querySelector('.err')?.textContent.startsWith('Lost the connection') && !busy", "lost"); _ = js("S.down = true; loadAgents()"); soon("$('hint').textContent.startsWith(\"Can't reach your computer\") && $('who').textContent.includes('Offline')", "offline"); _ = js("S.down = false"); soon("!trouble", "and back, by itself")
    // The sheets.
    _ = js("S.running = [{ kind: 'agent', id: 'h1', text: 'Check the pages' }, { kind: 'script', id: 's', text: 'Old', done: true }]; lookIn()"); soon("$('hint').textContent.startsWith('1 helper still working')", "a helper, quietly"); _ = js("$('hint').click()"); soon("$('panel').textContent.includes('Check the pages')", "and what it does")
    expect(yes("[...$('panel').querySelectorAll('[role=switch]')].map((b) => b.getAttribute('aria-checked')).join() === 'true,false,false'"), "the switches"); expect(yes("$('panel').querySelector('.from').textContent === 'Served from Mac'"), "where the page comes from"); _ = js("$('panel').querySelector('[data-set=back]').click()"); expect(yes("!back && $('back').getAttribute('aria-checked') === 'false'"), "are the same one as at the top"); _ = js("setBack(true); $('panel').querySelector('[data-go=voice]').click()"); soon("$('panel').textContent.includes('Miles')", "voices"); _ = js("closeSheet(); S.running = []; lookIn(); $('who').click()"); soon("$('panel').textContent.includes('Which colour?') && $('panel').textContent.includes('Needs you')", "your herd, with what they said last")
    _ = js("S.tts = []; $('panel').querySelector('[data-t=t2]').click()"); soon("dest.terminal === 't2' && P.terminal === 't2' && $('t').placeholder === 'Message web shop'", "another agent"); soon("S.tts.length && S.tts[0].startsWith('Web shop, and it needs you.')", "that says who it is")
    // An older page's setting: conversation mode off is talk back off.
    expect(yes("!document.querySelector('#mode, #kb, #end')"), "no mode switch, and no Type button"); _ = js("localStorage.setItem('speak', '0'); localStorage.setItem('dest', '{broken')")
    page.loadHTMLString(read("phone.html").replacingOccurrences(of: "__SYNC__", with: read("sync.js")), baseURL: URL(string: "https://phone.example/?k=x")!); wait(0.5); soon("typeof back !== 'undefined' && !back && document.querySelectorAll('#feed .reply').length > 0", "an older setting is kept")
    qa(); attachments(); answering(); switching()
    print(failed ? "failed" : "ok"); exit(failed ? 1 : 0)
  }

  // An agent that needs you: a card for this one, a pill for another, and the sheet that answers, with key presses on the computer.
  static func answering() {
    let read = { (f: String) in try! String(contentsOfFile: "helpers/" + f, encoding: .utf8) }
    page.loadHTMLString(read("phone.html").replacingOccurrences(of: "__SYNC__", with: read("sync.js")), baseURL: URL(string: "https://phone.example/?k=x")!); wait(0.5)
    _ = js("document.head.insertAdjacentHTML('beforeend', '<style>* { transition: none !important; }</style>')")
    func soon(_ c: String, _ what: String) { expect(until(c), what + ": " + text("JSON.stringify([sheet, $('needs').textContent, $('pill').textContent, S.answers])")) }
    soon("document.querySelectorAll('#feed .reply').length > 0", "the page")
    _ = js("""
      const opt = (label, more = {}) => ({ label, description: '', other: false, no: false, ...more });
      S.prompts = { t1: { terminal: 't1', kind: 'permission', id: 'aaaaaaaaaaaa', summary: 'Wants to run npm test -- calendar', title: 'Bash command', command: 'npm test -- calendar', detail: 'Run the calendar tests', questions: [{ header: '', question: 'Do you want to proceed?', many: false, options: [opt('Yes'), opt('Yes, and don’t ask again for: npm test *'), opt('No', { no: true })] }] },
        t2: { terminal: 't2', kind: 'multi', id: 'bbbbbbbbbbbb', summary: '2 questions: Time zone, Platforms', title: 'Question 1 of 2', command: '', detail: '', questions: [{ header: 'Time zone', question: 'Which time zone should all-day events use?', many: false, options: [opt('The phone’s time zone', { description: 'An all-day event follows you when you travel.' }), opt('UTC'), opt('Type something else', { other: true })] }, { header: 'Platforms', question: 'Which platforms should get it?', many: true, options: [opt('iPhone'), opt('Mac'), opt('Web'), opt('Type something else', { other: true })] }] } };
      window.T1 = S.prompts.t1; S.answers = []; S.answerReply = null; P = A; S.agents = [{ ...A, status: 'blocked' }, B]; S.status = 'blocked'; promptAt = {}; loadAgents().then(lookIn)
    """)
    // This one: a card under the conversation, its command as code. Another: a pill under the header.
    soon("dest?.terminal === 't1' && $('needs').querySelector('.askcard .ans') && $('needs').querySelector('.q').textContent === 'Wants to run npm test -- calendar' && $('needs').querySelector('.q code')?.textContent === 'npm test -- calendar'", "the card")
    soon("!$('pill').hidden && $('pill').textContent.startsWith('web shop needs you · 2 questions: Time zone, Platforms')", "the pill"); shot("11a-phone-needs-you")
    expect(yes("$('pill').getBoundingClientRect().top >= document.querySelector('header').getBoundingClientRect().bottom - 1 && $('needs').getBoundingClientRect().bottom <= $('line').getBoundingClientRect().top + 1"), "the pill under the header, the card above the line")
    // Answer: the sheet, with the command and big numbered rows. Yes goes as {pick: 1}, and the card folds to one line.
    _ = js("$('needs').querySelector('.ans').click()")
    soon("sheet === 'ask' && $('panel').querySelectorAll('.row[data-opt]').length === 3 && $('panel').querySelector('.cmd').textContent === 'npm test -- calendarRun the calendar tests' && $('panel').querySelector('.kind').textContent === 'Bash command'", "the sheet")
    expect(yes("[...$('panel').querySelectorAll('.row .n')].map((n) => n.textContent).join() === '1,2,3' && $('panel').querySelector('.row.no small').textContent === 'Or type what to do instead' && $('panel').querySelector('[data-ask-form] input')"), "numbered, No says you can type instead, and a box"); shot("11b-phone-answer-sheet")
    _ = js("S.status = 'working'; $('panel').querySelector('[data-opt=\"0\"]').click()")
    soon("S.answers.length === 1 && !sheet", "sent and closed"); expect(text("JSON.stringify(S.answers[0])") == "{\"terminal\":\"t1\",\"id\":\"aaaaaaaaaaaa\",\"answers\":[{\"pick\":1}]}", "the answer: \(text("JSON.stringify(S.answers[0])"))")
    soon("$('needs').querySelector('.doneB')?.textContent === 'Answered “Yes” · npm test'", "folded to one line"); shot("11c-phone-answered")
    // The pill: the sheet for that agent, over this chat. Your own words for the first question, two ticked for the second: one answer.
    _ = js("$('pill').querySelector('.ans').click()")
    soon("sheet === 'ask' && askAt.t === 't2' && $('panel').querySelectorAll('.step').length === 2 && $('panel').querySelector('.kind').textContent === 'Question 1 of 2'", "the other agent's sheet")
    expect(yes("dest.terminal === 't1' && $('panel').querySelector('.sayhint').textContent === 'Answers go to web shop · you stay in calendar' && $('panel').querySelector('.row.other b').textContent === 'Other'"), "you stay here, and Other is there"); shot("11d-phone-pill-sheet")
    _ = js("const f = $('panel').querySelector('[data-ask-form]'); f.a.value = 'Whatever the phone says'; f.requestSubmit()")
    soon("$('panel').querySelector('.kind')?.textContent === 'Question 2 of 2' && $('panel').querySelector('.step.ok')", "on to the second")
    _ = js("$('panel').querySelector('[data-opt=\"0\"]').click()"); _ = js("$('panel').querySelector('[data-opt=\"2\"]').click()")
    soon("$('panel').querySelectorAll('.row.sel').length === 2 && $('panel').querySelector('.sendmany').textContent === 'Send 2 picked'", "two ticked"); expect(yes("S.answers.length === 1"), "nothing sent yet"); shot("11e-phone-tick-several")
    _ = js("$('panel').querySelector('.sendmany').click()")
    soon("S.answers.length === 2 && !sheet", "both answers at once"); expect(text("JSON.stringify(S.answers[1])") == "{\"terminal\":\"t2\",\"id\":\"bbbbbbbbbbbb\",\"answers\":[{\"text\":\"Whatever the phone says\"},{\"picks\":[1,3]}]}" && yes("dest.terminal === 't1'"), "as one, and still here: \(text("JSON.stringify(S.answers[1])"))")
    // It didn't take: why, and its terminal is a tap away.
    _ = js("S.prompts.t1 = T1; S.status = 'blocked'; answered = null; promptAt = {}; S.answerReply = [502, { ok: false, why: 'It’s still asking. Look at its terminal.', prompt: T1 }]; lookIn()")
    soon("$('needs').querySelector('.askcard .ans')", "asking again"); _ = js("$('needs').querySelector('.ans').click()"); soon("sheet === 'ask' && $('panel').querySelector('[data-opt]')", "the sheet")
    _ = js("$('panel').querySelector('[data-opt=\"1\"]').click()"); soon("$('panel').querySelector('.note.bad')?.textContent === 'It’s still asking. Look at its terminal.' && $('panel').querySelector('[data-ask=\"look\"]')", "it says why"); shot("11f-phone-answer-failed")
    _ = js("$('panel').querySelector('[data-ask=\"look\"]').click()"); soon("!sheet && $('peek').classList.contains('on') && $('peekwho').textContent === 'calendar'", "its terminal"); _ = js("$('peekx').click()")
    // A question that can't be read here: only its terminal.
    _ = js("S.prompts.t1 = { terminal: 't1', kind: 'unknown', id: '', summary: 'It needs you: look at its terminal', title: '', command: '', detail: '', questions: [], screen: 'x' }; promptAt = {}; S.answerReply = null; lookIn()")
    soon("$('needs').querySelector('.q')?.textContent === 'It needs you: look at its terminal'", "the card says so"); _ = js("$('needs').querySelector('.ans').click()")
    soon("sheet === 'ask' && $('panel').querySelector('.ask-h')?.textContent === 'This one can only be answered in its terminal.' && $('panel').querySelector('[data-ask=\"look\"]') && !$('panel').querySelector('[data-opt]')", "only its terminal"); shot("11g-phone-cant-read")
    _ = js("$('panel').querySelector('[data-ask=\"later\"]').click()"); soon("!sheet", "Later closes it"); expect(yes("S.answers.length === 3"), "and nothing more was sent")
    _ = js("S.agents = undefined; S.status = undefined; S.prompts = {}; P = A")
  }
  // Going to your other computers, from Settings. Nothing really goes anywhere: the check stops it and looks where it went.
  final class Stop: NSObject, WKNavigationDelegate {
    var on = false, went: [URL] = []
    func webView(_: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void) { if on, let u = a.request.url { went.append(u); decisionHandler(.cancel) } else { decisionHandler(.allow) } }
  }
  static func shot(_ name: String) {
    guard let out = CommandLine.arguments.dropFirst().first else { return }; wait(0.4)
    var done = false; page.takeSnapshot(with: nil) { i, _ in if let t = i?.tiffRepresentation, let p = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: "\(out)/\(name).png")) }; done = true }
    let until = Date() + 5; while !done, Date() < until { wait(0.02) }
  }
  // What QA found, and the sound on an iPhone. Pictures of the phone, too.
  static func qa() {
    let read = { (f: String) in try! String(contentsOfFile: "helpers/" + f, encoding: .utf8) }
    func load(_ url: String = "https://phone.example/?k=x") { page.loadHTMLString(read("phone.html").replacingOccurrences(of: "__SYNC__", with: read("sync.js")), baseURL: URL(string: url)!); wait(0.5); _ = js("document.head.insertAdjacentHTML('beforeend', '<style>* { transition: none !important; } .rope, .rope path { animation: none !important; }</style>')") }      // a window nobody sees would stop the rope half thrown
    func soon(_ c: String, _ what: String) { expect(until(c), what + ": " + text("JSON.stringify([mode, $('hint').textContent, $('t').value, reach, S.sent.slice(-2)])")) }
    load(); soon("document.querySelectorAll('#feed .reply').length > 0", "the page"); shot("9a-phone-chat")
    // The +, the text box and the button are all 44 px, and the box grows with longer words, up to about six lines.
    expect(text("$('add').offsetHeight + ' ' + $('box').offsetHeight + ' ' + $('orb').offsetHeight") == "44 44 44", "the +, the box and the button match: \(text("$('add').offsetHeight + ' ' + $('box').offsetHeight + ' ' + $('orb').offsetHeight"))")
    _ = js("$('t').value = 'I am confused on why we did not think of this before. Just skipped our mind? And can it show all of it while I type more lines?'; $('t').dispatchEvent(new Event('input', { bubbles: true }))"); wait(0.2)
    expect(text("String($('t').offsetHeight > 90 && $('t').offsetHeight <= 150)") == "true", "it grows: \(text("$('t').offsetHeight"))"); shot("9a2-phone-long-typing")
    let low = "[$('add'), $('box'), $('orb')].map((e) => Math.round(e.getBoundingClientRect().bottom)).join(' ')"
    expect(text("new Set(\(low).split(' ')).size === 1 ? 'same' : \(low)") == "same", "the + and the button stay at the bottom, by the last line: \(text(low))")
    _ = js("$('t').value = ''; $('t').dispatchEvent(new Event('input', { bubbles: true }))"); wait(0.2)
    // Words before it's connected stay in the box. Only spaces: the box is cleared, and that's all.
    _ = js("reach = null; $('t').value = 'early words'; $('type').requestSubmit()"); expect(yes("$('t').value === 'early words' && S.sent.length === 0 && $('hint').textContent.startsWith('Connecting…')"), "words before it connects stay: \(text("$('hint').textContent"))")
    _ = js("reach = true; $('t').value = '   '; $('type').requestSubmit()"); expect(yes("$('t').value === '' && S.sent.length === 0"), "only spaces: cleared")
    // Losing the connection while nothing happens shows within seconds: Offline, a grey button, and the line in red.
    _ = js("note(''); S.down = true"); soon("$('who').textContent.includes('Offline') && document.body.classList.contains('offline') && $('hint').classList.contains('bad')", "offline, by itself, within 10 s")
    expect(text("getComputedStyle($('orb')).backgroundColor") == "rgb(52, 58, 73)" && text("getComputedStyle($('hint')).color") == "rgb(255, 139, 148)", "grey, and red: \(text("getComputedStyle($('orb')).backgroundColor"))"); shot("9b-phone-offline")
    _ = js("$('t').value = 'while away'; $('type').requestSubmit()"); expect(yes("$('t').value === 'while away' && S.sent.length === 0"), "and words wait in the box")
    _ = js("S.down = false"); soon("reach === true && !document.body.classList.contains('offline')", "back"); _ = js("$('t').value = ''; grow(); note('')")
    // A failed send keeps its words, with Try again. A lost connection's note goes once the answer is there.
    _ = js("S.sent = []; $('t').value = 'Did it go?'; $('type').requestSubmit(); setTimeout(() => S.cut = true, 150)"); soon("document.querySelector('.err .retry') && !busy", "failed, with Try again"); shot("9c-phone-failed-send")
    _ = js("document.querySelector('.err .retry').click(); ends({ ev: 'text', text: 'It went.' })"); soon("S.sent.filter((w) => w === 'Did it go?').length === 2 && !document.querySelector('.err') && document.querySelectorAll('#feed .you').length && !busy", "sent again, in its place")
    _ = js("$('t').value = 'Lost?'; $('type').requestSubmit(); S.events.push({ ev: 'sent' }); setTimeout(() => S.cut = true, 150)"); soon("document.querySelector('.err.lost') && !busy", "lost after it went")
    _ = js("S.items = [...S.items, you('Lost?'), bot('Here after all.')]"); soon("!document.querySelector('.err.lost')", "the note goes once the answer is there")
    expect(text("$('who').textContent").contains("in main"), "where it is: \(text("$('who').textContent"))"); _ = js("openSheet('settings'); $('panel').querySelector('[data-go=voice]').click()")
    expect(text("[...$('panel').querySelectorAll('.pick .side')].map((b) => b.textContent).join('|')") == "Use for calendar|Use for everyone", "the voice's buttons"); _ = js("closeSheet()")
    // Who said it, for VoiceOver.
    expect(yes("[...document.querySelectorAll('#feed .you')].every((b) => b.getAttribute('aria-label') === 'You') && [...document.querySelectorAll('#feed .reply:not(.wait)')].every((b) => b.getAttribute('aria-label') === 'calendar')"), "bubbles say who")
    // A sheet: the page behind can't be reached, and focus goes in and back.
    _ = js("$('gear').focus(); $('gear').click()"); expect(yes("document.querySelector('header').inert && $('feed').inert && document.querySelector('footer').inert && $('panel').contains(document.activeElement)"), "a sheet: the page behind is out of reach")
    _ = js("closeSheet()"); expect(yes("!document.querySelector('header').inert && document.activeElement === $('gear')"), "and back"); _ = js("look()"); expect(yes("$('sheet').inert && $('feed').inert && document.activeElement === $('peekx')"), "the session too")
    soon("$('peekst').textContent === 'ready'", "an idle agent's status"); _ = js("$('stream').style.width = '300px'; S.streams.at(-1).q.push(['init', { cols: 200, rows: 5, data: 'x'.repeat(200) }])")
    soon("term_?.cols === 200 && term_.options.fontSize === 8.5 && $('stream').scrollWidth > $('stream').clientWidth + 100", "never smaller than 8.5px; then it scrolls sideways")
    _ = js("$('peekx').click(); S.text = 'line one'"); expect(yes("!$('feed').inert"), "closed")
    // A long name: one line, ending in …. The words in the box can be read (4.5:1).
    _ = js("dest.name = 'a very long name for an agent that goes on and on and on'; drawWho()"); expect(yes("$('t').placeholder.endsWith('…') && $('t').scrollHeight <= 62"), "a long name: \(text("$('t').placeholder"))"); _ = js("dest.name = 'calendar'; drawWho()")
    expect(yes("[...document.styleSheets[0].cssRules].some((r) => r.selectorText === '#t::placeholder' && r.style.color === 'var(--dim)')"), "readable: the dim words are 6.5:1 on the box")
    // Room for the notch when the phone is on its side.
    expect(yes("[...document.styleSheets[0].cssRules].filter((r) => /^(header|footer|#feed)$/.test(r.selectorText)).every((r) => r.cssText.includes('safe-area-inset-left') && r.cssText.includes('safe-area-inset-right'))"), "landscape: room on both sides")
    // Nothing on the line: no empty button.
    _ = js("note('')"); soon("!$('hint').textContent ? $('hint').hidden : true", "an empty line has no button")
    // The copy button: 14px from the speaker, so it doesn't wrap on its own.
    expect(text("getComputedStyle(document.querySelector('#feed .copy')).marginLeft") == "14px", "copy, close by")
    // Held back while you select: a note says there's a new reply.
    _ = js("$('t').value = 'Next?'; $('type').requestSubmit(); S.events.push({ ev: 'sent' }); getSelection().selectAllChildren(document.querySelector('#feed .reply')); setTimeout(() => S.events.push({ ev: 'text', text: 'Held.' }, { ev: 'done' }, null), 200)")
    soon("$('hint').textContent === 'New reply'", "a new reply, held back"); _ = js("getSelection().removeAllRanges(); document.dispatchEvent(new Event('selectionchange'))"); soon("$('hint').textContent !== 'New reply' && [...document.querySelectorAll('#feed .reply')].at(-1).raw === 'Held.'", "then it's there")
    soon("!busy", "done"); _ = js("S.items = [...S.items, you('Next?'), bot('Held.')]")
    // Switching agent while you talk or fix: your words go to the box.
    _ = js("tap(); hear('half said'); openSheet('herd'); $('panel').querySelector('[data-t=t2]').click()"); soon("dest.terminal === 't2' && $('t').value === 'half said' && !mode", "switching while talking keeps the words")
    _ = js("$('t').value = ''; tap(); hear('to fix'); live.click(); openSheet('herd'); $('panel').querySelector('[data-t=t1]').click()"); soon("dest.terminal === 't1' && $('t').value === 'to fix' && !mode", "and while fixing"); _ = js("$('t').value = ''; grow()")
    // An agent with no conversation: a quiet line. On a first visit: one that needs you first.
    _ = js("S.empty = ['t3']; S.agents = [A, B, { ...A, terminal: 't3', name: 'new one', status: 'idle', last: '' }]; setDest(S.agents[2]); show()"); soon("$('feed').querySelector('.quiet')?.textContent === 'Nothing yet. Say hi.'", "nothing yet"); shot("9d-phone-empty-agent")
    _ = js("S.empty = []; S.agents = null"); load("https://phone2.example/?k=x"); _ = js("")
    _ = js("S.nobody = true; localStorage.removeItem('dest'); dest = null; loadAgents()"); soon("dest?.terminal === 't2'", "first time: the one that needs you")
    _ = js("S.agents = [{ ...A, since: 5 }, { ...A, terminal: 't4', name: 'busy one', since: 9 }]; dest = null; loadAgents()"); soon("dest?.terminal === 't4'", "or the one that did something last"); _ = js("S.agents = null; S.nobody = false; setDest(A); show()")
    // Open agents: by computer, each one's in its own card under its name (this one by its /herd name, never "This Mac"), the most recently active
    // first, and the computer with the most recently active agent first. One computer still has its title.
    let byPc = "[...$('panel').querySelectorAll('h2')].map((h) => h.textContent + ': ' + [...h.nextElementSibling.querySelectorAll('.row b')].map((b) => b.textContent).join(', ')).join(' | ')"
    _ = js("S.agents = [{ ...A, name: 'notes', terminal: 'a1', active: 100 }, { ...A, name: 'weight', terminal: 'a2', machine: 'my-pc', active: 500 }, { ...A, name: 'trading', terminal: 'a3', active: 300 }, { ...A, name: 'general', terminal: 'a4', machine: 'my-pc', active: 200 }]; loadAgents()")
    soon("agents.length === 4", "four agents"); _ = js("openSheet('herd')")
    expect(text(byPc) == "my-pc: weight, general | Mac: trading, notes", "by computer, newest first: \(text(byPc))"); expect(yes("$('panel').querySelectorAll('.rows').length === 2"), "a card each")
    _ = js("closeSheet(); S.agents = [{ ...A, active: 1 }]; loadAgents()"); soon("agents.length === 1", "one agent"); _ = js("openSheet('herd')"); expect(text(byPc) == "Mac: calendar", "one computer: still its title: \(text(byPc))")
    // Served from a Linux computer: its own agents under its own name (one showed as "This Mac").
    _ = js("closeSheet(); S.machine = 'linux-box'; loadAgents()"); soon("computer === 'linux-box'", "its name"); _ = js("openSheet('herd')"); expect(text(byPc) == "linux-box: calendar", "a Linux computer's own name: \(text(byPc))"); _ = js("S.machine = undefined")
    _ = js("closeSheet(); S.agents = null; loadAgents()"); soon("agents.length === 2", "and back")
    // After the page opens again mid-reply (your words are last): the dots, while it works, and no working card.
    _ = js("window.ry = add('you', 'Still there?'); S.status = 'working'; lookIn()"); soon("document.querySelector('#feed .wait')", "dots while it works"); expect(!yes("document.querySelector('.workcard')"), "never the card with the dots")
    _ = js("S.status = 'idle'; lookIn()"); soon("!document.querySelector('#feed .wait')", "gone when it's done"); _ = js("ry.remove()")
    // It works on after its answer: the working card, with its last tool in a line, and the header says so. Never the dots.
    _ = js("S.watch.push({ kind: 'do', text: 'Bash: Run the checks\\nnpm run check' }); S.status = 'working'; lookIn()")
    soon("$('work').querySelector('.workcard:not(.fin) .q')?.textContent === 'Run the checks'", "the working card, with what it does"); expect(!yes("document.querySelector('#feed .wait')"), "no dots with the card")
    expect(yes("$('who').textContent.includes('Working')"), "the header says it works"); shot("working")
    // Peek: the session, as settings' Open the session shows it.
    _ = js("$('work').querySelector('.workcard').click()"); soon("$('peek').classList.contains('on')", "Peek opens the session"); _ = js("$('peekx').click()"); soon("!$('peek').classList.contains('on')", "and closes")
    // Done: a green check for a moment, the header too; then it fades, folds away, and is gone. Never at once.
    _ = js("S.status = 'idle'; lookIn()"); soon("$('work').querySelector('.workcard.fin')?.textContent.includes('Done')", "Done, with a check"); expect(yes("$('who').textContent.includes('Done')"), "the header says Done"); shot("work-done")
    wait(0.8); expect(yes("$('work').querySelector('.workcard.fin:not(.fading)')"), "Done stays a moment"); soon("$('work').querySelector('.workcard.fading')", "then it fades"); soon("$('work').querySelector('.workcard.folding')", "and folds"); soon("!$('work').firstChild", "then it's gone")
    // Something it started in the background counts too.
    _ = js("S.running = [{ kind: 'script', id: 'bg', text: 'Run the tests in the background' }]; lookIn()"); soon("$('work').querySelector('.workcard:not(.fin) .q')?.textContent === 'Run the tests in the background'", "a script in the background")
    // Up already when you send more: it stays, below your words and the dots, and is still there once the answer is in.
    _ = js("$('t').value = 'And the docs?'; $('type').requestSubmit(); S.events.push({ ev: 'sent' })"); soon("busy && document.querySelector('#feed .wait')", "the dots for your words")
    expect(yes("$('work').querySelector('.workcard:not(.fin)')"), "and the card stays"); _ = js("S.events.push({ ev: 'text', text: 'The docs too.' }, { ev: 'done' }, null)"); soon("!busy", "answered")
    wait(1.8); expect(yes("$('work').querySelector('.workcard:not(.fin) .q')?.textContent === 'Run the tests in the background'"), "still working in the background: the card, still")
    _ = js("workGone(); S.running = []; lookIn()"); soon("!$('work').firstChild", "and gone")
    // Nothing says what it does: Working…, once.
    _ = js("S.watch.push({ kind: 'you', text: 'x' }, { kind: 'say', text: 'y' }); S.status = 'working'; lookIn()"); soon("$('work').querySelector('.workcard:not(.fin)')", "the card again")
    expect(yes("$('work').querySelector('.q').textContent === 'Working…' && !$('work').textContent.includes('WorkingWorking')"), "Working…, once: \(text("$('work').textContent"))"); _ = js("workGone(); S.status = 'idle'; lookIn()"); soon("!$('work').firstChild", "and gone")
    // This session, in settings: stop, compact, a new chat, a skill, the end. Stop is Escape; the end and a new chat ask first.
    _ = js("window.confirm = (q) => ((S.asked ??= []).push(q), S.sayNo ? false : true); openSheet('settings')"); soon("$('panel').textContent.includes('This session')", "This session, once its skills are known"); shot("session")
    expect(yes("[...$('panel').querySelectorAll('[data-cmd], [data-go=skills]')].map((b) => b.querySelector('b').textContent).join() === 'Stop,Compact,New chat,Run a skill…,End session' && !$('panel').textContent.includes('Ctrl')"), "its five rows")
    _ = js("$('panel').querySelector('[data-cmd=stop]').click()"); soon("S.cmds?.at(-1)?.action === 'stop' && $('hint').textContent === 'Stopped calendar'", "Stop, and it says so")
    _ = js("S.sayNo = true; openSheet('settings')"); soon("$('panel').querySelector('[data-cmd=exit]')", "settings"); _ = js("$('panel').querySelector('[data-cmd=exit]').click()"); wait(0.3)
    expect(yes("S.asked.at(-1).startsWith('End calendar?') && S.cmds.at(-1).action === 'stop'"), "the end asks first, and Cancel sends nothing"); _ = js("S.sayNo = false; closeSheet()")
    _ = js("openSheet('skills')"); soon("$('panel').querySelectorAll('[data-skill]').length === 2", "its skills"); _ = js("const q = $('q'); q.value = 'brief'; q.dispatchEvent(new Event('input', { bubbles: true }))")
    soon("$('panel').querySelectorAll('[data-skill]').length === 1 && $('panel').querySelector('[data-skill]').dataset.skill === 'tldr'", "searched"); shot("skills")
    _ = js("$('panel').querySelector('[data-skill]').click()"); soon("S.cmds.at(-1).action === 'skill' && S.cmds.at(-1).name === 'tldr' && [...$('feed').querySelectorAll('.you')].at(-1).textContent === '/tldr'", "a skill: sent, and there as if typed")
    soon("$('hint').textContent === 'Sent /tldr to calendar'", "and it says so")
    // An older computer: no commands, and one quiet line about it.
    _ = js("S.oldMac = true; skills = {}; cmdsOld = false; openSheet('settings')"); soon("$('panel').textContent.includes('Update Yo Lasso on your computer')", "an older computer: a line about it"); expect(!yes("$('panel').querySelector('[data-cmd]')"), "and no commands")
    _ = js("S.oldMac = false; skills = {}; cmdsOld = false; closeSheet()")

    // ---- the sound ----
    // A sound that never says it ended is over anyway. A stopped engine is woken, or the reply waits for a tap.
    _ = js("unlock(); S.mute = true; S.long = 300; window.t0 = Date.now(); window.over = false; sound({ duration: .3 }, voiceGen).then(() => { over = Date.now() - t0; })"); soon("over && over >= 1700 && over < 2600", "a guard ends it: \(text("over"))"); _ = js("S.mute = false; S.long = 30")
    _ = js("ctx.state = 'suspended'; S.stuck = true; window.over = false; sound({ duration: .1 }, voiceGen).then(() => { over = true; })"); soon("over && skipped && $('hint').dataset.act === 'replay'", "it wouldn't play: tap to hear it")
    _ = js("S.stuck = false; S.played = 0; $('hint').click()"); soon("S.played >= 1 && !skipped", "a tap plays it")
    _ = js("ctx.state = 'suspended'; window.over = false; sound({ duration: .05 }, voiceGen).then(() => { over = true; })"); soon("over && ctx.state === 'running' && !skipped", "a suspended one that wakes up plays")
    // Coming back to the page wakes it; one that won't wake is made again at the next tap.
    _ = js("S.hidden = true; document.dispatchEvent(new Event('visibilitychange')); S.hidden = false; ctx.state = 'suspended'; document.dispatchEvent(new Event('visibilitychange'))"); soon("ctx.state === 'running'", "woken when you come back")
    _ = js("window.n = S.ctxs.length; ctx.state = 'closed'; document.dispatchEvent(new Event('visibilitychange'))"); soon("dead", "one that won't"); _ = js("press('pointerdown')"); expect(yes("S.ctxs.length === n"), "not on the finger going down"); _ = js("press('pointerup')"); soon("S.ctxs.length === n + 1 && ctx.state === 'running'", "made again when it comes up"); _ = js("$('drop').click()")
    expect(yes("String(S.calls.filter((u) => u.includes('/tts')).length >= 0) && clip.toString().includes('AbortSignal.timeout(20000)')"), "a voice that doesn't come is given up after 20 s")
    // The audio session: ambient at rest (your music plays on), playback only while reading out, play-and-record while you talk.
    expect(text("navigator.audioSession.type") == "ambient", "at rest: \(text("navigator.audioSession.type"))"); _ = js("tap()"); expect(text("navigator.audioSession.type") == "play-and-record", "talking"); _ = js("$('drop').click()"); expect(text("navigator.audioSession.type") == "ambient", "and back")
    _ = js("S.long = 400; navigator.audioSession.was = []; unlock(); speak('Read me.', 't1')"); soon("navigator.audioSession.type === 'playback' && src", "playback while reading out"); soon("!src && !waiting && navigator.audioSession.type === 'ambient'", "then ambient again"); _ = js("S.long = 30")
    // While it reads out loud, the button talks: its bars follow the voice's level (the pretend one comes and goes), not a
    // steady loop, and not all three alike. Then they're still again.
    _ = js("S.long = 8000; window.mouthSeen = new Set(); window.mouthObs = new MutationObserver(() => mouthSeen.add([...$('orb').querySelectorAll('.b')].map((b) => b.style.transform).join())); $('orb').querySelectorAll('.b').forEach((b) => mouthObs.observe(b, { attributes: true })); unlock(); speak('Read me out.', 't1')")
    expect(until("mouthSeen.size > 4 && [...mouthSeen].some((m) => new Set(m.split(',')).size > 1)") && yes("getComputedStyle($('orb').querySelector('.b')).animationName === 'none'"), "the bars talk with the voice: \(text("JSON.stringify([...mouthSeen].slice(-3))"))")
    _ = js("mouthObs.disconnect(); hush(); paint(); S.long = 30"); expect(yes("!$('orb').hasAttribute('data-voiced') && [...$('orb').querySelectorAll('.b')].every((b) => !b.style.transform)"), "and still once it's quiet")
    // Leaving while you talk: your words go to the box, nothing is sent. Aborted while hidden is a stop too.
    _ = js("S.sent = []; tap(); hear('away we'); S.hidden = true; document.dispatchEvent(new Event('visibilitychange')); S.hidden = false"); soon("!mode && $('t').value === 'away we' && !S.sent.length", "hidden while talking")
    _ = js("$('t').value = ''; tap(); hear('also'); S.hidden = true; S.recs.at(-1).onerror({ error: 'aborted' }); S.hidden = false"); soon("!mode && $('t').value === 'also' && !S.sent.length", "aborted while hidden"); _ = js("$('t').value = ''; grow()")
    // Listening that stops as soon as it starts: three times, then it says so.
    _ = js("tap(); window.n = S.recs.length; for (let i = 0; i < 3; i++) setTimeout(() => S.recs.at(-1).onend(), 200 * (i + 1) + 10)"); soon("!mode && $('hint').textContent.startsWith('Listening keeps stopping')", "restarts are capped")
    // Two turns with sound and no words: the iPhone stopped hearing.
    for _ in 0..<2 { _ = js("tap(); S.recs.at(-1).audio()"); wait(0.1); _ = js("tap()"); soon("!mode", "a deaf turn") }
    expect(text("$('hint').textContent") == "iPhone stopped hearing. Swipe Yo Lasso away and reopen it.", "deaf: \(text("$('hint').textContent"))"); _ = js("tap(); hear('fine'); $('drop').click(); note('')")
    // The short sounds: none until their switch is on. Then all five are fetched once, without the key, and each plays at its moment
    // through the same engine, never waited for. Listening starts after the start sound, so it isn't taken for words.
    _ = js("S.cues = []; unlock(); tap(); hear('x'); $('drop').click(); note('')"); wait(0.2); expect(yes("!S.cues.length && !S.soundAsks"), "off: none, and none fetched")
    _ = js("openSheet('settings')"); expect(yes("$('panel').querySelector('[data-set=sounds]').getAttribute('aria-checked') === 'false' && $('panel').textContent.includes('Play a short sound when it starts listening, sends and answers.')"), "the Sounds switch")
    _ = js("$('panel').querySelector('[data-set=sounds]').click(); closeSheet()"); soon("cuesOn && localStorage.getItem('sounds') === '1' && Object.keys(cues).length === 5", "on: all five, decoded")
    expect(yes("S.soundAsks.length === 5 && S.soundAsks.every(([p, k]) => /^\\/sounds\\/cue-(start|send|back|reply|error)\\.wav$/.test(p) && !k)"), "fetched once each, without the key: \(text("JSON.stringify(S.soundAsks)"))")
    _ = js("S.cues = []; S.sent = []; window.n = S.recs.length; tap(); window.m = S.recs.length"); expect(yes("S.cues.join() === 'start' && m === n"), "start, before listening: \(text("S.cues"))"); soon("S.recs.length === n + 1 && mode === 'listen'", "then it listens")
    _ = js("hear('run it'); tap(); hear('run it')"); soon("S.sent.at(-1) === 'run it' && S.cues.join() === 'start,send'", "send, as your words go")
    _ = js("ends({ ev: 'text', text: 'Ran.' })"); soon("!busy && S.cues.join() === 'start,send,reply'", "reply, when the answer is in")
    _ = js("S.cues = []; tap()"); soon("mode === 'listen' && S.recs.at(-1)", "listening"); wait(0.4); _ = js("$('drop').click()"); expect(yes("S.cues.join() === 'start,back'"), "back, on Never mind: \(text("S.cues"))")
    _ = js("S.cues = []; note(''); tap()"); wait(0.4); _ = js("tap()"); soon("!mode && S.cues.join() === 'start,back'", "back, when nothing was heard")
    _ = js("S.cues = []; tap()"); wait(0.4); _ = js("S.recs.at(-1).onerror({ error: 'not-allowed' }); S.recs.at(-1).onend()"); soon("!mode && S.cues.join() === 'start,error'", "error, when the microphone is blocked")
    _ = js("S.cues = []; note(''); $('t').value = 'Fails'; $('type').requestSubmit(); S.events.push({ ev: 'error', text: 'Nope' }, null)"); soon("!busy && S.cues.join() === 'send,error'", "error, when sending fails")
    expect(yes("document.querySelector('#feed .status')?.textContent === 'Not delivered · Try again' && document.querySelector('#feed .status').previousElementSibling.textContent === 'Fails'"), "under your words: Not delivered, with Try again: \(text("document.querySelector('#feed .status')?.textContent ?? 'none'"))")
    _ = js("S.cues = []; $('t').value = 'Elsewhere'; $('type').requestSubmit(); ends({ ev: 'elsewhere' }, { ev: 'text', text: 'Shown.' })"); soon("!busy && S.cues.join() === 'send'", "no reply when you've since talked on another device")
    _ = js("S.cues = []; $('t').value = 'Then talk'; $('type').requestSubmit(); S.events.push({ ev: 'sent' })"); wait(0.2); _ = js("tap()"); wait(0.4); _ = js("S.events.push({ ev: 'text', text: 'Late.' }, { ev: 'done' }, null)"); wait(0.3); _ = js("$('drop').click()")
    expect(yes("S.cues.join() === 'send,start,back'"), "no reply while you talk: \(text("S.cues"))")
    _ = js("S.cues = []; ctx.state = 'suspended'; S.stuck = true; $('t').value = 'Locked'; $('type').requestSubmit(); ends({ ev: 'text', text: 'Fine.' })"); soon("!busy && S.sent.at(-1) === 'Locked'", "audio locked: it carries on"); expect(yes("!S.cues.length"), "and skips them, silently")
    _ = js("S.stuck = false; ctx.state = 'running'; openSheet('settings'); $('panel').querySelector('[data-set=sounds]').click(); closeSheet(); S.cues = []; tap(); hear('x'); $('drop').click(); $('t').value = 'Quiet'; $('type').requestSubmit(); ends({ ev: 'text', text: 'Sure.' })")
    soon("!busy && S.sent.at(-1) === 'Quiet'", "sent"); expect(yes("!S.cues.length && localStorage.getItem('sounds') === '0' && !cuesOn"), "off again: none \(text("S.cues"))"); _ = js("note('')")
    // Sounds on, talk back off: they mix with your music. The session stays ambient for them, never playback.
    _ = js("localStorage.setItem('sounds', '1'); localStorage.setItem('speak', '0')"); load("https://phone2.example/?k=x"); soon("reach === true && cuesOn && !back && typeof ctx !== 'undefined'", "sounds on, talk back off")
    _ = js("navigator.audioSession.was = []; S.cues = []; tap()"); soon("mode === 'listen' && Object.keys(cues).length === 5", "the engine is started for the sounds"); _ = js("$('drop').click(); $('t').value = 'Mix'; $('type').requestSubmit(); ends({ ev: 'text', text: 'Mixed.' })")
    soon("!busy && S.sent.at(-1) === 'Mix' && S.cues.at(-1) === 'reply'", "and they play"); wait(0.1); expect(yes("navigator.audioSession.type === 'ambient' && !navigator.audioSession.was.includes('playback')"), "in ambient, never playback: \(text("navigator.audioSession.was"))")
    // An iPhone without the audio session (before iOS 17): the engine isn't started for sounds alone, so they're skipped rather than pause your music.
    _ = js("localStorage.setItem('test-no-session', '1')"); load("https://phone2.example/?k=x"); soon("reach === true && cuesOn && !back && !navigator.audioSession", "no audio session")
    _ = js("S.ctxs = []; S.cues = []; tap(); $('drop').click(); openSheet('settings'); $('panel').querySelector('[data-set=sounds]').click(); $('panel').querySelector('[data-set=sounds]').click(); closeSheet(); $('t').value = 'Silent'; $('type').requestSubmit(); ends({ ev: 'text', text: 'Fine.' })")
    soon("!busy && S.sent.at(-1) === 'Silent'", "sent"); expect(yes("!S.ctxs.length && !S.cues.length && !ctx"), "no engine just for sounds, and none played")
    _ = js("localStorage.removeItem('test-no-session'); localStorage.setItem('sounds', '0'); localStorage.setItem('speak', '1')"); load("https://phone2.example/?k=x"); soon("reach === true && back && !cuesOn", "as before")
    // On its side.
    page.setFrameSize(.init(width: 844, height: 390)); page.window?.setContentSize(.init(width: 844, height: 390)); wait(0.4); shot("9e-phone-landscape"); page.window?.setContentSize(.init(width: 390, height: 780)); page.setFrameSize(.init(width: 390, height: 780)); wait(0.3)
    load()
  }
  // Files: + opens the phone's picker; what you pick waits in the box as squares while it goes up; the arrow sends them, with
  // words or without; they show in the conversation like a text; a tap opens them full screen. Pictures of it, too.
  static func attachments() {
    let read = { (f: String) in try! String(contentsOfFile: "helpers/" + f, encoding: .utf8) }
    page.loadHTMLString(read("phone.html").replacingOccurrences(of: "__SYNC__", with: read("sync.js")), baseURL: URL(string: "https://phone.example/?k=x")!); wait(0.5)
    _ = js("document.head.insertAdjacentHTML('beforeend', '<style>* { transition: none !important; } .rope, .rope path { animation: none !important; }</style>')")
    func soon(_ c: String, _ what: String) { expect(until(c), what + ": " + text("JSON.stringify([mode, $('hint').textContent, $('t').value, tray.map((it) => [it.name, it.p, it.err, !!it.up]), S.sends.slice(-1)])")) }
    soon("document.querySelectorAll('#feed .reply').length > 0 && reach === true", "the page")
    // Made-up files: two pictures drawn here, a video that isn't one, a PDF and a sheet. Picked the way the phone's picker gives them.
    _ = js("""
      const draw = window.tdraw = (w, h, paint) => { const c = document.createElement('canvas'); c.width = w; c.height = h; paint(c.getContext('2d')); return c; };
      const line = window.tline = (g, pts) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
      window.chart = draw(600, 450, (g) => { g.fillStyle = '#131722'; g.fillRect(0, 0, 600, 450); g.strokeStyle = '#232838'; g.lineWidth = 3; for (const y of [110, 225, 340]) line(g, [[0, y], [600, y]]);
        g.strokeStyle = '#3ecf8e'; g.lineWidth = 12; line(g, [[0, 350], [60, 310], [110, 330], [170, 240], [220, 260], [280, 180], [330, 210], [390, 140], [440, 170], [500, 90], [560, 120], [600, 70]]); g.strokeStyle = '#ffc93c'; g.lineWidth = 6; g.setLineDash([20, 15]); line(g, [[0, 180], [600, 180]]); });
      window.sketch = draw(600, 450, (g) => { g.fillStyle = '#f2efe7'; g.fillRect(0, 0, 600, 450); g.lineWidth = 10; g.strokeStyle = '#2b2f3a'; g.strokeRect(50, 70, 170, 110); g.strokeRect(380, 70, 170, 110); line(g, [[220, 125], [380, 125]]); line(g, [[135, 180], [260, 280]]); line(g, [[465, 180], [340, 280]]); g.strokeStyle = '#e0632f'; g.strokeRect(215, 280, 170, 110); });
      window.fileOf = (c, name) => new Promise((ok) => c.toBlob((b) => ok(new File([b], name, { type: 'image/png' })), 'image/png'));
      window.pickFiles = (files) => { const d = new DataTransfer(); files.forEach((f) => d.items.add(f)); $('file').files = d.files; $('file').dispatchEvent(new Event('change')); };
      window.pdf = new File(['%PDF-1.4 '.repeat(280000)], 'Chart spec.pdf', { type: 'application/pdf' }); window.csv = new File(['a,b\\n'.repeat(21500)], 'trades.csv', { type: 'text/csv' }); window.clipFile = new File(['not really'], 'clip.mp4', { type: 'video/mp4' });
      window.opened = []; window.open = (u) => { opened.push(u); };
    """)
    // The + is left of the box, and nothing's in it yet.
    expect(yes("$('add').offsetWidth === 44 && $('add').getBoundingClientRect().right <= $('box').getBoundingClientRect().left && $('tray').hidden && !document.querySelector('[type=file]').checkVisibility()"), "the + button, and a hidden picker")
    expect(yes("$('file').multiple && $('file').accept === '*/*'"), "any files, more than one"); _ = js("$('file').click = () => { window.picker = true; }; $('add').click()"); expect(yes("window.picker"), "the + opens the picker")
    // Picked: squares in the box, above your words, each with a bar while it goes up. The arrow is there with no words.
    _ = js("S.holdUploads = true; S.sends = []; pickFiles([await fileOf(chart, 'chart.png'), await fileOf(sketch, 'sketch.png')])")
    soon("document.querySelectorAll('#tray .sq').length === 2", "two squares")
    expect(yes("$('tray').parentElement === $('box') && $('tray').getBoundingClientRect().bottom <= $('t').getBoundingClientRect().top && [...document.querySelectorAll('.sq')].every((e) => e.offsetWidth === 84 && e.offsetHeight === 84)"), "84px squares inside the box, above the words")
    expect(yes("document.querySelectorAll('.sq.up').length === 2 && document.querySelector('.sq').style.getPropertyValue('--p').trim() === '0.3' && S.xhrs.length === 2 && S.xhrs.every((x) => x.headers['x-yolasso-key'] === KEY && KEY && x.url.pathname === '/upload')"), "going up, with the key: \(text("JSON.stringify(S.xhrs.map((x) => [x.headers, x.url.href]))"))")
    expect(yes("document.body.classList.contains('arrow') && $('orb').getAttribute('aria-label') === 'Send' && $('hint').textContent.startsWith('Tap to send')"), "the send arrow, with no words: \(text("$('hint').textContent"))")
    _ = js("$('t').value = 'Here is the chart and my sketch'; grow()"); shot("10a-picked")
    // Sent before they're up: it waits for them, then goes with their ids.
    _ = js("$('type').requestSubmit()"); soon("$('hint').textContent.startsWith('Sending once your files are up') && !S.sends.length", "it waits for the files")
    _ = js("S.xhrs.forEach((x) => x.finish())"); soon("S.sends.length === 1", "then it's sent")
    expect(yes("S.sends[0].words === 'Here is the chart and my sketch' && S.sends[0].files.join() === 'file00000001,file00000002' && $('tray').hidden && !tray.length"), "with the files: \(text("JSON.stringify(S.sends[0])"))")
    let last = "[...document.querySelectorAll('#feed > .sent')].at(-1)"
    expect(yes("\(last).querySelectorAll('.media.n2 .tile img').length === 2 && \(last).querySelector('.media + .you').textContent === 'Here is the chart and my sketch' && \(last).querySelector('.meta').textContent === '2 photos · sent to calendar'"), "photos side by side, the words under them: \(text("\(last)?.outerHTML.slice(0, 300)"))")
    expect(text("[...\(last).querySelectorAll('.tile')].map((t) => getComputedStyle(t).borderRadius).join() + ' ' + getComputedStyle(\(last).querySelector('.media')).borderRadius") == "6px,6px 20px", "rounded: 20px outside, 6px between")
    _ = js("ends({ ev: 'text', text: 'The dashed line is the old target. It stops updating after the box on the right. Want me to fix it?' })"); soon("!busy", "answered")
    // The log has it now, with the computer's copies: still shown once.
    _ = js("window.sentItem = (text, files) => ({ kind: 'you', text, files }); window.fileItem = (id, name, kind, extra = {}) => ({ id, name, kind, type: '', size: 0, ...extra }); S.items = [...S.items, sentItem('Here is the chart and my sketch', [fileItem('file00000001', 'chart.png', 'image', { thumb: chart.toDataURL() }), fileItem('file00000002', 'sketch.png', 'image', { thumb: sketch.toDataURL() })]), bot('The dashed line is the old target. It stops updating after the box on the right. Want me to fix it?')]")
    wait(3.5); expect(yes("document.querySelectorAll('#feed .sent').length === 1 && document.querySelectorAll('#feed .reply').length === S.items.filter((i) => i.kind === 'say').length"), "shown once: \(text("document.querySelectorAll('#feed .sent').length"))"); shot("10b-sent")
    // A tap: full screen, the others a swipe or a dot away, and back.
    _ = js("\(last).querySelector('.tile').click()"); soon("$('viewer').classList.contains('on') && $('vbody').querySelector('img')", "the viewer")
    expect(yes("$('vwho').querySelector('b').textContent === 'You, to calendar' && /^Today .* · 1 of 2$/.test($('vwho').querySelector('small').textContent) && $('vdots').children.length === 2 && $('vcap').textContent === 'Here is the chart and my sketch' && document.querySelector('header').inert && document.activeElement === $('vx')"), "who, when, which and the words: \(text("$('vwho').textContent"))")
    shot("10c-viewer")
    _ = js("$('vdots').children[1].click()"); expect(text("$('vwho').querySelector('small').textContent").hasSuffix("2 of 2"), "a dot goes to the other")
    _ = js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))"); expect(text("$('vwho').querySelector('small').textContent").hasSuffix("1 of 2"), "and back")
    _ = js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); expect(yes("!$('viewer').classList.contains('on') && !document.querySelector('header').inert && !$('vbody').innerHTML"), "Escape closes it")
    _ = js("\(last).querySelectorAll('.tile')[1].click()"); soon("$('viewer').classList.contains('on')", "open again"); _ = js("$('vx').click()"); expect(yes("!$('viewer').classList.contains('on')"), "the ✕ closes it")
    // One that doesn't go up: red, Tap to retry. Then it does. ✕ takes one out.
    _ = js("S.holdUploads = false; S.uploadStatus = 500; pickFiles([csv])"); soon("document.querySelector('.sq.bad')?.textContent.includes('Tap to retry')", "failed: tap to retry"); shot("10d-failed")
    _ = js("S.uploadStatus = 200; document.querySelector('.sq.bad .redo').click()"); soon("tray[0]?.up && !document.querySelector('.sq.bad')", "tried again, and it went")
    _ = js("document.querySelector('.sq .x').click()"); expect(yes("!tray.length && $('tray').hidden && !document.body.classList.contains('arrow')"), "taken out")
    // Files alone: a tap on the arrow sends them, with no words. Cards for them, in their colours, that open the file.
    _ = js("S.sends = []; pickFiles([pdf, csv])"); soon("tray.length === 2 && tray.every((it) => it.up)", "two files up"); _ = js("press('pointerdown'); press('pointerup')")
    soon("S.sends.length === 1 && S.sends[0].words === '' && S.sends[0].files.length === 2 && !mode", "a tap sends them, and doesn't listen"); _ = js("ends()"); soon("!busy", "done")
    expect(yes("\(last).querySelectorAll('.card').length === 2 && !\(last).querySelector('.you') && \(last).querySelector('.card b').textContent === 'Chart spec.pdf' && \(last).querySelector('.card small').textContent === '2.4 MB'"), "two cards, no words: \(text("\(last).textContent"))")
    expect(text("[...\(last).querySelectorAll('.badge')].map((b) => b.textContent + ' ' + getComputedStyle(b).backgroundColor).join()") == "PDF rgb(232, 69, 60),CSV rgb(47, 158, 91)", "their badges: \(text("[...\(last).querySelectorAll('.badge')].map((b) => b.textContent + ' ' + getComputedStyle(b).backgroundColor).join()"))")
    _ = js("\(last).querySelector('.card').click()"); expect(yes("opened.length === 1 && opened[0].startsWith('blob:')"), "a card opens the file: \(text("opened"))")
    // Holding with files in the box: say something with them.
    _ = js("S.sends = []; pickFiles([await fileOf(chart, 'again.png')])"); soon("tray[0]?.up", "one more"); _ = js("press('pointerdown')"); wait(0.45)
    expect(yes("mode === 'hold'"), "holding listens"); _ = js("hear('what about this one'); press('pointerup')"); soon("S.sends.length === 1 && S.sends[0].words === 'what about this one' && S.sends[0].files.length === 1 && !tray.length", "your words, with it"); _ = js("ends()"); soon("!busy", "done")
    // A video: its square has ▶; in the conversation, its poster, ▶ and how long it is. Three photos make a grid.
    _ = js("pickFiles([clipFile])"); soon("document.querySelector('.sq .play') && tray[0]?.up", "a video's square"); _ = js("document.querySelector('.sq .x').click()")
    _ = js("""
      const vposter = tdraw(400, 466, (g) => { const l = g.createLinearGradient(0, 0, 0, 466); l.addColorStop(0, '#2a3350'); l.addColorStop(1, '#12151d'); g.fillStyle = l; g.fillRect(0, 0, 400, 466); g.fillStyle = '#191c24'; g.fillRect(60, 110, 280, 180); g.strokeStyle = '#3ecf8e'; g.lineWidth = 6; tline(g, [[84, 260], [140, 200], [184, 236], [244, 160], [316, 260]]); });
      S.items = [sentItem('It freezes right here', [fileItem('vid000000001', 'clip.mov', 'video', { thumb: vposter.toDataURL(), src: 'blob:x', duration: 14 })]), bot('Got it. Is there a spec for how it should work?'),
        sentItem('', [fileItem('pdf000000001', 'Chart spec.pdf', 'pdf', { size: 2516582, src: '/file?id=pdf000000001&s=x' }), fileItem('csv000000001', 'trades.csv', 'file', { size: 86016, src: '/file?id=csv000000001&s=x' })]), bot('Thanks, reading it now.')]; S.sid = 'c9';
    """)
    soon("document.querySelector('#feed .tile .play') && document.querySelectorAll('#feed .card').length === 2", "a video and two files, from the log")
    expect(text("document.querySelector('#feed .tile .dur').textContent + ' ' + document.querySelector('#feed .tile').getAttribute('aria-label')") == "0:14 Play video, 0:14", "how long it is"); wait(0.3); shot("10e-video-and-files")
    _ = js("document.querySelector('#feed .tile').click()"); soon("$('vbody').querySelector('video[controls][playsinline]')", "it plays full screen"); _ = js("$('vx').click()")
    _ = js("S.items = [...S.items, sentItem('Three', ['a', 'b', 'c'].map((n, i) => fileItem('img00000000' + i, n + '.png', 'image', { thumb: (i % 2 ? sketch : chart).toDataURL() })))]")
    soon("document.querySelector('#feed .media.n3')", "three"); expect(text("getComputedStyle(document.querySelector('#feed .media.n3')).gridTemplateColumns.split(' ').length") == "2", "in two columns"); wait(0.3); shot("10f-three")
    // Dragged in (a screenshot's thumbnail, a photo from another app) or pasted into the box: the same way as picked. A fake
    // DataTransfer on a plain event, as the page reads only its types and files. Words dragged or pasted are left alone.
    _ = js("""
      window.dt = (files, words) => { const d = new DataTransfer(); files.forEach((f) => d.items.add(f)); if (words) d.setData('text/plain', words); return d; };
      window.fire = (type, at, d, field = 'dataTransfer') => { const e = new Event(type, { bubbles: true, cancelable: true }); Object.defineProperty(e, field, { value: d }); return !at.dispatchEvent(e); };
      S.holdUploads = false; S.sends = []; window.shotFile = await fileOf(chart, 'Screenshot.png'); window.taken = [fire('dragenter', $('feed'), dt([shotFile])), fire('dragover', $('t'), dt([shotFile]))];
    """)
    expect(yes("taken.every(Boolean) && $('dropzone').classList.contains('on') && $('dropzone').checkVisibility() && $('dropzone').getBoundingClientRect().height === innerHeight"), "files over the page: the drop state, over all of it"); shot("10g-dropping")
    _ = js("fire('dragleave', $('dropzone'), dt([shotFile]))"); expect(yes("!$('dropzone').classList.contains('on')"), "dragged away: gone")
    _ = js("window.taken = [fire('dragenter', $('feed'), dt([], 'hi')), fire('dragover', $('t'), dt([], 'hi')), fire('drop', $('t'), dt([], 'hi'))]")
    expect(yes("taken.every((t) => !t) && !$('dropzone').classList.contains('on') && !tray.length"), "words dragged in: left to the box")
    _ = js("fire('dragenter', $('feed'), dt([shotFile])); window.taken = fire('drop', $('dropzone'), dt([shotFile, csv]))")
    soon("taken && !$('dropzone').classList.contains('on') && tray.length === 2 && tray.every((it) => it.up) && tray[0].name === 'Screenshot.png'", "dropped: in the box and up, like picked")
    _ = js("window.taken = fire('paste', $('t'), dt([shotFile]), 'clipboardData')"); soon("taken && tray.length === 3 && tray[2].up && $('t').value === ''", "a pasted picture: a square, not words"); shot("10h-dropped-and-pasted")
    _ = js("window.taken = fire('paste', $('t'), dt([], 'just words'), 'clipboardData')"); expect(yes("!taken && tray.length === 3"), "pasted words: left to the box")
    _ = js("for (let i = 0; i < 8; i++) fire('paste', $('t'), dt([shotFile]), 'clipboardData')"); expect(yes("tray.length === 10"), "and the + button's limit: \(text("tray.length"))")
    _ = js("[...document.querySelectorAll('.sq .x')].forEach((x) => x.click())"); expect(yes("!tray.length"), "taken out again")
  }
  static func switching() {
    let stop = Stop(), read = { (f: String) in try! String(contentsOfFile: "helpers/" + f, encoding: .utf8) }; page.navigationDelegate = stop
    func load(_ url: String) { stop.on = false; page.loadHTMLString(read("phone.html").replacingOccurrences(of: "__SYNC__", with: read("sync.js")), baseURL: URL(string: url)!); wait(0.5); _ = js("document.head.insertAdjacentHTML('beforeend', '<style>* { transition: none !important; }</style>')") }
    func soon(_ c: String, _ what: String) { expect(until(c), what) }
    let H = "https://home.tail-fake.ts.net", home = H + "/?k=abc-1", mac = "https://studio.tail-fake.ts.net/?k=x", M = "https://studio.tail-fake.ts.net"
    load(mac); soon("typeof computers !== 'undefined' && document.querySelectorAll('#feed .reply').length > 0", "the Mac's page")
    // The key: kept for this address, out of the address at once, and only ever in a header.
    expect(text("location.href") == M + "/" && text("localStorage.getItem('key')") == "x", "the key is kept, and gone from the address: \(text("location.href"))")
    expect(yes("S.keys.length && S.keys.every((k) => k === 'x') && S.calls.every((u) => !u.includes('k='))", ), "sent in a header, never in an address")
    _ = js("openSheet('settings')"); soon("$('panel').querySelector('p.from')?.textContent === 'Served from Mac' && !$('from')", "one computer: just the line"); _ = js("$('panel').scrollTop = 999"); shot("8a-phone-settings-one-computer")
    _ = js("closeSheet(); openSheet('herd')"); expect(yes("$('panel').querySelector('p.from') && !$('panel').querySelector('button.from')"), "and in the herd, nothing to tap")
    // What only the Mac's page gets: names and addresses in this Tailscale network, and names that are only names. Never a key.
    _ = js("S.computers = [{ name: 'home <img src=x onerror=\"document.title=1\">', origin: '\(H)', key: 'aaaa1111' }, { name: 'plain', origin: 'http://home.tail-fake.ts.net' }, { name: 'other net', origin: 'https://box.tail-other.ts.net' }, { name: 'deeper', origin: 'https://a.box.tail-fake.ts.net' }, { name: 'web', origin: 'https://example.com' }, { name: 'path', origin: '\(H)/x' }, { name: 'js', origin: 'javascript:alert(1)' }]; closeSheet(); openSheet('settings'); loadComputers()")
    soon("$('from') && $('panel').querySelectorAll('[data-pc]').length === 2", "the list: \(text("[...$('panel').querySelectorAll('[data-pc]')].map((b) => b.textContent).join('|')"))")
    expect(text("[...$('panel').querySelectorAll('[data-pc]')].map((b) => b.textContent).join('|')") == "Mac✓|home <img src=x onerror=\"document.title=1\">›" && !yes("$('panel').querySelector('img')"), "the Mac with a check, and a name that's only a name")
    expect(yes("$('panel').querySelector('[aria-current]').classList.contains('sel') && !$('panel').querySelector('p.from')"), "the one you're on is yellow, and there's no other line")
    expect(text("localStorage.getItem('computers')") == "[{\"name\":\"Mac\",\"origin\":\"\(M)\"},{\"name\":\"home <img src=x onerror=\\\"document.title=1\\\">\",\"origin\":\"\(H)\",\"key\":\"aaaa1111\"}]", "kept on the phone: \(text("localStorage.getItem('computers')"))")
    // Not known yet (null): the list stays as it is.
    _ = js("S.computers = null; loadComputers()"); wait(0.3); expect(yes("computers.length === 2"), "null doesn't wipe it")
    _ = js("S.computers = [{ name: 'home <img src=x onerror=\"document.title=1\">', origin: '\(H)', key: 'aaaa1111' }]; closeSheet(); openSheet('herd')"); expect(yes("$('panel').querySelector('button.from').textContent.startsWith('Served from Mac')"), "the herd's line can be tapped"); shot("8b-phone-herd-line"); _ = js("$('panel').querySelector('button.from').click()"); soon("sheet === 'settings' && $('from')", "and it opens Settings there"); shot("8c-phone-settings-served-from")
    expect(yes("$('panel').querySelector('button.from, [data-pc]') && [...$('panel').querySelectorAll('[data-pc]')].every((b) => b.getBoundingClientRect().height >= 44)"), "44 points to tap")
    // Asleep: you stay, and it says so.
    stop.on = true; _ = js("S.calls = []; S.asleep = ['home.tail-fake.ts.net']; $('panel').querySelector('[data-pc=\"1\"]').click()"); soon("$('panel').textContent.includes('Can’t reach it')", "can't reach it"); shot("8d-phone-cant-reach"); expect(stop.went.isEmpty && text("location.href") == M + "/", "and you stay")
    // Awake, the first time: from the Mac's page with its link, once. The list and the way back after the #, which goes to no server.
    _ = js("S.links = { '\(H)': '\(home)' }; S.asleep = []; $('panel').querySelector('[data-pc=\"1\"]').click()"); for _ in 0..<40 where stop.went.isEmpty { wait(0.05) }
    var to = stop.went.first?.absoluteString ?? "", carried = to.split(separator: "#", maxSplits: 1).last.map(String.init)?.removingPercentEncoding ?? ""
    expect(to.hasPrefix(home + "#") && carried.contains(M) && carried.contains(H) && !carried.contains("k="), "there, with its link and the way back: \(to.prefix(60))")
    expect(yes("S.calls.filter((u) => u.startsWith('https://')).every((u) => u === '\(H)/ping')"), "only asked if it's there, with no key: \(text("S.calls.join(' ')"))")
    // The second time: no key, it has its own. After its key changed (a reset), its link once more.
    stop.went = []; _ = js("going = ''; $('panel').querySelector('[data-pc=\"1\"]').click()"); for _ in 0..<40 where stop.went.isEmpty { wait(0.05) }; to = stop.went.first?.absoluteString ?? ""
    expect(to.hasPrefix(H + "/#"), "the second time, no key: \(to.prefix(50))")
    stop.went = []; _ = js("going = ''; S.computers[0].key = 'bbbb2222'; loadComputers().then(() => $('panel').querySelector('[data-pc=\"1\"]').click())"); for _ in 0..<40 where stop.went.isEmpty { wait(0.05) }; to = stop.went.first?.absoluteString ?? ""
    expect(to.hasPrefix(home + "#"), "its key changed: its link again: \(to.prefix(50))")
    // On the other computer: the key is kept there, the list read, both out of the address at once, and the way back is in Settings.
    let list = carried.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!
    load(home + "#" + list); soon("document.querySelectorAll('#feed .reply').length > 0", "the other page"); expect(text("location.href") == H + "/" && text("localStorage.getItem('key')") == "abc-1", "the # and the key are out of the address at once: \(text("location.href"))")
    _ = js("openSheet('settings')"); soon("$('from') && [...$('panel').querySelectorAll('[data-pc]')].map((b) => b.textContent).join('|').startsWith('Mac›|home')", "the way back: \(text("$('panel').textContent"))")
    expect(yes("$('panel').querySelector('[aria-current]')?.textContent.startsWith('home')"), "and where you are"); _ = js("$('panel').scrollTop = 999"); shot("8e-phone-on-the-other-computer")
    // Back on it later, with no key in the address: the one it kept.
    load(H + "/"); soon("document.querySelectorAll('#feed .reply').length > 0 && S.keys.at(-1) === 'abc-1'", "its own key, kept")
    // Going back to the Mac's page from there: no key, it has its own.
    stop.on = true; stop.went = []; _ = js("openSheet('settings')"); soon("$('panel').querySelector('[data-pc]')", "the list"); _ = js("$('panel').querySelector('[data-pc]:not([aria-current])').click()"); for _ in 0..<40 where stop.went.isEmpty { wait(0.05) }
    expect((stop.went.first?.absoluteString ?? "").hasPrefix(M + "/#"), "back to the Mac, with no key: \(stop.went.first?.absoluteString.prefix(50) ?? "")"); stop.on = false
    // A computer this phone hasn't been to from the Mac's page: it says to do that once, with a way back. And it takes no list.
    load("https://box.tail-fake.ts.net/#" + list); soon("document.querySelector('.stop')", "no key here yet")
    expect(text("document.querySelector('.stop b').textContent") == "Open it once from your Mac’s page" && text("document.querySelector('.stop a')?.href") == M + "/" && text("document.querySelector('.stop a').textContent") == "Back to Mac" && yes("!(S.calls ?? []).some((u) => /herd|talk|watch/.test(u))"), "with a way back, and nothing asked: \(text("$('feed').textContent"))")
    expect(yes("localStorage.getItem('computers') === null || !JSON.parse(localStorage.getItem('computers')).some((c) => c.origin.includes('box'))"), "and no list taken without a key"); shot("8f-phone-open-it-once")
    // One whose key was reset: it forgets the key, and says so.
    load(H + "/"); _ = js("localStorage.setItem('test-reset', '1'); loadAgents()"); soon("document.querySelector('.stop')", "a reset key"); expect(text("document.querySelector('.stop b').textContent") == "This link changed" && yes("localStorage.getItem('key') === null"), "it says so, and forgets it"); _ = js("localStorage.removeItem('test-reset')")
  }
}
