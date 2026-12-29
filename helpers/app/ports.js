// The browser side of the port protocol (src/Protocol.elm). Elm says what to do on `toHost`; this module does it with what
// a browser has, and tells Elm what happened on `fromHost`. Inside the iPhone app the same messages will be backed by
// native Capacitor plugins instead: Elm doesn't know which.
//
// Every message to Elm is made by `wire`, and nowhere else, so scripts/port-fixtures.mjs can show Elm's tests exactly
// what this file sends.
//
// Inside the iPhone app (Capacitor), `connect` hands everything to web/native.js instead: native plugins answer the same
// messages, and Elm can't tell.

import { isNative, connectNative } from './native.js';
import { editFocus, editPhrase } from './editable.js';
import './emoji.js';   // <yl-emoji-picker>
import { startPin, follow } from './pin.js';
import { fileWire, makeFiles, openInTab } from './files.js';

export const wire = {
  speechStarted: () => ({ t: 'speech.started' }),
  speechWords: (pieces) => ({ t: 'speech.words', pieces }),
  speechRestarted: () => ({ t: 'speech.restarted' }),
  speechEnded: () => ({ t: 'speech.ended' }),
  speechError: (code) => ({ t: 'speech.error', code }),
  audioUnlocked: () => ({ t: 'audio.unlocked' }),
  audioStarted: (clip, seconds) => ({ t: 'audio.started', clip, seconds: Number.isFinite(seconds) ? seconds : null }),
  audioEnded: (clip) => ({ t: 'audio.ended', clip }),
  audioFailed: (clip, why) => ({ t: 'audio.failed', clip, why }),
  sendEvent: (stream, event) => ({ t: 'send.event', stream, event }),
  sendFailed: (stream, status) => ({ t: 'send.failed', stream, status: status ?? null }),
  sendClosed: (stream) => ({ t: 'send.closed', stream }),
  probeDone: (probe, ok) => ({ t: 'probe.done', probe, ok }),
  visible: (visible) => ({ t: 'visible', visible }),
  copied: (ok) => ({ t: 'copied', ok }),
  // Only the iPhone app's native talk button sends these (ios/App/App/Lasso/TalkButton.swift makes the same JSON).
  pressed: () => ({ t: 'press.down' }),
  released: (ms) => ({ t: 'press.up', ms }),
  // the text box's words, just before a press or a submit, when they changed without an `input` event (web/look.js `ylBox`)
  boxText: (text) => ({ t: 'box.text', text }),
  feedScrolled: (bottom) => ({ t: 'feed.scrolled', bottom }),
  tailscale: (off) => ({ t: 'tailscale', off }),   // the app only
  ...fileWire,     // uploads (web/files.js)
};

// What's kept on this phone, under these names: Elm gets it back as flags when the page opens.
const KEEP = ['talkBack', 'draft', 'dest', 'computers', 'reactions', 'replies'];
export function saved() {
  const out = {};
  for (const k of KEEP) { try { const v = localStorage.getItem('yl.' + k); if (v !== null) out[k] = JSON.parse(v); } catch {} }
  return out;
}
export function me() {
  let id = localStorage.getItem('yl.me'); if (!id) { id = 'phone-' + String(Math.random()).slice(2, 12); localStorage.setItem('yl.me', id); } return id;
}

