import { NextResponse } from "next/server";
import { getAllOrders, getOrder, updateOrder } from "@/lib/orders-store";
import { isStatusInFlow, type OrderStatus } from "@/lib/order-flows";
import {
  TELEGRAM_ADMIN_IDS,
  TELEGRAM_CHAT_ID,
  WEBHOOK_SECRET,
  answerCallback,
  editText,
  envThreadId,
  isTelegramAdmin,
  sendText,
  type InlineKeyboardMarkup,
  type TelegramCallbackQuery,
  type TelegramMessage,
  type TelegramUpdate,
} from "@/lib/telegram-bot";
import {
  formatOrderDetailMessage,
  orderStatusKeyboard,
  sendOrderFilesTelegram,
  statusLabel,
} from "@/lib/telegram-notify";
import {
  clearTopic,
  getAllTopics,
  setTopic,
  TOPIC_KINDS,
  type TopicKind,
} from "@/lib/telegram-topics-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const HELP = `🤖 Emade3D Bot

/start — Démarrer
/help — Cette aide
/orders — 5 dernières commandes
/today — Commandes reçues aujourd'hui
/order EMD-XXXXXX — Détails d'une commande
/price EMD-XXXXXX 4500 — Définir le prix
/find texte — Chercher par nom, téléphone ou code
/late [heures] — Commandes sans mise à jour (48h par défaut)
/note EMD-XXXXXX texte — Ajouter une note visible par le client
/stats — Statistiques rapides
/topics — État du routage des sujets (Topics)
/topic <flux> — Lier ce topic (neworders, status, summary, alerts)
/id — Afficher les IDs du chat, du topic et de l'utilisateur

Vous pouvez aussi envoyer directement un code EMD-XXXXXX.
Les boutons sous les notifications changent le statut, envoient les fichiers
du client ou ouvrent une conversation WhatsApp.

