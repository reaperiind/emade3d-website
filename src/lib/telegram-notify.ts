/**
 * Telegram notifications for newly submitted orders.
 *
 * Environment variables:
 *   TELEGRAM_BOT_TOKEN  – token from @BotFather
 *   TELEGRAM_CHAT_ID    – destination chat/group id (from @userinfobot etc.)
 *   TELEGRAM_THREAD_ID  – optional forum topic id inside a group
 *   APP_URL             – base URL used for links (default: portal)
 *
 * Delivery is best-effort: a Telegram failure must never fail the order API.
 */

import type { Order } from "@/lib/orders-store";
import type { ProductOrder } from "@/lib/product-orders-store";
import type { Product } from "@/data/products";
import type { DeliveryInfo } from "@/lib/order-flows";
import { productLabel } from "@/lib/product-email";

const TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const CHAT_ID = process.env.TELEGRAM_CHAT_ID ?? "";
const THREAD_ID = process.env.TELEGRAM_THREAD_ID ?? "";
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

function trackingUrl(order: Order): string {
  const locale = order.locale === "ar" ? "ar" : "fr";
  return `${APP_URL}/${locale}/suivre-ma-commande?code=${encodeURIComponent(order.code)}`;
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
async function sendTelegramMessage(text: string): Promise<void> {
  if (!TOKEN || !CHAT_ID) {
    console.warn(
      "[telegram] skipped: TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is missing"
    );
    return;
  }

  const url = `https://api.telegram.org/bot${TOKEN}/sendMessage`;
  const body: Record<string, string | number | boolean> = {
    chat_id: CHAT_ID,
    text: clip(text, 4000),
    disable_web_page_preview: true,
  };
  const threadId = Number(THREAD_ID);
  if (THREAD_ID && Number.isFinite(threadId)) body.message_thread_id = threadId;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.error(
        `[telegram] sendMessage failed (${response.status}): ${clip(detail, 300)}`
      );
    } else {
      console.log("[telegram] notification sent");
    }
  } catch (err) {
    console.error("[telegram] failed to send notification", err);
  } finally {
    clearTimeout(timeout);
  }
}

/** Best-effort Telegram notification for a new standard order. */
export async function notifyOrderTelegram(order: Order): Promise<void> {
  await sendTelegramMessage(formatOrderTelegramMessage(order));
}

/** Best-effort Telegram notification for a new product purchase request. */
export async function notifyProductOrderTelegram(
  order: ProductOrder,
  product?: Product
): Promise<void> {
  await sendTelegramMessage(formatProductOrderTelegramMessage(order, product));
}
