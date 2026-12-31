import { describe, expect, it, vi } from "vitest";
import { onPageRestored } from "./restore";

const pageshow = (persisted: boolean) => Object.assign(new Event("pageshow"), { persisted });

describe("onPageRestored", () => {
  it("resets only when the page comes back from the browser's memory", () => {
    const page = new EventTarget();
    const reset = vi.fn();
    const stop = onPageRestored(reset, page);

    page.dispatchEvent(pageshow(false));
    expect(reset).not.toHaveBeenCalled();
    page.dispatchEvent(pageshow(true));
    expect(reset).toHaveBeenCalledTimes(1);

    stop();
    page.dispatchEvent(pageshow(true));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
