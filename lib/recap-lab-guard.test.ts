import { afterEach, describe, expect, it, vi } from "vitest";
import { isRecapLabAvailable } from "../app/recap-lab/guard";

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
}));

vi.mock("../app/recap-lab/recap-lab", () => ({
  default: () => "recap-lab-content",
}));

import RecapLabPage from "../app/recap-lab/page";

describe("/recap-lab production guard", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    notFoundMock.mockClear();
  });

  it("allows /recap-lab outside production and hides it in production by default", () => {
    expect(isRecapLabAvailable({ NODE_ENV: "development" })).toBe(true);
    expect(isRecapLabAvailable({ NODE_ENV: "test" })).toBe(true);
    expect(isRecapLabAvailable({ NODE_ENV: "production" })).toBe(false);
    expect(isRecapLabAvailable({ NODE_ENV: "production", MAINPOT_ENABLE_RECAP_LAB: "1" })).toBe(true);
  });

  it("invokes notFound() when rendered in production without the test opt-in", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MAINPOT_ENABLE_RECAP_LAB", "");

    expect(() => RecapLabPage()).toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledOnce();
  });
});