Accès réservé aux administrateurs configurés dans TELEGRAM_ADMIN_IDS.`;

/** Accepted `/topic` aliases, mapped to the notification categories. */
const TOPIC_ALIASES: Record<string, TopicKind> = {
  new: "newOrder",
  neworder: "newOrder",
  neworders: "newOrder",
  orders: "newOrder",
  commandes: "newOrder",
  status: "status",
  statut: "status",
  statuts: "status",
  summary: "summary",
  resume: "summary",
  daily: "summary",
  recap: "summary",
  alert: "alert",
  alerts: "alert",
  alertes: "alert",
};

const TOPIC_LABELS: Record<TopicKind, string> = {
  newOrder: "Nouvelles commandes",
  status: "Changements de statut",
  summary: "Résumé quotidien",
  alert: "Alertes",
};

/** Only the configured chat/group may drive the bot. */
function isAllowedChat(chatId: number | undefined): boolean {
  return Boolean(
    chatId != null && TELEGRAM_CHAT_ID && String(chatId) === TELEGRAM_CHAT_ID
  );
}

async function handleMessage(message: TelegramMessage): Promise<void> {
  const chatId = message.chat?.id;

  const text = (message.text ?? "").trim();
  if (!text) return;

  const parts = text.split(/\s+/);
  const command = (parts[0] ?? "").split("@")[0].toLowerCase();
  const args = parts.slice(1);

  // Reply in the same forum topic the command came from, if any.
  const threadId = message.message_thread_id;
  const reply = (body: string, keyboard?: InlineKeyboardMarkup) =>
    sendText(chatId!, body, keyboard, { threadId });

  // /id is a safe diagnostic command: it works in any chat so a new group can
  // be configured even when TELEGRAM_CHAT_ID is still wrong or missing.
  if (command === "/id") {
    if (chatId == null) return;
    await reply(
      [
        "🆔 Identifiants Telegram",
        "",
        `Chat : ${chatId}`,
        `Topic : ${threadId ?? "aucun (General)"}`,
        `Utilisateur : ${message.from?.id ?? "—"}`,
        "",
        "Copiez la valeur « Chat » dans TELEGRAM_CHAT_ID, le topic dans TELEGRAM_THREAD_*, et l'utilisateur dans TELEGRAM_ADMIN_IDS.",
      ].join("\n")
    );
    return;
  }

  if (!isAllowedChat(chatId)) {
    console.warn(
      "[telegram] ignored message from unexpected chat",
      JSON.stringify({ chatId, expected: TELEGRAM_CHAT_ID })
    );
    return;
  }

  // Restrict commands to the configured admins. When TELEGRAM_ADMIN_IDS is
  // empty, isTelegramAdmin() keeps the legacy behaviour (any group member).
  if (!isTelegramAdmin(message.from?.id)) {
    console.warn(
      "[telegram] ignored command from unauthorized user",
      JSON.stringify({ userId: message.from?.id, allowed: TELEGRAM_ADMIN_IDS })
    );
    await reply("⛔ Non autorisé");
    return;
  }

  switch (command) {
    case "/start":
    case "/help":
      await reply(HELP);
      return;

    case "/orders": {
      const orders = [...(await getAllOrders())]
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, 5);
      if (orders.length === 0) {
        await reply("Aucune commande pour le moment.");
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
      await reply(`📋 Dernières commandes\n\n${lines.join("\n")}`, keyboard);
      return;
    }

    case "/today": {
      const today = new Date().toDateString();
      const orders = (await getAllOrders()).filter(
        (order) => new Date(order.createdAt).toDateString() === today
      );
      await reply(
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
        await reply("Usage : /order EMD-XXXXXX");
        return;
      }
      const order = await getOrder(code);
      if (!order) {
        await reply(`❌ Commande ${code} introuvable.`);
        return;
      }
      await reply(formatOrderDetailMessage(order), orderStatusKeyboard(order));
      return;
    }

    case "/price": {
      const code = (args[0] ?? "").toUpperCase();
      const rawAmount = args
        .slice(1)
        .join("")
        .replace(/[^\d.,]/g, "")
        .replace(",", ".");
      const amount = Number(rawAmount);
      if (!code || !rawAmount || !Number.isFinite(amount) || amount <= 0) {
        await reply("Usage : /price EMD-XXXXXX 4500");
        return;
      }
      const order = await getOrder(code);
      if (!order) {
        await reply(`❌ Commande ${code} introuvable.`);
        return;
      }
      const currency = order.currency ?? "DA";
      const updated = await updateOrder(code, { price: amount, currency });
      await reply(
        `💰 Prix défini pour ${code} : ${amount.toLocaleString("fr-FR")} ${currency}\n\nLe client le voit immédiatement sur sa page de suivi.`,
        updated ? orderStatusKeyboard(updated) : undefined
      );
      return;
    }

    case "/find": {
      const query = args.join(" ").trim();
      if (!query) {
        await reply("Usage : /find nom, téléphone ou code");
        return;
      }
      const needle = query.toLowerCase();
      const digits = query.replace(/\D/g, "");
      const matches = [...(await getAllOrders())]
        .filter(
          (order) =>
            order.code.toLowerCase().includes(needle) ||
            `${order.firstName} ${order.lastName}`.toLowerCase().includes(needle) ||
            order.lastName.toLowerCase().includes(needle) ||
            (digits.length >= 4 &&
              order.phone.replace(/\D/g, "").includes(digits))
        )
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        )
        .slice(0, 5);

      if (matches.length === 0) {
        await reply(`🔍 Aucun résultat pour « ${query} ».`);
        return;
      }

      const keyboard: InlineKeyboardMarkup = {
        inline_keyboard: [
          matches.map((order) => ({
            text: `${order.code} — ${order.firstName}`,
            callback_data: `view:${order.code}`,
          })),
        ],
      };
      const lines = matches.map(
        (order) =>
          `${order.code} — ${order.firstName} ${order.lastName} • ${order.phone} • ${statusLabel(order.status)}`
      );
      await reply(`🔍 ${matches.length} résultat(s)\n\n${lines.join("\n")}`, keyboard);
      return;
    }

    case "/late": {
      const requested = Number(args[0]);
      const hours = Number.isFinite(requested) && requested > 0 ? requested : 48;
      const threshold = Date.now() - hours * 60 * 60 * 1000;

      const late = (await getAllOrders())
        .filter(
          (order) =>
            order.status !== "DELIVERED" &&
            order.status !== "CLOSED" &&
            order.status !== "QUOTE_DECLINED"
        )
        .map((order) => {
          const at = order.history[order.history.length - 1]?.at ?? order.createdAt;
          const timestamp = new Date(at).getTime();
          return { order, timestamp };
        })
        .filter((entry) => Number.isFinite(entry.timestamp) && entry.timestamp < threshold)
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(0, 10);

      if (late.length === 0) {
        await reply(`✅ Aucune commande sans mise à jour depuis ${hours}h.`);
        return;
      }

      const elapsed = (timestamp: number) => {
        const diffHours = Math.max(1, Math.round((Date.now() - timestamp) / 3_600_000));
        return diffHours >= 48 ? `${Math.round(diffHours / 24)} j` : `${diffHours} h`;
      };

      const keyboard: InlineKeyboardMarkup = {
        inline_keyboard: [
          late.map(({ order }) => ({
            text: order.code,
            callback_data: `view:${order.code}`,
          })),
        ],
      };
      const lines = late.map(
        ({ order, timestamp }) =>
          `• ${order.code} — ${order.firstName} ${order.lastName} • ${statusLabel(order.status)} • il y a ${elapsed(timestamp)}`
      );
      await reply(
        `⏰ ${late.length} commande(s) sans mise à jour depuis plus de ${hours}h\n\n${lines.join("\n")}`,
        keyboard
      );
      return;
    }

    case "/note": {
      const code = (args.shift() ?? "").toUpperCase();
      const noteText = args.join(" ").trim();
      if (!code || !noteText) {
        await reply("Usage : /note EMD-XXXXXX votre texte");
        return;
      }
      const order = await getOrder(code);
      if (!order) {
        await reply(`❌ Commande ${code} introuvable.`);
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
      await reply(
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
      await reply(
        `📊 ${orders.length} commande(s)\n\n${lines.join("\n") || "Aucune donnée."}`
      );
      return;
    }

    case "/topics": {
      const stored = await getAllTopics();
      const lines = TOPIC_KINDS.map((kind) => {
        const record = stored[kind];
        const env = envThreadId(kind);
        const value = record
          ? `#${record.threadId} (configuré par le bot)`
          : env
            ? `#${env} (variable d'environnement)`
            : "défaut / General";
        return `• ${TOPIC_LABELS[kind]} : ${value}`;
      });

      await reply(
        [
          "🧵 Configuration des topics",
          "",
          ...lines,
          "",
          threadId != null
            ? `Ce topic : #${threadId}`
            : "Ce topic : General (aucun thread)",
          "",
          "Lier : envoyez /topic neworders | status | summary | alerts DANS le topic voulu.",
          "Retirer : /topic <flux> off",
        ].join("\n")
      );
      return;
    }

    case "/topic": {
      const kind = TOPIC_ALIASES[(args[0] ?? "").toLowerCase()];

      if (!kind) {
        await reply(
          [
            "Usage : /topic <flux> [off]",
            "",
            "• neworders — nouvelles commandes",
            "• status — changements de statut",
            "• summary — résumé quotidien",
            "• alerts — alertes",
            "",
            "Envoyez la commande DANS le topic à lier.",
            "/topic <flux> off — revenir au topic par défaut.",
          ].join("\n")
        );
        return;
      }

      if ((args[1] ?? "").toLowerCase() === "off") {
        await clearTopic(kind);
        await reply(
          `♻️ ${TOPIC_LABELS[kind]} : configuration retirée. Retour à la variable d'environnement ou au topic par défaut.`
        );
        return;
      }

      if (threadId == null) {
        await reply(
          "⚠️ Envoyez /topic à l'intérieur du topic concerné (pas dans General)."
        );
        return;
      }

      await setTopic(kind, {
        threadId,
        chatId,
        setAt: new Date().toISOString(),
        setBy: message.from?.id,
      });

      await reply(
        [
          `✅ ${TOPIC_LABELS[kind]} → ce topic (#${threadId})`,
          "",
          "Les prochaines notifications seront envoyées ici.",
          "Aucun redéploiement nécessaire.",
        ].join("\n")
      );
      return;
    }

    default: {
      if (/^EMD-[A-Z0-9]{6}$/i.test(text)) {
        const order = await getOrder(text.toUpperCase());
        if (order) {
          await reply(formatOrderDetailMessage(order), orderStatusKeyboard(order));
        }
      }
    }
  }
}

