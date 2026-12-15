/** Loaded entities against the ones still queued. Hidden when nothing is pending. */
export const discoveryCounts = (
  loaded: number,
  pending: number,
): { done: number; total: number } | null => {
  if (pending <= 0) return null;
  return { done: loaded, total: loaded + pending };
};
