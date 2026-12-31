import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { acePaths } from "@/components/ace/animate";
import PlainScreen from "@/components/PlainScreen";

vi.mock("@/components/SiteNav", () => ({ default: () => null }));

describe("a screen with one thing to say", () => {
  it("shows Ace in the pose its caller asks for", () => {
    for (const pose of ["sleep", "around", "worry"] as const) {
      expect(renderToStaticMarkup(<PlainScreen title="Anything" pose={pose} actions={null}>.</PlainScreen>)).toContain(`data-ace="${pose}"`);
    }
  });

  it("has the same sleeping Ace on the offline page", () => {
    const page = readFileSync("public/offline.html", "utf8");
    for (const path of acePaths("sleep")) expect(page).toContain(`d="${path}"`);
  });
});
