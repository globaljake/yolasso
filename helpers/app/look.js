// The two pieces of the look that Elm can't draw itself (src/View.elm uses them):
//
// <yl-rope class="you|reply …" [active]>: a talk bubble. A rope, like the logo (one rope that goes round the words and trails
// off below, helpers/sync.js's `rope`), only for your words while you say or fix them (`mine`, `active`) and the "working"
// dots (`wait`); the dots take the rope your words had. Everything else is a plain filled bubble from the start, with
// nothing moving: your words once sent, and every answer (`filled`: it takes the dots' place as it is, never thrown or
// grown). The rope and the fill are in the element's shadow, measured and drawn again whenever its size changes, so Elm
// only ever sees the words.
//
// <yl-icon name="…">: the page's small icons (helpers/phone.html and sync.js), as SVG.
//
// <yl-stamp at="ms" day="today|yesterday|weekday|older|year">: when things were said, over a message, as Messages has it
// ("Today 3:07 PM", "Tuesday 2:10 PM", "Mon, Dec 15 at 2:10 PM"), in the phone's language and 12/24-hour setting. Elm says
// which day (src/Stamp.elm, by the phone's calendar) and draws it again when that changes.
//
// <yl-media kind="image|video" mode="square|tile|full" thumb="…" src="…" [seconds="…"]>: a photo or video you sent. Its
// `file` property, when Elm gives it, is the phone's own File: shown from an object URL, at once, before (and after) it's
// on the computer. Without it, `thumb` (the computer's picture to show) and `src` (the file itself, to play).

const ICONS = {
  gear: '<svg class="i" viewBox="0 0 24 24"><circle cx="8" cy="7.5" r="2.4"/><path d="M10.8 7.5H20M4 7.5h1.6M13.2 16.5H4M20 16.5h-1.6"/><circle cx="16" cy="16.5" r="2.4"/></svg>',
  'speaker-on': '<svg class="i" viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/></svg>',
  'speaker-off': '<svg class="i" viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
  speaker: '<svg viewBox="0 0 16 16"><path d="M2 6v4h2.5L8 13V3L4.5 6z" fill="currentColor"/><path d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.3 6.3 0 0 1 0 9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>',
  copy: '<svg viewBox="0 0 16 16"><g fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8.5" rx="2"/><path d="M3.5 10.5a1.5 1.5 0 0 1-1-1.4V4a2 2 0 0 1 2-2H9a1.5 1.5 0 0 1 1.4 1"/></g></svg>',
  lasso: '<svg class="la" viewBox="-1 -2.5 64 64"><g fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 42C12 38 8 32 8 25C8 14 18 6 32 6S56 14 56 25S46 44 32 44C22 44 24 58 10 58"/><path class="b" d="M22 22V28"/><path class="b" d="M32 17V33"/><path class="b" d="M42 22V28"/></g></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>',
  arrow: '<svg class="ar" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg viewBox="0 0 16 16"><path d="M3 8.5l3.5 3.5L13 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  x: '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 2l8 8M10 2l-8 8"/></svg>',
  pencil: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 2.5l3 3L6 13H3v-3z"/><path d="M9 4l3 3"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>',
  // Go live (src/Call.elm): the + menu's items and the call screen's buttons, as in its prototype
  'call-mic': '<svg class="ic" viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/><path class="slash" d="M4 4l16 16"/></svg>',
  'call-screen': '<svg class="ic" viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M10 5h4"/><path class="slash" d="M3 4l18 16"/></svg>',
  'call-end': '<svg class="ic" viewBox="0 0 24 24"><path d="M3 14.5c5-4.6 13-4.6 18 0l-2.3 2.6-3.3-1.4v-2.4a10 10 0 0 0-6.8 0v2.4l-3.3 1.4z" fill="currentColor"/></svg>',
  'call-down': '<svg class="ic" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  'photo': '<svg class="ic" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="M21 15l-5-5-8 9"/></svg>',
  'camera': '<svg class="ic" viewBox="0 0 24 24"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.3"/></svg>',
};

if (typeof customElements !== 'undefined' && !customElements.get('yl-icon')) {
  customElements.define('yl-icon', class extends HTMLElement {
    static observedAttributes = ['name'];
    attributeChangedCallback() { this.innerHTML = ICONS[this.getAttribute('name')] ?? ''; }
  });
}

