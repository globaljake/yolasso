// The terminals your agents run in, whether that's in Herdr or in Rex. Everything else asks here and doesn't care which.
//   terminals()           every running terminal, in the shape `hc get` gives it: Herdr's, then Rex's in order
//   getTerminal(address)  one of them
//   send(address, text)   types it and presses enter
//   screen(address)       {cols, text, status}
//   sh(address, script, ...args)  runs a script on the machine that terminal is on
import * as herdr from './herdr.mjs';
import * as rex from './rex.mjs';

// t7 and server/t7 are Herdr's; b01a2… and <its computer's id>/b01a2… are Rex's.
export const isTerminal = (t) => typeof t === 'string' && /^(\w[\w.-]*\/)?(t[0-9a-z]+|b[0-9a-f-]{36})$/.test(t);
export const inRex = (address) => /(^|\/)b[0-9a-f-]{36}$/.test(address);
// The machine it's on, '' for this computer. For Rex that's an id; its name is in the terminal's `machine`.
export const machineOf = (address) => (address.includes('/') ? address.slice(0, address.lastIndexOf('/')) : '');

const at = (address) => (inRex(address) ? rex : herdr);
export const getTerminal = (a) => at(a).get(a);
export const send = (a, text) => at(a).send(a, text);
export const screen = (a) => at(a).screen(a);
export const sh = (a, script, ...args) => (inRex(a) ? rex.sh(a, script, ...args) : herdr.sh(machineOf(a), script, ...args));
export const spaces = herdr.spaces;
export async function terminals() {
  const [h, r] = await Promise.allSettled([herdr.list(), rex.list()]), found = r.value ?? [];
  if (h.status === 'rejected' && !found.length) throw h.reason;
  return [...(h.value ?? []), ...found];
}
