import { NextResponse } from "next/server";
import { isAuthorized } from "@/lib/admin-auth";
import { configureTelegramBot } from "@/lib/telegram-bot";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Admin-only one-time setup: register webhook, secret token and commands. */
export async function POST(request: Request) {
  if (!isAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const result = await configureTelegramBot();
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[telegram] setup failed", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "setup_failed" },
      { status: 500 }
    );
  }
}
