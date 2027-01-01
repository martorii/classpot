"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { removePhoneAlertsAction, savePhoneAlertsAction, signOutAction } from "@/app/[locale]/actions";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = supported() ? await navigator.serviceWorker.getRegistration() : undefined;
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function save(subscription: PushSubscription) {
  const { endpoint, keys } = subscription.toJSON();
  return savePhoneAlertsAction({ endpoint: endpoint!, p256dh: keys!.p256dh!, auth: keys!.auth! });
}

async function turnOff() {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await removePhoneAlertsAction(subscription.endpoint);
  await subscription.unsubscribe();
}

/** Signing out also stops this device's alerts, so the next person on it doesn't get them. */
export function SignOutButton({ label }: { label: string }) {
  return (
    <form
      action={async () => {
        await turnOff().catch(console.error);
        await signOutAction();
      }}
    >
      <button>{label}</button>
    </form>
  );
}

type State = "checking" | "unsupported" | "iphone" | "blocked" | "off" | "on";

export function PhoneAlerts({ publicKey }: { publicKey: string }) {
  const t = useTranslations("PhoneAlerts");
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void (async (): Promise<State> => {
      if (!supported()) {
        // iPhones and iPads only offer alerts to apps on the Home Screen.
        const apple = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
        return apple ? "iphone" : "unsupported";
      }
      if (Notification.permission === "denied") return "blocked";
      const subscription = await currentSubscription();
      // Saved again, in case someone else used this device in between.
      return subscription && (await save(subscription)) ? "on" : "off";
    })()
      .catch(() => "off" as const)
      .then(setState);
  }, []);

  async function turnOn(): Promise<State> {
    if ((await Notification.requestPermission()) !== "granted") {
      return Notification.permission === "denied" ? "blocked" : "off";
    }
    await navigator.serviceWorker.register("/sw.js");
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: publicKey,
    });
    if (!(await save(subscription))) throw new Error("Not saved");
    return "on";
  }

  function run(change: () => Promise<State>) {
    setBusy(true);
    setFailed(false);
    change()
      .then(setState)
      .catch((error) => {
        console.error(error);
        setFailed(true);
      })
      .finally(() => setBusy(false));
  }

  if (state === "checking" || state === "unsupported") return null;
  return (
    <section>
      <h2>{t("title")}</h2>
      <p>{t(state)}</p>
      {failed && <p role="alert">{t("failed")}</p>}
      {state === "off" && (
        <button disabled={busy} onClick={() => run(turnOn)}>
          {t("turnOn")}
        </button>
      )}
      {state === "on" && (
        <button className="quiet" disabled={busy} onClick={() => run(async () => (await turnOff(), "off"))}>
          {t("turnOff")}
        </button>
      )}
    </section>
  );
}
