/**
 * Low-level Telegram Bot API helpers.
 *
 * Used by both the notification sender and the interactive webhook so there is
 * a single place for the token, webhook URL, secret token and command menu.
 */

import { createHash } from "crypto";
import { getTopicThreadId } from "@/lib/telegram-topics-store";

export const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
export const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID ?? "";
export const TELEGRAM_THREAD_ID = process.env.TELEGRAM_THREAD_ID ?? "";

/**
 * Optional allowlist of Telegram user IDs allowed to drive the bot.
 *
 * When empty the bot accepts any member of TELEGRAM_CHAT_ID (legacy
 * behaviour). Set it to restrict status changes and commands to real admins,
 * especially when the group is not strictly private.
 */
export const TELEGRAM_ADMIN_IDS = (process.env.TELEGRAM_ADMIN_IDS ?? "")
  .split(/[\s,]+/)
  .map((value) => value.trim())
  .filter(Boolean);

/** True when this user may use the bot. Empty allowlist = everyone allowed. */
export function isTelegramAdmin(userId: number | string | undefined): boolean {
  if (userId == null || userId === "") return false;
  if (TELEGRAM_ADMIN_IDS.length === 0) return true;
  return TELEGRAM_ADMIN_IDS.includes(String(userId));
}

export type TelegramThreadKind =
  | "default"
  | "newOrder"
  | "status"
  | "summary"
  | "alert";

/** Optional per-category topics; each falls back to TELEGRAM_THREAD_ID. */
const THREAD_BY_KIND: Record<Exclude<TelegramThreadKind, "default">, string> = {
  newOrder: process.env.TELEGRAM_THREAD_NEW_ORDERS ?? "",
  status: process.env.TELEGRAM_THREAD_STATUS ?? "",
  summary: process.env.TELEGRAM_THREAD_SUMMARY ?? "",
  alert: process.env.TELEGRAM_THREAD_ALERTS ?? "",
};

/** Environment value configured for a category topic (empty if unset). */
export function envThreadId(
  kind: Exclude<TelegramThreadKind, "default">
): string {
  return THREAD_BY_KIND[kind] ?? "";
}


const APP_URL = (process.env.APP_URL ?? "https://emade3d.netlify.app").replace(
  /\/+(fr|en|ar)?\/?$/,
  ""
);
const API_BASE = `https://api.telegram.org/bot${TELEGRAM_TOKEN}`;

/**
 * Telegram requires a `secret_token` header on every webhook call. Deriving it
 * from the bot token avoids asking for yet another environment variable.
 */
export const WEBHOOK_SECRET = createHash("sha256")
  .update(TELEGRAM_TOKEN || "emade3d-missing-token")
  .digest("hex")
  .slice(0, 32);

/**
 * Secret used by the Netlify scheduled function to call the daily-summary
 * route. Derived from the same token, so no extra environment variable or
 * shared secret has to be configured.
 */
export const CRON_SECRET = createHash("sha256")
  .update(`${TELEGRAM_TOKEN || "emade3d-missing-token"}:cron`)
  .digest("hex")
  .slice(0, 32);

export interface InlineKeyboardButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface InlineKeyboardMarkup {
  inline_keyboard: InlineKeyboardButton[][];
}

export interface TelegramChat {
  id: number;
  title?: string;
  username?: string;
  type?: string;
}

export interface TelegramUser {
  id: number;
  username?: string;
  first_name?: string;
}

export interface TelegramMessage {
  message_id: number;
  chat: TelegramChat;
  from?: TelegramUser;
  text?: string;
  date?: number;
  /** Present when the message belongs to a forum topic. */
  message_thread_id?: number;
}

export interface TelegramCallbackQuery {
  id: string;
  from: TelegramUser;
  data?: string;
  message?: TelegramMessage;
}

export interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: TelegramCallbackQuery;
}

