"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Remote article artwork.
 *
 * Deliberately a plain `<img>` rather than `next/image`. Feed images come from
 * ~25 publisher hosts today and the set changes whenever a source is added, so
 * the alternatives were an ever-stale `remotePatterns` allowlist or a wildcard
 * one — and a wildcard turns the Next image optimizer into an open proxy that
 * will fetch any URL on request. Lazy-loading a plain element costs us
 * server-side resizing and buys back that whole class of problem.
 *
 * `referrerPolicy="no-referrer"` keeps the reader's navigation out of publisher
 * logs. Broken and hotlink-blocked images remove themselves rather than leaving
 * a broken-image glyph in a dense feed.
 */
export function ArticleImage({
  src,
  alt,
  className,
  wrapperClassName,
  sizes = "thumb",
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  wrapperClassName?: string;
  /** `thumb` for feed rows, `lead` for the article header. */
  sizes?: "thumb" | "lead";
}) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return null;

  return (
    <span
      className={cn(
        "relative block overflow-hidden border border-[var(--color-line)] bg-[var(--color-void)]",
        sizes === "thumb" ? "h-[54px] w-[80px] shrink-0" : "aspect-[16/9] w-full",
        wrapperClassName,
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={cn(
          "h-full w-full object-cover",
          // Desaturated at rest so artwork supports the text instead of
          // competing with it; full colour on hover of the surrounding row.
          "opacity-70 saturate-[0.75] transition duration-200 group-hover:opacity-100 group-hover:saturate-100",
          className,
        )}
      />
      {/* Scanline tint keeps publisher photography inside the terminal palette. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,transparent,color-mix(in_srgb,var(--color-void)_55%,transparent))]"
      />
    </span>
  );
}