// helpers/sync.js's rope, for a bubble w × h: round the words, then a tail that trails off below.
const ropePath = (w, h) => {
  const r = Math.min(23, h / 2), k = r * .45, t = Math.min(r + 6, w / 2 - 4), long = (n) => (n > 2 * r + 12 ? 1.5 : 0);
  return `M${t - 1} ${h - 1}C${t - 12} ${h - 2} 0 ${h - k} 0 ${h - r}Q${-long(h)} ${h / 2} 0 ${r}C0 ${k} ${k} 0 ${r} 0Q${w / 2} ${-long(w)} ${w - r} 0C${w - k} 0 ${w} ${k} ${w} ${r}Q${w + long(h)} ${h / 2} ${w} ${h - r}`
    + `C${w} ${h - k} ${w - k} ${h} ${w - r} ${h}L${Math.min(t + 12, w - r)} ${h}C${t + 2} ${h} ${t + 4} ${h + 12} ${t - 13} ${h + 12}`;
};

// The filled talk bubble: the same rope path, closed by a gentle curve from the tail's tip back to the bubble's bottom
// edge, 19.5 px in from where the rope's tail leaves it, so the inside of the tail's curl fills too. `g`: 0, that curve
// lies on the tail (no tail area); 1, the full tail. It goes from 0 to 1 as the rope fades into the fill.
const P = (x, y) => `${+x.toFixed(2)} ${+y.toFixed(2)}`, mix = (a, b, x) => a + (b - a) * x;
const bez = (a, b, c, d, u) => { const l = (p, q) => [mix(p[0], q[0], u), mix(p[1], q[1], u)], ab = l(a, b), bc = l(b, c), cd = l(c, d), abc = l(ab, bc), bcd = l(bc, cd); return { pt: l(abc, bcd), right: [bcd, cd, d] }; };
const fillPath = (w, h, g) => {
  const r = Math.min(23, h / 2), k = r * .45, t = Math.min(r + 6, w / 2 - 4), long = (n) => (n > 2 * r + 12 ? 1.5 : 0);
  const o = Math.min(t + 12, w - r), tip = [t - 13, h + 12];
  // the bubble's corner on the tail's side, as the rope draws it: (t-1, h-1) → (0, h-r), split where the curve meets it
  const C = [[t - 1, h - 1], [t - 12, h - 2], [0, h - k], [0, h - r]], want = o - 13 * 1.5;
  let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; (bez(...C, m).pt[0] > want ? (lo = m) : (hi = m)); }
  const { pt: E, right } = want >= t - 1 ? { pt: [want, mix(h - 1, h, (want - t + 1) / 13)], right: null } : bez(...C, lo);
  const body = right ? `M${P(...E)}C${P(...right[0])} ${P(...right[1])} ${P(...right[2])}` : `M${P(...E)}L${t - 1} ${h - 1}C${t - 12} ${h - 2} 0 ${h - k} 0 ${h - r}`;
  const dx = E[0] - tip[0], dy = E[1] - tip[1], at = (a, q) => [tip[0] + a * dx - q * dy, tip[1] + a * dy + q * dx];
  const f1 = at(.3, .16), f2 = at(.7, .16);
  const c1 = [mix(t + 4, f1[0], g), mix(h + 12, f1[1], g)], c2 = [mix(t + 2, f2[0], g), mix(h, f2[1], g)], e = [mix(o, E[0], g), mix(h, E[1], g)];
  return `${body}Q${-long(h)} ${h / 2} 0 ${r}C0 ${k} ${k} 0 ${r} 0Q${w / 2} ${-long(w)} ${w - r} 0C${w - k} 0 ${w} ${k} ${w} ${r}Q${w + long(h)} ${h / 2} ${w} ${h - r}`
    + `C${w} ${h - k} ${w - k} ${h} ${w - r} ${h}L${o} ${h}C${t + 2} ${h} ${t + 4} ${h + 12} ${P(...tip)}C${P(...c1)} ${P(...c2)} ${P(...e)}L${P(...E)}Z`;
};
const FADE = 300, DRAW = 500, GROW = 450, ease = (x) => (x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

// `.w`: the rope and the fill, behind the words. `.on`: the rope shows; without it, the fill. The "working" dots
// (`.wait`) and your words while you say them (`.mine`) always have the rope.
const ROPE_CSS = `:host { display: block; isolation: isolate; }
  .w { position: absolute; inset: 0; z-index: -1; pointer-events: none; }
  svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; stroke-linecap: round; stroke-linejoin: round; }
  .rope { fill: none; stroke: var(--rope); stroke-width: 3.5; opacity: 0; transition: opacity .3s ease; }
  .back { fill: var(--fill); stroke: var(--fill); stroke-width: 3.5; opacity: 1; transition: opacity .3s ease; }
  .on .back, :host(:is(.mine, .wait)) .back { opacity: 0; } .on .rope, :host(:is(.mine, .wait)) .rope { opacity: 1; }
  :host(.you) svg { transform: scaleX(-1); }
  :host(.edit) .rope path { stroke-dasharray: .018 .014; }
  .c { display: contents; } .c.growing { display: block; }
  .thrown svg { animation: settle .75s ease-out; } .thrown .rope path { stroke-dasharray: 1; animation: throw ${DRAW / 1000}s ease-out both; }
  @keyframes throw { from { stroke-dashoffset: 1; } } @keyframes settle { from { rotate: -4deg; scale: 1.08; } 60% { rotate: 1deg; scale: .985; } }
  @media (prefers-reduced-motion: reduce) { svg, path { animation: none !important; } }`;


// The answer to what it was working on grows out of the "working" dots it takes the place of: the dots' rope grows from
// their size to the answer's, still a rope, with the words coming in as it grows; then, like a thrown one, it fades into
// the fill (talk back on: once it's being read out, and never before it has grown). Only an answer that comes in alone, right
// as the dots go (`left`), and not on the way back to the page; with no dots, it's thrown as before.
//
// When a rope may be thrown: never in the first moments of the page or of coming back to it (reload, resume), and never
// when several bubbles appear at once (a conversation shown, another agent's, its history, Elm drawing the list again).
// A bubble Elm takes away and puts back at once (the same message drawn again: its words grew, the list moved) keeps
// the rope it had, without being thrown again.
let calmUntil = Date.now() + 1500, gone = null, batch = [], left = null;
const calm = () => { calmUntil = Date.now() + 1200; };
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', calm);
  addEventListener('pageshow', calm); addEventListener('focus', calm);
  document.addEventListener('resume', calm);      // Capacitor, back from the background
}

