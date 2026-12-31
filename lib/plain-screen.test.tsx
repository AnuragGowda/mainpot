import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { acePaths } from "@/components/ace/animate";
import PlainScreen from "@/components/PlainScreen";

vi.mock("@/components/SiteNav", () => ({ default: () => null }));

describe("a screen with one thing to say", () => {
  it.each([
    ["This table is closed", "sleep"],
    ["Game not found", "around"],
    ["Page not found", "around"],
    ["Couldn’t load this game", "worry"],
    ["The game could not load", "worry"],
    ["You were signed out of your seat", "worry"],
    ["Sign in again to get your seat back", "worry"],
  ])("%s has Ace in the %s pose", (title, pose) => {
    expect(renderToStaticMarkup(<PlainScreen title={title} actions={null}>.</PlainScreen>)).toContain(`data-ace="${pose}"`);
  });

  it("has the same sleeping Ace on the offline page", () => {
    const page = readFileSync("public/offline.html", "utf8");
    for (const path of acePaths("sleep")) expect(page).toContain(`d="${path}"`);
  });
});
