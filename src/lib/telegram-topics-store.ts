/**
 * Runtime Telegram topic routing.
 *
 * Instead of forcing an environment variable + redeploy for every forum topic,
 * an administrator can send `/topic <kind>` inside the target topic: the
 * webhook stores the `message_thread_id` here and notifications are routed to
 * it immediately.
 *
 * Values are persisted in Netlify Blobs ("telegram-topics") and fall back to an
 * in-memory map during local development. Precedence at resolve time:
 * stored value → environment variable → default topic.
 */

import { getStore, type Store } from "@netlify/blobs";

export const TOPIC_KINDS = ["newOrder", "status", "summary", "alert"] as const;
export type TopicKind = (typeof TOPIC_KINDS)[number];

export interface TopicRecord {
  threadId: number;
  chatId?: number;
  setAt: string;
  setBy?: number;
}

const STORE_NAME = "telegram-topics";
const MEMORY_KEY = "__emade3d_telegram_topics__";

let blobStore: Store | null = null;
let blobFailed = false;

function resolveStore(): Store | null {
  if (blobStore) return blobStore;
  if (blobFailed) return null;
  try {
    blobStore = getStore(STORE_NAME);
    return blobStore;
  } catch {
    blobFailed = true;
    return null;
  }
}

function getMemory(): Record<string, TopicRecord> {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g[MEMORY_KEY]) g[MEMORY_KEY] = {};
  return g[MEMORY_KEY] as Record<string, TopicRecord>;
}

function isValidKind(value: string): value is TopicKind {
  return (TOPIC_KINDS as readonly string[]).includes(value);
}

function parseRecord(raw: unknown): TopicRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const threadId = Number(record.threadId);
  if (!Number.isFinite(threadId) || threadId <= 0) return null;
  return {
    threadId,
    chatId: typeof record.chatId === "number" ? record.chatId : undefined,
    setAt: typeof record.setAt === "string" ? record.setAt : "",
    setBy: typeof record.setBy === "number" ? record.setBy : undefined,
  };
}

/** Thread id stored at runtime for this kind, or null. */
export async function getTopic(kind: TopicKind): Promise<TopicRecord | null> {
  const store = resolveStore();
  if (store) {
    try {
      const raw = await store.get(kind, { type: "text" });
      if (raw) return parseRecord(JSON.parse(raw));
      if (!getMemory()[kind]) return null;
    } catch (err) {
      console.error("[telegram-topics] failed to read", kind, err);
    }
  }
  return getMemory()[kind] ?? null;
}

export async function getTopicThreadId(kind: TopicKind): Promise<number | null> {
  return (await getTopic(kind))?.threadId ?? null;
}

/** Creates or replaces the mapping for a kind. */
export async function setTopic(
  kind: TopicKind,
  record: TopicRecord
): Promise<void> {
  if (!isValidKind(kind)) throw new Error(`Unknown topic kind: ${kind}`);
  const store = resolveStore();
  if (store) {
    await store.set(kind, JSON.stringify(record));
    return;
  }
  getMemory()[kind] = record;
}

/** Removes the runtime mapping so the env var / default applies again. */
export async function clearTopic(kind: TopicKind): Promise<void> {
  const store = resolveStore();
  if (store) {
    await store.delete(kind);
    return;
  }
  delete getMemory()[kind];
}

export async function getAllTopics(): Promise<
  Record<TopicKind, TopicRecord | null>
> {
  const entries = await Promise.all(
    TOPIC_KINDS.map(async (kind) => [kind, await getTopic(kind)] as const)
  );
  return Object.fromEntries(entries) as Record<TopicKind, TopicRecord | null>;
}
