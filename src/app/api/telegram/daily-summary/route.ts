import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { isAuthorized } from "@/lib/admin-auth";
import { getAllOrders } from "@/lib/orders-store";
import {
  CRON_SECRET,
  TELEGRAM_CHAT_ID,
  sendText,
} from "@/lib/telegram-bot";
import { formatDailySummary } from "@/lib/telegram-notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Constant-time comparison so the cron header cannot be guessed by timing. */
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Sends the daily summary to Telegram.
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
    const orders = await getAllOrders();
    const text = formatDailySummary(orders);
    await sendText(TELEGRAM_CHAT_ID, text, undefined, { kind: "summary" });
    console.log("[telegram] daily summary sent", { orders: orders.length });
    return NextResponse.json({ ok: true, orders: orders.length });
  } catch (err) {
    console.error("[telegram] daily summary failed", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "daily_summary_failed" },
      { status: 500 }
    );
  }
}

export const GET = handle;
export const POST = handle;
