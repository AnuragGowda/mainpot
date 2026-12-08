export type PasswordBreachResult = "leaked" | "not-found" | "unavailable";

// SHA-1 is used only for the Pwned Passwords range protocol, not password storage.
export async function checkPasswordBreach(password: string): Promise<PasswordBreachResult> {
  try {
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
    const response = await fetch("/api/password-range", {
      method: "POST",
      body: hash.slice(0, 5),
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return "unavailable";
    const body = await response.text();
    if (!body || body.length > 100_000) return "unavailable";
    const lines = body.trim().split(/\r?\n/);
    let leaked = false;
    for (const line of lines) {
      const match = /^([A-F0-9]{35}):(\d+)$/.exec(line);
      if (!match) return "unavailable";
      if (match[1] === hash.slice(5) && /[1-9]/.test(match[2])) leaked = true;
    }
    return leaked ? "leaked" : "not-found";
  } catch {
    return "unavailable";
  }
}
