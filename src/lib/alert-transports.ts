import { createHash } from "node:crypto";
import { createTranslator, hasLocale } from "next-intl";
import { sendNotification, WebPushError } from "web-push";
import type { AlertMessage, AlertTransports, DueAlert } from "@/core/alerts";
import { routing } from "@/i18n/routing";
import en from "@/messages/en.json";
import es from "@/messages/es.json";
import { writeAlert } from "./alert-text";

const timeout = 10_000;

/** The same for every attempt at the same alert, so that a repeat can be recognised. */
const keyOf = (alert: DueAlert) =>
  createHash("sha256").update([...alert.ids].sort().join()).digest("base64url").slice(0, 32);

const push: AlertTransports["push"] = async (to, message, alert) => {
  const { VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, EMAIL_FROM } = process.env;
  // Phone alerts aren't set up here, so nobody can be reached that way.
  if (!publicKey || !privateKey) return "gone";
  const untilStart = (new Date(alert.classes[0]!.startsAt).getTime() - Date.now()) / 1000;
  try {
    await sendNotification(
      { endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } },
      JSON.stringify({ ...message, tag: keyOf(alert) }),
      {
        vapidDetails: { subject: `mailto:${EMAIL_FROM ?? "alerts@example.com"}`, publicKey, privateKey },
        // A phone that is off gets it later, but not after the class.
        TTL: Math.round(Math.min(Math.max(untilStart, 60), 86_400)),
        topic: keyOf(alert),
        urgency: "high",
        timeout,
      },
    );
    return "sent";
  } catch (error) {
    if (error instanceof WebPushError && (error.statusCode === 404 || error.statusCode === 410)) return "gone";
    console.error("Phone alert refused:", error instanceof Error ? error.message : error);
    return "failed";
  }
};

function emailText(message: AlertMessage, alert: DueAlert): string {
  const locale = hasLocale(routing.locales, alert.locale) ? alert.locale : routing.defaultLocale;
  const t = createTranslator({ locale, messages: { es, en }[locale], namespace: "Alerts" });
  return `${message.body}\n\n${t("link", { url: message.url })}\n`;
}

async function post(url: string, headers: Record<string, string>, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) throw new Error(`Email refused with status ${response.status}`);
}

/** Brevo when it is set up. Locally, the mailbox that catches the sign-in codes too. */
const email: AlertTransports["email"] = async (to, message, alert) => {
  const { BREVO_API_KEY, EMAIL_FROM, MAILPIT_URL } = process.env;
  const subject = message.title;
  const text = emailText(message, alert);
  if (BREVO_API_KEY && EMAIL_FROM) {
    await post(
      "https://api.brevo.com/v3/smtp/email",
      { "api-key": BREVO_API_KEY },
      {
        sender: { email: EMAIL_FROM, name: alert.gymName },
        to: [{ email: to }],
        subject,
        textContent: text,
        headers: { idempotencyKey: keyOf(alert) },
      },
    );
  } else if (MAILPIT_URL) {
    await post(`${MAILPIT_URL}/api/v1/send`, {}, {
      From: { Email: "alerts@classpot.test", Name: alert.gymName },
      To: [{ Email: to }],
      Subject: subject,
      Text: text,
    });
  } else {
    throw new Error("Email isn't set up");
  }
};

/** "appUrl" is where the links in alerts lead. */
export const alertTransports = (appUrl: string): AlertTransports => ({
  write: (alert) => writeAlert(alert, appUrl),
  push,
  email,
});
