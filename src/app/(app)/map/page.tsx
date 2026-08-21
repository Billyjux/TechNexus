import { CircuitBoard, Building2, GraduationCap, Network, Wrench } from "lucide-react";
import Link from "next/link";

import { ArticleRow } from "@/components/article/article-card";
import { PageHeader } from "@/components/layout/page-header";
import { Chip, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { getCategory } from "@/lib/categories";
import { getStore } from "@/lib/db";
import {
  TECH_NODES,
  childrenOf,
  getNode,
  pathTo,
  prerequisiteLabel,
  type TechNode,
} from "@/lib/knowledge/graph";
import { cn, isoDaysAgo } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Technology Map" };

/**
 * TECHNOLOGY MAP.
 *
 * The tree is rendered from the curated knowledge graph with box-drawing
 * connectors — the layout the spec sketched, made navigable. Selecting a node
 * shows its learning path plus the live articles that matched its keywords, so
 * the map connects study material to current news.
 */
export default async function MapPage({
  searchParams,
}: {
  searchParams: Promise<{ node?: string }>;
}) {
  const { node: nodeParam } = await searchParams;
  const selected = getNode(nodeParam ?? "") ?? getNode("robotics")!;

  const store = await getStore();
  const recent = await store.recentArticles(isoDaysAgo(30), 400);

  // Attach live articles to the selected node by keyword match.
  const haystackTerms = [...selected.keywords, selected.label.toLowerCase()];
  const related = recent
    .map((article) => {
      const text = `${article.title} ${article.tags.join(" ")} ${article.description ?? ""}`.toLowerCase();
      const hits = haystackTerms.filter((term) => text.includes(term)).length;
      return { article, hits };
    })
    .filter((entry) => entry.hits > 0)
    .sort((a, b) => b.hits - a.hits || b.article.importance_score - a.article.importance_score)
    .slice(0, 10)
    .map((entry) => entry.article);

  const roots = childrenOf(null);
  const breadcrumb = pathTo(selected.id);

  return (
    <>
      <PageHeader
        title="TECHNOLOGY MAP"
        subtitle="ENGINEERING KNOWLEDGE GRAPH // CLICK ANY NODE"
        meta={
          <>
            <Chip accent="var(--color-cyan)">{TECH_NODES.length} NODES</Chip>
            <Chip accent="var(--color-violet)">{related.length} LIVE ARTICLES MATCHED</Chip>
          </>
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        {/* ---------------- tree ---------------- */}
        <Panel accent="var(--color-cyan)" className="tn-dock h-fit">
          <PanelHead title="GRAPH" icon={<Network size={12} />} meta="HIERARCHY" />
          <div className="overflow-x-auto p-2">
            <ul className="min-w-max">
              {roots.map((root, index) => (
                <TreeNode
                  key={root.id}
                  node={root}
                  selectedId={selected.id}
                  depth={0}
                  isLast={index === roots.length - 1}
                  ancestorsLast={[]}
                />
              ))}
            </ul>
          </div>
          <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
            Edges are prerequisite relationships, not corporate taxonomy. Read downward for
            increasing specificity.
          </p>
        </Panel>

        {/* ---------------- detail ---------------- */}
        <div className="flex min-w-0 flex-col gap-3">
          <Panel category={selected.category}>
            <PanelHead
              title="NODE DETAIL"
              meta={getCategory(selected.category).label}
              actions={
                <Link
                  href={`/feed?category=${selected.category.toLowerCase().replace(/_/g, "-")}`}
                  className="tn-btn !py-0.5"
                >
                  FEED
                </Link>
              }
            />

            <div className="p-3 sm:p-4">
              <nav className="mb-2 flex flex-wrap items-center gap-1">
                {breadcrumb.map((crumb, index) => (
                  <span key={crumb.id} className="flex items-center gap-1">
                    {index > 0 ? <span className="tn-label">/</span> : null}
                    <Link
                      href={`/map?node=${crumb.id}`}
                      className={cn(
                        "tn-label transition-colors hover:!text-[var(--accent)]",
                        crumb.id === selected.id && "!text-[var(--accent)]",
                      )}
                    >
                      {crumb.label}
                    </Link>
                  </span>
                ))}
              </nav>

              <h2 className="tn-wordmark mb-2 text-[18px] text-[var(--accent)]">
                {selected.label}
              </h2>
              <p className="max-w-[70ch] text-[13px] leading-relaxed text-[var(--color-text)]">
                {selected.blurb}
              </p>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {childrenOf(selected.id).map((child) => (
                  <Link key={child.id} href={`/map?node=${child.id}`}>
                    <Chip category={child.category}>▼ {child.label}</Chip>
                  </Link>
                ))}
              </div>
            </div>
          </Panel>

          <div className="grid gap-3 lg:grid-cols-2">
            <ListPanel
              title="PREREQUISITES"
              accent="var(--color-violet)"
              items={selected.prerequisites.map(prerequisiteLabel)}
              icon={<GraduationCap size={12} />}
            />
            <ListPanel
              title="COMPONENTS"
              accent="var(--color-amber)"
              items={selected.components}
              icon={<CircuitBoard size={12} />}
            />
          </div>

          <ListPanel
            title="WHAT TO LEARN"
            accent="var(--color-neon)"
            items={selected.learn}
            ordered
            icon={<GraduationCap size={12} />}
          />

          <div className="grid gap-3 lg:grid-cols-2">
            <ListPanel
              title="PROJECTS"
              accent="var(--color-magenta)"
              items={selected.projects}
              icon={<Wrench size={12} />}
            />
            <ListPanel
              title="ORGANISATIONS"
              accent="var(--color-teal)"
              items={selected.organizations}
              icon={<Building2 size={12} />}
            />
          </div>

          <Panel accent="var(--color-cyan)">
            <PanelHead
              title="LIVE ARTICLES ON THIS NODE"
              meta={`${related.length} MATCHED / 30D`}
            />
            {related.length === 0 ? (
              <p className="tn-meta px-3 py-6 text-center">
                No recent articles matched this node&apos;s keywords. Run a sync, or pick a broader
                node.
              </p>
            ) : (
              related.map((article, index) => (
                <ArticleRow key={article.id} article={article} index={index + 1} />
              ))
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

/**
 * One tree row plus its descendants. `ancestorsLast` tracks, for each ancestor
 * level, whether that ancestor was the last child — which is what decides
 * whether a vertical connector continues through this row.
 */
function TreeNode({
  node,
  selectedId,
  depth,
  isLast,
  ancestorsLast,
}: {
  node: TechNode;
  selectedId: string;
  depth: number;
  isLast: boolean;
  ancestorsLast: boolean[];
}) {
  const children = childrenOf(node.id);
  const active = node.id === selectedId;

  return (
    <li style={accentStyle(node.category)}>
      <Link
        href={`/map?node=${node.id}`}
        className={cn(
          "tn-row flex items-center gap-0 py-[3px] pr-2 font-[family-name:var(--font-mono)] text-[11px]",
          active && "bg-[var(--color-panel-hi)]",
        )}
      >
        {/* Connector gutter */}
        {ancestorsLast.map((wasLast, index) => (
          <span
            key={index}
            className="inline-block w-4 shrink-0 text-center text-[var(--color-line-hi)]"
          >
            {wasLast ? " " : "│"}
          </span>
        ))}
        {depth > 0 ? (
          <span className="inline-block w-4 shrink-0 text-center text-[var(--color-line-hi)]">
            {isLast ? "└" : "├"}
          </span>
        ) : null}

        <span
          className={cn(
            "shrink-0 pr-1.5 text-[9px]",
            active ? "text-[var(--accent)]" : "text-[var(--color-text-mute)]",
          )}
        >
          ◈
        </span>
        <span
          className={cn(
            "truncate tracking-[0.06em] transition-colors",
            active
              ? "font-semibold text-[var(--accent)]"
              : "text-[var(--color-text-dim)] hover:text-[var(--color-text)]",
          )}
        >
          {node.label}
        </span>
      </Link>

      {children.length ? (
        <ul>
          {children.map((child, index) => (
            <TreeNode
              key={child.id}
              node={child}
              selectedId={selectedId}
              depth={depth + 1}
              isLast={index === children.length - 1}
              ancestorsLast={[...ancestorsLast, isLast]}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function ListPanel({
  title,
  items,
  accent,
  ordered = false,
  icon,
}: {
  title: string;
  items: string[];
  accent: string;
  ordered?: boolean;
  icon?: React.ReactNode;
}) {
  if (!items.length) return null;
  return (
    <Panel accent={accent}>
      <PanelHead title={title} icon={icon} meta={String(items.length)} />
      <ul className="flex flex-col gap-1 p-3">
        {items.map((item, index) => (
          <li
            key={index}
            className="flex gap-2 text-[12.5px] leading-snug text-[var(--color-text-dim)]"
          >
            <span className="tn-num shrink-0 text-[10px] text-[var(--accent)]">
              {ordered ? String(index + 1).padStart(2, "0") : "▸"}
            </span>
            {item}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
