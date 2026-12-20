// What setup.html and settings.html both draw with.
const $ = (q) => document.querySelector(q);
const post = (act, arg, more) => window.webkit?.messageHandlers?.app?.postMessage({ act, arg, more });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rope = (d, w) => `<path class="a draw" pathLength="1" stroke-width="${w}" d="${d}"/><path class="b" stroke-width="${w * .55}" stroke-dasharray="3 9" d="${d}"/>`;
const svg = (cls, box, inner) => `<svg class="rope ${cls}" viewBox="${box}" aria-hidden="true">${inner}</svg>`;

const keyHtml = (s, small) => {
  const { symbol, name } = s.key;
  const box = '0 0 300 190';
  return `<div id="key" class="${small ? 'small' : ''}">${svg('back', box, rope('M54 122C40 84 92 66 150 66S260 84 246 122', 8))}
    <div class="cap"><span>${esc(symbol)}</span><em>${esc(name)}</em></div>
    ${svg('front', box, rope('M54 122C64 150 110 158 150 158S236 150 246 122M246 122C262 92 276 60 300 6', 8))}</div>`;
};
// Below the key: how to change it, and what to press.
const pickHtml = (s) => s.capturing ? `<p class="${s.wrong ? 'bad' : ''}">${s.wrong ? '' : 'Press the key you want. '}${esc(s.says)}</p><button class="link" data-act="capture">Cancel</button>` : '<button class="link" data-act="capture">Use a different key</button>';
// A row: its name, a note, and what's on the right. These are HTML: escape what isn't ours.
const row = (name, why, right = '') => `<div class="row"><div><b>${name}</b>${why ? `<small>${why}</small>` : ''}</div>${right}</div>`;
const allow = (id, name, why, ok, button) => row(name, why, ok ? '<span class="ok">✓ Allowed</span>' : `<button class="go small" data-act="${id}" aria-label="${button}: ${name}">${button}</button>`);
