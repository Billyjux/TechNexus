import { BrainCircuit, ExternalLink, FileText } from "lucide-react";
import Link from "next/link";

import { ArticleImage } from "@/components/article/article-image";
import { SaveButton } from "@/components/article/save-button";
import {
  CategoryTag,
  Chip,
  DemoBadge,
  SignalMeter,
  accentStyle,
} from "@/components/ui/primitives";
import { SourceBadge } from "@/components/ui/source-badge";
import type { Article } from "@/lib/types";
import { cn, formatClock, relativeAge, truncate } from "@/lib/utils";
import { TagLink } from "@/components/ui/tag-link";

/**
 * The primary article card.
 *
 * Follows the layout from the spec: category and time, headline, summary, tags,
 * source, then the READ / ASK AI / SAVE action row. Information density is the
 * priority — one card should be scannable in about a second.
 */
export function ArticleCard({
  article,
  saved = false,
  read = false,
  rank,
  reason,
  className,
}: {
  article: Article;
  saved?: boolean;
  read?: boolean;
  /** 1-based position, rendered as a fixed-width index in ranked lists. */
  rank?: number;
  /** Why the ranker placed this here — shown under the card in FOR YOU. */
  reason?: string;
  className?: string;
}) {
  const summary = article.ai_summary || article.description;

  return (
    <article
      className={cn(
        "tn-row group relative border-b border-[var(--color-line)] px-3 py-3 last:border-b-0 sm:px-4",
        read && "opacity-[0.68] hover:opacity-100",
        className,
      )}
      style={accentStyle(article.category)}
    >
      {/* Line 1 — category, clock, age, signal */}
      <header className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {rank !== undefined ? (
          <span className="tn-num w-6 shrink-0 text-[11px] text-[var(--color-text-mute)]">
            {String(rank).padStart(2, "0")}
          </span>
        ) : null}
        <SourceBadge type={article.source_type} />
        <CategoryTag category={article.category} />
        <span className="tn-meta">
          {formatClock(article.published_at)}
          <span className="mx-1.5 text-[var(--color-text-mute)]">{"//"}</span>
          {relativeAge(article.published_at)} AGO
        </span>
        {article.is_demo ? <DemoBadge /> : null}
        {read ? <span className="tn-label !text-[var(--color-text-mute)]">READ</span> : null}
        <span className="ml-auto">
          <SignalMeter score={article.importance_score} showLabel={false} />
        </span>
      </header>

      {/* Lines 2–3 — headline and summary, with artwork alongside.
          The thumbnail sits after the text in source order (so screen readers
          and mobile get the headline first) and is hidden below `sm`, where the
          row needs every pixel for text. */}
      <div className="mb-2.5 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="tn-title mb-1.5 text-[15px] sm:text-[16px]">
            <Link
              href={`/article/${article.id}`}
              className="transition-colors hover:text-[var(--accent)]"
            >
              {article.title}
            </Link>
          </h3>

          {summary ? (
            <p className="line-clamp-2 text-[12.5px] leading-relaxed text-[var(--color-text-dim)]">
              {truncate(summary, 260)}
            </p>
          ) : null}
        </div>

        {article.image_url ? (
          <Link
            href={`/article/${article.id}`}
            aria-hidden
            tabIndex={-1}
            className="hidden sm:block"
          >
            <ArticleImage src={article.image_url} alt="" sizes="thumb" />
          </Link>
        ) : null}
      </div>

      {/* Line 4 — tags */}
      {article.tags.length ? (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {article.tags.slice(0, 5).map((tag) => (
            <TagLink key={tag} tag={tag}>
              <Chip
                category={article.category}
                className="transition-opacity hover:opacity-100"
              >
                {tag}
              </Chip>
            </TagLink>
          ))}
          {article.tags.length > 5 ? (
            <span className="tn-label self-center">+{article.tags.length - 5}</span>
          ) : null}
        </div>
      ) : null}

      {/* Line 5 — source and actions */}
      <footer className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="tn-label truncate">
          SOURCE:{" "}
          <Link
            href={`/feed?source=${article.source_id}`}
            className="text-[var(--color-text-dim)] transition-colors hover:text-[var(--accent)]"
          >
            {article.source_name}
          </Link>
        </span>

        <span className="ml-auto flex items-center gap-1.5">
          <Link href={`/article/${article.id}`} className="tn-btn">
            <FileText size={11} />
            READ
          </Link>
          <Link href={`/article/${article.id}#ask`} className="tn-btn">
            <BrainCircuit size={11} />
            ASK AI
          </Link>
          <SaveButton articleId={article.id} initialSaved={saved} />
          <a
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            className="tn-btn !px-1.5"
            title={`Open at ${article.source_name}`}
          >
            <ExternalLink size={11} />
          </a>
        </span>
      </footer>

      {reason ? (
        <p className="tn-label mt-2 border-t border-[var(--color-line)] pt-1.5 !normal-case !tracking-normal">
          <span className="text-[var(--accent)]">▸ </span>
          {reason}
        </p>
      ) : null}
    </article>
  );
}

/** Compact single-line variant for sidebars and related lists. */
export function ArticleRow({
  article,
  index,
}: {
  article: Article;
  index?: number;
}) {
  return (
    <Link
      href={`/article/${article.id}`}
      className="tn-row flex items-start gap-2.5 border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
      style={accentStyle(article.category)}
    >
      {index !== undefined ? (
        <span className="tn-num mt-0.5 w-5 shrink-0 text-[10px] text-[var(--color-text-mute)]">
          {String(index).padStart(2, "0")}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="mb-0.5 flex items-center gap-2">
          <span className="tn-label !text-[var(--accent)]">
            {article.category.replace(/_/g, " ")}
          </span>
          <span className="tn-meta !text-[10px]">{relativeAge(article.published_at)}</span>
          {article.is_demo ? <DemoBadge /> : null}
        </span>
        <span className="line-clamp-2 text-[12.5px] leading-snug text-[var(--color-text-dim)] transition-colors group-hover:text-[var(--color-text)]">
          {article.title}
        </span>
      </span>
      <span className="tn-num shrink-0 text-[10px] text-[var(--color-text-mute)]">
        {article.importance_score}
      </span>
    </Link>
  );
}
