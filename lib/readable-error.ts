export const LOST_CONNECTION = "Not sure that went through. Check your connection.";

// How browsers, and supabase-js passing them on, say that the connection failed, before or after the server got the request.
const CONNECTION_LOST = /failed to fetch|load failed|networkerror|fetch failed|^(TypeError|AbortError|FetchError): /i;

/** The error to show a person: a lost connection in one plain sentence, anything else as it came. */
export function readable<E extends { message?: string }>(error: E, context?: string): E | Error {
  if (CONNECTION_LOST.test(error.message ?? "")) return new Error(LOST_CONNECTION);
  return context ? new Error(`${context}: ${error.message}`) : error;
}
