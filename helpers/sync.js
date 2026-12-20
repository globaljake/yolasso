// Part of both pages, the phone's and the bar's (the app and the server put it in). It brings the messages on screen in line
// with the conversation in the agent's own log, so your phone and your Mac show the same one, wherever you said it.
//
// What you said here, and the answer, are on screen before the log has them. They're marked as this page's `own`, and
// recognised in the log later, so nothing shows twice. An answer of our own can differ from the log ("I can't find that
// agent"), so any answer in its place counts. Anything without a mark (a step, an error) stays with the message above it.
const keyOf = (kind, text) => kind[0] + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 200);
const mark = (el, kind, text, own) => Object.assign(el, { k: keyOf(kind, text), own });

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
// items: the log's messages, [{kind: you | say, text}]. make(item) puts a new one at the end of `box`. Says whether anything changed.
function sync(box, items, make) {
  const was = [...box.children].filter((e) => e.k), now = items.map((i) => keyOf(i.kind, i.text)), { at, from, n } = overlap(was, now);
  if (!now.length) return false;
  const late = from + n === now.length;      // the log, as it was read, ends here: what we have of our own after it is newer
  const gone = new Set(was.filter((e, i) => (i < at || i >= at + n) && !(e.own && (n ? late && i >= at + n : was.every((x) => x.own))))), first = was.find((e) => !gone.has(e));
  let drop = false; for (const e of [...box.children]) { if (e.k) drop = gone.has(e); if (drop) e.remove(); }
  was.slice(at, at + n).forEach((e, i) => { e.k = now[from + i]; e.own = false; });
  const put = (i) => mark(make(i), i.kind, i.text, false);
  const before = n || first ? items.slice(0, n ? from : undefined) : [], after = n ? items.slice(from + n) : first ? [] : items;
  for (const i of before) box.insertBefore(put(i), first);
  after.forEach(put);
  return gone.size + before.length + after.length > 0;
}

// The little speaker at the end of a reply: tap to hear it again, and once more to stop. Only the reply's words go to the voice.
const speaker = (reply, text, tap) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'again'; b.setAttribute('aria-label', 'Say this again');
  b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 6v4h2.5L8 13V3L4.5 6z" fill="currentColor"/><path d="M10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.3 6.3 0 0 1 0 9" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
  b.onclick = (e) => { e.stopPropagation(); tap(reply, text); };
  reply.append(b); return reply;
};
const speaking = (reply, on) => { reply.classList.toggle('saying', on); reply.querySelector('.again')?.setAttribute('aria-label', on ? 'Stop' : 'Say this again'); };

// Each message sits in a lasso, like the logo: one rope that goes round the words and trails off below. `size`: 1 is the phone's.
const rope = (d, size = 1) => {
  const w = d.offsetWidth / size, h = d.offsetHeight / size, r = Math.min(23, h / 2), k = r * .45, t = Math.min(r + 6, w / 2 - 4), long = (n) => (n > 2 * r + 12 ? 1.5 : 0);
  const p = `M${t - 1} ${h - 1}C${t - 12} ${h - 2} 0 ${h - k} 0 ${h - r}Q${-long(h)} ${h / 2} 0 ${r}C0 ${k} ${k} 0 ${r} 0Q${w / 2} ${-long(w)} ${w - r} 0C${w - k} 0 ${w} ${k} ${w} ${r}Q${w + long(h)} ${h / 2} ${w} ${h - r}`
    + `C${w} ${h - k} ${w - k} ${h} ${w - r} ${h}L${Math.min(t + 12, w - r)} ${h}C${t + 2} ${h} ${t + 4} ${h + 12} ${t - 13} ${h + 12}`;
  d.querySelector('.rope')?.remove(); d.insertAdjacentHTML('beforeend', `<svg class="rope" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${p}" pathLength="1"/></svg>`);
};