async function handleCallback(callback: TelegramCallbackQuery): Promise<void> {
  const chatId = callback.message?.chat?.id;
  if (!isAllowedChat(chatId) || !isTelegramAdmin(callback.from?.id)) {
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

  if (data.startsWith("files:")) {
    const order = await getOrder(data.slice(6).toUpperCase());
    if (!order) {
      await answerCallback(callback.id, "❌ Commande introuvable", true);
      return;
    }
    const files = order.files ?? [];
    if (files.length === 0) {
      await answerCallback(callback.id, "Aucun fichier joint", true);
      return;
    }

    await answerCallback(callback.id, `⏳ Envoi de ${files.length} fichier(s)…`);
    const result = await sendOrderFilesTelegram(
      chatId!,
      order,
      callback.message?.message_thread_id
    );
    if (result.failed > 0) {
      await sendText(
        chatId!,
        `⚠️ ${result.sent}/${files.length} fichier(s) envoyé(s) pour ${order.code}.`,
        undefined,
        { threadId: callback.message?.message_thread_id }
      );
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

/** Logs a one-time warning when the bot has no explicit admin allowlist. */
let warnedAboutAdmins = false;
function warnIfNoAdminList(): void {
  if (warnedAboutAdmins) return;
  warnedAboutAdmins = true;
  if (TELEGRAM_ADMIN_IDS.length === 0) {
    console.warn(
      "[telegram] TELEGRAM_ADMIN_IDS is empty: any member of TELEGRAM_CHAT_ID can use the bot"
    );
  }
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
    warnIfNoAdminList();
    if (update.callback_query) await handleCallback(update.callback_query);
    else if (update.message) await handleMessage(update.message);
  } catch (err) {
    // Always answer 200 so Telegram does not retry a webhook that we handled.
    console.error("[telegram] webhook handler failed", err);
  }

  return NextResponse.json({ ok: true });
}
