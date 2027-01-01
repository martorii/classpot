import { expect, it } from "vitest";
import { safeNextPath } from "@/core/auth";

it("returns to pages of this app after signing in, and nowhere else", () => {
  expect(safeNextPath("/g/my-gym/admin")).toBe("/g/my-gym/admin");
  for (const next of [undefined, "", "https://evil.example", "//evil.example", "/\\evil.example", "/a?b=//c", "/a/../b"]) {
    expect(safeNextPath(next)).toBe("/gyms");
  }
});
