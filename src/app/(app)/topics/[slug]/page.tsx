import { ArrowLeft, Network } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { FeedItem } from "@/components/article/feed-item";
import { SignalsPanel } from "@/components/dashboard/signals-panel";
import { PageHeader } from "@/components/layout/page-header";
import { Chip, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/states";
import { InteractionTracker } from "@/components/interaction-tracker";
import { StanceControl } from "@/components/stance-control";
import { getSessionUser } from "@/lib/auth";
import { CATEGORIES, categoryFromSlug, categorySlug, getCategory } from "@/lib/categories";
import { getStore } from "@/lib/db";
import { computeSignals } from "@/lib/intelligence/signals";
import { TECH_NODES } from "@/lib/knowledge/graph";
import { isoDaysAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const category = categoryFromSlug(slug);
  return { title: category ? getCategory(category).label : "Topic" };
}

/** Static params for the 17 known categories; unknown slugs 404. */
export function generateStaticParams() {
  return CATEGORIES.map((c) => ({ slug: categorySlug(c.id) }));
}

export default async function TopicPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { slug } = await params;
  const { page: pageParam } = await searchParams;
  const category = categoryFromSlug(slug);
  if (!category) notFound();

  const meta = getCategory(category);
  const page = Math.max(1, Number(pageParam) || 1);
  const user = await getSessionUser();
  const store = await getStore();

  const [result, windowArticles, savedIds, readIds, stances] = await Promise.all([
    store.listArticles({ category, limit: 20, offset: (page - 1) * 20, rank: "signal" }),
    store.recentArticles(isoDaysAgo(21), 400),
    store.savedIds(user!.id),
    store.readIds(user!.id),
    store.listStances(user!.id),
  ]);

  const stance =
    stances.find((s) => s.kind === "category" && s.topic === category)?.stance ?? null;

  const categoryArticles = windowArticles.filter((a) => a.category === category);
  const signals = computeSignals(categoryArticles, { windowDays: 7, limit: 6, minCount: 1 });
  const nodes = TECH_NODES.filter((n) => n.category === category);

  return (
    <>
      <InteractionTracker payload={{ event: "topic", topic: slug }} />
      <div className="flex items-center gap-3 border-b border-[var(--color-line)] px-3 py-2 sm:px-5">
        <Link href="/topics" className="tn-btn !border-transparent">
          <ArrowLeft size={12} />
          TOPICS
        </Link>
      </div>

      <PageHeader
        title={meta.label}
        subtitle={meta.description.toUpperCase()}
        meta={
          <>
            <Chip category={category}>{result.total} ARTICLES</Chip>
            <Chip accent="var(--color-text-dim)">
              {categoryArticles.length} IN LAST 21 DAYS
            </Chip>
            <Chip accent="var(--color-violet)">PRIORITY {meta.priority}/10</Chip>
          </>
        }
        actions={
          <>
            <StanceControl kind="category" topic={category} initialStance={stance} />
            <Link href={`/feed?category=${slug}`} className="tn-btn">
              OPEN IN FEED
            </Link>
          </>
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_330px]">
        <Panel category={category}>
          <PanelHead title={`${meta.label} STREAM`} meta="RANKED BY SIGNAL" />
          {result.items.length === 0 ? (
            <EmptyState
              title="NO ARTICLES IN THIS CATEGORY"
              message="Nothing has been classified here yet. Run a sync, or check the sources feeding this category."
              action={{ label: "OPEN SOURCES", href: "/sources" }}
            />
          ) : (
            result.items.map((article, index) => (
              <FeedItem
                key={article.id}
                article={article}
                rank={(page - 1) * 20 + index + 1}
                saved={savedIds.has(article.id)}
                read={readIds.has(article.id)}
              />
            ))
          )}

          {result.has_more ? (
            <div className="border-t border-[var(--color-line)] p-2 text-center">
              <Link href={`/topics/${slug}?page=${page + 1}`} className="tn-btn">
                LOAD PAGE {page + 1}
              </Link>
            </div>
          ) : null}
        </Panel>

        <div className="flex flex-col gap-3">
          <SignalsPanel signals={signals} windowDays={7} />

          {nodes.length ? (
            <Panel accent="var(--color-violet)">
              <PanelHead title="LEARNING NODES" icon={<Network size={12} />} meta="TECH MAP" />
              <ul>
                {nodes.map((node) => (
                  <li key={node.id}>
                    <Link
                      href={`/map?node=${node.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
                      style={accentStyle(node.category)}
                    >
                      <span className="tn-label !text-[var(--accent)]">{node.label}</span>
                      <p className="mt-1 line-clamp-2 text-[12px] text-[var(--color-text-dim)]">
                        {node.blurb}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}

          <Panel accent="var(--color-teal)">
            <PanelHead title="CLASSIFIER TERMS" meta={`${meta.keywords.length} TERMS`} />
            <div className="flex flex-wrap gap-1.5 p-3">
              {meta.keywords.slice(0, 30).map((keyword) => (
                <Chip key={keyword} category={category}>
                  {keyword}
                </Chip>
              ))}
            </div>
            <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
              An article lands here when these terms outweigh every other category, with the source
              category acting as a prior.
            </p>
          </Panel>
        </div>
      </div>
    </>
  );
}