export function connect(app) {
  startPin((m) => app.ports.fromHost.send(m));   // the page's own: the same in the app
  // Before the send button or Return acts: the box's words, if iOS changed them with no `input` event (web/look.js `ylBox`),
  // so Elm sends what you see. Capturing, so Elm hears them before the press or the submit itself.
  const boxNow = () => { const text = globalThis.ylBox?.(); if (typeof text === 'string') app.ports.fromHost.send(wire.boxText(text)); };
  document.addEventListener('submit', boxNow, true);
  document.addEventListener('pointerdown', (e) => { if (e.target.closest?.('.lasso')) boxNow(); }, true);
  document.addEventListener('pointerup', (e) => { if (e.target.closest?.('.lasso')) boxNow(); }, true);
  if (isNative()) return connectNative(app, boxNow);
  const tell = (m) => app.ports.fromHost.send(m);
  const jobs = {
    'speech.start': () => speech.start(), 'speech.stop': () => speech.stop(), 'speech.abort': () => speech.abort(),
    'audio.unlock': () => audio.unlock(), 'audio.load': (m) => audio.load(m.clip, m.url), 'audio.play': (m) => audio.play(m.clip), 'audio.stop': () => audio.stop(),
    haptic: (m) => haptic(m.kind), copy: (m) => copy(m.text), 'edit.focus': () => editFocus(), 'edit.phrase': (m) => editPhrase(m), 'feed.follow': (m) => follow(m.on),
    store: (m) => { try { localStorage.setItem('yl.' + m.key, JSON.stringify(m.value)); } catch {} },
    'send.open': (m) => send.open(m.stream, m.url, m.body), 'send.close': (m) => send.close(m.stream),
    probe: (m) => probe(m.probe, m.url), go: (m) => location.assign(m.url), awake: (m) => awake(m.on),
    'upload.start': (m) => files.start(m.id, m.url, m.file), 'upload.stop': (m) => files.stop(m.id),
    'file.open': (m) => openInTab(m.url), 'file.share': (m) => files.share(m, (f) => openInTab(f.url)),
  };
  const files = makeFiles(tell);
  // One update's messages come as a list, in order.
  app.ports.toHost.subscribe((list) => (Array.isArray(list) ? list : [list]).forEach((m) => { try { jobs[m.t]?.(m); } catch (e) { console.warn('yolasso port', m.t, e); } }));

  // ---- Speech: the phone's own recognizer. The phone may stop it mid-sentence; then a new one goes on, and Elm is told
  // (speech.restarted) so it carries what was heard. Only Elm ends a turn.
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const speech = (() => {
    let rec = null, turn = 0, stopping = false, fatal = false;
    const open = (mine) => {
      const r = rec = new SR(); r.lang = navigator.language || 'en-US'; r.interimResults = true; r.continuous = true;
      r.onstart = () => { if (turn === mine) tell(wire.speechStarted()); };
      r.onresult = (e) => { if (turn === mine && rec === r) tell(wire.speechWords(Array.from(e.results, (x) => x[0].transcript))); };
      r.onerror = (e) => { if (turn !== mine || e.error === 'aborted') return; if (e.error !== 'no-speech') fatal = true; tell(wire.speechError(e.error)); };
      r.onend = () => {
        if (turn !== mine || rec !== r) return; rec = null;
        if (stopping || fatal) tell(wire.speechEnded());
        else { tell(wire.speechRestarted()); setTimeout(() => { if (turn === mine && !stopping) open(mine); }, 150); }
      };
      try { r.start(); } catch { rec = null; tell(wire.speechError('start-failed')); }
    };
    return {
      start() { turn++; stopping = false; fatal = false; if (!SR) return tell(wire.speechError('unsupported')); open(turn); },
      stop() { stopping = true; if (!rec) return tell(wire.speechEnded()); try { rec.stop(); } catch { rec = null; tell(wire.speechEnded()); } },
      abort() { turn++; stopping = true; const r = rec; rec = null; try { r?.abort(); } catch {} },
    };
  })();

  // ---- Audio: iOS only plays sound started from a tap, so the engine is opened on one (audio.unlock) and replies play into
  // it later. Clips are fetched as soon as Elm queues them, and played when Elm says.
  try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
  const audio = (() => {
    let ctx = null, src = null, playing = 0, gen = 0; const clips = new Map();
    const engine = () => (ctx ??= new (window.AudioContext || window.webkitAudioContext)());
    // The talk button talks (as helpers/phone.html's and the app's own, TalkButton.swift): while it reads out loud, every
    // frame its bars take the voice's level (1 − e^(−4 × RMS): soft, so loud words still jump); quick up, slower down, the middle bar now, the left one a few frames
    // behind and the right one a few more. Between clips they rest low; once it's no longer speaking they're left alone.
    let meter = null, mouthOn = false;
    const metered = (c) => { try { if (meter?.context !== c) { const m = c.createAnalyser(); m.fftSize = 512; m.connect(c.destination); meter = m; } return meter; } catch { return c.destination; } };
    const mouth = () => {
      if (mouthOn || matchMedia('(prefers-reduced-motion: reduce)').matches) return; mouthOn = true;
      let voice = 0, was = null; const heard = [], d = new Uint8Array(512);
      const frame = () => {
        const b = document.querySelector('.lasso.talk'), bars = b ? [...b.querySelectorAll('.b')] : [];
        if (was && was !== b) { was.removeAttribute('data-voiced'); was.querySelectorAll('.b').forEach((x) => (x.style.transform = '')); }
        if (!(was = b)) return void (mouthOn = false);
        let now = 0;
        if (src && meter?.context === ctx) { meter.getByteTimeDomainData(d); now = 1 - Math.exp(-4 * Math.sqrt(d.reduce((a, v) => a + ((v - 128) / 128) ** 2, 0) / d.length)); }
        voice += (now - voice) * (now > voice ? .6 : .2); heard.push(voice); if (heard.length > 8) heard.shift();
        const ago = (n) => heard[Math.max(0, heard.length - 1 - n)];
        b.setAttribute('data-voiced', ''); bars.forEach((x, i) => (x.style.transform = `scaleY(${(.6 + ago([3, 0, 6][i]) * 1.1).toFixed(3)})`));
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    };
    return {
      unlock() {
        const c = engine(); c.resume().then(() => { if (c.state === 'running') tell(wire.audioUnlocked()); }, () => {});
        const b = c.createBufferSource(); b.buffer = c.createBuffer(1, 1, 22050); b.connect(c.destination); b.start(0);
      },
      load(clip, url) {
        if (clips.has(clip)) return; const c = engine();
        clips.set(clip, fetch(url, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('status ' + r.status); return r.arrayBuffer(); }).then((b) => c.decodeAudioData(b)));
        clips.get(clip).catch(() => {});
      },
      async play(clip) {
        const g = gen, made = clips.get(clip); if (!made) return tell(wire.audioFailed(clip, 'load'));
        let buf; try { buf = await made; } catch { clips.delete(clip); if (g === gen) tell(wire.audioFailed(clip, 'load')); return; }
        if (g !== gen) return; const c = engine();
        if (c.state !== 'running') await Promise.race([c.resume().catch(() => {}), new Promise((r) => setTimeout(r, 500))]);
        if (g !== gen) return; if (c.state !== 'running') { clips.delete(clip); return tell(wire.audioFailed(clip, 'locked')); }
        const s = src = c.createBufferSource(); s.buffer = buf; s.connect(metered(c)); playing = clip; mouth();
        s.onended = () => { clips.delete(clip); if (src === s) { src = null; tell(wire.audioEnded(clip)); } };
        try { s.start(0); tell(wire.audioStarted(clip, buf.duration)); } catch { src = null; clips.delete(clip); tell(wire.audioFailed(clip, 'play')); }
      },
      stop() { gen++; clips.clear(); const s = src; src = null; playing = 0; try { s?.stop(); } catch {} },
      tick() {      // the sound when your words go: a short soft drop
        if (!ctx || ctx.state !== 'running') return; const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
        o.frequency.setValueAtTime(880, t); o.frequency.exponentialRampToValueAtTime(440, t + 0.09); g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.13);
      },
    };
  })();

  // ---- Haptics: a browser has only vibrate (not on iPhone), so the send one is also the tick sound.
  const haptic = (kind) => { try { navigator.vibrate?.(kind === 'warn' ? [30, 40, 30] : 12); } catch {} if (kind === 'send') audio.tick(); };
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); tell(wire.copied(true)); } catch { tell(wire.copied(false)); } };

  // ---- Sending: POST /send answers with server-sent events. Each one goes to Elm as it comes.
  const send = (() => {
    const open = new Map();
    return {
      async open(stream, url, body) {
        const stop = new AbortController(); open.set(stream, stop); const mine = () => open.get(stream) === stop;
        try {
          const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: stop.signal, headers: { 'content-type': 'application/json' } });
          if (!res.ok) { if (mine()) tell(wire.sendFailed(stream, res.status)); return; }
          const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
          for (;;) {
            const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true });
            for (let i; (i = buf.indexOf('\n\n')) >= 0;) {
              const line = buf.slice(0, i).replace(/^data: /, ''); buf = buf.slice(i + 2);
              let e; try { e = JSON.parse(line); } catch { continue; } if (mine()) tell(wire.sendEvent(stream, e));
            }
          }
          if (mine()) tell(wire.sendClosed(stream));
        } catch { if (mine()) tell(wire.sendFailed(stream, null)); } finally { if (mine()) open.delete(stream); }
      },
      close(stream) { const s = open.get(stream); open.delete(stream); s?.abort(); },
    };
  })();

  // ---- Is another computer awake? A page can only ask for its icon, without reading the answer.
  const probe = async (id, url) => {
    try { await fetch(url, { mode: 'no-cors', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(6000) }); tell(wire.probeDone(id, true)); }
    catch { tell(wire.probeDone(id, false)); }
  };

  let lock = null;
  const awake = async (on) => { try { if (on) lock ??= (await navigator.wakeLock?.request('screen')) ?? null; else { const l = lock; lock = null; await l?.release(); } } catch {} };
  document.addEventListener('visibilitychange', () => { tell(wire.visible(!document.hidden)); if (!document.hidden && lock) { lock = null; awake(true); } });
}
