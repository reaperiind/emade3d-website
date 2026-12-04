/**
 * Operational alerts routed to Telegram (TELEGRAM_THREAD_ALERTS).
 *
 * Three families of alerts:
 *  - failed notification e-mails (sent from the order API routes),
 *  - orders with no update for more than 48 h,
 *  - delivery reminders for tomorrow and overdue expected delivery dates.
 *
 * Everything is best-effort: an alert must never break an order flow.
 */

import { getAllOrders, type Order } from "@/lib/orders-store";
import { notifyTelegramAlert, statusLabel } from "@/lib/telegram-notify";

const TIMEZONE = "Africa/Algiers";
const CLOSED_STATUSES = new Set(["DELIVERED", "CLOSED", "QUOTE_DECLINED"]);
const DEFAULT_LATE_HOURS = 48;

/** Calendar day (YYYY-MM-DD) in the business timezone. */
function dayKey(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function lastActivityAt(order: Order): number {
  const last = order.history[order.history.length - 1]?.at ?? order.createdAt;
  return new Date(last).getTime();
}

function shortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("fr-FR", {
    timeZone: TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function elapsedLabel(timestamp: number, now: Date): string {
  const hours = Math.max(1, Math.round((now.getTime() - timestamp) / 3_600_000));
  return hours >= 48 ? `${Math.round(hours / 24)} j` : `${hours} h`;
}

/**
 * Orders still active whose last status change is older than `hours`.
 * Returns null when there is nothing to report (no empty spam).
 */
export function formatLateOrdersAlert(
  orders: Order[],
  now = new Date(),
  hours = DEFAULT_LATE_HOURS
): string | null {
  const threshold = now.getTime() - hours * 3_600_000;

  const late = orders
    .filter((order) => !CLOSED_STATUSES.has(order.status))
    .map((order) => ({ order, at: lastActivityAt(order) }))
    .filter((entry) => Number.isFinite(entry.at) && entry.at < threshold)
    .sort((a, b) => a.at - b.at)
    .slice(0, 10);

  if (late.length === 0) return null;

  const lines = [
    `⏰ Commandes sans mise à jour (+${hours} h)`,
    "",
    ...late.map(
      ({ order, at }) =>
        `• ${order.code} — ${order.firstName} ${order.lastName} • ${statusLabel(order.status)} • il y a ${elapsedLabel(at, now)}`
    ),
  ];
  if (late.length === 10) lines.push("…");
  lines.push("", "Détails : /order EMD-XXXXXX ou /find nom");
  return lines.join("\n");
}

/**
 * Delivery reminders: expected delivery dates falling tomorrow, plus dates
 * already passed while the order is still active. Falls back to the legacy
 * customer-provided date for orders created before the admin-managed date.
 * Null when nothing to say.
 */
export function formatDeliveryRemindersAlert(
  orders: Order[],
  now = new Date()
): string | null {
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getTime() + 86_400_000));
  const deliveryDate = (order: Order) =>
    order.expectedDelivery ?? order.orderDate;

  const active = orders.filter(
    (order) => !CLOSED_STATUSES.has(order.status) && Boolean(deliveryDate(order))
  );

  const dueTomorrow = active.filter(
    (order) => dayKey(deliveryDate(order)!) === tomorrow
  );
  const overdue = active.filter((order) => {
    const key = dayKey(deliveryDate(order)!);
    return key.length > 0 && key < today;
  });

  if (dueTomorrow.length === 0 && overdue.length === 0) return null;

  const lines = ["📅 Rappels de livraison"];

  if (dueTomorrow.length > 0) {
    lines.push("", "Demain :");
    for (const order of dueTomorrow.slice(0, 10)) {
      lines.push(
        `• ${order.code} — ${order.firstName} ${order.lastName} • ${statusLabel(order.status)}`
      );
    }
  }

  if (overdue.length > 0) {
    lines.push("", "Livraison prévue dépassée :");
    for (const order of overdue.slice(0, 10)) {
      lines.push(
        `• ${order.code} — ${order.firstName} ${order.lastName} • ${statusLabel(order.status)} • ${shortDate(deliveryDate(order)!)}`
      );
    }
  }

  lines.push("", "Détails : /order EMD-XXXXXX");
  return lines.join("\n");
}

/**
 * Builds and sends every alert that has something to report.
 * Returns the list of alert kinds actually sent (useful for logs/tests).
 */
export async function sendOperationalAlerts(
  now = new Date()
): Promise<{ sent: string[] }> {
  const orders = await getAllOrders();
  const alerts: Array<{ kind: string; text: string }> = [];

  const late = formatLateOrdersAlert(orders, now);
  if (late) alerts.push({ kind: "late", text: late });

  const deliveries = formatDeliveryRemindersAlert(orders, now);
  if (deliveries) alerts.push({ kind: "deliveries", text: deliveries });

  for (const alert of alerts) {
    await notifyTelegramAlert(alert.text);
  }

  return { sent: alerts.map((alert) => alert.kind) };
}
