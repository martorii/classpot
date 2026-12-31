import { describe, expect, it } from "vitest";
import { isDatabaseReachable } from "@/core/health";

describe("isDatabaseReachable", () => {
  it("is true when the database answers", async () => {
    expect(await isDatabaseReachable(async () => true)).toBe(true);
  });

  it("is false when the database answers with an error", async () => {
    expect(await isDatabaseReachable(async () => false)).toBe(false);
  });

  it("is false when the connection fails", async () => {
    expect(await isDatabaseReachable(() => Promise.reject(new Error("connection refused")))).toBe(false);
  });

  it("is false when the database takes too long", async () => {
    const neverAnswers = (signal: AbortSignal) =>
      new Promise<boolean>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
    expect(await isDatabaseReachable(neverAnswers, 10)).toBe(false);
  });
});
