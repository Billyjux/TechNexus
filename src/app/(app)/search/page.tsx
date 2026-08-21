import { Search, Sparkles } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { FeedItem } from "@/components/article/feed-item";
import { InteractionTracker } from "@/components/interaction-tracker";
import { PageHeader } from "@/components/layout/page-header";
import { Chip, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { sourceTypeAccent } from "@/components/ui/source-badge";
import { EmptyState, LoadingRows } from "@/components/ui/states";
import { getAIProvider, semanticSearch } from "@/lib/ai";
import { getSessionUser } from "@/lib/auth";
import { CATEGORIES, categorySlug } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { NAV_ITEMS } from "@/lib/nav";
import { TECH_NODES } from "@/lib/knowledge/graph";
import {
  SEARCH_KINDS,
  entityHref,
  isSearchKind,
  resolveEntity,
  type SearchKind,
} from "@/lib/search";
import { tagKind } from "@/lib/ingest/classify";
import { VerificationBadge, verificationAccent } from "@/components/ui/source-badge";
import { relativeAge } from "@/lib/utils";
import type { SourceType } from "@/lib/types";

/** Accent per result kind, so the facet rail reads at a glance. */
const KIND_ACCENT: Record<SearchKind, string> = {
  all: "var(--color-cyan)",
  article: "var(--color-cyan)",
  technology: "var(--color-magenta)",
  organization: "var(--color-violet)",
  event: "var(--color-neon)",
  paper: "var(--color-electric)",
};

export const dynamic = "force-dynamic";
export const metadata = { title: "Search" };

/** Search scopes from the spec: ALL / NEWS / X / RESEARCH / COMPANIES / PROJECTS. */
const SEARCH_SCOPES: Array<{ id: string; label: string; types: SourceType[] | null }> = [
  { id: "all", label: "ALL", types: null },
  { id: "news", label: "NEWS", types: ["RSS"] },
  { id: "x", label: "X", types: ["X"] },
  { id: "companies", label: "COMPANIES", types: ["WEBSITE"] },
  { id: "research", label: "RESEARCH", types: ["ARXIV"] },
];

/**
 * GLOBAL SEARCH.
 *
 * Articles are ranked semantically (the AI re-ranker over a lexical shortlist,
 * or knowledge-graph query expansion in heuristic mode), so "humanoid robot
 * motors" also surfaces actuator and FOC coverage that never uses that phrase.
 * Sources, topics, papers and technology nodes are matched separately and shown
 * alongside.
 */
export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; scope?: string; kind?: string }>;
}) {
  const { q, scope: scopeParam, kind: kindParam } = await searchParams;
  const query = (q ?? "").trim();
  const scope = SEARCH_SCOPES.find((s) => s.id === scopeParam) ?? SEARCH_SCOPES[0];
  // `kind` narrows the result types; `scope` continues to filter articles by
  // origin. Both live in the URL, so any view stays shareable.
  const kind: SearchKind = isSearchKind(kindParam) ? kindParam : "all";
  const entity = resolveEntity(query);

  const href = (patch: { kind?: SearchKind; scope?: string }) => {
    const next = new URLSearchParams({ q: query });
    const k = patch.kind ?? kind;
    const sc = patch.scope ?? scope.id;
    if (k !== "all") next.set("kind", k);
    if (sc !== "all") next.set("scope", sc);
    return `/search?${next.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="GLOBAL SEARCH"
        subtitle="ARTICLES · X POSTS · SOURCES · TOPICS · RESEARCH · TECHNOLOGY NODES"
        meta={
          query ? (
            <>
              <Chip accent="var(--color-cyan)">QUERY: {query}</Chip>
              {scope.id !== "all" ? (
                <Chip accent={sourceTypeAccent(scope.types![0])}>SCOPE: {scope.label}</Chip>
              ) : null}
            </>
          ) : undefined
        }
        actions={
          <form action="/search" className="flex items-center gap-2">
            <input
              name="q"
              defaultValue={query}
              autoFocus={!query}
              placeholder="humanoid robot motors…"
              className="tn-input !w-64 !py-1.5"
            />
            <input type="hidden" name="scope" value={scope.id} />
            <button type="submit" className="tn-btn tn-btn-primary" style={accentStyle(null, "var(--color-cyan)")}>
              <Search size={11} />
              SEARCH
            </button>
          </form>
        }
      />

      {query ? (
        <div className="border-b border-[var(--color-line)] px-3 py-2.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="tn-label mr-1">SHOW</span>
            {SEARCH_KINDS.map((option) => (
              <Link
                key={option}
                href={href({ kind: option })}
                data-active={kind === option}
                className="tn-btn"
                style={accentStyle(null, KIND_ACCENT[option])}
              >
                {option === "all" ? "ALL" : option.toUpperCase()}
              </Link>
            ))}
          </div>
          {kind === "all" || kind === "article" ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="tn-label mr-1">SCOPE</span>
              {SEARCH_SCOPES.map((option) => (
                <Link
                  key={option.id}
                  href={href({ scope: option.id })}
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
          ) : null}
        </div>
      ) : null}

      {query ? <InteractionTracker payload={{ event: "search", query }} /> : null}

      {!query ? (
        <EmptyState
          title="ENTER A QUERY"
          message="Search finds matches by meaning, not just wording. Try a technology, a company, a component or a question."
          icon={<Search size={26} strokeWidth={1.2} />}
        />
      ) : (
        <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="flex min-w-0 flex-col gap-3">
            {/* A resolved entity leads: "NVIDIA" is a thing, not just a word
                that appears in articles. */}
            {entity && (kind === "all" || kind === entity.kind || (kind === "technology" && entity.kind === "category")) ? (
              <Suspense fallback={null}>
                <EntityCard tag={entity.tag} />
              </Suspense>
            ) : null}

            {kind === "all" || kind === "event" ? (
              <Suspense key={`ev:${query}`} fallback={null}>
                <EventResults query={query} always={kind === "event"} />
              </Suspense>
            ) : null}

            {kind === "all" || kind === "paper" ? (
              <Suspense key={`pa:${query}`} fallback={null}>
                <PaperResults query={query} always={kind === "paper"} />
              </Suspense>
            ) : null}

            {kind === "all" || kind === "article" ? (
              <Suspense key={`${query}:${scope.id}`} fallback={<ResultsSkeleton />}>
                <ArticleResults query={query} types={scope.types} scopeLabel={scope.label} />
              </Suspense>
            ) : null}
          </div>
          <SideMatches query={query} />
        </div>
      )}
    </>
  );
}

async function ArticleResults({
  query,
  types,
  scopeLabel,
}: {
  query: string;
  types: SourceType[] | null;
  scopeLabel: string;
}) {
  const user = await getSessionUser();
  const store = await getStore();
  const provider = getAIProvider();

  const [ranked, savedIds, readIds] = await Promise.all([
    semanticSearch(store, query, 40),
    store.savedIds(user!.id),
    store.readIds(user!.id),
  ]);

  // Scope is applied after ranking so relevance is computed over the whole
  // corpus and the filter never changes what "most relevant" means.
  const scoped = types
    ? ranked.filter((entry) => types.includes(entry.article.source_type))
    : ranked;
  const results = scoped.slice(0, 25);

  return (
    <Panel accent="var(--color-cyan)">
      <PanelHead
        title={types ? `${scopeLabel} MATCHES` : "ALL MATCHES"}
        icon={<Sparkles size={12} />}
        meta={provider.live ? "SEMANTIC RE-RANKED" : "KEYWORD + GRAPH EXPANSION"}
      />
      {results.length === 0 ? (
        <EmptyState
          title="NO MATCHES"
          message={
            types
              ? `Nothing from ${scopeLabel} matches that. Try the ALL scope, or broaden the wording.`
              : "Nothing in the corpus matches that. Try broader wording, or run a feed sync to widen coverage."
          }
          action={{ label: "OPEN FEED", href: "/feed" }}
        />
      ) : (
        results.map(({ article, score, reason }, index) => (
          <FeedItem
            key={article.id}
            article={article}
            rank={index + 1}
            saved={savedIds.has(article.id)}
            read={readIds.has(article.id)}
            reason={reason ? `match ${score}/100 — ${reason}` : undefined}
          />
        ))
      )}
    </Panel>
  );
}

/**
 * The entity card: what the query names, not merely where the word appears.
 *
 * Every figure comes from `entityProfile`, which aggregates article_tags,
 * articles and tech_events. Related tags are classified by `tagKind()` — the
 * single registry — so this never keeps its own idea of what a company is.
 */
async function EntityCard({ tag }: { tag: string }) {
  const store = await getStore();
  const profile = await store.entityProfile(tag, { relatedLimit: 8, articleLimit: 1 });
  if (!profile) return null;

  const kind = tagKind(profile.tag);
  const isOrg = kind === "organization";
  const accent = isOrg ? "var(--color-violet)" : "var(--color-magenta)";
  const related = profile.related.slice(0, 6);

  return (
    <Panel accent={accent}>
      <PanelHead
        title={profile.tag}
        meta={isOrg ? "ORGANIZATION" : kind === "category" ? "TOPIC" : "TECHNOLOGY"}
        actions={
          <Link href={entityHref(profile.tag, kind)} className="tn-btn !py-0.5">
            OPEN
          </Link>
        }
      />
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <Chip accent={accent}>{profile.article_count} ARTICLES</Chip>
        <Chip accent="var(--color-text-dim)">{profile.articles_7d} IN LAST 7D</Chip>
        {profile.events.length ? (
          <Chip accent="var(--color-neon)">{profile.events.length} EVENTS</Chip>
        ) : null}
        {profile.first_seen_at ? (
          <Chip accent="var(--color-text-dim)">
            FIRST SEEN {relativeAge(profile.first_seen_at)} AGO
          </Chip>
        ) : null}
      </div>

      {related.length ? (
        <div className="border-t border-[var(--color-line)] px-3 py-2">
          <span className="tn-label !text-[9px]">APPEARS ALONGSIDE</span>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {related.map((entry) => (
              <Link key={entry.tag} href={entityHref(entry.tag, tagKind(entry.tag))}>
                <Chip
                  accent={
                    tagKind(entry.tag) === "organization"
                      ? "var(--color-violet)"
                      : "var(--color-magenta)"
                  }
                  title={`${entry.count} shared articles`}
                >
                  {entry.tag} · {entry.count}
                </Chip>
              </Link>
            ))}
          </div>
        </div>
      ) : null}

      {profile.events.length ? (
        <div className="border-t border-[var(--color-line)] px-3 py-2">
          <span className="tn-label !text-[9px]">RELATED EVENTS</span>
          <ul className="mt-1">
            {profile.events.slice(0, 3).map((event) => (
              <li key={event.id}>
                <Link
                  href={`/events/${event.id}`}
                  className="flex items-baseline gap-2 py-0.5 text-[12px] text-[var(--color-text-dim)] hover:text-[var(--color-text)]"
                >
                  <VerificationBadge state={event.verification} />
                  <span className="truncate">{event.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Panel>
  );
}

/** Events matching the query by title, summary, tags or resolved entity. */
async function EventResults({ query, always }: { query: string; always: boolean }) {
  const store = await getStore();
  const events = await store.searchEvents(query, 10);
  if (!events.length) {
    if (!always) return null;
    return (
      <Panel accent="var(--color-neon)">
        <PanelHead title="EVENT MATCHES" meta="0" />
        <EmptyState
          title="NO MATCHING EVENTS"
          message="No cross-source event mentions that. Events form when two sources report the same development."
          action={{ label: "OPEN EVENTS", href: "/events" }}
        />
      </Panel>
    );
  }

  return (
    <Panel accent="var(--color-neon)">
      <PanelHead title="EVENT MATCHES" meta={String(events.length)} />
      <ul>
        {events.map((event) => (
          <li key={event.id} style={accentStyle(null, verificationAccent(event.verification))}>
            <Link
              href={`/events/${event.id}`}
              className="tn-row block border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
            >
              <span className="mb-1 flex flex-wrap items-center gap-1.5">
                <VerificationBadge state={event.verification} />
                <span className="tn-meta !text-[10px]">
                  {event.member_count} REPORTS · {relativeAge(event.last_update_at)} AGO
                </span>
                <span className="tn-num ml-auto text-[10px] font-semibold text-[var(--accent)]">
                  {event.importance_score}
                </span>
              </span>
              <span className="line-clamp-2 text-[13px] leading-snug text-[var(--color-text)]">
                {event.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Papers, now via the full-text index rather than an ILIKE over two columns. */
async function PaperResults({ query, always }: { query: string; always: boolean }) {
  const store = await getStore();
  const papers = await store.listPapers({ query, limit: always ? 25 : 6 });
  if (!papers.items.length) {
    if (!always) return null;
    return (
      <Panel accent="var(--color-electric)">
        <PanelHead title="PAPER MATCHES" meta="0" />
        <EmptyState
          title="NO MATCHING PAPERS"
          message="No preprint in the corpus matches that. Titles, abstracts, authors, topics and arXiv ids are all searched."
          action={{ label: "OPEN RESEARCH", href: "/research" }}
        />
      </Panel>
    );
  }

  return (
    <Panel accent="var(--color-electric)">
      <PanelHead title="PAPER MATCHES" meta={String(papers.total)} />
      <ul>
        {papers.items.map((paper) => (
          <li key={paper.id}>
            <Link
              href={`/research/${paper.id}`}
              className="tn-row block border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
              style={accentStyle(null, "var(--color-electric)")}
            >
              <span className="mb-1 flex flex-wrap items-center gap-2">
                <span className="tn-label !text-[var(--color-electric)]">
                  {paper.primary_category}
                </span>
                <span className="tn-meta !text-[10px]">
                  {relativeAge(paper.published_at)} AGO
                  {paper.authors.length ? ` · ${paper.authors[0]}${paper.authors.length > 1 ? " et al." : ""}` : ""}
                </span>
              </span>
              <span className="line-clamp-2 text-[13px] leading-snug text-[var(--color-text)]">
                {paper.title}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

async function SideMatches({ query }: { query: string }) {
  const store = await getStore();
  const lower = query.toLowerCase();

  const [sources, papers] = await Promise.all([
    store.listSources(),
    store.listPapers({ query, limit: 6 }),
  ]);

  const sourceHits = sources.filter((s) => s.name.toLowerCase().includes(lower)).slice(0, 6);
  const categoryHits = CATEGORIES.filter(
    (c) =>
      c.label.toLowerCase().includes(lower) ||
      c.keywords.some((k) => k.includes(lower) || lower.includes(k)),
  ).slice(0, 6);
  const nodeHits = TECH_NODES.filter(
    (n) =>
      n.label.toLowerCase().includes(lower) ||
      n.keywords.some((k) => k.includes(lower) || lower.includes(k)),
  ).slice(0, 6);
  const pageHits = NAV_ITEMS.filter(
    (i) => i.label.toLowerCase().includes(lower) || i.short.toLowerCase().includes(lower),
  ).slice(0, 4);

  return (
    <div className="flex flex-col gap-3">
      {categoryHits.length ? (
        <Panel accent="var(--color-magenta)">
          <PanelHead title="TOPICS" meta={String(categoryHits.length)} />
          <div className="flex flex-wrap gap-1.5 p-3">
            {categoryHits.map((c) => (
              <Link key={c.id} href={`/topics/${categorySlug(c.id)}`}>
                <Chip category={c.id}>{c.label}</Chip>
              </Link>
            ))}
          </div>
        </Panel>
      ) : null}

      {nodeHits.length ? (
        <Panel accent="var(--color-violet)">
          <PanelHead title="TECHNOLOGY NODES" meta={String(nodeHits.length)} />
          <ul>
            {nodeHits.map((node) => (
              <li key={node.id}>
                <Link
                  href={`/map?node=${node.id}`}
                  className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                  style={accentStyle(node.category)}
                >
                  <span className="tn-label !text-[var(--accent)]">{node.label}</span>
                  <p className="mt-0.5 line-clamp-2 text-[12px] text-[var(--color-text-dim)]">
                    {node.blurb}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {papers.items.length ? (
        <Panel accent="var(--color-electric)">
          <PanelHead title="RESEARCH" meta={String(papers.total)} />
          <ul>
            {papers.items.map((paper) => (
              <li key={paper.id}>
                <Link
                  href={`/research/${paper.id}`}
                  className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                  style={accentStyle(null, "var(--color-electric)")}
                >
                  <span className="tn-label !text-[var(--color-electric)]">
                    {paper.primary_category}
                  </span>
                  <p className="mt-0.5 line-clamp-2 text-[12px] text-[var(--color-text-dim)]">
                    {paper.title}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {sourceHits.length ? (
        <Panel accent="var(--color-amber)">
          <PanelHead title="SOURCES" meta={String(sourceHits.length)} />
          <ul>
            {sourceHits.map((source) => (
              <li key={source.id}>
                <Link
                  href={`/feed?source=${source.id}`}
                  className="tn-row flex items-center justify-between border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                  style={accentStyle(source.category)}
                >
                  <span className="truncate text-[12.5px] text-[var(--color-text-dim)]">
                    {source.name}
                  </span>
                  <span className="tn-num shrink-0 text-[10px] text-[var(--color-text-mute)]">
                    {source.article_count}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}

      {pageHits.length ? (
        <Panel accent="var(--color-teal)">
          <PanelHead title="PAGES" meta={String(pageHits.length)} />
          <ul>
            {pageHits.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="tn-row block border-b border-[var(--color-line)] px-3 py-2 last:border-b-0"
                  style={accentStyle(null, "var(--color-teal)")}
                >
                  <span className="tn-label !text-[var(--color-teal)]">{item.label}</span>
                  <p className="tn-meta mt-0.5 !text-[10px]">{item.description}</p>
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <Panel accent="var(--color-cyan)" scanning>
      <PanelHead title="ARTICLE MATCHES" icon={<Sparkles size={12} />} meta="RANKING" />
      <LoadingRows rows={6} />
    </Panel>
  );
}
