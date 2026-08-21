import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Page masthead. Fixed structure across every route so the eye always finds the
 * title, the machine-readable subtitle, and the page-level actions in the same
 * place.
 */
export function PageHeader({
  title,
  subtitle,
  meta,
  actions,
  className,
}: {
  title: ReactNode;
  subtitle?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-[var(--color-line)] px-3 py-4 sm:px-5",
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="tn-wordmark text-[19px] text-[var(--color-text)] sm:text-[22px]">{title}</h1>
        {subtitle ? (
          <p className="tn-label mt-1 !tracking-[0.2em] !text-[var(--color-text-mute)]">
            {subtitle}
          </p>
        ) : null}
        {meta ? <div className="mt-2 flex flex-wrap items-center gap-3">{meta}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
