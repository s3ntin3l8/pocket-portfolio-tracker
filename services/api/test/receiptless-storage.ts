import type { StorageProvider } from "../src/storage/types.js";

/**
 * Storage that keeps nothing: every receipt upload fails, so an import carries no document.
 * For the duplicate backstop tests: with a stored receipt, a cross-source match enriches the
 * committed transaction instead of answering 409.
 */
export const receiptlessStorage: StorageProvider = {
  put: async () => {
    throw new Error("receiptless test storage");
  },
  getSignedUrl: async (key) => `https://storage.invalid/${key}`,
  move: async () => {},
  delete: async () => {},
  exists: async () => false,
  get: async () => null,
};
