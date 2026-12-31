export const NOT_SENT = "That didn’t go through. Check your connection.";

// How browsers, and supabase-js passing them on, say that a request never arrived.
const NEVER_ARRIVED = /failed to fetch|load failed|networkerror|fetch failed|^(TypeError|AbortError|FetchError): /i;

/** The error to show a person: a lost connection in one plain sentence, anything else as it came. */
export function readable<E extends { message?: string }>(error: E, context?: string): E | Error {
  if (NEVER_ARRIVED.test(error.message ?? "")) return new Error(NOT_SENT);
  return context ? new Error(`${context}: ${error.message}`) : error;
}
