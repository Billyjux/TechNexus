"use client";

import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * Empty and error states.
 *
 * The rule from the spec: never a blank screen, and an error must tell you what
 * broke, when it last worked, and give you the action that fixes it.
 */

interface EmptyStateProps {
  title: string;
  message: string;
  action?: { label: string; href: string };
  icon?: ReactNode;
  className?: string;
}

export function EmptyState({ title, message, action, icon, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-14 text-center",
        className,
      )}
    >
      <div className="text-[var(--color-text-mute)]">{icon ?? <Inbox size={26} strokeWidth={1.2} />}</div>
      <h3 className="tn-wordmark text-[12px] text-[var(--color-text-dim)]">{title}</h3>
      <p className="tn-meta max-w-sm text-balance">{message}</p>
      {action ? (
        <Link href={action.href} className="tn-btn mt-1">
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}

interface ErrorStateProps {
  title: string;
  detail: string;
  /** Displayed as "LAST SUCCESSFUL SYNC" when provided. */
  lastSuccess?: string | null;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  title,
  detail,
  lastSuccess,
  onRetry,
  retryLabel = "RETRY CONNECTION",
  className,
}: ErrorStateProps) {
  return (
    <div
      className={cn("tn-panel p-4", className)}
      style={{ ["--accent" as string]: "var(--color-danger)" }}
    >
      <div className="flex items-start gap-3">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-[var(--color-danger)]" />
        <div className="min-w-0 flex-1">
          <h3 className="tn-wordmark text-[12px] text-[var(--color-danger)]">{title}</h3>
          <p className="tn-meta mt-1.5 break-words">{detail}</p>
          {lastSuccess ? (
            <p className="tn-meta mt-2">
              <span className="tn-label">LAST SUCCESSFUL SYNC</span>{" "}
              <span className="text-[var(--color-text)]">{lastSuccess}</span>
            </p>
          ) : null}
          {onRetry ? (
            <button type="button" onClick={onRetry} className="tn-btn mt-3">
              <RefreshCw size={11} />
              {retryLabel}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Skeleton rows shown while a list streams in. */
export function LoadingRows({ rows = 5, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-px", className)} aria-busy="true" aria-live="polite">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex flex-col gap-2 px-3 py-3.5">
          <div className="tn-loading h-2 w-24" />
          <div className="tn-loading h-3 w-3/4" />
          <div className="tn-loading h-2 w-1/2" />
        </div>
      ))}
    </div>
  );
}

/** Inline spinner-equivalent for buttons and headers. */
export function Working({ label = "WORKING" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <RefreshCw size={11} className="animate-spin text-[var(--color-cyan)]" />
      <span className="tn-label !text-[var(--color-cyan)]">{label}</span>
    </span>
  );
}
