import { describe, expect, it } from "vitest";
import { generateRoomCode, normalizeRoomCode, readRoomCodeEntry } from "./roomcode";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

describe("generateRoomCode", () => {
  it("generates codes of length 6", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateRoomCode()).toHaveLength(6);
    }
  });

  it("only uses unambiguous characters (no O/0/I/1)", () => {
    for (let i = 0; i < 50; i++) {
      const code = generateRoomCode();
      for (const char of code) {
        expect(ALPHABET).toContain(char);
      }
    }
  });
});

describe("normalizeRoomCode", () => {
  it("extracts the last path segment from a full URL", () => {
    expect(normalizeRoomCode("https://mainpot.app/game/ABC234")).toBe("ABC234");
  });

  it("uppercases lowercase input", () => {
    expect(normalizeRoomCode("abc234")).toBe("ABC234");
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeRoomCode("  ABC234 ")).toBe("ABC234");
  });

  it("ignores query strings", () => {
    expect(normalizeRoomCode("https://mainpot.app/game/ABC234?x=1")).toBe(
      "ABC234"
    );
  });
});

describe("readRoomCodeEntry", () => {
  it.each([
    "http://127.0.0.1:4363/01",
    "https://mainpot.app/",
    "https://mainpot.app/not-an-invite",
    "https://fixture.example/ABC234",
    "https://fixture.example/join/ABC234",
    "mainpot.app/ABC234",
    "mainpot.app/join/ABC234",
    "mainpot.app/game/ABC234/extra",
    "mainpot.app/game/../game/ABC234",
    "mainpot.app:99999/game/ABC234",
    "127.0.0.1:4363/01",
    "user@mainpot.app/game/ABC234",
    "javascript:mainpot.app/game/ABC234",
    "ftp://fixture.example/game/ABC234",
    "/game/ABC234%2F",
    "https://mainpot.app/game/ABC234XYZ",
    "https:/",
    "//mainpot.app/",
  ])("rejects a link without a complete room code: %s", (input) => {
    expect(readRoomCodeEntry(input)).toBeNull();
  });

  it.each([
    ["http27", "HTTP27"],
    ["HTT", "HTT"],
    ["ABC234XYZ", "ABC234"],
    ["/game/AB-C 234/", "ABC234"],
    ["game/ABC234", "ABC234"],
    ["mainpot.app/game/ABC234", "ABC234"],
    ["  www.mainpot.app/GAME/abc234/?source=fixture#invite  ", "ABC234"],
    ["poker.fixture.example:8443/game/AB-C%20234", "ABC234"],
    ["localhost:4363/game/ABC234", "ABC234"],
    ["127.0.0.1:4363/game/ABC234", "ABC234"],
    ["[::1]:4363/game/ABC234", "ABC234"],
    ["café.fixture.example/game/ABC234", "ABC234"],
    ["https://mainpot.app/game/ABC234?source=fixture#invite", "ABC234"],
    ["//fixture.example/game/ABC234", "ABC234"],
    ["https://fixture.example/game/ABC123", "ABC123"],
  ])("keeps typing and existing invite normalization: %s", (input, code) => {
    expect(readRoomCodeEntry(input)).toBe(code);
  });
});