if (typeof customElements !== 'undefined' && !customElements.get('yl-rope')) {
  customElements.define('yl-rope', class extends HTMLElement {
    constructor() {
      super();
      const s = this.attachShadow({ mode: 'open' });
      s.innerHTML = `<style>${ROPE_CSS}</style><div class="w"><svg class="back" aria-hidden="true"><path/></svg><svg class="rope" aria-hidden="true"><path pathLength="1"/></svg></div><div class="c"><slot></slot></div>`;
      this.w = s.querySelector('.w'); this.c = s.querySelector('.c'); this.svgs = s.querySelectorAll('svg'); this.fill = s.querySelector('.back path'); this.path = s.querySelector('.rope path');
      this.g = 1;
      this.sizes = new ResizeObserver(() => this.draw());
    }
    connectedCallback() {
      this.sizes.observe(this); queueMicrotask(() => this.draw());      // (measured after the rope is decided: no fade on arrival)
      // moved (Elm put it elsewhere in the list): it keeps what it has, rope or fill
      if (this.seen) { if (gone?.el === this) gone = null; if (left?.el === this) left = null; if (this.w.classList.contains('on') && !this.fading) this.later(); return; }
      this.seen = true;
      // `filled`: an answer. It comes in filled, in the dots' place, never thrown or grown.
      const now = Date.now(), typed = this.classList.contains('filled'), live = !typed && (this.hasAttribute('active') || this.classList.contains('wait') || this.classList.contains('new'));
      if (gone && now - gone.at < 300 && (live || this.classList.contains('mine'))) { this.rope(gone.born, false); gone = null; batch.push(null); return; }
      const fresh = now >= calmUntil && !document.hidden, thrown = live && fresh;
      const from = fresh && !typed && left && now - left.at < 300 && this.classList.contains('reply') && !this.classList.contains('wait') ? left : null;
      if (thrown) this.rope(now, true);
      batch.push(thrown || from ? { el: this, from } : null);
      if (batch.length === 1) queueMicrotask(() => {      // before it's painted: several at once is no arrival
        const all = batch; batch = [];
        if (all.length > 1) return all.forEach((e) => e?.el.unrope(true));
        const one = all[0];
        if (one?.from && !one.from.el.isConnected && !matchMedia('(prefers-reduced-motion: reduce)').matches) { left = null; one.el.grow(one.from.wh); }
      });
    }
    disconnectedCallback() {
      this.sizes.disconnect(); clearTimeout(this.timer);
      if ((this.w.classList.contains('on') || this.classList.contains('mine')) && !this.classList.contains('wait')) gone = { at: Date.now(), born: this.born ?? Date.now(), el: this };
      if (this.classList.contains('wait') && this.wh) left = { at: Date.now(), wh: this.wh, el: this };
    }
    // Out of the dots (`left`: their size): the rope grows to this bubble's size, the words coming in with it, and then it's
    // like a rope just drawn (`born`: `later` and `speaking` wait for the growth as for a draw).
    grow([w0, h0]) {
      const t0 = performance.now(); this.born = Date.now() + GROW - DRAW; this.g = 0;
      this.w.classList.add('on'); this.w.classList.remove('thrown'); this.c.classList.add('growing');
      this.growing = { w0, h0, x: 0 }; this.draw();
      const step = (n) => {
        const x = Math.min(1, (n - t0) / GROW); this.growing.x = ease(x);
        if (x < 1 && this.isConnected) { this.draw(); requestAnimationFrame(step); return; }
        this.growing = null; this.c.classList.remove('growing'); this.c.style.clipPath = this.c.style.opacity = ''; this.draw();
      };
      requestAnimationFrame(step); this.later();
    }
    rope(born, thrown) {
      this.born = born; this.g = 0; this.w.classList.add('on'); this.w.classList.toggle('thrown', thrown);
      if (thrown) setTimeout(() => this.w.classList.remove('thrown'), 800);
      this.later();
    }
    // the rope stays while it's being drawn (`DRAW`) and while the message is active; then it fades into the fill.
    // Yours: the moment its rope is drawn, whatever the agent does. `again`: still active, look again in a moment.
    later(again) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => (this.hasAttribute('speaking') ? this.attributeChangedCallback()
        : this.hasAttribute('active') || this.classList.contains('mine') || this.classList.contains('wait') ? this.later(true) : this.unrope()),
        again ? 250 : Math.max(0, this.born + DRAW - Date.now()));
    }
    // Elm's `speaking`: a reply starts being read out, and its rope fades into the fill right then (or, still being drawn,
    // the moment it's drawn)
    static observedAttributes = ['speaking'];
    attributeChangedCallback() {
      if (!this.w || !this.hasAttribute('speaking') || !this.w.classList.contains('on') || this.fading) return;
      if (this.born + DRAW > Date.now()) this.later(); else this.unrope();
    }
    unrope(now, dur = FADE) {
      clearTimeout(this.timer);
      const [back, rope] = this.svgs, done = () => {
        this.fading = null; this.w.querySelectorAll('*').forEach((e) => { e.style.transition = 'none'; });
        this.w.classList.remove('on', 'thrown'); back.style.opacity = rope.style.opacity = ''; this.g = 1; this.draw();
        requestAnimationFrame(() => requestAnimationFrame(() => this.w.querySelectorAll('*').forEach((e) => { e.style.transition = ''; })));
      };
      if (now) return done();
      // the rope fades, the fill comes, and the tail fills in: the closing curve swings up from lying on the tail
      this.fading = { t0: performance.now(), dur };
      [back, rope].forEach((e) => { e.style.transition = 'none'; });      // one cross-fade, frame by frame: the line out, the fill in
      const step = (n) => {
        const f = this.fading; if (!f) return;
        const x = Math.min(1, (n - f.t0) / f.dur);
        const e = ease(x); rope.style.opacity = 1 - e; back.style.opacity = e; this.g = ease(Math.max(0, (x - .15) / .85)); this.draw();
        if (x < 1 && this.isConnected) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    }
    draw() {
      const W = this.offsetWidth, H = this.offsetHeight; if (!W || !H) return;
      this.wh = [W, H]; let w = W, h = H;
      if (this.growing) {      // growing out of the dots: a smaller rope, from the same corner, and only as much of the words
        const { w0, h0, x } = this.growing; w = mix(Math.min(w0, W), W, x); h = mix(Math.min(h0, H), H, x);
        this.c.style.clipPath = `inset(0 ${(W - w).toFixed(1)}px ${(H - h).toFixed(1)}px 0)`; this.c.style.opacity = String(x);
      }
      this.svgs.forEach((v) => v.setAttribute('viewBox', `0 0 ${W} ${H}`)); this.path.setAttribute('d', ropePath(w, h)); this.fill.setAttribute('d', fillPath(w, h, this.g));
    }
  });
}

