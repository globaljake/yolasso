// The Mac's touches on the phone app's conversation (helpers/app), in the chat window (Sources/YoLasso/Chat.swift). The
// server adds this, and mac-chat.css, to /app/?mac=1. The conversation itself is the phone's, unchanged; here only what a
// Mac does differently:
//   - Enter sends, Shift-Enter is a new line (on the phone the keyboard's own key is Send).
//   - Pointing at a message shows when it was said (the phone swipes for that).
//   - The tapback bar's + opens the Mac's Character Viewer (the phone brings up its Emoji keyboard). Outside the app, as in a
//     browser, the phone's own grid shows instead.
//   - No talk button: on the Mac you hold the talk key. With words in the box the button is Send, as on the phone.
// Right-click on a message already opens the tapback bar (the phone's contextmenu).
import { useHost } from './emoji.js';

document.documentElement.classList.add('mac');
const mac = globalThis.webkit?.messageHandlers?.mac;

// ---- Enter sends. The skills picker takes Enter first (it prevents it), so only a plain Enter that nothing took is sent.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing || e.defaultPrevented || e.target?.id !== 't') return;
  const form = e.target.closest('form'); if (!form) return;
  e.preventDefault(); form.requestSubmit();
});

// ---- When a message was said, while you point at it: on its right, as the phone's swipe shows it.
export const timeOf = (at, now = Date.now()) => {
  const d = new Date(at), n = new Date(now), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), days = Math.round((day(n) - day(d)) / 864e5);
  if (days === 0) return time;
  if (days === 1) return `Yesterday ${time}`;
  if (days < 7) return `${d.toLocaleDateString([], { weekday: 'long' })} ${time}`;
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== n.getFullYear() && { year: 'numeric' }) })}, ${time}`;
};
const tip = Object.assign(document.createElement('div'), { id: 'yl-hover-time' });
tip.setAttribute('aria-hidden', 'true');
let over = null;
const show = (el) => {
  over = el;
  const feed = el.closest('#feed'), at = +el.dataset.at;
  if (!feed || !(at > 0)) return hide();
  if (!tip.isConnected) document.body.append(tip);
  const r = el.getBoundingClientRect(), f = feed.getBoundingClientRect(), mine = el.matches('.you');
  tip.textContent = timeOf(at);
  tip.classList.toggle('left', mine);
  tip.style.top = `${Math.round(r.top + r.height / 2)}px`;
  tip.style.left = mine ? `${Math.round(f.left + 14)}px` : '';
  tip.style.right = mine ? '' : `${Math.round(innerWidth - f.right + 14)}px`;
  tip.classList.add('on');
};
const hide = () => { over = null; tip.classList.remove('on'); };
document.addEventListener('pointerover', (e) => {
  const el = e.target instanceof Element ? e.target.closest('#feed [data-at]') : null;
  if (el !== over) (el ? show(el) : hide());
});
document.addEventListener('scroll', hide, true);
for (const e of ['contextmenu', 'pointerdown']) document.addEventListener(e, hide, true);      // the tapback bar, or a click, goes over it
addEventListener('blur', hide);

// ---- The tapback bar's +: the Character Viewer, which types what you pick into a box here that you can't see.
if (mac) {
  const box = Object.assign(document.createElement('input'), { id: 'yl-palette', type: 'text', tabIndex: -1, autocomplete: 'off' });
  box.setAttribute('aria-hidden', 'true');
  let heard = null, open = false;
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelector('.picker')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });      // the bar's own Esc
  box.addEventListener('input', () => { const v = box.value.trim(); box.value = ''; if (v) heard?.({ t: 'picked', emoji: v }); });
  // The tapback bar puts the keyboard on its first button as it opens: while the Viewer is up, the box keeps it.
  const keep = () => { if (open && document.activeElement !== box) box.focus({ preventScroll: true }); };
  document.addEventListener('focusin', (e) => { if (open && e.target !== box && e.target.closest?.('.picker')) keep(); });
  const host = {
    addListener: (_, f) => { heard = f; return Promise.resolve(); },
    emojiOpen: () => {
      if (!box.isConnected) document.body.append(box);
      open = true; box.value = ''; keep(); requestAnimationFrame(keep); setTimeout(keep, 60);
      mac.postMessage({ palette: true });
      return Promise.resolve({ ok: true });
    },
    emojiClose: () => { open = false; if (document.activeElement === box) box.blur(); return Promise.resolve(); },
  };
  useHost(() => host);
}
