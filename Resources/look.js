// What setup.html and settings.html both draw with.
const $ = (q) => document.querySelector(q);
const post = (act, arg, more) => window.webkit?.messageHandlers?.app?.postMessage({ act, arg, more });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// A computer's name inside a sentence: never broken across lines (look.css .name). named(): the same for a sentence that has it in it,
// also without the "(whose)" a list puts after two with the same name.
const nameTag = (n) => `<span class="name">${esc(n)}</span>`;
const named = (text, n) => { const t = String(text ?? ''), it = [n, String(n).replace(/ \([^()]*\)$/, '')].find((x) => x && t.includes(x)); return it ? t.split(it).map(esc).join(nameTag(it)) : esc(t); };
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

// ---- The wait rope: a short yellow rope runs around a row while a computer is busy (setup's busy rows, the cards in Settings →
// Phone). Mark the row data-rope="busy | done | failed" with a data-rope-id, and its icon data-rope-icon; call ropes() after
// each draw. The pages redraw rows, so what's going on is kept by id: a rope carries on where it was, and the one that closes
// (green, then gone) or fades (it failed) finishes even if its row was drawn again meanwhile. With reduced motion: a still,
// thin yellow outline while it's busy, and nothing else.
const ROPE = { yellow: '#ffc93c', green: '#3ecf8e', lap: 1700, end: 500, pop: 350 }, ropeWas = new Map();
const ropeSize = new ResizeObserver((all) => all.forEach((e) => { const sv = e.target.querySelector(':scope > svg.wr'); if (sv) shape(sv); }));      // its length, again
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('still');
const roundRect = (w, h, r, i) => {
  const W = w - 2 * i, H = h - 2 * i, R = Math.max(0, Math.min(r, H / 2, W / 2));
  return `M${i + R} ${i}H${i + W - R}A${R} ${R} 0 0 1 ${i + W} ${i + R}V${i + H - R}A${R} ${R} 0 0 1 ${i + W - R} ${i + H}H${i + R}A${R} ${R} 0 0 1 ${i} ${i + H - R}V${i + R}A${R} ${R} 0 0 1 ${i + R} ${i}Z`;
};
// The rope's svg in that row, drawn for its size now. `how`: 'run', 'still', or 'close' / 'fade' (its end), `at`: ms into it.
const ropeIn = (row, how, at = 0) => {
  let sv = row.querySelector(':scope > svg.wr');
  if (!sv || sv.dataset.how !== how) {
    sv?.remove(); sv = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    sv.setAttribute('class', 'wr'); sv.setAttribute('aria-hidden', 'true'); sv.dataset.how = how; sv.innerHTML = '<path/>'; row.append(sv); ropeSize.observe(row);
  }
  shape(sv, at); return sv;
};
const shape = (sv, at) => {
  const p = sv.firstChild, b = sv.getBoundingClientRect(), how = sv.dataset.how; if (!b.width || !b.height) return;
  const d = roundRect(b.width, b.height, 14, 1.5); if (p.getAttribute('d') === d && at === undefined) return;
  p.setAttribute('d', d); const L = p.getTotalLength();
  Object.assign(p.style, { fill: 'none', stroke: how === 'close' ? ROPE.green : ROPE.yellow, strokeWidth: how === 'still' ? 1.5 : 2.5, strokeLinecap: 'round', strokeDasharray: how === 'still' ? '' : `${L * .16} ${L * .84}` });
  const was = p.getAnimations()[0], t = was ? was.currentTime : at ?? 0; p.getAnimations().forEach((a) => a.cancel());
  const run = how === 'run' ? p.animate([{ strokeDashoffset: 0 }, { strokeDashoffset: -L }], { duration: ROPE.lap, iterations: Infinity })
    : how === 'close' ? p.animate([{ strokeWidth: 5, opacity: 1 }, { strokeWidth: 2.5, opacity: 0 }], { duration: ROPE.end, easing: 'ease-out', fill: 'forwards' })
    : how === 'fade' ? p.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ROPE.end, easing: 'ease-out', fill: 'forwards' }) : null;
  if (run) { run.currentTime = t; if (how !== 'run') setTimeout(() => sv.remove(), Math.max(0, ROPE.end - t) + 20); }      // a timer: a window out of sight may hold its animations
};
function ropes() {
  const now = performance.now(), seen = new Set();
  for (const row of document.querySelectorAll('[data-rope][data-rope-id]')) {
    const id = row.dataset.ropeId, state = row.dataset.rope, was = ropeWas.get(id) ?? { state: '' }; seen.add(id);
    if (state === 'busy') {
      if (was.state !== 'busy') was.t0 = now;
      ropeIn(row, calm() ? 'still' : 'run', (now - was.t0) % ROPE.lap);
    } else if (was.state === 'busy' || (was.end && now - was.end < ROPE.end)) {
      // It's over: the rope closes in green and the check pops in, or it just fades. Again where it was, if the row was drawn anew.
      if (was.state === 'busy') { was.end = now; was.how = state === 'done' ? 'close' : 'fade'; }
      const into = now - was.end;
      if (calm()) row.querySelector(':scope > svg.wr')?.remove();
      else {
        if (row.querySelector(':scope > svg.wr')?.dataset.how !== was.how) ropeIn(row, was.how, into);      // the busy one becomes the closing one
        const icon = row.querySelector('[data-rope-icon]');
        if (was.how === 'close' && icon && !icon.getAnimations().some((a) => a.id === 'pop') && into < ROPE.pop) {
          const a = icon.animate([{ transform: 'scale(.4)' }, { transform: 'scale(1.18)', offset: .6 }, { transform: 'scale(1)' }], { duration: ROPE.pop, easing: 'cubic-bezier(.2,1.6,.4,1)' });
          a.id = 'pop'; a.currentTime = into;
        }
      }
    } else row.querySelector(':scope > svg.wr')?.remove();
    ropeWas.set(id, { ...was, state });
  }
  for (const id of ropeWas.keys()) if (!seen.has(id)) ropeWas.delete(id);
}
