import ICAL from "ical.js";
import { describe, expect, it } from "vitest";
import { writeCalendar, type CalendarEvent } from "@/core/calendar";
import { calendarTexts } from "@/lib/calendar-text";

const event: CalendarEvent = {
  sessionId: "session-1",
  profileId: "profile-1",
  classType: "Yoga",
  gym: "Box Norte",
  instructor: "Iris",
  startsAt: "2027-07-10T16:00:00+00:00",
  durationMinutes: 60,
  cancelled: false,
};

const read = (calendar: string) =>
  new ICAL.Component(ICAL.parse(calendar)).getAllSubcomponents("vevent").map((component) => ({
    event: new ICAL.Event(component),
    component,
  }));

describe("the calendar feed", () => {
  it("is a valid calendar, with times in UTC", () => {
    const calendar = writeCalendar([event], calendarTexts("en"), new Date("2027-01-01T09:00:00Z"));
    const [first] = read(calendar);
    expect(first!.event.uid).toBe("session-1.profile-1@classpot");
    expect(first!.event.summary).toBe("Yoga");
    expect(first!.event.location).toBe("Box Norte");
    expect(first!.event.description).toBe("Instructor: Iris");
    expect(calendar).toContain("DTSTAMP:20270101T090000Z\r\n");
    expect(calendar).toContain("DTSTART:20270710T160000Z\r\n");
    expect(calendar).toContain("DTEND:20270710T170000Z\r\n");
    // Every line ends the way the format requires.
    expect(calendar.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
  });

  it("keeps whatever a gym types as text, however long", () => {
    const name = `Fuerza, core; y\\más ${"💪ñ".repeat(40)}\nEND:VEVENT`;
    const calendar = writeCalendar([{ ...event, classType: name, gym: name, instructor: null }], calendarTexts("es"));
    const events = read(calendar);
    expect(events).toHaveLength(1);
    expect(events[0]!.event.summary).toBe(name);
    expect(events[0]!.event.location).toBe(name);
    for (const line of calendar.split("\r\n")) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
  });

  it("marks a class the gym cancelled, in the person's language", () => {
    for (const [locale, title] of [["es", "Cancelada: Yoga"], ["en", "Cancelled: Yoga"], ["fr", "Cancelada: Yoga"]]) {
      const [first] = read(writeCalendar([{ ...event, cancelled: true }], calendarTexts(locale!)));
      expect(first!.event.summary).toBe(title);
      expect(first!.component.getFirstPropertyValue("status")).toBe("CANCELLED");
    }
  });

  it("is a valid calendar with nothing in it", () => {
    expect(read(writeCalendar([], calendarTexts("es")))).toEqual([]);
  });
});
