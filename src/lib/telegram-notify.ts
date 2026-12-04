/**
 * Telegram notifications for new orders, status changes and interactive
 * inline keyboards.
 *
 * Delivery is best-effort: a Telegram failure must never fail the order API.
 * The low-level Bot API calls live in `telegram-bot.ts`.
 */

import type { Order } from "@/lib/orders-store";
import type { ProductOrder } from "@/lib/product-orders-store";
import type { Product } from "@/data/products";
import type { DeliveryInfo, OrderStatus } from "@/lib/order-flows";
import { statusesFor } from "@/lib/order-flows";
import { getOrderFile } from "@/lib/order-files-store";
import { waLink, waStatusMessage, waWelcomeMessage } from "@/lib/whatsapp";
import { productLabel } from "@/lib/product-email";
import {
  TELEGRAM_CHAT_ID,
  TELEGRAM_TOKEN,
  telegramApi,
  telegramApiForm,
  resolveThreadField,
  type InlineKeyboardMarkup,
  type TelegramThreadKind,
} from "@/lib/telegram-bot";

const APP_URL = (process.env.APP_URL ?? "https://emade3d.netlify.app").replace(
  /\/+(fr|en|ar)?\/?$/,
  ""
);
const ADMIN_URL = `${APP_URL}/admin`;

const SERVICE_LABELS: Record<string, string> = {
  IMPRESSION_3D: "Impression 3D",
  CONCEPTION_3D: "Conception 3D",
  CONCEPTION_AND_IMPRESSION: "Conception + Impression 3D",
};

const STATUS_LABELS: Record<string, string> = {
  SUBMITTED: "Reçue",
  UNDER_REVIEW: "En étude",
  QUOTE_SENT: "Devis envoyé",
  QUOTE_DECLINED: "Devis refusé",
  CONFIRMED: "Confirmée",
  IN_PRODUCTION: "En fabrication",
  IN_DESIGN: "En conception",
  DESIGN_APPROVAL: "Validation design",
  QUALITY_CHECK: "Contrôle qualité",
  READY: "Prête",
  DELIVERED: "Livrée",
  CLOSED: "Clôturée",
};

