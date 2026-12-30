import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { config } from "../proxy";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

describe("Android app links", () => {
  it("lists app.mainpot with well-formed SHA-256 fingerprints", () => {
    const [statement] = JSON.parse(read("public/.well-known/assetlinks.json"));
    expect(statement.relation).toContain("delegate_permission/common.handle_all_urls");
    expect(statement.target.package_name).toBe("app.mainpot");
    expect(statement.target.sha256_cert_fingerprints.length).toBeGreaterThan(0);
    for (const print of statement.target.sha256_cert_fingerprints) {
      expect(print).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    }
  });

  it("is served without the sign-in proxy", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    expect(matcher.test("/.well-known/assetlinks.json")).toBe(false);
  });
});
