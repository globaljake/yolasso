// Part of both pages, the phone's and the bar's (the app and the server put it in). It brings the messages on screen in line
// with the conversation in the agent's own log, so your phone and your Mac show the same one, wherever you said it.
//
// What you said here, and the answer, are on screen before the log has them. They're marked as this page's `own`, and
// recognised in the log later, so nothing shows twice. An answer of our own can differ from the log ("I can't find that
// agent"), so any answer in its place counts. Anything without a mark (a step, an error) stays with the message above it.
// Files sent with it count too, by id: they can be all there is.
const keyOf = (kind, text, files) => kind[0] + ((files ?? []).map((f) => f.id).join('') + text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 200);
const mark = (el, kind, text, own, files) => Object.assign(el, { k: keyOf(kind, text, files), own });

// Pure: the run of messages that is both on screen and in the log: {at: where on screen, from: where in the log, n}. The same
// words can be there more than once, so the run where most is the same counts, then the one the log has had before: what you
// just said again isn't what you said the first time.
const overlap = (was, now) => {
  let best = { at: 0, from: 0, n: 0, sure: 0, known: 0 };
  for (let at = 0; at < was.length; at++) for (let from = 0; from < now.length; from++) {
    let n = 0, sure = at && from && now[from][0] === 's' ? -.5 : 0, known = 0;      // an answer to something else is less sure
    for (; at + n < was.length && from + n < now.length; n++) {
      const w = was[at + n]; if (w.k === now[from + n]) { sure++; if (!w.own) known++; } else if (!(w.own && w.k[0] === 's' && now[from + n][0] === 's')) break;
    }
    if (sure > 0 && (sure - best.sure || known - best.known || n - best.n) >= 0) best = { at, from, n, sure, known };
  }
  return best;
};
// items: the log's messages, [{kind: you | say, text, files?}]. make(item) puts a new one at the end of `box`. Says whether anything changed.
function sync(box, items, make) {
  const was = [...box.children].filter((e) => e.k), now = items.map((i) => keyOf(i.kind, i.text, i.files)), { at, from, n } = overlap(was, now);
  if (!now.length) return false;
  const late = from + n === now.length;      // the log, as it was read, ends here: what we have of our own after it is newer
  const gone = new Set(was.filter((e, i) => (i < at || i >= at + n) && !(e.own && (n ? late && i >= at + n : was.every((x) => x.own))))), first = was.find((e) => !gone.has(e));
  let drop = false; for (const e of [...box.children]) { if (e.k) drop = gone.has(e); if (drop) e.remove(); }
  was.slice(at, at + n).forEach((e, i) => { e.k = now[from + i]; e.own = false; });
  const put = (i) => mark(make(i), i.kind, i.text, false, i.files);
  const before = n || first ? items.slice(0, n ? from : undefined) : [], after = n ? items.slice(from + n) : first ? [] : items;
  for (const i of before) box.insertBefore(put(i), first);
  after.forEach(put);
  return gone.size + before.length + after.length > 0;
}

