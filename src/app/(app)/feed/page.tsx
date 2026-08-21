import { ChevronLeft, ChevronRight, Radio, X } from "lucide-react";
import Link from "next/link";

import { FeedItem } from "@/components/article/feed-item";
import { RankingReasons } from "@/components/article/ranking-reasons";
import { PageHeader } from "@/components/layout/page-header";
import { FeedQualityStrip } from "@/components/dashboard/feed-quality-strip";
import { Chip, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { sourceTypeAccent } from "@/components/ui/source-badge";
import { EmptyState } from "@/components/ui/states";
import { getSessionUser } from "@/lib/auth";
import { CATEGORIES, categoryFromSlug, categorySlug, getCategory } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { buildForYouContext } from "@/lib/intelligence/for-you";
import { diversify, feedQuality, rankArticles } from "@/lib/intelligence/ranking";
import type { ArticleFilter, SourceType } from "@/lib/types";
import { cn, pluralize } from "@/lib/utils";

/**
 * Origin scopes, matching the spec's ALL / NEWS / X / RESEARCH / COMPANIES.
 * Each maps to one or more SourceType values.
 */
const ORIGIN_SCOPES: Array<{ id: string; label: string; types: SourceType[] | null }> = [
  { id: "all", label: "ALL", types: null },
  { id: "news", label: "NEWS", types: ["RSS"] },
  { id: "x", label: "X", types: ["X"] },
  { id: "companies", label: "COMPANIES", types: ["WEBSITE"] },
  { id: "research", label: "RESEARCH", types: ["ARXIV"] },
];

export const dynamic = "force-dynamic";
export const metadata = { title: "Live Feed" };

const PAGE_SIZE = 25;

/** FOR YOU ranks a wider window than the dashboard rail, which shows only 8. */
const FEED_FOR_YOU_DAYS = 10;

interface SearchParams {
  category?: string;
  source?: string;
  tag?: string;
  q?: string;
  rank?: string;
  page?: string;
  origin?: string;
}

/**
 * LIVE FEED — the full corpus with filtering and pagination.
 *
 * All filter state lives in the URL, so any view is shareable and the back
 * button behaves. Pagination is used rather than infinite scroll: the spec
 * calls for it, and a dense list is easier to navigate with discrete pages.
 */
export default async function FeedPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const user = await getSessionUser();
  const store = await getStore();

  const category = params.category ? categoryFromSlug(params.category) : null;
  const page = Math.max(1, Number(params.page) || 1);

  // FOR YOU is a third mode alongside the existing two. RECENT stays the
  // default, and the personalized path is entirely additive: the existing
  // query, ordering and pagination behaviour is untouched when it is off.
  const forYouMode = params.rank === "for-you";
  const rank: ArticleFilter["rank"] = params.rank === "signal" ? "signal" : "recent";

  const scope = ORIGIN_SCOPES.find((s) => s.id === params.origin) ?? ORIGIN_SCOPES[0];

  const filter: ArticleFilter = {
    category,
    source_id: params.source ?? null,
    tag: params.tag ?? null,
    query: params.q ?? null,
    source_types: scope.types,
    rank,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  };

  const [result, sources, savedIds, readIds, forYouInputs] = await Promise.all([
    // Skipped in FOR YOU mode: ranking needs the whole window, not one page.
    forYouMode
      ? Promise.resolve({ items: [], total: 0, has_more: false })
      : store.listArticles(filter),
    store.listSources(),
    store.savedIds(user!.id),
    store.readIds(user!.id),
    forYouMode
      ? buildForYouContext(store, user!.id, { windowDays: FEED_FOR_YOU_DAYS })
      : Promise.resolve(null),
  ]);

  // Ranked over the window, diversified as a separate pass, then paginated —
  // so page 2 of FOR YOU continues one ordering rather than re-ranking a
  // different slice. The same engine the dashboard rail uses.
  const personalized = forYouInputs
    ? diversify(
        rankArticles(
          // The URL filters still apply; FOR YOU orders, it does not override.
          forYouInputs.articles.filter(
            (a) =>
              (!category || a.category === category) &&
              (!params.source || a.source_id === params.source) &&
              (!params.tag || a.tags.some((t) => t.toLowerCase() === params.tag!.toLowerCase())) &&
              (!scope.types || scope.types.includes(a.source_type)),
          ),
          forYouInputs.context,
        ),
      )
    : [];

  const activeSource = params.source ? sources.find((s) => s.id === params.source) : null;
  const total = forYouMode ? personalized.length : result.total;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const personalizedPage = personalized.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const quality = forYouMode ? feedQuality(personalized, PAGE_SIZE) : null;

  const buildHref = (patch: Partial<SearchParams>): string => {
    const next = new URLSearchParams();
    const merged = { ...params, ...patch, page: patch.page ?? undefined };
    for (const [key, value] of Object.entries(merged)) {
      if (value) next.set(key, String(value));
    }
    const qs = next.toString();
    return qs ? `/feed?${qs}` : "/feed";
  };

  const activeFilters = [
    category && { label: getCategory(category).label, href: buildHref({ category: undefined }) },
    activeSource && { label: activeSource.name, href: buildHref({ source: undefined }) },
    params.tag && { label: `TAG: ${params.tag}`, href: buildHref({ tag: undefined }) },
    params.q && { label: `QUERY: ${params.q}`, href: buildHref({ q: undefined }) },
  ].filter(Boolean) as Array<{ label: string; href: string }>;

  return (
    <>
      <PageHeader
        title="LIVE FEED"
        subtitle="ALL INGESTED ARTICLES // FILTERED STREAM"
        meta={
          <>
            <Chip accent="var(--color-cyan)">{pluralize(total, "ARTICLE")}</Chip>
            <Chip accent="var(--color-text-dim)">
              PAGE {page}/{totalPages}
            </Chip>
          </>
        }
        actions={
          <>
            <Link
              href={buildHref({ rank: "recent" })}
              data-active={!forYouMode && rank === "recent"}
              className="tn-btn"
            >
              RECENT
            </Link>
            <Link
              href={buildHref({ rank: "signal" })}
              data-active={!forYouMode && rank === "signal"}
              className="tn-btn"
            >
              SIGNAL
            </Link>
            <Link
              href={buildHref({ rank: "for-you" })}
              data-active={forYouMode}
              className="tn-btn"
              style={accentStyle(null, "var(--color-violet)")}
            >
              FOR YOU
            </Link>
          </>
        }
      />

      {/* Origin scope rail — where an item came from */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--color-line)] px-3 py-2.5 sm:px-5">
        <span className="tn-label mr-1">ORIGIN</span>
        {ORIGIN_SCOPES.map((option) => (
          <Link
            key={option.id}
            href={buildHref({ origin: option.id === "all" ? undefined : option.id })}
            data-active={scope.id === option.id}
            className="tn-btn"
            style={{
              ["--accent" as string]: option.types
                ? sourceTypeAccent(option.types[0])
                : "var(--color-cyan)",
            }}
          >
            {option.label}
          </Link>
        ))}
      </div>

      {/* Category filter rail */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--color-line)] px-3 py-2.5 sm:px-5">
        <Link
          href={buildHref({ category: undefined })}
          className={cn("tn-btn", !category && "!border-[var(--color-cyan)] !text-[var(--color-cyan)]")}
        >
          ALL
        </Link>
        {CATEGORIES.map((meta) => (
          <Link
            key={meta.id}
            href={buildHref({ category: categorySlug(meta.id) })}
            style={accentStyle(meta.id)}
            data-active={category === meta.id}
            className="tn-btn"
            title={meta.description}
          >
            {meta.label}
          </Link>
        ))}
      </div>

      {activeFilters.length ? (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-line)] bg-[var(--color-panel)] px-3 py-2 sm:px-5">
          <span className="tn-label">ACTIVE FILTERS</span>
          {activeFilters.map((filterChip) => (
            <Link key={filterChip.label} href={filterChip.href} className="tn-btn gap-1">
              {filterChip.label}
              <X size={10} />
            </Link>
          ))}
          <Link href="/feed" className="tn-btn !text-[var(--color-danger)]">
            CLEAR ALL
          </Link>
        </div>
      ) : null}

      <div className="p-3 sm:p-4">
        <Panel accent="var(--color-cyan)">
          <PanelHead
            title={
              category
                ? getCategory(category).label
                : scope.id === "all"
                  ? "ALL SOURCES"
                  : `${scope.label} ONLY`
            }
            icon={<Radio size={12} />}
            meta={
              forYouMode
                ? `${forYouInputs?.considered ?? 0} CONSIDERED · ${FEED_FOR_YOU_DAYS}D`
                : rank === "signal"
                  ? "SORTED BY SIGNAL"
                  : "SORTED BY TIME"
            }
          />

          {forYouMode && quality ? <FeedQualityStrip quality={quality} /> : null}

          {(forYouMode ? personalizedPage.length : result.items.length) === 0 ? (
            <EmptyState
              title="NO MATCHING ARTICLES"
              message={
                activeFilters.length
                  ? "Nothing in the corpus matches this filter combination. Try widening it."
                  : "The corpus is empty. Run a feed sync from the top bar to pull live articles."
              }
              action={{ label: activeFilters.length ? "CLEAR FILTERS" : "OPEN SOURCES", href: activeFilters.length ? "/feed" : "/sources" }}
            />
          ) : (
            (forYouMode ? personalizedPage : result.items).map((entry, index) => {
              const article = "article" in entry ? entry.article : entry;
              const ranked = "article" in entry ? entry : null;
              return (
                <div key={article.id}>
                  <FeedItem
                    article={article}
                    rank={(page - 1) * PAGE_SIZE + index + 1}
                    saved={savedIds.has(article.id)}
                    read={readIds.has(article.id)}
                  />
                  {ranked ? (
                    <div className="border-b border-[var(--color-line)] px-3 pb-2 sm:px-4">
                      <span className="tn-label !text-[9px]">
                        {ranked.heldBack ? "HELD BACK FOR VARIETY" : "WHY AM I SEEING THIS?"}
                      </span>
                      <RankingReasons reasons={ranked.reasons} />
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </Panel>

        {totalPages > 1 ? (
          <nav className="mt-3 flex items-center justify-between gap-3">
            <Link
              href={buildHref({ page: String(page - 1) })}
              aria-disabled={page <= 1}
              className={cn("tn-btn", page <= 1 && "pointer-events-none opacity-40")}
            >
              <ChevronLeft size={11} />
              PREV
            </Link>
            <span className="tn-meta">
              PAGE {page} OF {totalPages} · {result.total} TOTAL
            </span>
            <Link
              href={buildHref({ page: String(page + 1) })}
              aria-disabled={!result.has_more}
              className={cn("tn-btn", !result.has_more && "pointer-events-none opacity-40")}
            >
              NEXT
              <ChevronRight size={11} />
            </Link>
          </nav>
        ) : null}
      </div>
    </>
  );
}
