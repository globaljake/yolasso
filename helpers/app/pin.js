// The conversation stays at the bottom while you're there. Whatever changes size — a new message, an answer streaming in,
// a bubble's rope redrawn, the keyboard opening or closing, rotation, coming back to the app, a refetched conversation —
// it's put back at the bottom, measured after the change (the feed sits between the header and the bottom bar, so the
// bottom bar, the safe area and the keyboard are already outside it). Only scrolling up yourself stops that; scrolling
// back down, talking, sending or another agent (Elm's `feed.follow`) starts it again. While you edit your words, the
// caret's line stays in view too.
//
// The keyboard opening and the text box growing or shrinking are changes like those: if you were at the bottom just before,
// you stay there, so the newest message is never left behind the bar. A scroll that such a change causes (WebKit moving
// things for the keyboard) is never taken for yours.
//
// Scrolled up, reading, the messages you're looking at stay where they are while things change above them: the bar at the
// top coming or going, the oldest message leaving the log's end (it keeps its last 60), a stamp or a picture coming in.
// WebKit has no scroll anchoring of its own (`overflow-anchor`), so it's done here: the first message in view is noted
// after each scroll, and after a change the feed is moved by however far that message went (`hold`).
//
// The keyboard goes away the way it does in Messages: drag the conversation down, or tap it. (The app has no bar above
// the keyboard with a Done button.) And the page itself never scrolls, only the conversation in it: if WebKit moves the
// page (to show the text box over the keyboard), it's put straight back, so the header stays below the status bar.

let pinned = true, tell = () => {}, touching = false, lastTouch = 0, lastWheel = 0, queued = false;
let low = true, shifted = 0;   // low: at the bottom when last seen still (after a scroll of any kind, or a snap); shifted: when the layout last moved
let anchor = null;   // scrolled up: {el, top}, the first message in view and where it was
const NEAR = 40;   // px: "at the bottom"

const feed = () => document.getElementById('feed');
const atBottom = (f) => f.scrollHeight - f.scrollTop - f.clientHeight <= NEAR;

// The first message (not the bar pinned over them) that's in view, and where it is in the feed's view. From the layout
// (offsetTop), not what's drawn: a message held to react to grows a little, and that moves nothing.
const posOf = (f, el) => el.offsetTop - f.offsetTop;
const mark = (f) => {
  anchor = null;
  for (const el of f.children) {
    if (el.classList.contains('work') || !el.offsetParent || !el.offsetHeight) continue;
    const y = posOf(f, el); if (y + el.offsetHeight > f.scrollTop) { anchor = { el, top: y - f.scrollTop }; return; }
  }
};
// Scrolled up: that message back where it was, after whatever changed above it.
const hold = (f) => {
  if (anchor?.el.isConnected && anchor.el.parentNode === f) {
    const d = posOf(f, anchor.el) - f.scrollTop - anchor.top;
    if (Math.abs(d) >= 1) f.scrollTop += d;
  }
  mark(f);
};

const bottomNow = () => {
  const f = feed(); if (!f) return;
  if (!pinned) return hold(f);
  f.scrollTop = f.scrollHeight; low = true; anchor = null;
  // editing: the caret's line in view, even when your words are taller than the feed
  const ed = document.activeElement?.closest?.('yl-editable'), s = getSelection();
  if (ed && s.rangeCount) {
    const r = s.getRangeAt(0).getClientRects()[0] ?? s.getRangeAt(0).getBoundingClientRect(), box = f.getBoundingClientRect();
    if (r && r.height && r.top < box.top + 8) f.scrollTop -= box.top + 8 - r.top;
  }
};
// At the bottom now, before this frame is painted (a change Elm just drew, or a size just measured, is never seen at the
// old place: another agent's conversation shows at its newest message at once), and again next frame for what's drawn later.
const snap = () => {
  bottomNow();
  if (queued) return; queued = true;
  requestAnimationFrame(() => { queued = false; bottomNow(); });
};

/** Elm's `feed.follow`: on (to the bottom now, and stay), or off. */
export const follow = (on) => { pinned = on; if (on) snap(); else if (feed()) mark(feed()); };

/** Start keeping the bottom; `report` tells Elm when you scroll away from it or back (`feed.scrolled`). */
export function startPin(report) {
  tell = report;
  const sizes = new ResizeObserver(() => snap());
  const watch = (f) => {
    sizes.observe(f); [...f.children].forEach((c) => sizes.observe(c));
    new MutationObserver((ms) => { ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && sizes.observe(n))); snap(); })
      .observe(f, { childList: true, subtree: true, characterData: true });
    f.addEventListener('touchstart', () => { touching = true; }, { passive: true });
    addEventListener('touchend', () => { if (touching) { touching = false; lastTouch = Date.now(); } }, { passive: true });
    f.addEventListener('wheel', () => { lastWheel = Date.now(); }, { passive: true });
    // the keyboard away: a finger dragging the conversation down, or a tap on it (not on a link, a button or your words)
    let y0 = null, moved = false;
    const typing = () => { const a = document.activeElement; return a && (a.id === 't' || a.isContentEditable) ? a : null; };
    f.addEventListener('touchstart', (e) => { y0 = e.touches[0]?.clientY ?? null; moved = false; }, { passive: true });
    f.addEventListener('touchmove', (e) => {
      if (y0 === null) return; const dy = (e.touches[0]?.clientY ?? y0) - y0, a = typing();
      if (Math.abs(dy) > 10) moved = true;
      if (a && dy > 30 && !a.contains(e.target)) { a.blur(); y0 = null; }
    }, { passive: true });
    f.addEventListener('touchend', (e) => {
      const a = typing(); y0 = null;
      if (!moved && a && !a.contains(e.target) && !e.target.closest?.('a, button, label, input, textarea, [contenteditable], .mine')) a.blur();
    }, { passive: true });
    f.addEventListener('scroll', () => {
      if (!pinned) mark(f);
      if (Date.now() - shifted < 600) return;      // the keyboard or the bar moved things: not you
      low = atBottom(f);
      // only your own scrolling counts (a finger on it, its momentum after, or a wheel), not ours or a resize
      const yours = touching || Date.now() - lastTouch < 1200 || Date.now() - lastWheel < 400;
      if (!yours) return;
      const bottom = atBottom(f);
      if (bottom !== pinned) { pinned = bottom; if (!bottom) mark(f); tell({ t: 'feed.scrolled', bottom }); }
    }, { passive: true });
    snap();
  };
  // The keyboard, or the bar's height (the box grew or shrank): back to the bottom if you were there.
  const shift = () => {
    shifted = Date.now();
    if (low && !pinned) { pinned = true; tell({ t: 'feed.scrolled', bottom: true }); }
    snap();
  };
  const bars = new ResizeObserver(shift);
  // The feed is drawn by Elm: wait for it, and again if it's drawn anew.
  const look = () => {
    const f = feed(); if (f && !f.dataset.pinned) { f.dataset.pinned = '1'; watch(f); }
    const b = document.querySelector('footer'); if (b && !b.dataset.pinned) { b.dataset.pinned = '1'; bars.observe(b); }
  };
  new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
  look();
  addEventListener('resize', shift);
  window.visualViewport?.addEventListener('resize', shift);
  // the page stays put: only the conversation scrolls
  const still = () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); };
  addEventListener('scroll', still, { passive: true });
  window.visualViewport?.addEventListener('scroll', still);
  window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(still));
  // the keyboard comes up over a while: look again once it's there
  document.addEventListener('focusin', (e) => { if (e.target.id === 't') { shift(); setTimeout(shift, 350); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) snap(); });
}
