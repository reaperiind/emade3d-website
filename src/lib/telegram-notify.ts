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
import { productLabel } from "@/lib/product-email";
import {
  TELEGRAM_CHAT_ID,
  TELEGRAM_TOKEN,
  telegramApi,
  webhookThreadField,
  type InlineKeyboardMarkup,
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

/** Inline buttons for the next 3 statuses of this order's workflow. */
export function orderStatusKeyboard(order: Order): InlineKeyboardMarkup {
  const flow = statusesFor(order.serviceType);
  const currentIndex = flow.indexOf(order.status as OrderStatus);
  const start = currentIndex < 0 ? 0 : currentIndex + 1;
  const upcoming = flow.slice(start, start + 3);

  const rows = upcoming.map((status) => [
    {
      text: `${STATUS_ICONS[status] ?? "•"} ${statusLabel(status)}`,
      callback_data: `st:${order.code}:${status}`,
    },
  ]);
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
  if (order.orderDate) lines.push(`Date souhaitée : ${order.orderDate}`);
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
    lines.push(`Prix : ${order.price.toLocaleString("fr-FR")} ${order.currency ?? ""}`.trim());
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
  keyboard?: InlineKeyboardMarkup
): Promise<void> {
  if (!TELEGRAM_TOKEN || !TELEGRAM_CHAT_ID) {
    console.warn(
      "[telegram] skipped: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is missing"
    );
    return;
  }

  try {
    await telegramApi("sendMessage", {
      chat_id: TELEGRAM_CHAT_ID,
      text: clip(text, 4000),
      disable_web_page_preview: true,
      ...webhookThreadField(),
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
    orderStatusKeyboard(order)
  );
}

/** Best-effort Telegram notification for a status change. */
export async function notifyOrderStatusTelegram(
  order: Order,
  previousStatus: string
): Promise<void> {
  await sendTelegramMessage(
    formatOrderStatusMessage(order, previousStatus),
    orderStatusKeyboard(order)
  );
}

/** Best-effort Telegram notification for a new product purchase request. */
export async function notifyProductOrderTelegram(
  order: ProductOrder,
  product?: Product
): Promise<void> {
  await sendTelegramMessage(formatProductOrderTelegramMessage(order, product));
}
