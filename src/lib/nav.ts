import type { LucideIcon } from "lucide-react";
import {
  Bookmark,
  BrainCircuit,
  FlaskConical,
  Gauge,
  GitMerge,
  Hammer,
  Network,
  Newspaper,
  Radio,
  Radar,
  Settings,
  Sunrise,
  Tags,
  // Lucide dropped its Twitter glyph; the X wordmark is the current brand mark.
  X as XIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Shown in the command palette and as the mobile label. */
  short: string;
  description: string;
  /** Hidden from the primary rail but still routable and searchable. */
  secondary?: boolean;
}

/** Primary rail, in the order the spec calls for. */
export const NAV_ITEMS: NavItem[] = [
  {
    label: "DASHBOARD",
    href: "/",
    icon: Gauge,
    short: "Dashboard",
    description: "System status, top headlines, signals",
  },
  {
    label: "LIVE FEED",
    href: "/feed",
    icon: Radio,
    short: "Feed",
    description: "Every article, filtered and ranked",
  },
  {
    label: "TOPICS",
    href: "/topics",
    icon: Tags,
    short: "Topics",
    description: "Browse the 17 technology categories",
  },
  {
    label: "X//WATCHLIST",
    href: "/x",
    icon: XIcon,
    short: "X Watchlist",
    description: "Monitored X accounts — the early signal channel",
  },
  {
    label: "INTELLIGENCE",
    href: "/intelligence",
    icon: Radar,
    short: "Intelligence",
    description: "Trends, emergence, organisations, relationships",
  },
  {
    label: "EVENTS",
    href: "/events",
    icon: GitMerge,
    short: "Events",
    description: "Cross-source story clusters and verification state",
  },
  {
    label: "SOURCES",
    href: "/sources",
    icon: Newspaper,
    short: "Sources",
    description: "Feed health, sync status and errors",
  },
  {
    label: "AI INTELLIGENCE",
    href: "/ai",
    icon: BrainCircuit,
    short: "TECH//AI",
    description: "Ask questions across the whole corpus",
  },
  {
    label: "SAVED",
    href: "/saved",
    icon: Bookmark,
    short: "Saved",
    description: "Your intelligence archive",
  },
  {
    label: "RESEARCH",
    href: "/research",
    icon: FlaskConical,
    short: "Research",
    description: "arXiv papers with AI explanation",
  },
  {
    label: "PROJECTS",
    href: "/projects",
    icon: Hammer,
    short: "Projects",
    description: "Articles turned into buildable projects",
  },
  {
    label: "TECH MAP",
    href: "/map",
    icon: Network,
    short: "Tech Map",
    description: "The technology graph and learning paths",
  },
  {
    label: "BRIEFING",
    href: "/briefing",
    icon: Sunrise,
    short: "Briefing",
    description: "Daily brief and weekly intelligence report",
  },
  {
    label: "SETTINGS",
    href: "/settings",
    icon: Settings,
    short: "Settings",
    description: "Interests, notifications, system info",
    secondary: true,
  },
];

/** The five destinations that fit a phone's bottom bar. */
export const MOBILE_NAV_HREFS = ["/", "/feed", "/ai", "/saved", "/topics"];

export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
