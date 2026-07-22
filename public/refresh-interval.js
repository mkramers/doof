export const defaultRefreshSeconds = 4;

export function normalizeRefreshSeconds(value) {
  if (value == null || value === "") return defaultRefreshSeconds;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return defaultRefreshSeconds;
  return Math.max(1, Math.min(300, Math.round(parsed)));
}
