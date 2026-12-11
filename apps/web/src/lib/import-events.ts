/**
 * "This draft import was just closed or changed": announced by whoever did it (By hand, once its
 * resolve or discard has settled), heard by the assistant's chat so a draft card re-reads the
 * import. It carries the id only, never a status: the stored import is the one source of that.
 */
type Listener = (importId: string) => void;

const listeners = new Set<Listener>();

export function announceImportChanged(importId: string): void {
  for (const listener of listeners) listener(importId);
}

/** Returns the unsubscribe. */
export function onImportChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
