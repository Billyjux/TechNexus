"use client";

import { CircuitBoard, ExternalLink, Loader2, Trash2, Wrench } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Chip, Panel, PanelHead } from "@/components/ui/primitives";
import type { Project, ProjectStatus } from "@/lib/types";
import { formatDateStamp } from "@/lib/utils";

const STATUSES: ProjectStatus[] = ["IDEA", "PLANNED", "BUILDING", "DONE", "PARKED"];

const STATUS_ACCENT: Record<ProjectStatus, string> = {
  IDEA: "var(--color-text-dim)",
  PLANNED: "var(--color-cyan)",
  BUILDING: "var(--color-amber)",
  DONE: "var(--color-neon)",
  PARKED: "var(--color-text-mute)",
};

const DIFFICULTY_ACCENT: Record<string, string> = {
  BEGINNER: "var(--color-neon)",
  INTERMEDIATE: "var(--color-amber)",
  ADVANCED: "var(--color-magenta)",
};

/** A generated project with an editable status track and its full build plan. */
export function ProjectCard({ project }: { project: Project }) {
  const router = useRouter();
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function setProjectStatus(next: ProjectStatus) {
    const previous = status;
    setStatus(next);
    setBusy(true);
    try {
      const res = await fetch("/api/projects", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project_id: project.id, status: next }),
      });
      if (!res.ok) throw new Error(String(res.status));
      router.refresh();
    } catch {
      setStatus(previous);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      const res = await fetch("/api/projects", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project_id: project.id }),
      });
      if (!res.ok) throw new Error(String(res.status));
      router.refresh();
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <Panel accent={STATUS_ACCENT[status]}>
      <PanelHead
        title={project.title}
        meta={formatDateStamp(project.created_at)}
        icon={<Wrench size={12} />}
        actions={
          confirming ? (
            <span className="flex items-center gap-1">
              <button
                type="button"
                onClick={remove}
                disabled={busy}
                className="tn-btn !text-[var(--color-danger)]"
              >
                {busy ? <Loader2 size={10} className="animate-spin" /> : null}
                CONFIRM DELETE
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="tn-btn">
                CANCEL
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              className="tn-btn !px-1.5"
              aria-label="Delete project"
            >
              <Trash2 size={11} />
            </button>
          )
        }
      />

      <div className="border-b border-[var(--color-line)] p-3">
        <p className="mb-2.5 text-[12.5px] leading-relaxed text-[var(--color-text-dim)]">
          {project.summary}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip accent={DIFFICULTY_ACCENT[project.difficulty] ?? "var(--color-amber)"}>
            {project.difficulty}
          </Chip>
          {project.estimated_cost ? (
            <Chip accent="var(--color-neon)">EST. {project.estimated_cost}</Chip>
          ) : null}
          {project.source_article_id ? (
            <Link href={`/article/${project.source_article_id}`}>
              <Chip accent="var(--color-cyan)">
                <ExternalLink size={8} />
                FROM ARTICLE
              </Chip>
            </Link>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-1.5 border-b border-[var(--color-line)] px-3 py-2">
        <span className="tn-label mr-1">STATUS</span>
        {STATUSES.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setProjectStatus(option)}
            disabled={busy}
            data-active={status === option}
            className="tn-btn !px-2 !py-0.5"
            style={{ ["--accent" as string]: STATUS_ACCENT[option] }}
          >
            {option}
          </button>
        ))}
      </div>

      <div className="grid gap-px bg-[var(--color-line)] sm:grid-cols-2">
        <ListBlock
          label="COMPONENTS"
          items={project.components}
          accent="var(--color-amber)"
          icon={<CircuitBoard size={10} />}
        />
        <ListBlock label="SKILLS" items={project.skills} accent="var(--color-teal)" />
      </div>

      <ListBlock label="BUILD STEPS" items={project.steps} accent="var(--color-cyan)" ordered />

      {project.source_article_title ? (
        <p className="tn-label border-t border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
          Derived from: {project.source_article_title}
        </p>
      ) : null}
    </Panel>
  );
}

function ListBlock({
  label,
  items,
  accent,
  ordered = false,
  icon,
}: {
  label: string;
  items: string[];
  accent: string;
  ordered?: boolean;
  icon?: React.ReactNode;
}) {
  if (!items?.length) return null;
  return (
    <div
      className="bg-[var(--color-abyss)] px-3 py-2.5"
      style={{ ["--accent" as string]: accent }}
    >
      <p className="tn-label mb-1.5 flex items-center gap-1.5 !text-[var(--accent)]">
        {icon}
        {label}
      </p>
      <ul className="flex flex-col gap-1">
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
    </div>
  );
}
