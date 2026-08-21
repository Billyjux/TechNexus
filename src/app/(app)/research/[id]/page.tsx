import { ArrowLeft, ExternalLink, FileDown } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PaperExplainer } from "@/components/research/paper-explainer";
import {
  Chip,
  DataRow,
  DemoBadge,
  Panel,
  PanelHead,
  accentStyle,
} from "@/components/ui/primitives";
import { InteractionTracker } from "@/components/interaction-tracker";
import { getAIProvider } from "@/lib/ai";
import { getStore } from "@/lib/db";
import { matchNodes } from "@/lib/knowledge/graph";
import { formatDateStamp, relativeAge, truncate } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = await getStore();
  const paper = await store.getPaper(id);
  return { title: paper ? truncate(paper.title, 60) : "Paper" };
}

export default async function PaperPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = await getStore();
  const paper = await store.getPaper(id);
  if (!paper) notFound();

  const nodes = matchNodes(`${paper.title} ${paper.abstract}`, 3);
  const aiLive = getAIProvider().live;

  return (
    <>
      <InteractionTracker payload={{ event: "paper", paper_id: paper.id }} />
      <div className="flex items-center gap-3 border-b border-[var(--color-line)] px-3 py-2 sm:px-5">
        <Link href="/research" className="tn-btn !border-transparent">
          <ArrowLeft size={12} />
          RESEARCH
        </Link>
        <span className="tn-label truncate">{paper.arxiv_id}</span>
      </div>

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          <Panel accent="var(--color-electric)">
            <PanelHead title="PAPER" meta={paper.primary_category} />
            <div className="p-3 sm:p-4">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Chip accent="var(--color-electric)">{paper.primary_category}</Chip>
                <span className="tn-meta">
                  {formatDateStamp(paper.published_at)} · {relativeAge(paper.published_at)} AGO
                </span>
                {paper.is_demo ? <DemoBadge /> : null}
              </div>

              <h1 className="tn-title mb-2 text-[19px] sm:text-[24px]">{paper.title}</h1>

              {paper.authors.length ? (
                <p className="tn-meta mb-4">{paper.authors.join(" · ")}</p>
              ) : null}

              {paper.topics.length ? (
                <div className="mb-4 flex flex-wrap gap-1.5">
                  {paper.topics.map((topic) => (
                    <Link key={topic} href={`/research?topic=${encodeURIComponent(topic)}`}>
                      <Chip accent="var(--color-violet)">{topic}</Chip>
                    </Link>
                  ))}
                </div>
              ) : null}

              <div className="border-t border-[var(--color-line)] pt-3">
                <p className="tn-label mb-1.5">ABSTRACT</p>
                <p className="max-w-[70ch] text-[13px] leading-relaxed text-[var(--color-text)]">
                  {paper.abstract}
                </p>
              </div>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--color-line)] pt-3">
                <a
                  href={paper.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="tn-btn tn-btn-primary"
                  style={accentStyle(null, "var(--color-electric)")}
                >
                  <ExternalLink size={11} />
                  OPEN ON ARXIV
                </a>
                {paper.pdf_url ? (
                  <a
                    href={paper.pdf_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tn-btn"
                  >
                    <FileDown size={11} />
                    PDF
                  </a>
                ) : null}
              </div>
            </div>
          </Panel>

          <PaperExplainer paperId={paper.id} aiLive={aiLive} />
        </div>

        <div className="flex flex-col gap-3">
          <Panel accent="var(--color-teal)">
            <PanelHead title="RECORD" />
            <DataRow label="ARXIV ID">{paper.arxiv_id}</DataRow>
            <DataRow label="PRIMARY">{paper.primary_category}</DataRow>
            <DataRow label="AUTHORS">{paper.authors.length || "unlisted"}</DataRow>
            <DataRow label="PUBLISHED">{new Date(paper.published_at).toISOString()}</DataRow>
            <DataRow label="TOPICS">{paper.topics.join(" · ") || "none"}</DataRow>
          </Panel>

          {nodes.length ? (
            <Panel accent="var(--color-violet)">
              <PanelHead title="RELATED TECHNOLOGY" meta="TECH MAP" />
              <ul>
                {nodes.map((node) => (
                  <li key={node.id}>
                    <Link
                      href={`/map?node=${node.id}`}
                      className="tn-row block border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
                      style={accentStyle(node.category)}
                    >
                      <span className="tn-label !text-[var(--accent)]">{node.label}</span>
                      <p className="mt-1 text-[12px] text-[var(--color-text-dim)]">{node.blurb}</p>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </div>
      </div>
    </>
  );
}