// With the keyboard up the page takes only what's still visible, so your words and the buttons stay above it
// (helpers/phone.html's `fit`). `keys` on <html> tightens the bottom bar.
//
// In the iPhone app the keyboard's height comes from iOS itself, the moment the keyboard starts to move
// (`ylKeyboard(px)`, from ios/App/App/Lasso/Shell.swift, which also keeps the page from scrolling): one source, so the
// bar is above the keyboard all the way, and nothing waits for WebKit to say what's still visible. In a browser, from
// visualViewport.
if (typeof window !== 'undefined' && window.visualViewport) {
  let native = false;
  const put = (keys, height) => {
    document.documentElement.classList.toggle('keys', keys);
    document.body.style.height = keys ? `${height}px` : '';
    scrollTo(0, 0);   // web/pin.js keeps the conversation at the bottom (if you were there)
  };
  window.ylKeyboard = (px) => { native = true; put(px > 0, innerHeight - px); };
  const fit = () => {
    const v = window.visualViewport; if (native || v.scale > 1.01) return;
    put(innerHeight - v.height > 120, v.height);
  };
  window.visualViewport.addEventListener('resize', fit);
  window.visualViewport.addEventListener('scroll', () => { if (document.documentElement.classList.contains('keys')) scrollTo(0, 0); });
}

