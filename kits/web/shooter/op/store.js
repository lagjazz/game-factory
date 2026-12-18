// The war is kept in the browser between visits. A save that cannot be read starts a new war; it never crashes.
import { VERSION } from "./war.js";

const key = (whole) => `gf-op:${whole.title}`;

export function load(whole, store) {
  try {
    const w = JSON.parse(store?.getItem(key(whole)) ?? "null");
    if (!w || w.version !== VERSION || !Array.isArray(w.squad) || !Array.isArray(w.taken)) return null;
    return w;
  } catch {
    return null;
  }
}

export function save(whole, war, store) {
  try {
    store?.setItem(key(whole), JSON.stringify(war));
    return true;
  } catch {
    return false; // private browsing or a full store: the war lasts this visit only
  }
}

export function forget(whole, store) {
  try {
    store?.removeItem(key(whole));
  } catch {
    // nothing kept, nothing to forget
  }
}
