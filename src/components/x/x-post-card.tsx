import { BrainCircuit, ExternalLink, MessageSquare, Quote, Repeat2, Heart } from "lucide-react";
import Link from "next/link";

import { ArticleImage } from "@/components/article/article-image";
import { SaveButton } from "@/components/article/save-button";
import { CategoryTag, Chip, SignalMeter, accentStyle } from "@/components/ui/primitives";
import { TagLink } from "@/components/ui/tag-link";
import { SourceBadge } from "@/components/ui/source-badge";
import type { Article } from "@/lib/types";
import { cn, formatClock, relativeAge, truncate } from "@/lib/utils";
import { formatMetric, xMeta } from "@/lib/x/normalize";

/**
 * An X post rendered as an intelligence record.
 *
 * Deliberately not a tweet embed: same dense grid, same monospace metadata,
 * same SIGNAL score as every other feed item. Engagement is shown because it is
 * data, but it sits in the metadata row rather than being the focus, and the
 * EARLY SIGNAL marker states what a post is worth on its own.
 */
export function XPostCard({
  article,
  saved = false,
  read = false,
  rank,
  reason,
  compact = false,
  className,
}: {
  article: Article;
  saved?: boolean;
  read?: boolean;
  rank?: number;
  reason?: string;
  /** Trims media and the action row, for the dashboard rail. */
  compact?: boolean;
  className?: string;
}) {
  const meta = xMeta(article);
  if (!meta) return null;

  const text = article.description ?? article.title;

  return (
    <article
      className={cn(
        "tn-row group relative border-b border-[var(--color-line)] px-3 py-3 last:border-b-0 sm:px-4",
        read && "opacity-[0.68] hover:opacity-100",
        className,
      )}
      style={accentStyle(null, "var(--color-magenta)")}
    >
      <header className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {rank !== undefined ? (
          <span className="tn-num w-6 shrink-0 text-[11px] text-[var(--color-text-mute)]">
            {String(rank).padStart(2, "0")}
          </span>
        ) : null}
        <SourceBadge type="X" />
        <Link
          href={`/x/${meta.author_username}`}
          className="tn-meta font-semibold !text-[var(--color-magenta)] transition-opacity hover:opacity-80"
        >
          @{meta.author_username}
        </Link>
        {meta.author_verified ? (
          <span className="tn-label !text-[9px] !text-[var(--color-cyan)]" title="Verified on X">
            ✓
          </span>
        ) : null}
        <span className="tn-meta">
          {formatClock(article.published_at)}
          <span className="mx-1.5 text-[var(--color-text-mute)]">{"//"}</span>
          {relativeAge(article.published_at)} AGO
        </span>
        <span className="ml-auto flex items-center gap-2">
          <SignalMeter score={article.importance_score} showLabel={false} />
        </span>
      </header>

      <p
        className={cn(
          "mb-2.5 whitespace-pre-line text-[13px] leading-relaxed text-[var(--color-text)]",
          compact && "line-clamp-3",
        )}
      >
        {compact ? truncate(text, 220) : text}
      </p>

      {!compact && meta.media.length ? (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {meta.media.map((item, index) => (
            <a
              key={index}
              href={article.url}
              target="_blank"
              rel="noopener noreferrer"
              title={item.alt ?? "Media attached to this post — opens on X"}
              className="block"
            >
              {/* Video and GIF attachments come back as a still frame, so the
                  type is labelled rather than implied by a play affordance the
                  thumbnail cannot honour. */}
              <ArticleImage
                src={item.url}
                alt={item.alt ?? `${item.type} attached to this post`}
                sizes="thumb"
              />
              <span className="tn-label mt-0.5 block !text-[9px] !text-[var(--color-magenta)]">
                {item.type.toUpperCase()}
                {item.alt ? ` · ${truncate(item.alt, 32)}` : ""}
              </span>
            </a>
          ))}
        </div>
      ) : null}

      {meta.outbound_urls.length ? (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {meta.outbound_urls.slice(0, 3).map((href) => {
            let host = href;
            try {
              host = new URL(href).hostname.replace(/^www\./, "");
            } catch {
              // Leave the raw string if it is not parseable.
            }
            return (
              <a key={href} href={href} target="_blank" rel="noopener noreferrer">
                <Chip accent="var(--color-cyan)" title={href}>
                  <ExternalLink size={8} />
                  {host}
                </Chip>
              </a>
            );
          })}
        </div>
      ) : null}

      <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
        <CategoryTag category={article.category} short />
        <span className="tn-meta flex items-center gap-2.5 !text-[10px]">
          <span className="flex items-center gap-1" title="Likes">
            <Heart size={9} />
            {formatMetric(meta.metrics.likes)}
          </span>
          <span className="flex items-center gap-1" title="Reposts">
            <Repeat2 size={9} />
            {formatMetric(meta.metrics.reposts)}
          </span>
          <span className="flex items-center gap-1" title="Replies">
            <MessageSquare size={9} />
            {formatMetric(meta.metrics.replies)}
          </span>
          {meta.metrics.quotes > 0 ? (
            <span className="flex items-center gap-1" title="Quotes">
              <Quote size={9} />
              {formatMetric(meta.metrics.quotes)}
            </span>
          ) : null}
        </span>
      </div>

      {!compact && article.tags.length ? (
        <div className="mb-2.5 flex flex-wrap gap-1.5">
          {article.tags.slice(0, 5).map((tag) => (
            <TagLink key={tag} tag={tag}>
              <Chip accent="var(--color-magenta)">{tag}</Chip>
            </TagLink>
          ))}
        </div>
      ) : null}

      <footer className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="tn-label" title="A post is a lead until another source confirms it">
          EARLY SIGNAL
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <Link href={`/article/${article.id}`} className="tn-btn">
            <BrainCircuit size={11} />
            ASK AI
          </Link>
          <SaveButton articleId={article.id} initialSaved={saved} />
          <a
            href={article.url}
            target="_blank"
            rel="noopener noreferrer"
            className="tn-btn"
            title="Open this post on X"
          >
            <ExternalLink size={11} />
            OPEN ON X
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
