// Notebook-derived browser preferences. The synchronous view is populated
// after unlock. Only a sealed value may be written to Web Storage.
import { openPreference, sealPreference } from "./e2ee";
import { onVaultLock } from "./vault";

const NAV = "memo:nav";
const slots = new Set([
  NAV, "memo:recent-searches", "memo-saved-filters", "memo:tag-tree-open",
  "memo-review-settings", "memo-review-day", "memo-review-seen", "memo-review-hidden"
]);
// A separate namespace keeps older tabs from parsing ciphertext as empty
// settings and writing those empty values back to the same slot.
const PREFIX = "memo:sealed:";
const values = new Map<string, string>();
const revisions = new Map<string, symbol>();
let meta: CryptoKey | null = null;

function storage(slot: string): Storage {
  return slot === NAV ? sessionStorage : localStorage;
}

function begin(slot: string): symbol {
  const revision = Symbol();
  revisions.set(slot, revision);
  return revision;
}

async function save(key: CryptoKey, slot: string, value: string, revision: symbol): Promise<void> {
  try {
    const sealed = await sealPreference(key, slot, value);
    if (revisions.get(slot) === revision) storage(slot).setItem(PREFIX + slot, sealed);
  } catch {
    // Quota or private windows: keep the in-memory value only.
  }
}

async function read(key: CryptoKey, slot: string): Promise<void> {
  const revision = begin(slot);
  try {
    const store = storage(slot);
    const legacy = store.getItem(slot);
    const sealed = store.getItem(PREFIX + slot);
    if (legacy !== null && sealed === null) {
      values.set(slot, legacy);
      // Finish sealing before removing the old copy. A close during Web
      // Crypto leaves the slot available for the next unlock to migrate.
      const replacement = await sealPreference(key, slot, legacy);
      if (revisions.get(slot) !== revision || store.getItem(slot) !== legacy) return;
      if (store.getItem(PREFIX + slot) === null) {
        try {
          store.setItem(PREFIX + slot, replacement);
        } catch {
          // Under quota pressure free the plaintext slot and retry once.
          store.removeItem(slot);
          try { store.setItem(PREFIX + slot, replacement); } catch { /* in memory only */ }
          return;
        }
      }
      store.removeItem(slot);
      return;
    }
    if (legacy !== null) store.removeItem(slot);
    const next = sealed === null ? null : await openPreference(key, slot, sealed);
    if (revisions.get(slot) !== revision) return;
    if (next === null) values.delete(slot);
    else values.set(slot, next);
  } catch {
    if (revisions.get(slot) === revision) values.delete(slot);
  }
}

export function lockWorkspace(): void {
  meta = null;
  values.clear();
  revisions.clear();
}

onVaultLock(lockWorkspace);

export async function unlockWorkspace(key: CryptoKey): Promise<void> {
  lockWorkspace();
  meta = key;
  await Promise.all(Array.from(slots, (slot) => read(key, slot)));
}

/** Read the latest stored value, even when storage events arrive out of order. */
export async function refreshWorkspace(changed: string | null): Promise<string | null | undefined> {
  const key = meta;
  if (!key) return;
  const slot = changed?.startsWith(PREFIX) ? changed.slice(PREFIX.length) : changed;
  if (slot === null) {
    await Promise.all(Array.from(slots, (name) => name === NAV ? undefined : read(key, name)));
  } else {
    if (!slots.has(slot) || slot === NAV) return;
    // Ignore removal by a peer. A 3.0.0 tab may write an empty list back
    // on removal, so avoid an endless exchange of empty storage events.
    if (changed === slot) {
      try {
        const legacy = localStorage.getItem(slot);
        if (legacy === null || (legacy === "[]" && localStorage.getItem(PREFIX + slot) !== null)) return;
      } catch {
        return;
      }
    }
    await read(key, slot);
  }
  if (meta === key) return slot;
}

export const workspaceStorage = {
  getItem(slot: string): string | null {
    return values.get(slot) ?? null;
  },
  setItem(slot: string, value: string): void {
    if (!meta || !slots.has(slot) || values.get(slot) === value) return;
    values.set(slot, value);
    void save(meta, slot, value, begin(slot));
  },
  removeItem(slot: string): void {
    if (!meta || !slots.has(slot)) return;
    values.delete(slot);
    revisions.delete(slot);
    try {
      storage(slot).removeItem(PREFIX + slot);
      storage(slot).removeItem(slot);
    } catch {
      // Web Storage is optional.
    }
  }
};
