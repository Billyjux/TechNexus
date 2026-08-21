import { ArticleCard } from "@/components/article/article-card";
import { XPostCard } from "@/components/x/x-post-card";
import type { Article } from "@/lib/types";

/**
 * Single entry point for rendering a feed row, whatever its origin.
 *
 * Every list in the app (dashboard, live feed, topic, search, saved, event)
 * renders through this, which is what makes the feed genuinely unified — X and
 * RSS are the same pipeline and the same list, differing only in presentation.
 */
export function FeedItem({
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
  rank?: number;
  reason?: string;
  className?: string;
}) {
  if (article.source_type === "X") {
    return (
      <XPostCard
        article={article}
        saved={saved}
        read={read}
        rank={rank}
        reason={reason}
        className={className}
      />
    );
  }
  return (
    <ArticleCard
      article={article}
      saved={saved}
      read={read}
      rank={rank}
      reason={reason}
      className={className}
    />
  );
}
