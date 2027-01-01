import { afterEach, describe, expect, it, vi } from "vitest";
import { sendNotification, WebPushError } from "web-push";
import type { DueAlert } from "@/core/alerts";
import { alertTransports } from "@/lib/alert-transports";

vi.mock("web-push", async (original) => ({ ...(await original()), sendNotification: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());

const alert: DueAlert = {
  ids: ["1"],
  kind: "booked",
  gymName: "Box",
  gymSlug: "box",
  timeZone: "Atlantic/Canary",
  email: "a@example.com",
  locale: "en",
  subscriptions: [],
  classes: [{ name: "Yoga", startsAt: "2027-07-05T17:00:00Z", instructor: "Ana" }],
};
const transports = alertTransports("https://app.test");

describe("the words of an alert", () => {
  it("are in the person's language, on the gym's clock", () => {
    const english = transports.write(alert);
    expect(english.title).toBe("Box: Booking confirmed");
    // 17:00 UTC is 18:00 in the Canary Islands in summer.
    expect(english.body).toMatch(/^Yoga, Monday.*5 July.*18:00.*, with Ana$|^Yoga, Monday, July 5.*06:00.PM, with Ana$/);
    expect(english.url).toBe("https://app.test/en/g/box");

    const spanish = transports.write({ ...alert, locale: "es", kind: "cancelled" });
    expect(spanish.title).toBe("Box: Clase cancelada");
    expect(spanish.body).toMatch(/^Yoga, lunes, 5 de julio.*18:00, con Ana$/);
  });

  it("counts the classes, and shortens a long list", () => {
    const message = transports.write({ ...alert, kind: "changed", classes: Array(11).fill(alert.classes[0]) });
    expect(message.title).toBe("Box: 11 classes changed");
    expect(message.body.split("\n")).toHaveLength(9);
    expect(message.body).toMatch(/and 3 more$/);
  });
});

describe("the push services' answers", () => {
  const phone = { endpoint: "https://fcm.googleapis.com/x", p256dh: "p", auth: "a" };
  const push = () => transports.push(phone, transports.write(alert), alert);
  const answer = (status: number) =>
    vi.mocked(sendNotification).mockRejectedValueOnce(new WebPushError("no", status, {}, "", phone.endpoint));

  it("tell an expired subscription from a passing failure", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private");
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const [status, result] of [[404, "gone"], [410, "gone"], [429, "failed"], [500, "failed"]] as const) {
      answer(status);
      expect(await push(), `status ${status}`).toBe(result);
    }
  });
});
