import { describe, expect, it } from "vitest";
import { checkBlindPair, distributeChips, generateBlinds, MAX_CHIPS, MAX_STACK, readValue, readWhole } from "./poker-night-planner";

describe("poker chip distribution", () => {
  it("parses exact cents and whole tournament points", () => {
    expect(readValue(".25", "cash")).toBe(25);
    expect(readValue("10.01", "cash")).toBe(1001);
    expect(readValue("10000.00", "cash")).toBe(MAX_STACK);
    expect(readValue("25", "tournament")).toBe(25);
    for (const raw of ["", "0", "1.001", "-1", "1e3", "1,000", "10000.01", "Infinity"]) {
      expect(readValue(raw, "cash")).toBeNull();
      expect(readValue(raw, "tournament")).toBeNull();
    }
    expect(readWhole("0", 0, MAX_CHIPS)).toBe(0);
    expect(readWhole("10001", 0, MAX_CHIPS)).toBeNull();
  });

  it("balances the default eight-player $40 example and leaves the rest in the bank", () => {
    const inventory = [
      { value: 25, quantity: 100 }, { value: 100, quantity: 100 }, { value: 500, quantity: 100 }, { value: 2500, quantity: 25 },
    ];
    const result = distributeChips(8, 4000, inventory);
    expect(result).toEqual({
      success: true,
      distribution: {
        rows: [
          { ...inventory[0], each: 8, dealt: 64, remaining: 36 },
          { ...inventory[1], each: 8, dealt: 64, remaining: 36 },
          { ...inventory[2], each: 1, dealt: 8, remaining: 92 },
          { ...inventory[3], each: 1, dealt: 8, remaining: 17 },
        ],
        each: 18, dealt: 144, remaining: 181, dealtValue: 32_000, remainingValue: 93_000,
      },
    });
  });

  it("finds exact non-greedy splits and handles the supported input limits", () => {
    expect(distributeChips(3, 6, [{ value: 4, quantity: 7 }, { value: 3, quantity: 6 }])).toMatchObject({
      success: true, distribution: { each: 2, dealt: 6, remaining: 7 },
    });
    expect(distributeChips(30, MAX_STACK, [{ value: MAX_STACK, quantity: MAX_CHIPS }])).toMatchObject({
      success: true, distribution: { each: 1, dealt: 30, remaining: MAX_CHIPS - 30 },
    });
  });

  it("distinguishes low bank value, unusable inventory, and impossible exact change", () => {
    expect(distributeChips(3, 7, [{ value: 4, quantity: 3 }])).toEqual({ success: false, reason: "value" });
    expect(distributeChips(3, 7, [{ value: 7, quantity: 2 }, { value: 6, quantity: 2 }])).toEqual({ success: false, reason: "split" });
    expect(distributeChips(3, 7, [{ value: 5, quantity: 6 }, { value: 3, quantity: 6 }])).toEqual({ success: false, reason: "exact" });
    expect(distributeChips(3, 5, [{ value: 2, quantity: 9 }])).toEqual({ success: false, reason: "exact" });
    expect(distributeChips(3, 5, [{ value: 1, quantity: 9 }, { value: 1, quantity: 9 }])).toEqual({ success: false, reason: "invalid" });
    expect(distributeChips(31, 5, [{ value: 1, quantity: 999 }])).toEqual({ success: false, reason: "invalid" });
  });

  it("matches exhaustive search over small inventories and maximizes the change chips within the preference", () => {
    for (let seed = 1; seed <= 36; seed++) {
      const players = 2 + seed % 3;
      const inventory = [2, 3, 7].map((value, i) => ({ value, quantity: (seed * (i + 3) + i) % 16 }));
      const limits = inventory.map((chip) => Math.floor(chip.quantity / players));
      for (let target = 1; target <= 24; target++) {
        const small = inventory.filter((chip) => chip.quantity >= players && chip.value <= target).slice(0, 2);
        const score = (counts: number[]) => counts.reduce((sum, count, i) => (
          sum + count - (small.includes(inventory[i]) ? Math.min(8, count) * 100 : 0)
        ), 0);
        const valid: number[] = [];
        for (let a = 0; a <= limits[0]; a++) {
          for (let b = 0; b <= limits[1]; b++) {
            for (let c = 0; c <= limits[2]; c++) {
              if (a * 2 + b * 3 + c * 7 === target) valid.push(score([a, b, c]));
            }
          }
        }
        const result = distributeChips(players, target, inventory);
        expect(result.success).toBe(valid.length > 0);
        if (result.success) {
          const { rows } = result.distribution;
          expect(rows.reduce((total, row) => total + row.value * row.each, 0)).toBe(target);
          expect(rows.every((row) => row.dealt + row.remaining === row.quantity && row.remaining >= 0)).toBe(true);
          expect(score(rows.map((row) => row.each))).toBe(Math.min(...valid));
        }
      }
    }
  });
});

const defaultBlinds = { openingSmall: 25, chipStep: 25, levels: 12, levelMinutes: 15, risePercent: 40, breakEvery: 4, breakMinutes: 10 };

describe("tournament blind schedules", () => {
  it("checks blind combinations against the actual chip quantities", () => {
    expect(checkBlindPair(25, 50, [{ value: 25, quantity: 3 }])).toBe("possible");
    expect(checkBlindPair(25, 50, [{ value: 25, quantity: 2 }, { value: 100, quantity: 100 }])).toBe("impossible");
    expect(checkBlindPair(25, 50, [{ value: 25, quantity: 0 }])).toBe("impossible");
    expect(checkBlindPair(50_000_000, 100_000_000, [{ value: 1_000_000, quantity: 150 }])).toBe("possible");
  });
  it("finds non-greedy splits without spending a chip twice", () => {
    const inventory = [{ value: 4, quantity: 3 }, { value: 3, quantity: 2 }];
    expect(checkBlindPair(6, 12, inventory)).toBe("possible");
    expect(checkBlindPair(5, 10, inventory)).toBe("impossible");
  });
  it("rounds upward when necessary, doubles small blinds, and counts only breaks before another level", () => {
    const schedule = generateBlinds(defaultBlinds)!;
    expect(schedule.playingMinutes).toBe(180);
    expect(schedule.totalMinutes).toBe(200);
    expect(schedule.rows.slice(0, 6)).toEqual([
      { kind: "level", level: 1, start: 0, minutes: 15, small: 25, big: 50 },
      { kind: "level", level: 2, start: 15, minutes: 15, small: 50, big: 100 },
      { kind: "level", level: 3, start: 30, minutes: 15, small: 75, big: 150 },
      { kind: "level", level: 4, start: 45, minutes: 15, small: 100, big: 200 },
      { kind: "break", after: 4, start: 60, minutes: 10 },
      { kind: "level", level: 5, start: 70, minutes: 15, small: 150, big: 300 },
    ]);
    expect(schedule.rows.at(-1)).toMatchObject({ kind: "level", level: 12, start: 185 });
    expect(generateBlinds({ ...defaultBlinds, breakMinutes: 0 })?.totalMinutes).toBe(180);
  });

  it("rejects invalid units, invalid settings, and unreasonably large blind values", () => {
    expect(generateBlinds({ ...defaultBlinds, chipStep: 10 })).toBeNull();
    expect(generateBlinds({ ...defaultBlinds, levels: 0 })).toBeNull();
    expect(generateBlinds({ ...defaultBlinds, openingSmall: MAX_STACK, risePercent: 75, levels: 24 })).toBeNull();
  });
});
