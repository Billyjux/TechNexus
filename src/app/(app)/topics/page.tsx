import { Tags } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/layout/page-header";
import { StanceControl } from "@/components/stance-control";
import { Chip, accentStyle } from "@/components/ui/primitives";
import { getSessionUser } from "@/lib/auth";
import { CATEGORIES, categorySlug } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { isoDaysAgo, relativeAge } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Topics" };

/**
 * Category index. Each tile carries its own accent, a live 7-day count and the
 * most recent headline, so the grid works as a situational overview rather than
 * a menu.
 *
 * The stance controls sit outside the tile's link: a button nested inside an
 * anchor is invalid markup and would fight the navigation for the click.
 */
export default async function TopicsPage() {
  const user = await getSessionUser();
  const store = await getStore();
  const [recent, stances] = await Promise.all([
    store.recentArticles(isoDaysAgo(7), 500),
    store.listStances(user!.id),
  ]);

  const stanceByCategory = new Map(
    stances.filter((s) => s.kind === "category").map((s) => [s.topic, s.stance]),
  );

  const byCategory = new Map<string, typeof recent>();
  for (const article of recent) {
    const list = byCategory.get(article.category) ?? [];
    list.push(article);
    byCategory.set(article.category, list);
  }

  const followed = stances.filter((s) => s.stance === "followed").length;
  const muted = stances.filter((s) => s.stance === "muted").length;

  return (
    <>
      <PageHeader
        title="TOPICS"
        subtitle="17 TECHNOLOGY CATEGORIES // 7 DAY WINDOW"
        meta={
          <>
            <Chip accent="var(--color-cyan)">{recent.length} ARTICLES CLASSIFIED</Chip>
            {followed ? <Chip accent="var(--color-neon)">{followed} FOLLOWED</Chip> : null}
            {muted ? <Chip accent="var(--color-danger)">{muted} MUTED</Chip> : null}
          </>
        }
      />

      <div className="grid gap-px bg-[var(--color-line)] p-px sm:grid-cols-2 xl:grid-cols-3">
        {CATEGORIES.map((meta) => {
          const articles = byCategory.get(meta.id) ?? [];
          const latest = articles[0];
          const stance = stanceByCategory.get(meta.id) ?? null;

          return (
            <div
              key={meta.id}
              className="tn-row group flex min-h-[142px] flex-col bg-[var(--color-abyss)] p-3.5"
              style={accentStyle(meta.id)}
            >
              <Link href={`/topics/${categorySlug(meta.id)}`} className="flex flex-1 flex-col">
                <div className="mb-2 flex items-start justify-between gap-3">
                  <span className="tn-wordmark text-[12px] text-[var(--accent)]">{meta.label}</span>
                  <span className="tn-num shrink-0 text-[18px] font-semibold leading-none text-[var(--color-text-dim)] transition-colors group-hover:text-[var(--accent)]">
                    {articles.length}
                  </span>
                </div>

                <p className="tn-meta mb-3 line-clamp-2 !text-[11px]">{meta.description}</p>

                <div className="mt-auto border-t border-[var(--color-line)] pt-2">
                  {latest ? (
                    <>
                      <span className="tn-label !text-[9px]">
                        LATEST · {relativeAge(latest.published_at)} AGO
                      </span>
                      <p className="mt-1 line-clamp-2 text-[12px] leading-snug text-[var(--color-text-dim)]">
                        {latest.title}
                      </p>
                    </>
                  ) : (
                    <span className="tn-label !text-[9px]">NO ARTICLES IN WINDOW</span>
                  )}
                </div>

                <div className="mt-2 flex items-center gap-1.5">
                  <Tags size={9} className="text-[var(--color-text-mute)]" />
                  <span className="tn-label !text-[9px]">
                    PRIORITY {meta.priority}/10 · {meta.keywords.length} MATCH TERMS
                  </span>
                </div>
              </Link>

              <div className="mt-2.5 border-t border-[var(--color-line)] pt-2.5">
                <StanceControl kind="category" topic={meta.id} initialStance={stance} compact />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
