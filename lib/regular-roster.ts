import { lobbyNameKey, validatePlayerName } from "./name-validation";

// The host always has a seat, including when only keeping the books.
export const MAX_REGULAR_SEATS = 11;

export function uniqueRosterNames(names: readonly string[]): string[] {
  const namesByKey = new Map<string, string>();
  for (const name of names) {
    if (validatePlayerName(name)) continue;
    const key = lobbyNameKey(name);
    if (!namesByKey.has(key)) namesByKey.set(key, name.trim());
  }
  return [...namesByKey.values()];
}
