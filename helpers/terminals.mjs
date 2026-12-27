// The terminals your agents run in, whether that's in Herdr or in Rex. Everything else asks here and doesn't care which.
//   terminals()           every running terminal, in the shape `hc get` gives it: Herdr's, then Rex's in order
//   getTerminal(address)  one of them
//   send(address, text)   types it and presses enter
//   screen(address)       {cols, text, status}
//   keys(address, names)  presses keys by name (enter, esc, up, down, 1…), also while it waits for an answer
//   typeIn(address, text) types words where it's waiting for them, then presses enter
//   sh(address, script, ...args)  runs a script on the machine that terminal is on
//   put(address, file, bytes)     writes a file there, and its folder
//   rename(address, name)         a new name: its Rex block's label, or its Herdr label voice.name
import * as herdr from './herdr.mjs';
import * as rex from './rex.mjs';

// t7 and server/t7 are Herdr's; b01a2… and <its computer's id>/b01a2… are Rex's.
export const isTerminal = (t) => typeof t === 'string' && /^(\w[\w.-]*\/)?(t[0-9a-z]+|b[0-9a-f-]{36})$/.test(t);
export const inRex = (address) => /(^|\/)b[0-9a-f-]{36}$/.test(address);
// The machine it's on, '' for this computer. For Rex that's an id; its name is in the terminal's `machine`.
export const machineOf = (address) => (address.includes('/') ? address.slice(0, address.lastIndexOf('/')) : '');

const at = (address) => (inRex(address) ? rex : herdr);
export const getTerminal = (a) => at(a).get(a);
export const rename = (a, name) => at(a).rename(a, name);
// Pure: a name as typed -> the one to give it (one line, spaces tidied, 1 to 40 characters), or null.
export const nameFor = (s) => { const n = typeof s === 'string' ? s.replace(/[\x00-\x1f\x7f]+/g, ' ').replace(/\s+/g, ' ').trim() : ''; return n && [...n].length <= 40 ? n : null; };
export const send = (a, text) => at(a).send(a, text);
export const screen = (a) => at(a).screen(a);
export const keys = (a, names) => at(a).keys(a, names);
export const typeIn = (a, text) => at(a).typeIn(a, text);
export const sh = (a, script, ...args) => (inRex(a) ? rex.sh(a, script, ...args) : herdr.sh(machineOf(a), script, ...args));
export const spaces = herdr.spaces;
// Over ssh in one go. Otherwise in pieces small enough to be a script's argument anywhere, up to 25 MB.
const PIECE = 48 * 1024;
export async function put(a, file, buf) {
  if (inRex(a) && await rex.put(a, file, buf)) return;
  if (buf.length > 25 * 1024 * 1024) throw new Error('too big to send that way');
  await sh(a, 'mkdir -p "$(dirname "$1")" && : > "$1.part"', file);
  for (let i = 0; i < buf.length; i += PIECE) await sh(a, 'printf %s "$2" | base64 -d >> "$1.part"', file, buf.subarray(i, i + PIECE).toString('base64'));
  await sh(a, 'mv -f "$1.part" "$1"', file);
}
export async function terminals() {
  const [h, r] = await Promise.allSettled([herdr.list(), rex.list()]), found = r.value ?? [];
  if (h.status === 'rejected' && !found.length) throw h.reason;
  return [...(h.value ?? []), ...found];
}
