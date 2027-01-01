import type { Database } from "@/lib/database.types";
import type { SupabaseClient } from "@supabase/supabase-js";
import { failure, success, type Result } from "./result";

// What to alert people about is recorded by the database: see supabase/migrations.
// This sends what is due, by phone or else by email.

type Db = SupabaseClient<Database>;
export type AlertKind = Database["public"]["Enums"]["alert_kind"];

export interface PushSubscriptionData {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface AlertClass {
  name: string;
  startsAt: string;
  instructor: string | null;
}

/** One message to one person: everything of one kind that they are due from one gym. */
export interface DueAlert {
  ids: string[];
  kind: AlertKind;
  gymName: string;
  gymSlug: string;
  timeZone: string;
  email: string;
  locale: string;
  subscriptions: PushSubscriptionData[];
  classes: AlertClass[];
}

export interface AlertMessage {
  title: string;
  body: string;
  /** Where tapping the alert or the email's link leads. */
  url: string;
}

export interface AlertTransports {
  write(alert: DueAlert): AlertMessage;
  /** "gone" means the phone will never be reachable there again. */
  push(to: PushSubscriptionData, message: AlertMessage, alert: DueAlert): Promise<"sent" | "gone" | "failed">;
  /** Throws if the email wasn't accepted. */
  email(to: string, message: AlertMessage, alert: DueAlert): Promise<void>;
}

const atOnce = 10;

/**
 * Sends the alerts that are due. Needs a database client with the secret key.
 * Anything that fails is tried again later.
 */
export async function sendDueAlerts(db: Db, transports: AlertTransports): Promise<Result<{ sent: number; failed: number }>> {
  const claimed = await db.rpc("claim_alerts", {});
  if (claimed.error) return failure(claimed.error);
  const due: DueAlert[] = claimed.data.map((row) => ({
    ids: row.alert_ids,
    kind: row.kind,
    gymName: row.gym_name,
    gymSlug: row.gym_slug,
    timeZone: row.time_zone,
    email: row.email,
    locale: row.locale,
    subscriptions: row.subscriptions as unknown as PushSubscriptionData[],
    classes: row.classes as unknown as AlertClass[],
  }));

  const count = { sent: 0, failed: 0 };
  for (let start = 0; start < due.length; start += atOnce) {
    await Promise.all(
      due.slice(start, start + atOnce).map(async (alert) => {
        const delivered = await deliver(db, transports, alert);
        const finished = await db.rpc("finish_alerts", { alert_ids: alert.ids, delivered });
        if (finished.error) console.error("Could not record an alert:", finished.error.message);
        count[delivered ? "sent" : "failed"] += 1;
      }),
    );
  }
  return success(count);
}

/** Every phone the person has, or their email if they have none that still exists. */
async function deliver(db: Db, transports: AlertTransports, alert: DueAlert): Promise<boolean> {
  try {
    const message = transports.write(alert);
    const results = await Promise.all(
      alert.subscriptions.map(async (subscription) => {
        const result = await transports.push(subscription, message, alert).catch(() => "failed" as const);
        if (result === "gone") await db.rpc("remove_push_subscription", { endpoint: subscription.endpoint });
        return result;
      }),
    );
    // One phone is enough. Trying again for the others would repeat it on this one.
    if (results.includes("sent")) return true;
    // A phone that may work later: try again rather than also emailing.
    if (results.includes("failed")) return false;
    await transports.email(alert.email, message, alert);
    return true;
  } catch (error) {
    console.error("Could not send an alert:", error instanceof Error ? error.message : error);
    return false;
  }
}

export async function savePushSubscription(db: Db, subscription: PushSubscriptionData): Promise<Result<null>> {
  const { error } = await db.rpc("save_push_subscription", { ...subscription });
  return error ? failure(error) : success(null);
}

export async function deletePushSubscription(db: Db, endpoint: string): Promise<Result<null>> {
  const { error } = await db.rpc("delete_push_subscription", { endpoint });
  return error ? failure(error) : success(null);
}
