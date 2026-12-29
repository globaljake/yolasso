// Files you send (src/Machine.elm `pickFiles`): the browser half, the same in the iPhone app. Elm hands over the phone's
// own File (`upload.start`), and this sends its bytes to the computer's `POST /upload?name=&type=` and says how it went.
// Elm never holds the bytes, only what the computer answers (`{ id, name, type, size, kind }`).
//
// Three ways, by where the page runs:
// - A browser (the Mac's chat window, a phone's browser): the XHR sends the File as it is, read from disk as it goes.
// - The app from build 31 (`disk`): the File is copied, a few MB at a time, into a file of the app's own
//   (`yolasso-net://spool/<key>?at=<offset>`), and the app sends that file itself (ios/App/App/Lasso/Net.swift `Uploads`):
//   a multi-GB video never sits in memory, and it keeps going with the phone locked or the app in the background. The
//   app says how far it has got (`upload.sent`) and what the computer answered (`upload.answer`), by that key.
// - An older app (no `disk`), and the demo: the bytes go in one piece through `yolasso-net://here/…` (Net.swift sends
//   them on, with the key, and tells how much has gone itself: an XHR can't see through that scheme).

export const fileWire = {
  uploadProgress: (id, part) => ({ t: 'upload.progress', id, part }),
  uploadDone: (id, file) => ({ t: 'upload.done', id, file }),
  uploadFailed: (id, why) => ({ t: 'upload.failed', id, why }),
};

// The computer's reason, in words for the phone: its own when it gave a short one (413: "Not enough room on your computer for that file").
const whyOf = (status, text) => {
  const said = String(text ?? '').trim();
  if (status === 413) return said || 'Not enough room on your computer for that file.';
  if (status === 404 || status === 405) return 'Your computer can’t take files yet. Update Yo Lasso on it.';
  if (status === 403 || status === 401) return 'This link no longer works. Scan the code on your computer again.';
  if (said && said.length < 120 && !said.startsWith('<')) return said;
  return status ? `Your computer said no (${status}).` : 'Couldn’t reach your computer.';
};

const CHUNK = 8 * 1024 * 1024;   // copied to the app this much at a time
const COPYING = 0.1;              // of the ring: the copy into the app; the rest is the sending