// <yl-screen text="…" cols="80">: the agent's terminal in the session view, as it looks (helpers/phone.html's `look`):
// monospace, the whole width fitted down to 11 px (then it scrolls sideways), following the bottom unless you scrolled
// up, and never redrawn under your finger while you're selecting text to copy (it catches up after).
if (typeof customElements !== 'undefined' && !customElements.get('yl-screen')) {
  customElements.define('yl-screen', class extends HTMLElement {
    static observedAttributes = ['text', 'cols'];
    connectedCallback() {
      if (this.pre) return;
      this.pre = document.createElement('pre'); this.append(this.pre); this.low = true;
      this.addEventListener('scroll', () => { this.low = this.scrollHeight - this.scrollTop - this.clientHeight < 60; }, { passive: true });
      document.addEventListener('selectionchange', this.caught = () => { if (this.waiting && !this.selecting()) this.draw(); });
      this.draw();
    }
    disconnectedCallback() { document.removeEventListener('selectionchange', this.caught); }
    attributeChangedCallback() { if (this.pre) this.draw(); }
    selecting() { const s = getSelection(); return !!s && !s.isCollapsed && this.contains(s.anchorNode); }
    draw() {
      if (this.selecting()) { this.waiting = true; return; }
      this.waiting = false;
      const text = this.getAttribute('text') ?? '', cols = Number(this.getAttribute('cols')) || 80;
      this.pre.style.fontSize = Math.max(11, Math.min(14, (this.clientWidth - 24) / (cols * 0.603))) + 'px';
      if (this.pre.textContent === text) return;
      this.pre.textContent = text;
      if (this.low) this.scrollTop = 1e9;
    }
  });
}

