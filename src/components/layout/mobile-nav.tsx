"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { MOBILE_NAV_HREFS, NAV_ITEMS, isActivePath } from "@/lib/nav";
import { cn } from "@/lib/utils";

/**
 * Bottom navigation for phones. Five destinations, thumb-reachable, with the
 * safe-area inset respected so it clears the home indicator on iOS.
 */
export function MobileNav() {
  const pathname = usePathname();
  const items = MOBILE_NAV_HREFS.map((href) => NAV_ITEMS.find((i) => i.href === href)).filter(
    (i): i is (typeof NAV_ITEMS)[number] => Boolean(i),
  );

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 flex border-t border-[var(--color-line)] bg-[var(--color-abyss)]/96 backdrop-blur-sm lg:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      {items.map((item) => {
        const active = isActivePath(pathname, item.href);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex flex-1 flex-col items-center gap-1 py-2 transition-colors",
              active ? "text-[var(--color-cyan)]" : "text-[var(--color-text-mute)]",
            )}
          >
            {active ? (
              <span className="absolute inset-x-3 top-0 h-px bg-[var(--color-cyan)] shadow-[0_0_8px_var(--color-cyan)]" />
            ) : null}
            <Icon size={16} strokeWidth={1.6} />
            <span className="tn-label !text-[9px] !text-current">{item.short.toUpperCase()}</span>
          </Link>
        );
      })}
    </nav>
  );
}
