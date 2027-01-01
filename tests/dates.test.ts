import { expect, it } from "vitest";
import { addDays, localDateTime, localDay, parseDay, startOfWeek } from "@/core/dates";

it("finds the gym's own day and time", () => {
  const moment = new Date("2027-07-10T22:30:00Z");
  expect(localDateTime(moment, "Europe/Madrid")).toBe("2027-07-11T00:30");
  expect(localDay(moment, "Atlantic/Canary")).toBe("2027-07-10");
});

it("starts weeks on Monday, across months, years and clock changes", () => {
  expect(startOfWeek("2027-01-01")).toBe("2026-12-28");
  expect(startOfWeek("2027-03-28")).toBe("2027-03-22");
  expect(startOfWeek("2027-03-29")).toBe("2027-03-29");
  expect(addDays("2027-03-27", 2)).toBe("2027-03-29");
});

it("only accepts days that exist", () => {
  expect(parseDay("2028-02-29")).toBe("2028-02-29");
  for (const value of ["2027-02-29", "2027-13-01", "2027-1-1", "nonsense", "", undefined, ["2027-01-01"]]) {
    expect(parseDay(value)).toBeNull();
  }
});