const STATUS_ICONS: Record<string, string> = {
  SUBMITTED: "📥",
  UNDER_REVIEW: "🔍",
  QUOTE_SENT: "💰",
  QUOTE_DECLINED: "❌",
  CONFIRMED: "✅",
  IN_PRODUCTION: "🖨️",
  IN_DESIGN: "🎨",
  DESIGN_APPROVAL: "🎯",
  QUALITY_CHECK: "🧪",
  READY: "📦",
  DELIVERED: "🚚",
  CLOSED: "🏁",
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

function deliveryLabel(delivery?: DeliveryInfo): string {
  if (!delivery || delivery.method === "pickup") return "Retrait sur place";
  if (delivery.option === "home") {
    return `Livraison à domicile${delivery.address ? ` — ${delivery.address}` : ""}`;
  }
  return `Bureau du coursier${delivery.wilayaId != null ? ` — wilaya ${delivery.wilayaId}` : ""}`;
}

/** Keep messages inside the Telegram limit and avoid wall-of-text requests. */
function clip(value: string, max = 350): string {
  const clean = value.trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

function formatDate(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function trackingUrl(order: Order): string {
  const locale = order.locale === "ar" ? "ar" : "fr";
  return `${APP_URL}/${locale}/suivre-ma-commande?code=${encodeURIComponent(order.code)}`;
}

/**
 * Builds a wa.me link using the same per-status, localized wording as the
 * admin panel. New orders get the welcome/tracking message instead of a
 * generic status update. Empty when the phone number is invalid.
 */
export function whatsappUrl(order: Order): string | null {
  const locale =
    order.locale === "ar" || order.locale === "en" ? order.locale : "fr";
  const text =
    order.status === "SUBMITTED"
      ? waWelcomeMessage(order, locale, APP_URL)
      : waStatusMessage(order, locale, APP_URL);
  const link = waLink(order.phone, text);
  return link || null;
}

/** Inline buttons: next statuses, order files, WhatsApp and details. */
export function orderStatusKeyboard(order: Order): InlineKeyboardMarkup {
  const flow = statusesFor(order.serviceType);
  const currentIndex = flow.indexOf(order.status as OrderStatus);
  const start = currentIndex < 0 ? 0 : currentIndex + 1;
  const upcoming = flow.slice(start, start + 3);

  const rows: InlineKeyboardMarkup["inline_keyboard"] = upcoming.map((status) => [
    {
      text: `${STATUS_ICONS[status] ?? "•"} ${statusLabel(status)}`,
      callback_data: `st:${order.code}:${status}`,
    },
  ]);

  const extras: InlineKeyboardMarkup["inline_keyboard"][number] = [];
  if (order.files?.length) {
    extras.push({
      text: `📎 Fichiers (${order.files.length})`,
      callback_data: `files:${order.code}`,
    });
  }
  const wa = whatsappUrl(order);
  if (wa) extras.push({ text: "💬 WhatsApp", url: wa });
  if (extras.length > 0) rows.push(extras);

  rows.push([{ text: "📄 Détails", callback_data: `view:${order.code}` }]);
  return { inline_keyboard: rows };
}

/** Plain text message: no parse_mode, so customer input cannot break formatting. */
export function formatOrderTelegramMessage(order: Order): string {
  const lines = [
    "🆕 Nouvelle commande reçue",
    "",
    `Code de suivi : ${order.code}`,
    `Client : ${order.firstName} ${order.lastName}`,
    `Téléphone : ${order.phone}`,
    `Service : ${SERVICE_LABELS[order.serviceType] ?? order.serviceType}`,
  ];
  if (order.expectedDelivery) {
    lines.push(`Livraison prévue : ${order.expectedDelivery}`);
  }
  lines.push(`Livraison : ${deliveryLabel(order.delivery)}`);
  if (order.files?.length) lines.push(`Fichiers joints : ${order.files.length}`);
  lines.push("", "Description :", clip(order.description, 300), "");
  lines.push(`Suivi client : ${trackingUrl(order)}`);
  lines.push(`Admin : ${ADMIN_URL}`);
  return lines.join("\n");
}

/** Message used by /order, /orders and the inline "Détails" button. */
export function formatOrderDetailMessage(order: Order): string {
  const last = order.history[order.history.length - 1];
  const notes = (order.progressNotes ?? [])
    .filter((note) => note.status === order.status)
    .slice(-3);

  const lines = [
    `📦 ${order.code}`,
    `Statut : ${STATUS_ICONS[order.status] ?? "•"} ${statusLabel(order.status)}`,
    `Client : ${order.firstName} ${order.lastName}`,
    `Téléphone : ${order.phone}`,
    `Service : ${SERVICE_LABELS[order.serviceType] ?? order.serviceType}`,
    `Livraison : ${deliveryLabel(order.delivery)}`,
    `Mise à jour : ${formatDate(last?.at)}`,
  ];
  if (typeof order.price === "number") {
    const currency = order.currency ?? "";
    const fmt = (n: number) => n.toLocaleString("fr-FR");
    lines.push(`Prix : ${fmt(order.price)} ${currency}`.trim());
    const isCourier = order.delivery?.method === "courier";
    const fee = order.delivery?.fee;
    if (isCourier && typeof fee === "number" && Number.isFinite(fee) && fee > 0) {
      lines.push(`Frais de livraison : ${fmt(fee)} ${currency}`.trim());
      lines.push(`Total : ${fmt(order.price + fee)} ${currency}`.trim());
    }
  }
  if (order.expectedDelivery) {
    lines.push(`Livraison prévue : ${order.expectedDelivery}`);
  }
  if (notes.length > 0) {
    lines.push("", "Notes :");
    for (const note of notes) lines.push(`↳ 📝 "${clip(note.text, 120)}" ${formatDate(note.at)}`);
  }
  lines.push("", `Suivi : ${trackingUrl(order)}`, `Admin : ${ADMIN_URL}`);
  return lines.join("\n");
}

/** Message sent when an admin (or the bot) changes an order's status. */
export function formatOrderStatusMessage(order: Order, previousStatus: string): string {
  const last = order.history[order.history.length - 1];
  return [
    "🔄 Changement de statut",
    "",
    `${order.code} : ${statusLabel(previousStatus)} → ${STATUS_ICONS[order.status] ?? "•"} ${statusLabel(order.status)}`,
    `Client : ${order.firstName} ${order.lastName}`,
    `Mis à jour : ${formatDate(last?.at)}`,
    "",
    `Suivi : ${trackingUrl(order)}`,
  ].join("\n");
}

/** Plain text message for a product purchase request. */
export function formatProductOrderTelegramMessage(
  order: ProductOrder,
  product?: Product
): string {
  const lines = [
    "🆕 Nouvelle demande produit",
    "",
    `Référence : ${order.id}`,
    `Produit : ${productLabel(product, order.locale)}`,
    `Client : ${order.customerName}`,
    `Téléphone : ${order.phone}`,
    `Quantité : ${order.quantity}`,
  ];
  for (const selection of order.selections ?? []) {
    lines.push(`${selection.label} : ${selection.value}`);
  }
  lines.push(`Livraison : ${deliveryLabel(order.delivery)}`, "", `Admin : ${ADMIN_URL}`);
  return lines.join("\n");
}

/** Sends one message. Never throws, never logs the bot token. */
async function sendTelegramMessage(
  text: string,
  keyboard?: InlineKeyboardMarkup,
  kind: TelegramThreadKind = "default"
): Promise<void> {
  if (!TELEGRAM_TOKEN || !TELEGRAM_CHAT_ID) {
    console.warn(
      "[telegram] skipped: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is missing"
    );
    return;
  }

  try {
    const thread = await resolveThreadField(kind);
    await telegramApi("sendMessage", {
      chat_id: TELEGRAM_CHAT_ID,
      text: clip(text, 4000),
      disable_web_page_preview: true,
      ...thread,
      ...(keyboard ? { reply_markup: keyboard } : {}),
    });
    console.log("[telegram] notification sent");
  } catch (err) {
    console.error("[telegram] failed to send notification", err);
  }
}

/** Best-effort Telegram notification for a new standard order. */
export async function notifyOrderTelegram(order: Order): Promise<void> {
  await sendTelegramMessage(
    formatOrderTelegramMessage(order),
    orderStatusKeyboard(order),
    "newOrder"
  );
}

/** Best-effort Telegram notification for a status change. */
export async function notifyOrderStatusTelegram(
  order: Order,
  previousStatus: string
): Promise<void> {
  await sendTelegramMessage(
    formatOrderStatusMessage(order, previousStatus),
    orderStatusKeyboard(order),
    "status"
  );
}

/** Best-effort Telegram notification for a new product purchase request. */
export async function notifyProductOrderTelegram(
  order: ProductOrder,
  product?: Product
): Promise<void> {
  await sendTelegramMessage(
    formatProductOrderTelegramMessage(order, product),
    undefined,
    "newOrder"
  );
}

/**
 * Operational alert (failed e-mail, late orders, delivery reminders).
 *
 * Routed to TELEGRAM_THREAD_ALERTS when configured, otherwise to the default
 * topic/chat. Never throws.
 */
export async function notifyTelegramAlert(text: string): Promise<void> {
  await sendTelegramMessage(text, undefined, "alert");
}

/**
 * Sends every design file attached to an order as a document, so the admin can
 * open STL/3MF files without leaving Telegram. Never throws.
 */
export async function sendOrderFilesTelegram(
  chatId: number | string,
  order: Order,
  threadId?: number
): Promise<{ sent: number; failed: number }> {
  const files = order.files ?? [];
  if (!TELEGRAM_TOKEN || files.length === 0) {
    return { sent: 0, failed: files.length };
  }

  let sent = 0;
  let failed = 0;
  for (const file of files) {
    try {
      const stored = await getOrderFile(file.key);
      if (!stored) {
        failed += 1;
        continue;
      }
      const form = new FormData();
      form.append("chat_id", String(chatId));
      form.append(
        "document",
        new Blob([stored.data], { type: stored.contentType }),
        stored.name || file.name
      );
      form.append(
        "caption",
        clip(`📎 ${order.code} — ${file.name}`, 900)
      );
      const thread = await resolveThreadField("default", threadId);
      for (const [key, value] of Object.entries(thread)) {
        form.append(key, String(value));
      }
      await telegramApiForm("sendDocument", form);
      sent += 1;
    } catch (err) {
      failed += 1;
      console.error("[telegram] failed to send order file", file.key, err);
    }
  }
  return { sent, failed };
}

const ALGIERS_TIMEZONE = "Africa/Algiers";

/** Calendar day (YYYY-MM-DD) in the business timezone, not the server's. */
function dayKey(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ALGIERS_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Daily summary sent by the Netlify scheduled function at 09:00 (Algiers).
 * Counts are computed from the same order records the admin sees.
 */
export function formatDailySummary(orders: Order[], now = new Date()): string {
  const today = dayKey(now);
  const staleAfterMs = 24 * 60 * 60 * 1000;

  const newToday = orders
    .filter((order) => dayKey(order.createdAt) === today)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const active = orders.filter(
    (order) =>
      order.status !== "DELIVERED" &&
      order.status !== "CLOSED" &&
      order.status !== "QUOTE_DECLINED"
  );
  const inProgress = active.filter((order) =>
    ["IN_PRODUCTION", "IN_DESIGN", "DESIGN_APPROVAL", "QUALITY_CHECK"].includes(
      order.status
    )
  );
  const ready = orders.filter((order) => order.status === "READY");

  const deliveredToday = orders.filter((order) => {
    if (order.status !== "DELIVERED") return false;
    const delivered = [...order.history]
      .reverse()
      .find((entry) => entry.status === "DELIVERED");
    return delivered ? dayKey(delivered.at) === today : false;
  });

  const stale = active.filter((order) => {
    const last = order.history[order.history.length - 1]?.at ?? order.createdAt;
    const timestamp = new Date(last).getTime();
    return Number.isFinite(timestamp) && now.getTime() - timestamp > staleAfterMs;
  });

  const currency =
    orders.find((order) => typeof order.price === "number")?.currency ?? "DA";
  const revenue = deliveredToday.reduce(
    (sum, order) => sum + (typeof order.price === "number" ? order.price : 0),
    0
  );

  const dateLabel = now.toLocaleDateString("fr-FR", {
    timeZone: ALGIERS_TIMEZONE,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const lines = [
    `📊 Résumé du jour — ${dateLabel}`,
    "",
    `🆕 Nouvelles commandes : ${newToday.length}`,
  ];

  for (const order of newToday.slice(0, 5)) {
    lines.push(
      `• ${order.code} — ${order.firstName} ${order.lastName} (${SERVICE_LABELS[order.serviceType] ?? order.serviceType})`
    );
  }
  if (newToday.length > 5) lines.push(`… et ${newToday.length - 5} autre(s)`);

  lines.push(
    "",
    `🖨️ En production / conception : ${inProgress.length}`,
    `📦 Prêtes à livrer : ${ready.length}`,
    `🚚 Livrées aujourd'hui : ${deliveredToday.length}`,
    `⏰ Sans mise à jour depuis 24 h : ${stale.length}`,
    `💰 CA livré aujourd'hui : ${revenue.toLocaleString("fr-FR")} ${currency}`
  );

  if (orders.length === 0) {
    lines.push("", "Aucune commande enregistrée pour le moment.");
  }

  lines.push("", `Admin : ${ADMIN_URL}`);
  return lines.join("\n");
}
