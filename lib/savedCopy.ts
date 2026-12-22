// The last list this browser loaded, kept so the first open after a refresh is
// instant too. Only ever shown while the fresh copy loads, never edited from.
// Bump the version if a saved shape changes. Cleared whenever /login shows.
const PREFIX = 'pos-saved-v1-';

export function readSaved<T>(key: string): T[] | null {
  try {
    const list = JSON.parse(localStorage.getItem(PREFIX + key) ?? 'null');
    return Array.isArray(list) && list.length > 0 ? list : null;
  } catch { return null; }
}

export function save(key: string, list: unknown[]) {
  if (list.length === 0) return; // a failed load also reads as empty
  try { localStorage.setItem(PREFIX + key, JSON.stringify(list)); } catch { /* storage full or blocked */ }
}

export function clearSaved() {
  try { Object.keys(localStorage).filter((k) => k.startsWith('pos-saved-')).forEach((k) => localStorage.removeItem(k)); } catch { /* blocked */ }
}
