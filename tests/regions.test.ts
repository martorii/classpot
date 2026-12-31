import { expect, it } from "vitest";
import vercel from "../vercel.json";

// Vercel's regions inside the EU. London (lhr1) is not in the EU.
const euRegions = ["arn1", "cdg1", "dub1", "fra1"];

it("runs server functions only in the EU", () => {
  expect(vercel.regions.length).toBeGreaterThan(0);
  for (const region of vercel.regions) expect(euRegions).toContain(region);
});
