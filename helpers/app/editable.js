// Your words in their bubble, to edit while it keeps listening: a custom element, because a caret and late words don't
// mix with a virtual DOM. Elm gives the words once (`offer`), then the words you say go in where your cursor is
// (`edit.phrase`). It says `draft` on every change, and `send` on Enter.
//
// A phrase is what one recognizer has heard so far; it's revised as it goes (partial results), so its words live in one
// text node, put in at the cursor, and replaced as the phrase changes. When you type into it, delete it, or move the
// cursor away, that node is yours: it's never touched again, and the rest of the phrase goes in at the new cursor. A
// final phrase ends it; the next starts at the cursor as it is then.

let touch = null;   // where you last touched, so the caret goes there when editing starts
globalThis.addEventListener?.('pointerdown', (e) => {
  // only a touch on your words says where the caret goes: which letter you touched (the editable bubble is laid out a
  // little differently, so not the point itself)
  touch = null;
  const said = e.target?.closest?.('yl-rope.mine.pop')?.querySelector('span');
  const at = said && document.caretRangeFromPoint?.(e.clientX, e.clientY);
  if (at && said.contains(at.startContainer)) {
    const before = document.createRange(); before.selectNodeContents(said); before.setEnd(at.startContainer, at.startOffset);
    touch = before.toString().length;
  }
  // iOS raises the keyboard only for a focus inside the touch itself, and the bubble to edit is drawn a frame later: a
  // hidden field takes the focus now, and hands it to the bubble when it's there (the keyboard stays up).
  if (e.target?.closest?.('yl-rope.mine.pop')) keys().focus({ preventScroll: true });
}, { capture: true, passive: true });

let hidden = null;
const keys = () => {
  if (hidden?.isConnected) return hidden;
  hidden = document.createElement('textarea');
  hidden.setAttribute('aria-hidden', 'true'); hidden.tabIndex = -1;
  hidden.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0;pointer-events:none';
  document.body.append(hidden);
  return hidden;
};

const waiting = [];   // phrases that came before the bubble was drawn

/** `edit.focus`: the keyboard up, the caret where you touched your words (or at the end). */
export const editFocus = () => requestAnimationFrame(() => {
  const el = document.querySelector('yl-editable'); if (!el) return;
  const s = getSelection(), had = s.rangeCount && el.contains(s.getRangeAt(0).startContainer) ? s.getRangeAt(0).cloneRange() : null;
  el.focus({ preventScroll: true });
  const at = touch === null ? null : letter(el, touch); touch = null;
  // where you touched; else where the caret already was (resuming listening goes on there); else the end
  const go = at ?? had;
  if (go) { s.removeAllRanges(); s.addRange(go); } else { s.selectAllChildren(el); s.collapseToEnd(); }
  el.mark();
});

// A caret before the nth letter of el's text.
const letter = (el, n) => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node, left = n;
  while ((node = walk.nextNode())) { if (left <= node.data.length) { const r = document.createRange(); r.setStart(node, left); r.collapse(true); return r; } left -= node.data.length; }
  return null;
};

/** `edit.phrase`: { id, text, final }. */
export const editPhrase = (m) => {
  const el = document.querySelector('yl-editable');
  if (el) el.phrase(m); else waiting.push(m);
};

const words = (t) => t.split(/\s+/).filter(Boolean);

