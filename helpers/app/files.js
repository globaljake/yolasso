// Files you send (src/Machine.elm `pickFiles`): the browser half, the same in the iPhone app. Elm hands over the phone's
// own File (`upload.start`), and this sends its bytes to the computer's `POST /upload?name=&type=` and says how it went.
// Elm never holds the bytes, only what the computer answers (`{ id, name, type, size, kind }`).
//
// In the app the address is the app's own `yolasso-net://here/…` (ios/App/App/Lasso/Net.swift sends it on, with the key,
// and tells how much has gone itself: an XHR can't see through that scheme).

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

export function makeFiles(tell, { native = false } = {}) {
  const live = new Map();   // Elm's id → the request sending it

  return {
    start(id, url, file) {
      live.get(id)?.abort();
      if (!(file instanceof Blob)) return tell(fileWire.uploadFailed(id, 'That file can’t be read.'));
      const x = new XMLHttpRequest(); live.set(id, x);
      const mine = () => live.get(id) === x;
      x.open('POST', url);
      x.timeout = 30 * 60 * 1000;   // a long video on a slow line; the app's own limit is the same
      x.setRequestHeader('content-type', file.type || 'application/octet-stream');
      if (native) x.setRequestHeader('x-yolasso-upload', String(id));
      x.upload.onprogress = (e) => { if (mine() && e.lengthComputable && e.total > 0) tell(fileWire.uploadProgress(id, e.loaded / e.total)); };
      x.onload = () => {
        if (!mine()) return; live.delete(id);
        if (x.status < 200 || x.status >= 300) return tell(fileWire.uploadFailed(id, whyOf(x.status, x.responseText)));
        let answer = null; try { answer = JSON.parse(x.responseText); } catch {}
        if (answer && typeof answer.id === 'string' && answer.id) tell(fileWire.uploadDone(id, answer));
        else tell(fileWire.uploadFailed(id, 'Your computer can’t take files yet. Update Yo Lasso on it.'));
      };
      x.onerror = x.ontimeout = () => { if (mine()) { live.delete(id); tell(fileWire.uploadFailed(id, whyOf(0))); } };
      // The app's scheme handler is handed a body of bytes for sure; a File body it may not see at all. A browser sends
      // the File as it is (no copy in memory).
      if (native) file.arrayBuffer().then((b) => { if (mine()) x.send(b); }, () => { if (mine()) { live.delete(id); tell(fileWire.uploadFailed(id, 'That file can’t be read.')); } });
      else x.send(file);
    },

    stop(id) { const x = live.get(id); live.delete(id); x?.abort(); },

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

    reset() { for (const x of live.values()) x.abort(); live.clear(); },
  };
}

// In a browser a file opens in a new tab: the phone's own viewer for PDFs, photos and videos, a download for the rest.
export const openInTab = (url) => { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.click(); };
