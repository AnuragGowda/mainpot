import { describe, expect, it } from "vitest";
import { LOST_CONNECTION, readable } from "./readable-error";

describe("readable", () => {
  it.each([
    "TypeError: Failed to fetch",
    "TypeError: Load failed",
    "TypeError: NetworkError when attempting to fetch resource.",
    "AbortError: signal is aborted without reason",
    "Failed to fetch",
  ])("says a request that never arrived in plain words: %s", (message) => {
    expect(readable({ message }, "Failed to accept friend request").message).toBe(LOST_CONNECTION);
  });

  it("keeps what the server said, with its context", () => {
    const refused = { message: "permission denied", code: "42501" };
    expect(readable(refused)).toBe(refused);
    expect(readable(refused, "Could not update invite").message).toBe("Could not update invite: permission denied");
  });
});
