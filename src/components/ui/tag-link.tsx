import Link from "next/link";
import type { ReactNode } from "react";

import { tagHref } from "@/lib/search";

/**
 * A tag chip that navigates to the tag's canonical destination.
 *
 * One component for every tag surface in the product — article cards, article
 * detail, event panels, intelligence panels, the affinity and signals rails, X
 * posts. Before this, each of those linked to `/feed?tag=`, which meant the
 * technology and organisation pages built in Phase 8 were reachable only from
 * search: the discovery layer existed but nothing led to it.
 *
 * The routing rule lives in `tagHref`, which defers to `tagKind()`. This
 * component deliberately holds no rules of its own, so there is exactly one
 * place to change where a tag goes.
 */
export function TagLink({
  tag,
  children,
  className,
  title,
}: {
  tag: string;
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <Link href={tagHref(tag)} className={className} title={title}>
      {children}
    </Link>
  );
}