/** Calls a Telegram Bot API method and returns its `result`. */
export async function telegramApi<T>(
  method: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  if (!TELEGRAM_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is missing");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${API_BASE}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
    if (!response.ok || !data.ok) {
      throw new Error(data.description ?? `Telegram HTTP ${response.status}`);
    }
    return data.result as T;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Calls a Telegram Bot API method with a multipart body (document uploads).
 * The browser/Node fetch sets the multipart boundary automatically, so no
 * Content-Type header must be provided here.
 */
export async function telegramApiForm<T>(
  method: string,
  form: FormData
): Promise<T> {
  if (!TELEGRAM_TOKEN) throw new Error("TELEGRAM_BOT_TOKEN is missing");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch(`${API_BASE}/${method}`, {
      method: "POST",
      body: form,
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
    if (!response.ok || !data.ok) {
      throw new Error(data.description ?? `Telegram HTTP ${response.status}`);
    }
    return data.result as T;
  } finally {
    clearTimeout(timeout);
  }
}

export function webhookUrl(): string {
  return `${APP_URL}/api/telegram/webhook`;
}

/**
 * Resolves the forum topic for a message.
 *
 * Priority: explicit thread (reply in the same topic as the incoming message)
 * → category env var → TELEGRAM_THREAD_ID default.
 */
export function threadFieldFor(
  kind: TelegramThreadKind = "default",
  explicitThreadId?: number
): Record<string, number> {
  const raw =
    explicitThreadId != null
      ? String(explicitThreadId)
      : kind === "default"
        ? TELEGRAM_THREAD_ID
        : THREAD_BY_KIND[kind] || TELEGRAM_THREAD_ID;
  const threadId = Number(raw);
  return raw && Number.isFinite(threadId) && threadId > 0
    ? { message_thread_id: threadId }
    : {};
}

export interface SendTextOptions {
  /** Reply in this specific forum topic (e.g. the incoming message's topic). */
  threadId?: number;
  /** Category used to pick a configured topic when threadId is absent. */
  kind?: TelegramThreadKind;
}

/**
 * Async topic resolution used when sending.
 *
 * Precedence: explicit thread (reply in the same topic) → runtime mapping set
 * with `/topic` → category environment variable → TELEGRAM_THREAD_ID.
 */
export async function resolveThreadField(
  kind: TelegramThreadKind = "default",
  explicitThreadId?: number
): Promise<Record<string, number>> {
  if (explicitThreadId != null) {
    return threadFieldFor("default", explicitThreadId);
  }
  if (kind === "default") return threadFieldFor("default");

  const stored = await getTopicThreadId(kind);
  if (stored) return { message_thread_id: stored };

  return threadFieldFor(kind);
}

/** Sends a text message, optionally with an inline keyboard. */
export async function sendText(
  chatId: number | string,
  text: string,
  keyboard?: InlineKeyboardMarkup,
  options: SendTextOptions = {}
): Promise<void> {
  const thread = await resolveThreadField(
    options.kind ?? "default",
    options.threadId
  );
  await telegramApi("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...thread,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
}

/** Replaces the text/keyboard of an existing bot message. */
export async function editText(
  chatId: number | string,
  messageId: number,
  text: string,
  keyboard?: InlineKeyboardMarkup
): Promise<void> {
  await telegramApi("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    disable_web_page_preview: true,
    ...(keyboard ? { reply_markup: keyboard } : {}),
  });
}

/** Stops the button spinner and optionally shows a short toast/alert. */
export async function answerCallback(
  callbackId: string,
  text?: string,
  showAlert = false
): Promise<void> {
  await telegramApi("answerCallbackQuery", {
    callback_query_id: callbackId,
    ...(text ? { text } : {}),
    ...(showAlert ? { show_alert: true } : {}),
  });
}

const BOT_COMMANDS = [
  { command: "start", description: "Démarrer le bot" },
  { command: "help", description: "Voir toutes les commandes" },
  { command: "orders", description: "Dernières commandes" },
  { command: "today", description: "Commandes reçues aujourd'hui" },
  { command: "order", description: "Détails: /order EMD-XXXXXX" },
  { command: "price", description: "Prix: /price EMD-XXXXXX 4500" },
  { command: "find", description: "Rechercher un nom, téléphone ou code" },
  { command: "late", description: "Commandes sans mise à jour" },
  { command: "note", description: "Ajouter une note: /note CODE texte" },
  { command: "stats", description: "Statistiques rapides" },
  { command: "topics", description: "État des sujets Telegram" },
  { command: "topic", description: "Lier ce sujet à un flux" },
  { command: "id", description: "Afficher les IDs chat/topic/utilisateur" },
];

/** Registers the webhook, secret token and command menu. Call once after deploy. */
export async function configureTelegramBot(): Promise<{
  webhookUrl: string;
  setWebhook: unknown;
  setMyCommands: unknown;
}> {
  const setWebhook = await telegramApi("setWebhook", {
    url: webhookUrl(),
    secret_token: WEBHOOK_SECRET,
    drop_pending_updates: true,
  });
  const setMyCommands = await telegramApi("setMyCommands", {
    commands: BOT_COMMANDS,
  });
  return { webhookUrl: webhookUrl(), setWebhook, setMyCommands };
}
