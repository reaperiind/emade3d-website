/**
 * Netlify Scheduled Function: daily Telegram summary.
 *
 * Runs every day at 08:00 UTC, which is 09:00 in Algeria (UTC+1, no DST).
 * The function itself only triggers the protected Next.js route, so all the
 * order logic and message formatting stay in one place (`src/lib`).
 *
 * The route is authenticated with a secret derived from the bot token, so no
 * additional environment variable or shared secret is required.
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
    console.error("[daily-summary] TELEGRAM_BOT_TOKEN is missing");
    return new Response("TELEGRAM_BOT_TOKEN is missing", { status: 500 });
  }

  try {
    const response = await fetch(`${APP_URL}/api/telegram/daily-summary`, {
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
        "[daily-summary] route failed",
        response.status,
        body.slice(0, 500)
      );
      return new Response(body || "daily summary failed", { status: 502 });
    }

    console.log("[daily-summary] ok", body.slice(0, 300));
    return new Response("ok");
  } catch (err) {
    console.error("[daily-summary] request error", err);
    return new Response("request error", { status: 502 });
  }
};

export const config = {
  // 08:00 UTC = 09:00 Africa/Algiers
  schedule: "0 8 * * *",
};
