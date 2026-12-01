/**
 * Low-level Telegram Bot API helpers.
 *
 * Used by both the notification sender and the interactive webhook so there is
 * a single place for the token, webhook URL, secret token and command menu.
 */

import { createHash } from "crypto";

export const TELEGRAM_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
export const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID ?? "";
export const TELEGRAM_THREAD_ID = process.env.TELEGRAM_THREAD_ID ?? "";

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

export function webhookUrl(): string {
  return `${APP_URL}/api/telegram/webhook`;
}

export function webhookThreadField(): Record<string, number> {
  const threadId = Number(TELEGRAM_THREAD_ID);
  return TELEGRAM_THREAD_ID && Number.isFinite(threadId)
    ? { message_thread_id: threadId }
    : {};
}

/** Sends a text message, optionally with an inline keyboard. */
export async function sendText(
  chatId: number | string,
  text: string,
  keyboard?: InlineKeyboardMarkup
): Promise<void> {
  await telegramApi("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...webhookThreadField(),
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
  { command: "note", description: "Ajouter une note: /note CODE texte" },
  { command: "stats", description: "Statistiques rapides" },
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
