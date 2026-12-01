/**
 * Netlify Scheduled Function: daily operational alerts.
 *
 * Runs every day at 09:00 UTC, which is 10:00 in Algeria (UTC+1, no DST) —
 * one hour after the daily summary. Only alerts with something to report are
 * sent (late orders, delivery reminders); nothing is sent on quiet days.
 *
 * The route is authenticated with the same secret derived from the bot token,
 * so no additional environment variable is required.
 */

import { createHash } from "node:crypto";

const APP_URL = (process.env.APP_URL ?? "https://emade3d.netlify.app").replace(
  /\/+(fr|en|ar)?\/?$/,
  ""
);
const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const CRON_SECRET = createHash("sha256")
  .update(`${TOKEN || "emade3d-missing-token"}:cron`)
  .digest("hex")
  .slice(0, 32);

export default async (): Promise<Response> => {
  if (!TOKEN) {
    console.error("[daily-alerts] TELEGRAM_BOT_TOKEN is missing");
    return new Response("TELEGRAM_BOT_TOKEN is missing", { status: 500 });
  }

  try {
    const response = await fetch(`${APP_URL}/api/telegram/alerts`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-emade3d-cron": CRON_SECRET,
      },
      body: JSON.stringify({ source: "netlify-scheduled-function" }),
    });
    const body = await response.text().catch(() => "");

    if (!response.ok) {
      console.error(
        "[daily-alerts] route failed",
        response.status,
        body.slice(0, 500)
      );
      return new Response(body || "alerts failed", { status: 502 });
    }

    console.log("[daily-alerts] ok", body.slice(0, 300));
    return new Response("ok");
  } catch (err) {
    console.error("[daily-alerts] request error", err);
    return new Response("request error", { status: 502 });
  }
};

export const config = {
  // 09:00 UTC = 10:00 Africa/Algiers
  schedule: "0 9 * * *",
};
