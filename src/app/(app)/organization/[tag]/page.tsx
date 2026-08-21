import { notFound, redirect } from "next/navigation";

import { EntityView } from "@/components/entity/entity-view";
import { InteractionTracker } from "@/components/interaction-tracker";
import { getStore } from "@/lib/db";
import { ENTITY_WINDOW_DAYS, loadEntity } from "@/lib/entity";
import { tagKind } from "@/lib/ingest/classify";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ tag: string }> }) {
  const { tag } = await params;
  return { title: decodeURIComponent(tag) };
}

/**
 * ORGANIZATION ENTITY.
 *
 * Same view as a technology — the questions are identical and a second layout
 * would be a second design system. `tagKind()` decides which route is
 * canonical, and anything that is not an organisation is redirected.
 */
export default async function OrganizationPage({
  params,
}: {
  params: Promise<{ tag: string }>;
}) {
  const { tag: raw } = await params;
  const tag = decodeURIComponent(raw);

  if (tagKind(tag) !== "organization") {
    redirect(`/technology/${encodeURIComponent(tag)}`);
  }

  const store = await getStore();
  const data = await loadEntity(store, tag);
  if (!data) notFound();

  return (
    <>
      {/*
        Reading about an organisation is a genuine interest signal, and until
        now the discovery surface taught personalization nothing at all. The
        server resolves which category this organisation predominantly appears
        in; the client only names the tag.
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
