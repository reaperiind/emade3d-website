/**
 * Customer-facing WhatsApp messages.
 *
 * Used by three places so the wording is consistent everywhere:
 *  - the admin order panel (per-status "AR / FR / EN" buttons),
 *  - the order confirmation screen (welcome tracking message),
 *  - the Telegram bot's 💬 WhatsApp button.
 *
 * Nothing is sent automatically: these helpers only build prefilled wa.me
 * links that a human sends from WhatsApp.
 */

import { localizePath } from "@/i18n/config";
import type { Order } from "@/lib/orders-store";

export type WaLocale = "ar" | "fr" | "en";

const DEFAULT_BASE_URL = "https://emade3d.netlify.app";

/** Normalizes an Algerian phone number to the international wa.me format. */
export function waPhone(value?: string): string {
  const digits = (value ?? "").replace(/\D/g, "");
  if (digits.length < 6) return "";
  if (digits.startsWith("213")) return digits;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0")) return `213${digits.slice(1)}`;
  if (digits.length === 9) return `213${digits}`;
  return digits;
}

/** Localized tracking URL for an order. */
export function trackingUrl(
  order: Pick<Order, "code">,
  locale: WaLocale,
  baseUrl: string = DEFAULT_BASE_URL
): string {
  const base = (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  return `${base}${localizePath(
    "/suivre-ma-commande",
    locale
  )}?code=${encodeURIComponent(order.code)}`;
}

/** Builds a prefilled WhatsApp chat link. */
export function waLink(phone: string | undefined, text: string): string {
  const number = waPhone(phone);
  if (!number) return "";
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

type Templates = Record<WaLocale, string>;

const GREETINGS: Templates = {
  ar: "مرحباً",
  fr: "Bonjour",
  en: "Hello",
};

const STATUS_INTRO: Templates = {
  ar: "تحديث بخصوص طلبكم",
  fr: "Mise à jour concernant votre commande",
  en: "Update about your order",
};

const TRACK_LABEL: Templates = {
  ar: "تابعوا طلبكم هنا:",
  fr: "Suivez votre commande ici :",
  en: "Track your order here:",
};

const PRICE_LABEL: Templates = {
  ar: "السعر المعروض",
  fr: "Prix proposé",
  en: "Quoted price",
};

const DELIVERY_FEE_LABEL: Templates = {
  ar: "رسوم التوصيل",
  fr: "Frais de livraison",
  en: "Delivery fee",
};

const TOTAL_LABEL: Templates = {
  ar: "الإجمالي",
  fr: "Total",
  en: "Total",
};

const SERVICE_LABEL: Templates = {
  ar: "الخدمة",
  fr: "Service",
  en: "Service",
};

const DATE_LABEL: Templates = {
  ar: "تاريخ التسليم المتوقع",
  fr: "Date de livraison prévue",
  en: "Expected delivery date",
};

const NOTE_LABEL: Templates = {
  ar: "ملاحظة",
  fr: "Note",
  en: "Note",
};

const SIGNATURE = "— Emade3D";

const SERVICES: Record<string, Templates> = {
  IMPRESSION_3D: {
    ar: "الطباعة ثلاثية الأبعاد",
    fr: "Impression 3D",
    en: "3D printing",
  },
  CONCEPTION_3D: {
    ar: "التصميم ثلاثي الأبعاد",
    fr: "Conception 3D",
    en: "3D design",
  },
  CONCEPTION_AND_IMPRESSION: {
    ar: "التصميم والطباعة ثلاثية الأبعاد",
    fr: "Conception + Impression 3D",
    en: "3D design + printing",
  },
};

/**
 * One short, customer-friendly sentence per status and per language.
 * Fallback at the bottom covers legacy statuses and future additions.
 */
const STATUS_TEXTS: Record<string, Templates> = {
  SUBMITTED: {
    ar: "تم استلام طلبكم بنجاح، وسنراجع التفاصيل قريباً.",
    fr: "votre commande a bien été reçue. Nous allons examiner les détails.",
    en: "your order has been received. We will review the details shortly.",
  },
  UNDER_REVIEW: {
    ar: "طلبكم قيد الدراسة من قبل فريقنا.",
    fr: "votre commande est en cours d'étude par notre équipe.",
    en: "your order is currently under review by our team.",
  },
  QUOTE_SENT: {
    ar: "أرسلنا لكم عرض السعر، ويمكنكم الاطلاع عليه في صفحة التتبع.",
    fr: "nous vous avons envoyé le devis. Vous pouvez le consulter sur la page de suivi.",
    en: "we have sent you the quote. You can view it on the tracking page.",
  },
  QUOTE_DECLINED: {
    ar: "تفهمنا أن العرض لا يناسبكم، وتم إغلاق الطلب. يسعدنا خدمتكم في وقت لاحق.",
    fr: "nous comprenons que le devis ne vous convienne pas. La commande est clôturée ; nous restons à votre disposition.",
    en: "we understand the quote does not suit you. The order is closed; we remain at your disposal.",
  },
  CONFIRMED: {
    ar: "تم تأكيد طلبكم، وسنبدأ العمل عليه.",
    fr: "votre commande est confirmée. Nous allons commencer le travail.",
    en: "your order is confirmed. We will start working on it.",
  },
  IN_DESIGN: {
    ar: "بدأنا العمل على تصميم طلبكم.",
    fr: "nous avons commencé la conception de votre commande.",
    en: "we have started the design work on your order.",
  },
  DESIGN_APPROVAL: {
    ar: "التصميم جاهز لاعتمادكم. يرجى مراجعته في صفحة التتبع.",
    fr: "le design est prêt pour validation. Merci de le consulter sur la page de suivi.",
    en: "the design is ready for approval. Please review it on the tracking page.",
  },
  IN_PRODUCTION: {
    ar: "طلبكم قيد التصنيع حالياً.",
    fr: "votre commande est en fabrication.",
    en: "your order is in production.",
  },
  QUALITY_CHECK: {
    ar: "طلبكم في مرحلة مراقبة الجودة.",
    fr: "votre commande est en cours de contrôle qualité.",
    en: "your order is going through quality control.",
  },
  READY: {
    ar: "طلبكم جاهز! يمكنكم متابعة تفاصيل الاستلام في صفحة التتبع.",
    fr: "votre commande est prête ! Retrouvez les détails de retrait sur la page de suivi.",
    en: "your order is ready! Collection details are on the tracking page.",
  },
  DELIVERED: {
    ar: "تم تسليم طلبكم. شكراً لثقتكم بنا!",
    fr: "votre commande a été livrée. Merci pour votre confiance !",
    en: "your order has been delivered. Thank you for your trust!",
  },
  CLOSED: {
    ar: "تم إغلاق الطلب. شكراً لتعاونكم.",
    fr: "la commande est clôturée. Merci pour votre collaboration.",
    en: "the order is closed. Thank you for your cooperation.",
  },
};

const FALLBACK_TEXT: Templates = {
  ar: "تم تحديث حالة طلبكم.",
  fr: "le statut de votre commande a été mis à jour.",
  en: "the status of your order has been updated.",
};

function priceText(order: Order, locale: WaLocale): string {
  if (order.status === "QUOTE_DECLINED") return "";
  if (typeof order.price !== "number" || !Number.isFinite(order.price)) {
    return "";
  }
  const currency = order.currency ?? "DA";
  const fmt = (n: number) =>
    n.toLocaleString(
      locale === "ar" ? "ar-DZ" : locale === "en" ? "en-US" : "fr-FR"
    );
  const lines = [`${PRICE_LABEL[locale]} : ${fmt(order.price)} ${currency}`];

  const isCourier = order.delivery?.method === "courier";
  const fee = order.delivery?.fee;
  if (isCourier && typeof fee === "number" && Number.isFinite(fee) && fee > 0) {
    lines.push(`${DELIVERY_FEE_LABEL[locale]} : ${fmt(fee)} ${currency}`);
    lines.push(`${TOTAL_LABEL[locale]} : ${fmt(order.price + fee)} ${currency}`);
  }

  return lines.join("\n");
}

function serviceText(order: Order, locale: WaLocale): string {
  const label =
    SERVICES[order.serviceType]?.[locale] ?? order.serviceType.replace(/_/g, " ");
  return `${SERVICE_LABEL[locale]} : ${label}`;
}

function dateText(order: Order, locale: WaLocale): string {
  if (!order.expectedDelivery) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(order.expectedDelivery);
  const value = match
    ? `${match[3]}/${match[2]}/${match[1]}`
    : order.expectedDelivery;
  return `${DATE_LABEL[locale]} : ${value}`;
}

function noteText(order: Order, locale: WaLocale): string {
  // Prefer the note attached to the current status; fall back to the general
  // admin note. Both are already visible to the customer on the tracking page.
  const statusNote = (order.progressNotes ?? [])
    .filter((note) => note.status === order.status)
    .slice(-1)[0];
  const text = statusNote?.text?.trim() || order.adminNotes?.trim();
  if (!text) return "";
  return `${NOTE_LABEL[locale]} : ${text}`;
}

/** Message sent by an admin when an order's status changes. */
export function waStatusMessage(
  order: Order,
  locale: WaLocale,
  baseUrl?: string
): string {
  const name = `${order.firstName} ${order.lastName}`.trim();
  const statusText =
    STATUS_TEXTS[order.status]?.[locale] ?? FALLBACK_TEXT[locale];

  return [
    `${GREETINGS[locale]} ${name},`,
    `${STATUS_INTRO[locale]} ${order.code}\n${statusText}`,
    [serviceText(order, locale), dateText(order, locale), priceText(order, locale)]
      .filter(Boolean)
      .join("\n"),
    noteText(order, locale),
    `${TRACK_LABEL[locale]}\n${trackingUrl(order, locale, baseUrl)}`,
    SIGNATURE,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Welcome message with the tracking link, shown after order submission. */
export function waWelcomeMessage(
  order: Order,
  locale: WaLocale,
  baseUrl?: string
): string {
  const name = `${order.firstName} ${order.lastName}`.trim();
  const link = trackingUrl(order, locale, baseUrl);
  const details = [serviceText(order, locale), dateText(order, locale)]
    .filter(Boolean)
    .join("\n");

  if (locale === "ar") {
    return `مرحباً ${name}،\n\nشكراً لطلبكم من Emade3D. تم تسجيل طلبكم برقم ${order.code}.\n${details}\n\nتابعوا حالة طلبكم في أي وقت:\n${link}\n\n${SIGNATURE}`;
  }
  if (locale === "en") {
    return `Hello ${name},\n\nThank you for your order from Emade3D. Your order ${order.code} has been recorded.\n${details}\n\nTrack its progress anytime here:\n${link}\n\n${SIGNATURE}`;
  }
  return `Bonjour ${name},\n\nMerci pour votre commande chez Emade3D. Votre commande ${order.code} est enregistrée.\n${details}\n\nSuivez son état à tout moment ici :\n${link}\n\n${SIGNATURE}`;
}
