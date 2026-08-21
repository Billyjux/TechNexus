import { Hammer } from "lucide-react";
import Link from "next/link";

import { ArticleRow } from "@/components/article/article-card";
import { PageHeader } from "@/components/layout/page-header";
import { ProjectCard } from "@/components/projects/project-card";
import { Chip, Panel, PanelHead } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/states";
import { getSessionUser } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { isoDaysAgo, pluralize } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Projects" };

/**
 * PROJECTS. Projects are created from articles via TURN INTO PROJECT, so when
 * the list is empty this page suggests concrete articles worth converting
 * rather than showing a dead end.
 */
export default async function ProjectsPage() {
  const user = await getSessionUser();
  const store = await getStore();

  const [projects, candidates] = await Promise.all([
    store.listProjects(user!.id),
    store.listArticles({ limit: 8, rank: "signal", since: isoDaysAgo(10) }),
  ]);

  const byStatus = new Map<string, number>();
  for (const project of projects) {
    byStatus.set(project.status, (byStatus.get(project.status) ?? 0) + 1);
  }

  return (
    <>
      <PageHeader
        title="PROJECTS"
        subtitle="ARTICLES CONVERTED INTO BUILDABLE ENGINEERING PROJECTS"
        meta={
          <>
            <Chip accent="var(--color-amber)">{pluralize(projects.length, "PROJECT")}</Chip>
            {[...byStatus.entries()].map(([status, count]) => (
              <Chip key={status} accent="var(--color-text-dim)">
                {status}: {count}
              </Chip>
            ))}
          </>
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-3">
          {projects.length === 0 ? (
            <Panel accent="var(--color-amber)">
              <PanelHead title="PROJECT WORKSPACE" icon={<Hammer size={12} />} />
              <EmptyState
                title="NO PROJECTS YET"
                message="Open any article and press TURN INTO PROJECT. The AI scales the technology down to something you can actually build, with components, skills and ordered steps."
                action={{ label: "BROWSE THE FEED", href: "/feed" }}
                icon={<Hammer size={26} strokeWidth={1.2} />}
              />
            </Panel>
          ) : (
            projects.map((project) => <ProjectCard key={project.id} project={project} />)
          )}
        </div>

        <div className="flex flex-col gap-3">
          <Panel accent="var(--color-cyan)">
            <PanelHead title="GOOD CANDIDATES" meta="HIGH SIGNAL / 10D" />
            <p className="tn-label border-b border-[var(--color-line)] px-3 py-2 !normal-case !tracking-normal">
              High-signal articles worth converting. Open one and press TURN INTO PROJECT.
            </p>
            {candidates.items.map((article, index) => (
              <ArticleRow key={article.id} article={article} index={index + 1} />
            ))}
          </Panel>

          <Panel accent="var(--color-neon)">
            <PanelHead title="HOW THIS WORKS" />
            <div className="tn-prose p-3">
              <p>
                The generator takes the article, identifies the core engineering idea, and scales it
                to hobbyist parts and a student budget — keeping the mechanism intact rather than
                producing a toy.
              </p>
              <p>
                Blueprints are cached per article, so previewing and then committing costs a single
                generation. Move a project through IDEA → PLANNED → BUILDING → DONE as you work.
              </p>
            </div>
          </Panel>

          <Panel accent="var(--color-violet)">
            <PanelHead title="LEARNING PATHS" />
            <p className="tn-label px-3 py-2 !normal-case !tracking-normal">
              Not sure what to build? The TECHNOLOGY MAP has curated project ideas at every node,
              from breadboard electronics up to humanoid actuation.
            </p>
            <div className="px-3 pb-3">
              <Link href="/map" className="tn-btn">
                OPEN TECHNOLOGY MAP
              </Link>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
