import { notFound } from "next/navigation";

import { EntityView } from "@/components/entity/entity-view";
import { getStore } from "@/lib/db";
import { ENTITY_WINDOW_DAYS, loadEntity } from "@/lib/entity";
import { tagKind } from "@/lib/ingest/classify";
import { InteractionTracker } from "@/components/interaction-tracker";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ tag: string }> }) {
  const { tag } = await params;
  return { title: decodeURIComponent(tag) };
}

/**
 * TECHNOLOGY ENTITY.
 *
 * An organisation reaching this route is redirected rather than rendered here:
 * `tagKind()` is the authority on which a tag is, and one canonical URL per
 * entity keeps links shareable and unambiguous.
 */
export default async function TechnologyPage({
  params,
}: {
  params: Promise<{ tag: string }>;
}) {
  const { tag: raw } = await params;
  const tag = decodeURIComponent(raw);

  if (tagKind(tag) === "organization") {
    redirect(`/organization/${encodeURIComponent(tag)}`);
  }

  const store = await getStore();
  const data = await loadEntity(store, tag);
  if (!data) notFound();

  return (
    <>
      {/*
        Every technology view is an interest signal, not only the ones that
        happen to name a category. The server resolves the tag's category from
        the corpus, so the payload carries the identifier and nothing else.
      */}
      <InteractionTracker payload={{ event: "topic", topic: tag }} />
      <EntityView
        profile={data.profile}
        articles={data.articles}
        velocity={data.velocity}
        signal={data.signal}
        windowDays={ENTITY_WINDOW_DAYS}
      />
    </>
  );
}
