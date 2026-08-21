import type { CategoryId, Source } from "@/lib/types";

/**
 * Suggested X accounts for the watchlist.
 *
 * These are CANDIDATES, not seed data. Nothing here is written to the store
 * until the account has been resolved through the X API, because a handle in a
 * hardcoded list proves nothing — accounts get renamed, deactivated and
 * impersonated. `POST /api/x/accounts` looks each one up first and stores the
 * numeric `x_user_id` returned by the API as the durable identifier.
 *
 * The list is editable: add or remove entries here to change what the
 * X//WATCHLIST page offers, and add anything at all through the UI.
 */
export interface XAccountCandidate {
  username: string;
  category: CategoryId;
  priority: boolean;
  /** Why this account is worth monitoring — shown next to the suggestion. */
  note: string;
}

export const X_WATCHLIST_CANDIDATES: XAccountCandidate[] = [
  {
    username: "NVIDIARobotics",
    category: "PHYSICAL_AI",
    priority: true,
    note: "Isaac, Jetson and robot foundation model announcements",
  },
  {
    username: "NVIDIA",
    category: "AI",
    priority: false,
    note: "Platform, GPU and AI infrastructure news",
  },
  {
    username: "ros_org",
    category: "ROBOTICS",
    priority: true,
    note: "ROS 2 releases, REPs and community announcements",
  },
  {
    username: "arduino",
    category: "MICROCONTROLLERS",
    priority: false,
    note: "Boards, IDE and maker ecosystem",
  },
  {
    username: "ST_World",
    category: "MICROCONTROLLERS",
    priority: true,
    note: "STM32 launches, dev kits and motor control tooling",
  },
  {
    username: "NXP",
    category: "EMBEDDED",
    priority: false,
    note: "Applications processors, MCUs and automotive silicon",
  },
  {
    username: "Arm",
    category: "SEMICONDUCTORS",
    priority: false,
    note: "Cortex cores, Helium/NPU and architecture news",
  },
  {
    username: "Raspberry_Pi",
    category: "MICROCONTROLLERS",
    priority: false,
    note: "Pi boards, RP2040/RP2350 silicon and firmware",
  },
  {
    username: "Figure_robot",
    category: "ROBOTICS",
    priority: true,
    note: "Humanoid platform demonstrations",
  },
  {
    username: "BostonDynamics",
    category: "ROBOTICS",
    priority: true,
    note: "Atlas, Spot and Stretch programme updates",
  },
  {
    username: "agilityrobotics",
    category: "ROBOTICS",
    priority: true,
    note: "Digit humanoid and logistics deployments",
  },
  {
    username: "UnitreeRobotics",
    category: "ROBOTICS",
    priority: true,
    note: "Quadruped and humanoid hardware releases",
  },
];

/** Canonical id for an X account source row. */
export function xSourceId(username: string): string {
  return `x_${username.toLowerCase()}`;
}

export function xProfileUrl(username: string): string {
  return `https://x.com/${username}`;
}

export function xPostUrl(username: string, postId: string): string {
  return `https://x.com/${username}/status/${postId}`;
}

/** Strips a leading @ and any profile-URL wrapper from operator input. */
export function normalizeUsername(raw: string): string {
  const trimmed = raw.trim();
  const fromUrl = /(?:x\.com|twitter\.com)\/@?([A-Za-z0-9_]{1,15})/i.exec(trimmed);
  const candidate = fromUrl ? fromUrl[1] : trimmed.replace(/^@/, "");
  return candidate.replace(/[^A-Za-z0-9_]/g, "").slice(0, 15);
}

export function isValidUsername(value: string): boolean {
  return /^[A-Za-z0-9_]{1,15}$/.test(value);
}

/** True when the source row represents a monitored X account. */
export function isXSource(source: Source): boolean {
  return source.source_type === "X";
}
