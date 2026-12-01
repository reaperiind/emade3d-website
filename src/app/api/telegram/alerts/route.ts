import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { isAuthorized } from "@/lib/admin-auth";
import { CRON_SECRET, TELEGRAM_CHAT_ID } from "@/lib/telegram-bot";
import { sendOperationalAlerts } from "@/lib/telegram-alerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Constant-time comparison so the cron header cannot be guessed by timing. */
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Sends the operational alerts (late orders, delivery reminders) to Telegram.
 *
 * Called by the Netlify scheduled function with the derived `x-emade3d-cron`
 * header, or manually by an authenticated admin (GET/POST).
 */
async function handle(request: Request): Promise<Response> {
  const cronHeader = request.headers.get("x-emade3d-cron") ?? "";
  const isCron = cronHeader.length > 0 && safeEqual(cronHeader, CRON_SECRET);
  const isAdmin = isAuthorized(request.headers.get("authorization"));

  if (!isCron && !isAdmin) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!TELEGRAM_CHAT_ID) {
    return NextResponse.json(
      { error: "TELEGRAM_CHAT_ID is missing" },
      { status: 500 }
    );
  }

  try {
    const { sent } = await sendOperationalAlerts();
    console.log("[telegram] operational alerts processed", { sent });
    return NextResponse.json({ ok: true, sent });
  } catch (err) {
    console.error("[telegram] operational alerts failed", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "alerts_failed" },
      { status: 500 }
    );
  }
}

export const GET = handle;
export const POST = handle;
