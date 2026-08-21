import { FlaskConical } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/layout/page-header";
import { Chip, DemoBadge, Panel, PanelHead, accentStyle } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/states";
import { getStore } from "@/lib/db";
import { cn, formatDateStamp, relativeAge, truncate } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Research" };

const PAGE_SIZE = 20;

/**
 * Topic filters matching the spec. Values are matched against the paper's
 * `topics` array and arXiv primary category.
 */
const TOPICS = [
  "cs.RO",
  "cs.CV",
  "cs.AI",
  "cs.LG",
  "eess.SY",
  "Robotics",
  "Computer Vision",
  "Machine Learning",
  "SLAM",
  "Manipulation",
];

export default async function ResearchPage({
  searchParams,
}: {
  searchParams: Promise<{ topic?: string; q?: string; page?: string }>;
}) {
  const { topic, q, page: pageParam } = await searchParams;
  const page = Math.max(1, Number(pageParam) || 1);
  const store = await getStore();

  const result = await store.listPapers({
    topic: topic ?? null,
    query: q ?? null,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });

  return (
    <>
      <PageHeader
        title="RESEARCH // ARXIV"
        subtitle="PREPRINTS INGESTED FROM ARXIV RSS FEEDS"
        meta={
          <>
            <Chip accent="var(--color-electric)">{result.total} PAPERS</Chip>
            {topic ? <Chip accent="var(--color-magenta)">TOPIC: {topic}</Chip> : null}
          </>
        }
        actions={
          <form action="/research" className="flex items-center gap-2">
            <input
              name="q"
              defaultValue={q}
              placeholder="Search titles and abstracts…"
              className="tn-input !w-52 !py-1.5"
            />
            <button type="submit" className="tn-btn">
              SEARCH
            </button>
          </form>
        }
      />

      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--color-line)] px-3 py-2.5 sm:px-5">
        <Link
          href="/research"
          className={cn("tn-btn", !topic && "!border-[var(--color-electric)] !text-[var(--color-electric)]")}
        >
          ALL
        </Link>
        {TOPICS.map((name) => (
          <Link
            key={name}
            href={`/research?topic=${encodeURIComponent(name)}`}
            data-active={topic === name}
            className="tn-btn"
            style={accentStyle(null, "var(--color-electric)")}
          >
            {name}
          </Link>
        ))}
      </div>

      <div className="p-3 sm:p-4">
        <Panel accent="var(--color-electric)">
          <PanelHead
            title="PAPER INDEX"
            icon={<FlaskConical size={12} />}
            meta="NEWEST FIRST"
          />

          {result.items.length === 0 ? (
            <EmptyState
              title="NO PAPERS FOUND"
              message="arXiv papers arrive with the RSS ingestion run for cs.RO, cs.CV, cs.AI, cs.LG and eess.SY. Run a sync to populate this index."
              action={{ label: "OPEN SOURCES", href: "/sources" }}
              icon={<FlaskConical size={26} strokeWidth={1.2} />}
            />
          ) : (
            result.items.map((paper, index) => (
              <article
                key={paper.id}
                className="tn-row border-b border-[var(--color-line)] px-3 py-3 last:border-b-0 sm:px-4"
                style={accentStyle(null, "var(--color-electric)")}
              >
                <header className="mb-1.5 flex flex-wrap items-center gap-2">
                  <span className="tn-num w-6 text-[11px] text-[var(--color-text-mute)]">
                    {String((page - 1) * PAGE_SIZE + index + 1).padStart(2, "0")}
                  </span>
                  <Chip accent="var(--color-electric)">{paper.primary_category}</Chip>
                  <span className="tn-meta">
                    {formatDateStamp(paper.published_at)} · {relativeAge(paper.published_at)} AGO
                  </span>
                  {paper.is_demo ? <DemoBadge /> : null}
                </header>

                <h3 className="tn-title mb-1 text-[14.5px]">
                  <Link
                    href={`/research/${paper.id}`}
                    className="transition-colors hover:text-[var(--color-electric)]"
                  >
                    {paper.title}
                  </Link>
                </h3>

                {paper.authors.length ? (
                  <p className="tn-meta mb-1.5 truncate">
                    {paper.authors.slice(0, 5).join(", ")}
                    {paper.authors.length > 5 ? ` +${paper.authors.length - 5}` : ""}
                  </p>
                ) : null}

                <p className="mb-2 line-clamp-2 text-[12.5px] leading-relaxed text-[var(--color-text-dim)]">
                  {truncate(paper.abstract, 260)}
                </p>

                <footer className="flex flex-wrap items-center gap-1.5">
                  {paper.topics.slice(0, 5).map((t) => (
                    <Chip key={t} accent="var(--color-violet)">
                      {t}
                    </Chip>
                  ))}
                  <Link href={`/research/${paper.id}`} className="tn-btn ml-auto">
                    EXPLAIN THIS PAPER
                  </Link>
                </footer>
              </article>
            ))
          )}
        </Panel>

        {result.has_more ? (
          <div className="mt-3 text-center">
            <Link
              href={`/research?${new URLSearchParams({ ...(topic ? { topic } : {}), ...(q ? { q } : {}), page: String(page + 1) })}`}
              className="tn-btn"
            >
              LOAD PAGE {page + 1}
            </Link>
          </div>
        ) : null}
      </div>
    </>
  );
}