if (typeof customElements !== 'undefined' && !customElements.get('yl-editable')) {
  customElements.define('yl-editable', class extends HTMLElement {
    connectedCallback() {
      if (this.ready) return; this.ready = true;
      this.contentEditable = 'plaintext-only'; if (this.contentEditable !== 'plaintext-only') this.contentEditable = 'true';
      this.setAttribute('role', 'textbox'); this.setAttribute('aria-multiline', 'true'); this.setAttribute('aria-label', 'Your words'); this.setAttribute('enterkeyhint', 'send');
      this.textContent = this.getAttribute('offer') ?? '';   // once: after that the words are the bubble's own
      this.cur = null;   // the phrase being heard: { id, done (its words already put in), node, put, lead, trail }
      this.addEventListener('input', () => { this.release(); this.say(); });
      this.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.dispatchEvent(new CustomEvent('send')); } });
      document.addEventListener('selectionchange', this.moved = () => { if (!this.isConnected) return; if (!this.caretAfterNode()) this.release(); });
      waiting.splice(0).forEach((m) => this.phrase(m));
    }
    disconnectedCallback() { document.removeEventListener('selectionchange', this.moved); }

    // The text node with the phrase's words is yours once you touched it or moved away: what's in it stays, and the
    // phrase carries on from its next word.
    release() {
      const c = this.cur; if (!c?.node) return;
      c.done += words(c.put).length; c.node = null; c.put = '';
    }
    caretAfterNode() {
      const c = this.cur, s = getSelection(); if (!c?.node || !s.rangeCount) return true;
      const r = s.getRangeAt(0); if (!r.collapsed) return false;
      const n = c.node;
      if (r.startContainer === n) return r.startOffset >= n.data.length - c.trail.length;
      return r.startContainer === n.parentNode && r.startOffset === [...n.parentNode.childNodes].indexOf(n) + 1;
    }
    mark() { this.release(); }   // editing (re)starts: whatever's there is the bubble's

    // A phrase only ever adds words at your cursor, or revises its own words as they're heard, never fewer: your words,
    // and phrases already done, are never removed or replaced. An empty phrase, or a late one that's already done, is
    // nothing.
    phrase({ id, text, final }) {
      if (this.done?.has(id) || id < (this.latest ?? -Infinity)) return;   // late: that phrase is over
      this.latest = id;
      if (this.cur?.id !== id) {
        if (!words(text).length) { if (final) (this.done ??= new Set()).add(id); return; }
        this.release(); this.cur = { id, done: 0, node: null, put: '', lead: '', trail: '' };
      }
      const c = this.cur;
      // Never clobber: if the words in the node aren't what was put there, you changed them.
      if (c.node && (!c.node.isConnected || c.node.data !== c.lead + c.put + c.trail)) this.release();
      const rest = words(text).slice(c.done).join(' ');
      if (words(rest).length >= words(c.put).length && rest !== c.put) {
        if (c.node) { c.node.data = c.lead + rest + c.trail; c.put = rest; this.caretAfter(c.node); }
        else if (rest) this.insert(rest);
        this.say();
      }
      if (final) { this.release(); this.cur = null; (this.done ??= new Set()).add(id); }
    }
    insert(rest) {
      const c = this.cur, s = getSelection();
      let r = s.rangeCount && this.contains(s.getRangeAt(0).startContainer) ? s.getRangeAt(0) : null;
      if (!r) { r = document.createRange(); r.selectNodeContents(this); r.collapse(false); }
      r.collapse(false);   // a selection stays: the words go after it, never over it
      const before = this.charAt(r, -1), after = this.charAt(r, 1);
      c.lead = before && !/\s/.test(before) ? ' ' : ''; c.trail = after && !/\s/.test(after) ? ' ' : '';
      c.node = document.createTextNode(c.lead + rest + c.trail); c.put = rest;
      r.insertNode(c.node);
      if (this.contains(document.activeElement) || document.activeElement === this) this.caretAfter(c.node);
    }
    caretAfter(node) {
      if (document.activeElement !== this) return;
      const s = getSelection(), r = document.createRange();
      r.setStart(node, node.data.length - this.cur.trail.length); r.collapse(true); s.removeAllRanges(); s.addRange(r);
    }
    // The character just before (-1) or after (1) a collapsed range, in this bubble's text.
    charAt(r, side) {
      const all = document.createRange(); all.selectNodeContents(this);
      if (side < 0) { all.setEnd(r.startContainer, r.startOffset); const t = all.toString(); return t.slice(-1); }
      all.setStart(r.startContainer, r.startOffset); return all.toString().slice(0, 1);
    }
    say() { this.dispatchEvent(new CustomEvent('draft', { detail: this.innerText.replace(/\s+/g, ' ').trim() })); }
  });
}
