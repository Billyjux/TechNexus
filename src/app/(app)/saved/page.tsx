import { Bookmark, Folder } from "lucide-react";
import Link from "next/link";

import { FeedItem } from "@/components/article/feed-item";
import { PageHeader } from "@/components/layout/page-header";
import { FolderSelect } from "@/components/saved/folder-select";
import { Chip, Panel, PanelHead } from "@/components/ui/primitives";
import { EmptyState } from "@/components/ui/states";
import { getSessionUser } from "@/lib/auth";
import { getStore } from "@/lib/db";
import { DEFAULT_FOLDERS } from "@/lib/folders";
import { cn, pluralize } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Saved" };

/** SAVED — the intelligence archive, organised into folders. */
export default async function SavedPage({
  searchParams,
}: {
  searchParams: Promise<{ folder?: string }>;
}) {
  const { folder } = await searchParams;
  const user = await getSessionUser();
  const store = await getStore();

  const [entries, folders] = await Promise.all([
    store.listSaved(user!.id),
    store.listFolders(user!.id),
  ]);

  const counts = new Map<string, number>();
  for (const entry of entries) {
    counts.set(entry.saved.folder, (counts.get(entry.saved.folder) ?? 0) + 1);
  }

  const allFolders = [...new Set([...DEFAULT_FOLDERS, ...folders])].sort();
  const visible = folder ? entries.filter((e) => e.saved.folder === folder) : entries;

  return (
    <>
      <PageHeader
        title="SAVED"
        subtitle="INTELLIGENCE ARCHIVE"
        meta={
          <>
            <Chip accent="var(--color-amber)">{pluralize(entries.length, "ARTICLE")}</Chip>
            <Chip accent="var(--color-cyan)">{pluralize(counts.size, "FOLDER")} IN USE</Chip>
          </>
        }
      />

      <div className="grid gap-3 p-3 sm:p-4 lg:grid-cols-[210px_minmax(0,1fr)]">
        <Panel accent="var(--color-amber)" className="h-fit">
          <PanelHead title="FOLDERS" icon={<Folder size={12} />} />
          <ul>
            <li>
              <Link
                href="/saved"
                className={cn(
                  "tn-row flex items-center justify-between border-b border-[var(--color-line)] px-3 py-2",
                  !folder && "bg-[var(--color-panel-hi)]",
                )}
                style={{ ["--accent" as string]: "var(--color-amber)" }}
              >
                <span className={cn("tn-label", !folder && "!text-[var(--color-amber)]")}>
                  ALL
                </span>
                <span className="tn-num text-[11px] text-[var(--color-text-dim)]">
                  {entries.length}
                </span>
              </Link>
            </li>
            {allFolders.map((name) => {
              const count = counts.get(name) ?? 0;
              const active = folder === name;
              return (
                <li key={name}>
                  <Link
                    href={`/saved?folder=${encodeURIComponent(name)}`}
                    className={cn(
                      "tn-row flex items-center justify-between border-b border-[var(--color-line)] px-3 py-2 last:border-b-0",
                      active && "bg-[var(--color-panel-hi)]",
                      count === 0 && "opacity-50",
                    )}
                    style={{ ["--accent" as string]: "var(--color-amber)" }}
                  >
                    <span className={cn("tn-label truncate", active && "!text-[var(--color-amber)]")}>
                      {name}
                    </span>
                    <span className="tn-num shrink-0 text-[11px] text-[var(--color-text-dim)]">
                      {count}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>

        <Panel accent="var(--color-cyan)">
          <PanelHead
            title={folder ? `FOLDER // ${folder}` : "ALL SAVED"}
            icon={<Bookmark size={12} />}
            meta={pluralize(visible.length, "ITEM")}
          />

          {visible.length === 0 ? (
            <EmptyState
              title="NO SAVED ARTICLES"
              message={
                folder
                  ? `Nothing filed under ${folder} yet. Use the folder selector on any saved article to move it here.`
                  : "Your intelligence archive is empty. Save anything worth returning to and it lands here."
              }
              action={{ label: "EXPLORE TECHNOLOGY", href: "/feed" }}
              icon={<Bookmark size={26} strokeWidth={1.2} />}
            />
          ) : (
            visible.map((entry) =>
              entry.article ? (
                <div key={entry.saved.id} className="relative">
                  <FeedItem article={entry.article} saved />
                  <div className="flex items-center gap-2 border-b border-[var(--color-line)] bg-[var(--color-void)]/40 px-3 py-1.5 sm:px-4">
                    <span className="tn-label">FILED IN</span>
                    <FolderSelect
                      articleId={entry.article.id}
                      folder={entry.saved.folder}
                      folders={allFolders}
                    />
                  </div>
                </div>
              ) : (
                <div
                  key={entry.saved.id}
                  className="border-b border-[var(--color-line)] px-3 py-3 sm:px-4"
                >
                  <span className="tn-label !text-[var(--color-amber)]">ARTICLE UNAVAILABLE</span>
                  <p className="tn-meta mt-1">
                    Saved record {entry.saved.article_id} no longer resolves to an article. It may
                    have been purged from the corpus.
                  </p>
                </div>
              ),
            )
          )}
        </Panel>
      </div>
    </>
  );
}