// Web addresses become links, only http and https: [words](address), <address>, or one on its own, without the punctuation after it.
// `draw` turns the rest of the text into safe html; it gets a mark in place of each link. `code`: there [words](…) stays as it is.
const WEB = /!?\[([^\[\]\n]+)\]\(\s*<?(https?:\/\/(?:[^\s()<>"]|\([^\s()<>"]*\))+)>?(?:\s+"[^"\n]*")?\s*\)|<(https?:\/\/[^\s<>"]+)>|https?:\/\/[^\s<>"`]+/gi, BARE = /https?:\/\/[^\s<>"`]+/gi;
const bareUrl = (u) => {
  for (;;) { const c = u.at(-1), open = { ')': '(', ']': '[', '}': '{' }[c]; if (open ? u.split(c).length > u.split(open).length : /[.,;:!?'*…’”»。，）]/.test(c)) u = u.slice(0, -1); else return u; }
};
const linked = (text, draw, code) => {
  const all = [], safe = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const marked = text.replace(/[\uE000-\uE003]/g, '').replace(code ? BARE : WEB, (was, words, to, angle) => {
    if (code) to = angle = undefined;      // BARE has no groups
    const url = to ?? angle ?? bareUrl(was); if (!/^https?:\/\/[^\s/?#]/i.test(url)) return was;
    const n = all.push(url) - 1; return to ? `\uE000${n}\uE002${words}\uE003` : `\uE000${n}\uE001${angle ? '' : was.slice(url.length)}`;
  });
  const a = (n, cls = '') => `<a href="${safe(all[n])}"${cls} target="_blank" rel="noopener noreferrer" draggable="false">`;
  return draw(marked).replace(/\uE000(\d+)\uE001/g, (_, n) => `${a(n, all[n].length > 80 ? ' class="long"' : '')}${safe(all[n])}</a>`).replace(/\uE000(\d+)\uE002/g, (_, n) => a(n)).replace(/\uE003/g, '</a>');
};
// A message as you'd paste it somewhere else: no markdown, and every address in full.
const plain = (text) => text.replace(WEB, (was, words, to, angle) => (to ? (words === to ? to : `${words} (${to})`) : angle ?? was)).replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/^#{1,6} +/gm, '').trim();

// The little speaker at the end of a reply: tap to hear it again, and once more to stop. Only the reply's words go to the voice.
const speaker = (reply, text, tap) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'again'; b.setAttribute('aria-label', 'Say this again');
  b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6v4h2.5L8 13V3L4.5 6z" fill="currentColor"/><path d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.3 6.3 0 0 1 0 9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
  b.onclick = (e) => { e.stopPropagation(); tap(reply, text); };
  beside(reply, b); return reply;
};
// A small button goes right behind the last word, and stays on its line.
const beside = (reply, b) => {
  const was = reply.querySelector?.('.tail'), end = [...reply.children ?? []].find((e) => e.matches?.('.rope')), put = (x) => (end ? end.before(x) : reply.append(x)); if (was) return was.append(b);
  let n = end ? end.previousSibling : reply.lastChild; while (n?.lastChild) n = n.lastChild;
  const m = n?.nodeType === 3 && !n.parentElement.closest('a, code, pre') && n.data.match(/(^|\s)(\S{1,24}\s*)$/); if (!m || (m.index === 0 && !m[1] && n !== reply.firstChild && /\w/.test(m[2]))) return put(b);      // not half a word, after bold or so
  const t = document.createElement('span'); t.className = 'tail'; const last = n.splitText(m.index + m[1].length); last.after(t); t.append(last, b);
};
const speaking = (reply, on) => { reply.classList.toggle('saying', on); reply.querySelector('.again')?.setAttribute('aria-label', on ? 'Stop' : 'Say this again'); };

// The lasso you talk with, on both: a dark lasso in a circle that has the colour of what's going on. Never only the colour: there are
// words next to it, its bars and its size move, and it has a name.
const STATES = { idle: '#ffc93c', listen: '#ff4d5a', sent: '#3ecf8e', work: '#7aa2ff', talk: '#b18cff' };
const LASSO = '<svg class="la" viewBox="-1 -2.5 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 42C12 38 8 32 8 25C8 14 18 6 32 6S56 14 56 25S46 44 32 44C22 44 24 58 10 58"/><path class="b" d="M22 22V28"/><path class="b" d="M32 17V33"/><path class="b" d="M42 22V28"/></g></svg>';      // a little down and right: its tail makes it look off centre
const BUTTON = `.lasso { position: relative; z-index: 0; border-radius: 50%; display: grid; place-items: center; background: var(--c); color: #15171e; transition: background .2s, transform .18s cubic-bezier(.2,1.5,.4,1); }
  ${Object.entries(STATES).map(([k, c]) => `.lasso.${k} { --c: ${c}; }`).join(' ')}
  .lasso::before { content: ''; position: absolute; inset: 0; z-index: -1; border-radius: 50%; background: var(--c); opacity: 0; pointer-events: none; } .lasso.listen::before { opacity: .28; animation: breathe 1.2s ease-in-out infinite; }
  .lasso .la { display: block; overflow: visible; } .lasso .b { transform-box: fill-box; transform-origin: center; }
  .lasso:is(.listen, .talk) .b { animation: bars .9s ease-in-out infinite; } .lasso.work .b { animation: wait 1.2s ease-in-out infinite; } .lasso .b:nth-of-type(3) { animation-delay: -.6s !important; } .lasso .b:nth-of-type(4) { animation-delay: -.3s !important; }
  @keyframes breathe { 50% { transform: scale(1.24); opacity: .14; } } @keyframes bars { 0%, 100% { transform: scaleY(.55); } 40% { transform: scaleY(1); } 70% { transform: scaleY(.75); } } @keyframes wait { 50% { opacity: .25; } }
  @media (prefers-reduced-motion: reduce) { .lasso, .lasso * , .lasso::before { animation: none !important; transition: none !important; } }`;
// Puts it in that button, or only changes its state.
const lasso = (el, state) => {
  if (!el.querySelector('.la')) { document.head.insertAdjacentHTML('beforeend', `<style>${BUTTON}</style>`); el.insertAdjacentHTML('afterbegin', LASSO); el.classList.add('lasso'); }
  for (const k in STATES) el.classList.toggle(k, k === state);
};

// Each message sits in a lasso, like the logo: one rope that goes round the words and trails off below. `size`: 1 is the phone's.
const rope = (d, size = 1) => {
  const w = d.offsetWidth / size, h = d.offsetHeight / size, r = Math.min(23, h / 2), k = r * .45, t = Math.min(r + 6, w / 2 - 4), long = (n) => (n > 2 * r + 12 ? 1.5 : 0);
  const p = `M${t - 1} ${h - 1}C${t - 12} ${h - 2} 0 ${h - k} 0 ${h - r}Q${-long(h)} ${h / 2} 0 ${r}C0 ${k} ${k} 0 ${r} 0Q${w / 2} ${-long(w)} ${w - r} 0C${w - k} 0 ${w} ${k} ${w} ${r}Q${w + long(h)} ${h / 2} ${w} ${h - r}`
    + `C${w} ${h - k} ${w - k} ${h} ${w - r} ${h}L${Math.min(t + 12, w - r)} ${h}C${t + 2} ${h} ${t + 4} ${h + 12} ${t - 13} ${h + 12}`;
  d.querySelector('.rope')?.remove(); d.insertAdjacentHTML('beforeend', `<svg class="rope" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${p}" pathLength="1"/></svg>`);
};