// The text box grows with your words, up to about six lines, then scrolls; back to one line when it's sent. Elm sets its
// words too (cleared after sending, filled from what you said), so look again whenever they change.
if (typeof document !== 'undefined') {
  let last = null, lastPh = null, ruler = null;
  // The placeholder ("Message <agent>") on one line: cut with "…" when it's wider than the box
  const fitPlaceholder = (t) => {
    const full = t.dataset.ph; if (!full) return;
    const css = getComputedStyle(t), room = t.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - 2;
    const key = full + '|' + room; if (key === lastPh || room <= 0) return; lastPh = key;
    ruler ??= document.createElement('canvas').getContext('2d');
    ruler.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const fits = (s) => ruler.measureText(s).width <= room;
    let s = full;
    if (!fits(s)) { do s = s.slice(0, -1); while (s && !fits(s.trimEnd() + '…')); s = s.trimEnd() + '…'; }
    if (t.placeholder !== s) t.placeholder = s;
  };
  const grow = () => {
    // a little lower under picked files (the box has room for them above)
    const t = document.getElementById('t'); if (!t) return;
    fitPlaceholder(t);
    const low = t.closest('#box')?.classList.contains('files') ? 40 : 42, key = low + '|' + t.value; if (key === last) return; last = key;
    // Measuring shrinks the box to one line for a moment, and the layout that reads it gives the conversation that room: it
    // is cut back to fit, so it slid down behind the bar on every key you typed in a box of several lines, with nothing to
    // put it back (the box ends the same height, so nothing saw a change). Both scroll places are put back as they were.
    const f = document.getElementById('feed'), was = f?.scrollTop, inside = t.scrollTop;
    t.style.height = low + 'px';
    // empty: one line, whatever the placeholder (WebKit counts a wrapped placeholder in scrollHeight)
    if (t.value) t.style.height = Math.min(148, Math.max(low, t.scrollHeight)) + 'px';
    if (f && f.scrollTop !== was) f.scrollTop = was;
    if (t.scrollTop !== inside) t.scrollTop = inside;
  };
  document.addEventListener('input', (e) => { if (e.target.id === 't') { last = null; heard = e.target.value; grow(); } });
  setInterval(grow, 200);
  // The words Elm last heard from the box (its `input` events). iOS can change them with none: dictation into the box,
  // a suggestion picked, a correction put in. `ylBox()` gives the box's words when they're not those, else null: web/
  // native.js and ports.js tell Elm (`box.text`) just before the send button or Return acts. Words Elm put there itself
  // (cleared after sending, a draft) it has already: telling it again changes nothing. And just after a send, before Elm
  // has cleared the box on screen, the box still has what was heard: null, so the sent words don't come back.
  let heard = '';
  document.addEventListener('compositionend', (e) => { if (e.target.id === 't') last = null; });
  window.ylBox = () => { const t = document.getElementById('t'); return t && t.value !== heard ? (heard = t.value) : null; };
}

