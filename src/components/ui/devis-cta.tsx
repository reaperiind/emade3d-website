"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { useI18n } from "@/i18n/provider";
import { ArrowRightIcon } from "@/components/ui/icons";

/**
 * The "Nouvelle commande" CTA opens the in-site order page. The base URL for
 * notification/tracking links is centralized in `src/config/site.ts` as
 * PORTAL_URL, so a custom domain can replace the default Netlify URL.
 */
export function DevisCta({
  size = "md",
  className,
  withIcon = true,
}: {
  size?: "lg" | "md";
  className?: string;
  withIcon?: boolean;
}) {
  const { locale, t } = useI18n();
  const sizeClass = size === "lg" ? "btn-lg" : "btn-md";
  return (
    <Link
      href={`/${locale}/nouvelle-commande`}
      aria-label={t.nav.devis}
      className={cn("btn-primary", sizeClass, className)}
    >
      {t.nav.devis}
      {withIcon && (
        <ArrowRightIcon className="h-4 w-4 rtl:rotate-180" />
      )}
    </Link>
  );
}