"use client";

import {
  BookOpen,
  Check,
  CircuitBoard,
  GraduationCap,
  Hammer,
  Loader2,
  Wrench,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Chip, Panel, PanelHead } from "@/components/ui/primitives";
import { ErrorState } from "@/components/ui/states";
import type { LearningGuide, Project, ProjectBlueprint } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * LEARN THIS and TURN INTO PROJECT.
 *
 * Both results are memoized server-side per article, so re-opening either panel
 * costs nothing. The project blueprint is previewed before it is committed —
 * the user decides what lands in PROJECTS.
 */
export function ArticleTools({ articleId, aiLive }: { articleId: string; aiLive: boolean }) {
  const [mode, setMode] = useState<"none" | "learn" | "project">("none");
  const [guide, setGuide] = useState<LearningGuide | null>(null);
  const [blueprint, setBlueprint] = useState<ProjectBlueprint | null>(null);
  const [savedProject, setSavedProject] = useState<Project | null>(null);
  const [busy, setBusy] = useState<"learn" | "project" | "commit" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function call<T>(url: string, body: unknown): Promise<T> {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as T & { error?: string };
    if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
    return json;
  }

  async function runLearn() {
    setMode("learn");
    setError(null);
    if (guide) return;
    setBusy("learn");
    try {
      const json = await call<{ guide: LearningGuide }>("/api/ai/learn", { article_id: articleId });
      setGuide(json.guide);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function runProject() {
    setMode("project");
    setError(null);
    if (blueprint) return;
    setBusy("project");
    try {
      const json = await call<{ blueprint: ProjectBlueprint }>("/api/ai/project", {
        article_id: articleId,
        commit: false,
      });
      setBlueprint(json.blueprint);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function commitProject() {
    setBusy("commit");
    setError(null);
    try {
      const json = await call<{ project: Project }>("/api/ai/project", {
        article_id: articleId,
        commit: true,
      });
      setSavedProject(json.project);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={runLearn}
          disabled={busy !== null}
          data-active={mode === "learn"}
          className="tn-btn"
          style={{ ["--accent" as string]: "var(--color-neon)" }}
        >
          {busy === "learn" ? <Loader2 size={11} className="animate-spin" /> : <GraduationCap size={11} />}
          LEARN THIS
        </button>
        <button
          type="button"
          onClick={runProject}
          disabled={busy !== null}
          data-active={mode === "project"}
          className="tn-btn"
          style={{ ["--accent" as string]: "var(--color-amber)" }}
        >
          {busy === "project" ? <Loader2 size={11} className="animate-spin" /> : <Hammer size={11} />}
          TURN INTO PROJECT
        </button>
        {!aiLive ? (
          <Chip accent="var(--color-amber)" title="No AI provider configured — output comes from the built-in knowledge base">
            HEURISTIC MODE
          </Chip>
        ) : null}
      </div>

      {error ? <ErrorState title="GENERATION FAILED" detail={error} onRetry={() => setError(null)} retryLabel="DISMISS" /> : null}

      {mode === "learn" ? (
        <Panel accent="var(--color-neon)">
          <PanelHead title="LEARNING MODE" icon={<BookOpen size={12} />} meta="AI GENERATED" />
          {busy === "learn" || !guide ? (
            <p className="tn-meta tn-caret px-3 py-6 !text-[var(--color-neon)]">
              BUILDING LEARNING GUIDE
            </p>
          ) : (
            <div className="flex flex-col">
              <Prose label="WHAT IT IS" body={guide.what_it_is} />
              <Prose label="HOW IT WORKS" body={guide.how_it_works} />
              <Prose label="SIMPLE EXPLANATION" body={guide.simple_explanation} />
              <ListBlock label="ENGINEERING CONCEPTS" items={guide.key_concepts} accent="var(--color-cyan)" />
              <ListBlock label="PREREQUISITES" items={guide.prerequisites} accent="var(--color-violet)" />
              <ListBlock label="COMPONENTS INVOLVED" items={guide.components} accent="var(--color-amber)" icon={<CircuitBoard size={10} />} />
              <ListBlock label="TECHNOLOGIES" items={guide.technologies} accent="var(--color-teal)" />
              <ListBlock label="WHAT TO LEARN" items={guide.what_to_learn} accent="var(--color-neon)" ordered />
              <ListBlock label="PROJECT IDEAS" items={guide.project_ideas} accent="var(--color-magenta)" icon={<Wrench size={10} />} />
              <ListBlock label="NEXT STEPS" items={guide.next_steps} accent="var(--color-cyan)" ordered />
            </div>
          )}
        </Panel>
      ) : null}

      {mode === "project" ? (
        <Panel accent="var(--color-amber)">
          <PanelHead
            title="PROJECT BLUEPRINT"
            icon={<Hammer size={12} />}
            meta={blueprint?.difficulty ?? "GENERATING"}
            actions={
              blueprint && !savedProject ? (
                <button
                  type="button"
                  onClick={commitProject}
                  disabled={busy === "commit"}
                  className="tn-btn tn-btn-primary !py-0.5"
                  style={{ ["--accent" as string]: "var(--color-amber)" }}
                >
                  {busy === "commit" ? <Loader2 size={10} className="animate-spin" /> : null}
                  ADD TO PROJECTS
                </button>
              ) : savedProject ? (
                <Link href="/projects" className="tn-btn !py-0.5 !text-[var(--color-neon)]">
                  <Check size={10} />
                  SAVED — OPEN
                </Link>
              ) : null
            }
          />
          {busy === "project" || !blueprint ? (
            <p className="tn-meta tn-caret px-3 py-6 !text-[var(--color-amber)]">
              DESIGNING PROJECT
            </p>
          ) : (
            <div className="flex flex-col">
              <div className="border-b border-[var(--color-line)] px-3 py-3">
                <h3 className="tn-title text-[15px]">{blueprint.title}</h3>
                <p className="mt-1 text-[12.5px] text-[var(--color-text-dim)]">{blueprint.summary}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Chip accent="var(--color-amber)">{blueprint.difficulty}</Chip>
                  <Chip accent="var(--color-neon)">EST. {blueprint.estimated_cost}</Chip>
                </div>
              </div>
              <ListBlock label="COMPONENTS" items={blueprint.components} accent="var(--color-amber)" icon={<CircuitBoard size={10} />} />
              <ListBlock label="SKILLS" items={blueprint.skills} accent="var(--color-teal)" />
              <ListBlock label="BUILD STEPS" items={blueprint.steps} accent="var(--color-cyan)" ordered />
            </div>
          )}
        </Panel>
      ) : null}
    </div>
  );
}

function Prose({ label, body }: { label: string; body: string }) {
  if (!body) return null;
  return (
    <div className="border-b border-[var(--color-line)] px-3 py-2.5">
      <p className="tn-label mb-1 !text-[var(--color-neon)]">{label}</p>
      <p className="text-[12.5px] leading-relaxed text-[var(--color-text)]">{body}</p>
    </div>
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
      className="border-b border-[var(--color-line)] px-3 py-2.5 last:border-b-0"
      style={{ ["--accent" as string]: accent }}
    >
      <p className="tn-label mb-1.5 flex items-center gap-1.5 !text-[var(--accent)]">
        {icon}
        {label}
      </p>
      <ul className="flex flex-col gap-1">
        {items.map((item, index) => (
          <li key={index} className="flex gap-2 text-[12.5px] leading-snug text-[var(--color-text-dim)]">
            <span className={cn("tn-num shrink-0 text-[10px] text-[var(--accent)]")}>
              {ordered ? String(index + 1).padStart(2, "0") : "▸"}
            </span>
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
