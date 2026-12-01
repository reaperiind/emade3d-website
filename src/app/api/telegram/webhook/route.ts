import { NextResponse } from "next/server";
import { getAllOrders, getOrder, updateOrder } from "@/lib/orders-store";
import { isStatusInFlow, type OrderStatus } from "@/lib/order-flows";
import {
  TELEGRAM_CHAT_ID,
  WEBHOOK_SECRET,
  answerCallback,
  editText,
  sendText,
  type InlineKeyboardMarkup,
  type TelegramCallbackQuery,
  type TelegramMessage,
  type TelegramUpdate,
} from "@/lib/telegram-bot";
import {
  formatOrderDetailMessage,
  orderStatusKeyboard,
  statusLabel,
} from "@/lib/telegram-notify";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HELP = `🤖 Emade3D Bot

/start — Démarrer
/help — Cette aide
/orders — 5 dernières commandes
/today — Commandes reçues aujourd'hui
/order EMD-XXXXXX — Détails d'une commande
/note EMD-XXXXXX texte — Ajouter une note visible par le client
/stats — Statistiques rapides

Vous pouvez aussi envoyer directement un code EMD-XXXXXX.
Les boutons sous les notifications changent le statut sans ouvrir l'admin.`;

/** Only the configured chat/group may drive the bot. */
function isAllowedChat(chatId: number | undefined): boolean {
  return Boolean(
    chatId != null && TELEGRAM_CHAT_ID && String(chatId) === TELEGRAM_CHAT_ID
  );
}

async function handleMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat?.id;
  if (!isAllowedChat(chatId)) return;
  const text = (message.text ?? "").trim();
  if (!text) return;

  const parts = text.split(/\s+/);
  const command = (parts[0] ?? "").split("@")[0].toLowerCase();
  const args = parts.slice(1);

  switch (command) {
    case "/start":
    case "/help":
      await sendText(chatId!, HELP);
      return;

    case "/orders": {
      const orders = [...(await getAllOrders())]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 5);
      if (orders.length === 0) {
        await sendText(chatId!, "Aucune commande pour le moment.");
        return;
      }
      const keyboard: InlineKeyboardMarkup = {
        inline_keyboard: [
          orders.map((order) => ({
            text: order.code,
            callback_data: `view:${order.code}`,
          })),
        ],
      };
      const lines = orders.map(
        (order) =>
          `${order.code} — ${order.firstName} ${order.lastName} • ${statusLabel(order.status)}`
      );
      await sendText(chatId!, `📋 Dernières commandes\n\n${lines.join("\n")}`, keyboard);
      return;
    }

    case "/today": {
      const today = new Date().toDateString();
      const orders = (await getAllOrders()).filter(
        (order) => new Date(order.createdAt).toDateString() === today
      );
      await sendText(
        chatId!,
        orders.length === 0
          ? "Aucune commande aujourd'hui."
          : `📅 ${orders.length} commande(s) aujourd'hui :\n${orders
              .map(
                (order) =>
                  `• ${order.code} — ${order.firstName} ${order.lastName} • ${statusLabel(order.status)}`
              )
              .join("\n")}`
      );
      return;
    }

    case "/order": {
      const code = (args[0] ?? "").toUpperCase();
      if (!code) {
        await sendText(chatId!, "Usage : /order EMD-XXXXXX");
        return;
      }
      const order = await getOrder(code);
      if (!order) {
        await sendText(chatId!, `❌ Commande ${code} introuvable.`);
        return;
      }
      await sendText(chatId!, formatOrderDetailMessage(order), orderStatusKeyboard(order));
      return;
    }

    case "/note": {
      const code = (args.shift() ?? "").toUpperCase();
      const noteText = args.join(" ").trim();
      if (!code || !noteText) {
        await sendText(chatId!, "Usage : /note EMD-XXXXXX votre texte");
        return;
      }
      const order = await getOrder(code);
      if (!order) {
        await sendText(chatId!, `❌ Commande ${code} introuvable.`);
        return;
      }
      const updated = await updateOrder(code, {
        progressNotes: [
          ...(order.progressNotes ?? []),
          {
            id: crypto.randomUUID(),
            status: order.status,
            text: noteText,
            at: new Date().toISOString(),
          },
        ],
      });
      await sendText(
        chatId!,
        `✅ Note ajoutée à ${code} (visible par le client).`,
        updated ? orderStatusKeyboard(updated) : undefined
      );
      return;
    }

    case "/stats": {
      const orders = await getAllOrders();
      const counts: Record<string, number> = {};
      for (const order of orders) counts[order.status] = (counts[order.status] ?? 0) + 1;
      const lines = Object.entries(counts)
        .sort((a, b) => b[1] - a[1])
        .map(([status, count]) => `• ${statusLabel(status)} : ${count}`);
      await sendText(
        chatId!,
        `📊 ${orders.length} commande(s)\n\n${lines.join("\n") || "Aucune donnée."}`
      );
      return;
    }

    default: {
      if (/^EMD-[A-Z0-9]{6}$/i.test(text)) {
        const order = await getOrder(text.toUpperCase());
        if (order) {
          await sendText(chatId!, formatOrderDetailMessage(order), orderStatusKeyboard(order));
        }
      }
    }
  }
}

async function handleCallback(callback: TelegramCallbackQuery): Promise<void> {
  const chatId = callback.message?.chat?.id;
  if (!isAllowedChat(chatId)) {
    await answerCallback(callback.id, "⛔ Non autorisé", true);
    return;
  }

  const data = callback.data ?? "";
  const messageId = callback.message?.message_id;

  if (data.startsWith("view:")) {
    const order = await getOrder(data.slice(5).toUpperCase());
    await answerCallback(callback.id);
    if (order && messageId != null) {
      await editText(chatId!, messageId, formatOrderDetailMessage(order), orderStatusKeyboard(order));
    }
    return;
  }

  if (data.startsWith("st:")) {
    const [, rawCode, rawStatus] = data.split(":");
    const code = (rawCode ?? "").toUpperCase();
    const status = rawStatus ?? "";
    const order = await getOrder(code);

    if (!order || !isStatusInFlow(order.serviceType, status)) {
      await answerCallback(callback.id, "❌ Statut invalide", true);
      return;
    }
    if (order.status === status) {
      await answerCallback(callback.id, "Déjà à ce statut");
      return;
    }

    const updated = await updateOrder(code, {
      status: status as OrderStatus,
      at: new Date().toISOString(),
    });
    await answerCallback(callback.id, `✅ ${statusLabel(status)}`);
    if (updated && messageId != null) {
      await editText(chatId!, messageId, formatOrderDetailMessage(updated), orderStatusKeyboard(updated));
    }
    return;
  }

  await answerCallback(callback.id);
}

export async function POST(request: Request) {
  if (request.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let update: TelegramUpdate;
  try {
    update = (await request.json()) as TelegramUpdate;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_body" }, { status: 400 });
  }

  try {
    if (update.callback_query) await handleCallback(update.callback_query);
    else if (update.message) await handleMessage(update.message);
  } catch (err) {
    // Always answer 200 so Telegram does not retry a webhook that we handled.
    console.error("[telegram] webhook handler failed", err);
  }

  return NextResponse.json({ ok: true });
}
