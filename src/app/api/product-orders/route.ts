import { NextResponse } from "next/server";
import {
  addProductOrder,
  deleteProductOrder,
  getProductOrders,
  updateProductOrderStatus,
  type ProductOrder,
  type ProductOrderStatus,
} from "@/lib/product-orders-store";
import { getProducts } from "@/lib/products-store";
import { notifyProductOrder } from "@/lib/product-email";
import {
  notifyProductOrderTelegram,
  notifyTelegramAlert,
} from "@/lib/telegram-notify";
import { isAuthorized } from "@/lib/admin-auth";
import { getSettings } from "@/lib/settings-store";
import type { DeliveryInfo } from "@/lib/order-flows";
import type { LocalizedText } from "@/lib/localize";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_STATUSES: ProductOrderStatus[] = [
  "NEW",
  "CONTACTED",
  "CONFIRMED",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
];

function clean(v: unknown, max = 300): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/**
 * Validates the delivery payload and computes the delivery fee from the
 * manually configured catalogs — same rules as POST /api/orders.
 */
async function sanitizeDelivery(raw: unknown): Promise<DeliveryInfo | undefined> {
  if (!raw || typeof raw !== "object") return undefined;
  const d = raw as Record<string, unknown>;
  const method =
    d.method === "courier" ? "courier" : d.method === "pickup" ? "pickup" : undefined;
  if (!method) return undefined;
  if (method === "pickup") return { method, fee: 0 };

  const option = d.option === "home" ? "home" : "office";
  const address = clean(d.address, 500);
  const wilayaId = Number(d.wilayaId) || undefined;
  const communeId = Number(d.communeId) || undefined;
  const settings = await getSettings();
  const wilaya =
    wilayaId != null
      ? settings.delivery.wilayas.find((w) => w.id === wilayaId)
      : undefined;
  const commune =
    communeId != null
      ? settings.delivery.communes.find((c) => c.id === communeId)
      : undefined;
  const communeName = clean(d.communeName, 120) || commune?.name;

  if (option === "office") {
    const fee = wilaya?.stopDeskFee ?? settings.delivery.homeFee;
    return { method, option, wilayaId, address, fee };
  }

  const fee = wilaya?.homeFee ?? settings.delivery.homeFee;
  return {
    method,
    option,
    wilayaId,
    ...(communeName ? { communeId, communeName } : {}),
    address,
    fee,
  };
}

// POST /api/product-orders — public. Records a product purchase request
// (completely separate from the order platform).
export async function POST(request: Request) {
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  const productSlug = clean(payload.productSlug, 120);
  const productNameRaw = payload.productName as Partial<LocalizedText> | undefined;
  const customerName = clean(payload.customerName, 120);
  const phone = clean(payload.phone, 30);
  const quantity = Math.max(1, Math.round(Number(payload.quantity) || 1));
  const locale = clean(payload.locale, 5) || "fr";

  if (!productSlug || !customerName || !phone) {
    return NextResponse.json({ error: "missing_fields" }, { status: 400 });
  }

  const productName: LocalizedText =
    productNameRaw && typeof productNameRaw === "object"
      ? {
          fr: String(productNameRaw.fr ?? "").slice(0, 200),
          en: String(productNameRaw.en ?? "").slice(0, 200),
          ar: String(productNameRaw.ar ?? "").slice(0, 200),
        }
      : { fr: "", en: "", ar: "" };

  const delivery = await sanitizeDelivery(payload.delivery);

  const price = Math.max(0, Number(payload.price) || 0);
  const now = new Date().toISOString();

  const selections: { label: string; value: string }[] = [];
  if (Array.isArray(payload.selections)) {
    for (const sel of payload.selections) {
      if (!sel || typeof sel !== "object") continue;
      const s = sel as Record<string, unknown>;
      const label = clean(s.label, 120);
      const value = clean(s.value, 300);
      if (label && value) selections.push({ label, value });
    }
  }

  const order: ProductOrder = {
    id: `PO-${Date.now()}`,
    createdAt: now,
    productSlug,
    productName,
    price,
    customerName,
    phone,
    quantity,
    delivery: delivery ?? { method: "pickup", fee: 0 },
    locale,
    status: "NEW",
    history: [{ status: "NEW", at: now }],
    ...(selections.length > 0 ? { selections } : {}),
  };

  try {
    await addProductOrder(order);
  } catch {
    return NextResponse.json({ error: "storage_failed" }, { status: 500 });
  }

  const products = await getProducts().catch(() => []);
  const product = products.find((p) => p.slug === order.productSlug);
  // Best-effort, but awaited so the serverless function is not frozen before
  // the notifications finish.
  const [emailResult] = await Promise.allSettled([
    notifyProductOrder(order, product),
    notifyProductOrderTelegram(order, product),
  ]);

  if (emailResult.status === "fulfilled" && emailResult.value === "failed") {
    await notifyTelegramAlert(
      [
        "⚠️ Échec de l'e-mail de notification",
        "",
        `Demande produit : ${order.id}`,
        `Client : ${order.customerName}`,
        `Téléphone : ${order.phone}`,
        "",
        "La demande est bien enregistrée. Vérifiez EMAIL_USER / EMAIL_PASS / EMAIL_TO sur Netlify.",
      ].join("\n")
    );
  }

  return NextResponse.json({ ok: true, id: order.id }, { status: 201 });
}

// GET /api/product-orders — admin only. Lists product purchase requests.
export async function GET(request: Request) {
  if (!isAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const orders = await getProductOrders();
  return NextResponse.json({ orders });
}

// PATCH /api/product-orders — admin only. Advances the lifecycle status of a
// product order (appends a history entry server-side).
export async function PATCH(request: Request) {
  if (!isAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    id?: unknown;
    status?: unknown;
  } | null;
  const id = clean(body?.id, 120);
  const status = clean(body?.status, 20) as ProductOrderStatus;
  if (!id || !ALLOWED_STATUSES.includes(status)) {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }
  const updated = await updateProductOrderStatus(id, status);
  if (!updated) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, order: updated });
}

// DELETE /api/product-orders?id=... — admin only.
export async function DELETE(request: Request) {
  if (!isAuthorized(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const id = clean(new URL(request.url).searchParams.get("id") ?? "", 120);
  if (!id) {
    return NextResponse.json({ error: "missing_id" }, { status: 400 });
  }
  const orders = await deleteProductOrder(id);
  return NextResponse.json({ ok: true, orders });
}