// ---- <yl-media>: photos and videos (see the top). One object URL per File, kept as long as the page: the same photo shows
// in the box, then in the conversation, then full screen.
const objectUrls = new WeakMap();
const urlOf = (file) => { if (!objectUrls.has(file)) objectUrls.set(file, URL.createObjectURL(file)); return objectUrls.get(file); };
const clock = (s) => (Number.isFinite(s) && s > 0 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');

if (typeof customElements !== 'undefined' && !customElements.get('yl-media')) {
  customElements.define('yl-media', class extends HTMLElement {
    static observedAttributes = ['kind', 'mode', 'thumb', 'src', 'seconds'];
    set file(f) { if (f !== this._file) { this._file = f; this.queue(); } }
    get file() { return this._file; }
    connectedCallback() { this.queue(); }
    attributeChangedCallback(name) {
      // only leaving the screen in the viewer: the video stops, nothing is drawn again
      if (name === 'mode' && this.drawn && this.full() && this.drawn.endsWith('full')) { this.pauseIfAway(); return; }
      this.queue();
    }
    full() { return (this.getAttribute('mode') ?? '').startsWith('full'); }
    pauseIfAway() { if ((this.getAttribute('mode') ?? '').includes('away')) this.querySelector('video')?.pause(); }
    queue() { if (!this.waiting) { this.waiting = true; queueMicrotask(() => { this.waiting = false; this.draw(); }); } }
    draw() {
      if (!this.isConnected) return;
      const kind = this.getAttribute('kind'), full = this.full(), local = this._file ? urlOf(this._file) : '';
      const key = [kind, local, this.getAttribute('thumb'), this.getAttribute('src'), this.getAttribute('seconds'), full ? 'full' : 'small'].join('|');
      if (key === this.drawn) return; this.drawn = key;
      const thumb = this.getAttribute('thumb') ?? '', src = this.getAttribute('src') ?? '';
      this.replaceChildren();
      if (kind !== 'video') {
        const img = document.createElement('img'); img.alt = ''; img.decoding = 'async'; img.draggable = false;
        img.src = local || thumb || src; img.onerror = () => this.classList.add('missing');
        return this.append(img);
      }
      const v = document.createElement('video');
      v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'metadata';
      if (full) { v.controls = true; if (!local && thumb) v.poster = thumb; v.src = local || src; this.append(v); return; }
      if (local) {
        // the first frame is the poster; its length shows bottom right
        v.muted = true; v.src = local + '#t=0.1'; v.onloadedmetadata = () => { this.len.textContent = clock(v.duration); };
        this.append(v);
      } else if (thumb) {
        const img = document.createElement('img'); img.alt = ''; img.src = thumb; img.onerror = () => img.remove(); this.append(img);
      }
      const play = document.createElement('span'); play.className = 'play'; play.innerHTML = '<svg viewBox="0 0 20 20"><path d="M6 3.5v13l11-6.5z" fill="#fff"/></svg>';
      this.len = document.createElement('span'); this.len.className = 'len'; this.len.textContent = clock(Number(this.getAttribute('seconds')));
      this.append(play, this.len);
    }
  });
}

// The file picker: emptied after each pick (Elm has the files by then), so picking the same file again still counts.
if (typeof document !== 'undefined') {
  document.addEventListener('change', (e) => { if (e.target.id === 'pick' || e.target.id === 'snap') setTimeout(() => { e.target.value = ''; }, 0); });
}

// An agent row's actions (src/View.elm `agentRow`): a swipe to the left slides the row over them, to the right back. Elm
// keeps which row is open; a swipe far enough taps its ⋯, which tells Elm. The row follows the finger meanwhile, and the
// tap that ends a swipe isn't a tap on the row.
if (typeof document !== 'undefined') {
  let sw = null;
  const width = (ar) => ar.querySelector('.acts')?.offsetWidth ?? 0;
  document.addEventListener('pointerdown', (e) => {
    const r = e.target.closest?.('.arow > .row'); if (!r || e.target.closest('button')) return;
    sw = { r, ar: r.parentNode, x: e.clientX, y: e.clientY, dx: 0, on: false, open: r.parentNode.classList.contains('open') };
  });
  document.addEventListener('pointermove', (e) => {
    if (!sw) return; const dx = e.clientX - sw.x, w = width(sw.ar);
    if (!sw.on && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - sw.y)) { sw.on = true; sw.ar.classList.add('drag'); }
    if (sw.on) { sw.dx = dx; sw.r.style.transform = `translateX(${Math.max(-w, Math.min(0, (sw.open ? -w : 0) + dx))}px)`; }
  });
  const end = () => {
    if (!sw) return; const { ar, r, dx, open, on } = sw; sw = null; if (!on) return;
    ar.classList.remove('drag'); r.style.transform = '';
    const want = open ? dx > -60 && dx < 60 : dx < -60;
    if (want !== open) ar.querySelector('.more')?.click();
    ar.justSwiped = true; setTimeout(() => { ar.justSwiped = false; }, 50);
  };
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  document.addEventListener('click', (e) => { const ar = e.target.closest?.('.arow'); if (ar?.justSwiped && !e.target.closest('.more')) e.stopPropagation(); }, true);
}

// When things were said (<yl-stamp>, and the swipe below), in the phone's language and 12/24-hour setting: Intl.
const when = (() => {
  const f = (o) => { try { return new Intl.DateTimeFormat(undefined, o); } catch { return new Intl.DateTimeFormat('en-US', o); } };
  const time = f({ hour: 'numeric', minute: '2-digit' }), weekday = f({ weekday: 'long' }), date = f({ weekday: 'short', month: 'short', day: 'numeric' }), year = f({ month: 'short', day: 'numeric', year: 'numeric' });
  let rel; try { rel = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }); } catch { rel = null; }
  const cap = (s) => s.charAt(0).toLocaleUpperCase() + s.slice(1);
  const days = { today: (d) => (rel ? cap(rel.format(0, 'day')) : 'Today'), yesterday: (d) => (rel ? cap(rel.format(-1, 'day')) : 'Yesterday'), weekday: (d) => weekday.format(d), older: (d) => date.format(d), year: (d) => year.format(d) };
  return {
    time: (ms) => time.format(new Date(ms)),
    // [the day part, what goes between, the time]: "Today" " " "3:07 PM", "Mon, Dec 15" " at " "2:10 PM"
    parts(ms, day) { const d = new Date(ms); return [(days[day] ?? days.older)(d), day === 'older' || day === 'year' ? ' at ' : ' ', time.format(d)]; },
  };
})();