// `disk`: this app sends files from disk (its `boot` says `uploadsFromDisk`); `post` sends a message to the app.
// `limit`: the demo's pretend computer takes files up to this size (0: no limit here; the computer says).
export function makeFiles(tell, { native = false, disk = false, post = () => {}, limit = 0 } = {}) {
  const live = new Map();   // Elm's id → the request sending it, or a copy into the app ({ key, x, sending })
  const keys = new Map();   // the app's key → Elm's id

  const failed = (id, why) => { live.delete(id); tell(fileWire.uploadFailed(id, why)); };

  // what the computer answered, the same however the bytes got there
  const answered = (id, status, text) => {
    if (status < 200 || status >= 300) return failed(id, whyOf(status, text));
    live.delete(id);
    let answer = null; try { answer = JSON.parse(text); } catch {}
    if (answer && typeof answer.id === 'string' && answer.id) tell(fileWire.uploadDone(id, answer));
    else tell(fileWire.uploadFailed(id, 'Your computer can’t take files yet. Update Yo Lasso on it.'));
  };

  // One piece of the file into the app's copy: resolves when the app has it.
  const put = (job, at, bytes) => new Promise((ok, no) => {
    const x = new XMLHttpRequest(); job.x = x;
    x.open('POST', `yolasso-net://spool/${job.key}?at=${at}`);
    x.setRequestHeader('content-type', 'application/octet-stream');
    // the app's own words when it couldn't keep it ("Not enough room on this iPhone…")
    x.onload = () => (x.status >= 200 && x.status < 300 ? ok() : no({ said: x.status < 500 ? '' : String(x.responseText ?? '').trim() }));
    x.onerror = x.onabort = () => no({ said: '' });
    x.send(bytes);
  });

  async function fromDisk(id, url, file) {
    const key = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).toLowerCase();
    const job = { key, x: null, sending: false }; live.set(id, job); keys.set(key, id);
    const mine = () => live.get(id) === job;
    try {
      const size = file.size;
      for (let at = 0; at === 0 || at < size; at += CHUNK) {
        const bytes = await file.slice(at, Math.min(size, at + CHUNK)).arrayBuffer();
        if (!mine()) return;
        await put(job, at, bytes);
        if (!mine()) return;
        if (size > 0) tell(fileWire.uploadProgress(id, COPYING * Math.min(1, (at + CHUNK) / size)));
        if (size === 0) break;
      }
    } catch (e) {
      if (mine()) { keys.delete(key); failed(id, e?.said || 'That file can’t be read.'); post({ t: 'upload.cancel', key }); }
      return;
    }
    job.x = null; job.sending = true;
    post({ t: 'upload.send', key, url, type: file.type || 'application/octet-stream', from: COPYING });
  }

  const api = {
    start(id, url, file) {
      api.stop(id);
      if (!(file instanceof Blob)) return tell(fileWire.uploadFailed(id, 'That file can’t be read.'));
      if (limit && file.size > limit) return tell(fileWire.uploadFailed(id, `The demo takes files up to ${Math.round(limit / 1048576)} MB. With Yo Lasso on your computer, any size goes.`));
      if (native && disk) return void fromDisk(id, url, file);
      const x = new XMLHttpRequest(); live.set(id, x);
      const mine = () => live.get(id) === x;
      x.open('POST', url);
      // In a browser no limit: a long video on a slow line takes what it takes (the computer has none either). An
      // older app gives its own request 30 minutes; the same here.
      x.timeout = native ? 30 * 60 * 1000 : 0;
      x.setRequestHeader('content-type', file.type || 'application/octet-stream');
      if (native) x.setRequestHeader('x-yolasso-upload', String(id));
      x.upload.onprogress = (e) => { if (mine() && e.lengthComputable && e.total > 0) tell(fileWire.uploadProgress(id, e.loaded / e.total)); };
      x.onload = () => { if (mine()) answered(id, x.status, x.responseText); };
      x.onerror = x.ontimeout = () => { if (mine()) failed(id, whyOf(0)); };
      // The app's scheme handler is handed a body of bytes for sure; a File body it may not see at all. A browser sends
      // the File as it is (no copy in memory).
      if (native) file.arrayBuffer().then((b) => { if (mine()) x.send(b); }, () => { if (mine()) failed(id, 'That file can’t be read.'); });
      else x.send(file);
    },

    // From the app (`disk`): how far a file has gone, and what the computer said. By the app's key: an answer for a
    // file this page no longer sends (stopped, or the page started again) is dropped.
    fromApp(m) {
      const id = keys.get(m.key);
      if (id === undefined || !live.get(id)?.sending) return;
      if (m.t === 'upload.sent') return tell(fileWire.uploadProgress(id, Math.max(0, Math.min(1, Number(m.part) || 0))));
      keys.delete(m.key);
      answered(id, Number(m.status) || 0, String(m.text ?? ''));
    },

    stop(id) {
      const job = live.get(id); live.delete(id);
      if (job instanceof XMLHttpRequest) return job.abort();
      if (!job) return;
      keys.delete(job.key);
      job.x?.abort();
      post({ t: 'upload.cancel', key: job.key });   // the app drops its copy, and the sending if it had started
    },

    // The phone's own share sheet, with the file. Straight from this phone's copy when there is one (the share has to
    // start within the tap); otherwise the file itself, opened, where the phone has its own share.
    share({ url, name, type, file }, otherwise) {
      try {
        if (file instanceof Blob) {
          const f = file instanceof File ? file : new File([file], name, { type });
          if (navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f] }).catch(() => {});
        }
      } catch {}
      otherwise({ url, name, type });
    },

    reset() { for (const id of [...live.keys()]) api.stop(id); },
  };
  return api;
}

// In a browser a file opens in a new tab: the phone's own viewer for PDFs, photos and videos, a download for the rest.
export const openInTab = (url) => { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.click(); };
