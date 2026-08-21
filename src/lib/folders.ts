/**
 * Saved-article folders.
 *
 * Lives in `lib` rather than beside the client component that renders it:
 * exports from a "use client" module become client references on the server, so
 * a server component importing the array would receive a proxy instead of the
 * values.
 */
export const DEFAULT_FOLDERS = [
  "UNSORTED",
  "ROBOTS",
  "EMBEDDED",
  "AI",
  "PROJECT IDEAS",
  "LEARNING",
  "RESEARCH",
] as const;

export function normalizeFolder(value: string): string {
  return value.trim().toUpperCase().slice(0, 40) || "UNSORTED";
}