if (typeof customElements !== 'undefined' && !customElements.get('yl-stamp')) {
  customElements.define('yl-stamp', class extends HTMLElement {
    static observedAttributes = ['at', 'day'];
    constructor() {
      super();
      const s = this.attachShadow({ mode: 'open' });
      s.innerHTML = '<style>b { font-weight: 600; }</style><b></b><span></span>';
      [this.b, this.t] = s.querySelectorAll('b, span');
    }
    connectedCallback() { this.draw(); }
    attributeChangedCallback() { this.draw(); }
    draw() {
      const at = Number(this.getAttribute('at')); if (!at || !this.b) return;
      const [day, between, time] = when.parts(at, this.getAttribute('day'));
      this.b.textContent = day; this.t.textContent = between + time;
    }
  });
}

// Each message's exact time, as Messages has it: swipe the conversation to the left and every bubble slides over, with its
// time at the right edge; let go and it springs back. Only sideways: an up-and-down move is the scroll's (the feed is
// `touch-action: pan-y`, so the phone keeps those), and holding a message to react, a field, a card or a picture swipes
// nothing. Elm gives the times (`data-at` on each message, src/View.elm); the times are drawn over the page here.
if (typeof document !== 'undefined') {
  const MAX = 72;
  let sw = null;
  const skip = '[contenteditable], .card, yl-screen, .media, input, textarea, pre, .tapbar';
  document.addEventListener('pointerdown', (e) => {
    const feed = e.target.closest?.('#feed');
    if (!feed || !e.isPrimary || e.target.closest(skip) || feed.querySelector('.lifted') || e.pointerType === 'mouse' && e.button !== 0) return;
    sw = { feed, x: e.clientX, y: e.clientY, on: false, layer: null };
  });
  const labels = (feed) => {
    const layer = document.createElement('div'); layer.className = 'yl-times'; layer.setAttribute('aria-hidden', 'true');
    const box = feed.getBoundingClientRect();      // over the feed only: not over the bar at the top or the box below
    Object.assign(layer.style, { top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px` });
    for (const m of feed.querySelectorAll('[data-at]')) {
      const r = m.getBoundingClientRect(); if (r.bottom < box.top || r.top > box.bottom) continue;
      const l = document.createElement('span'); l.textContent = when.time(Number(m.dataset.at));
      l.style.top = `${r.top - box.top + Math.min(r.height, 44) / 2}px`; layer.append(l);
    }
    document.body.append(layer); return layer;
  };
  const move = (dx) => {
    // past MAX it gives a little, as a rubber band
    const d = dx > -MAX ? Math.min(0, dx) : -MAX - (Math.sqrt(-dx - MAX + 1) - 1) * 4;
    sw.feed.style.setProperty('--swipe', `${d}px`); sw.layer.style.setProperty('--swipe', `${d}px`); sw.layer.style.setProperty('--o', Math.min(1, -d / MAX));
  };
  document.addEventListener('pointermove', (e) => {
    if (!sw || !e.isPrimary) return; const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    if (!sw.on) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dx > -8 || Math.abs(dy) >= Math.abs(dx)) { sw = null; return; }      // up, down or to the right: not this
      sw.on = true; sw.layer = labels(sw.feed); sw.feed.classList.remove('spring'); sw.feed.classList.add('swiping');
      try { sw.feed.setPointerCapture(e.pointerId); } catch {}
    }
    move(dx);
  });
  const end = () => {
    if (!sw) return; const { feed, layer, on } = sw; sw = null; if (!on) return;
    feed.classList.add('spring'); layer.classList.add('spring');
    feed.style.setProperty('--swipe', '0px'); layer.style.setProperty('--swipe', '0px'); layer.style.setProperty('--o', 0);
    feed.justSwiped = true; setTimeout(() => { feed.justSwiped = false; }, 50);
    setTimeout(() => { if (feed.style.getPropertyValue('--swipe') === '0px') feed.classList.remove('swiping', 'spring'); layer.remove(); }, 320);
  };
  document.addEventListener('pointerup', end); document.addEventListener('pointercancel', end);
  // the tap that ends a swipe isn't a tap on what's under it
  document.addEventListener('click', (e) => { if (e.target.closest?.('#feed')?.justSwiped) { e.stopPropagation(); e.preventDefault(); } }, true);
}
