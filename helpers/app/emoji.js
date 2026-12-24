// <yl-emoji-picker>: the tapback bar's +, as Apple's own emoji keyboard (src/EmojiPicker.elm is its Elm side). In the
// iPhone app it asks the app to bring the Emoji keyboard up (ios/App/App/Lasso/EmojiKeys.swift): every emoji, recents,
// skin tones and the keyboard's search, from the bottom of the screen like typing. It's a custom element because the
// keyboard is the app's, not Elm's: up while the element is on the page and `open`, down when it goes.
//
// In:  `open` (property, true or false).
// Out: `pick`        { detail: { emoji } } for each key you tap (Elm decides whether it's an emoji: words do nothing)
//      `close`       the keyboard went away by itself (its Done key)
//      `unavailable` no Emoji keyboard to bring up: in a browser, an app from before build 23 (no `emojiOpen`), or a
//                    phone without the Emoji keyboard. Elm shows its own grid instead.
//
// Only one at a time (there's one tapback bar). The app's listener is added once, and goes to whichever is open.

import { nativePlugin } from './native.js';

let host = nativePlugin;   // the app's plugin (null in a browser); scripts/emoji.test.mjs gives a pretend one
export const useHost = (h) => { host = h; listening = false; current = null; count = 0; };

let current = null;    // the element whose keyboard is up
let count = 0;         // each open and close, in order: the app ignores an open that a later close already undid
let listening = false;

const listen = (yl) => {
  if (listening) return; listening = true;
  yl.addListener('emoji', (m) => current?.heard(m))?.catch?.(() => {});
};

if (typeof customElements !== 'undefined' && !customElements.get('yl-emoji-picker')) {
  customElements.define('yl-emoji-picker', class extends HTMLElement {
    set open(v) {
      v = !!v; if (v === this._open) return; this._open = v;
      if (this.isConnected) (v ? this.show() : this.hide());
    }
    get open() { return !!this._open; }

    connectedCallback() { if (this._open) this.show(); }
    disconnectedCallback() { this.hide(); }

    show() {
      const yl = host();
      if (!yl) return this.say('unavailable');
      listen(yl);
      current = this;
      const id = ++count;
      // never `await yl` itself (native.js): call the method on it
      yl.emojiOpen({ id }).then(
        (r) => { if (current === this && id === count && !r?.ok) { current = null; this.say('unavailable'); } },
        () => { if (current === this) { current = null; this.say('unavailable'); } },   // an app before build 23
      );
    }

    hide() {
      if (current !== this) return;
      current = null;
      host()?.emojiClose({ id: ++count })?.catch?.(() => {});
    }

    heard(m) {
      if (m?.t === 'picked' && typeof m.emoji === 'string') this.say('pick', { emoji: m.emoji });
      else if (m?.t === 'closed') { current = null; this.say('close'); }
    }

    // After the current render: Elm may be drawing this element right now.
    say(name, detail) { queueMicrotask(() => this.dispatchEvent(new CustomEvent(name, { detail }))); }
  });
}
