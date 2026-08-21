import { CATEGORIES, type CategoryMeta } from "@/lib/categories";
import type { CategoryId, Source } from "@/lib/types";
import { unique } from "@/lib/utils";

/**
 * Rule-based classification and tagging.
 *
 * Deterministic on purpose: it runs on every ingested item, so it must be free
 * and instant. The AI layer refines summaries afterwards, but categorisation
 * never depends on an API being reachable.
 */

interface Matcher {
  meta: CategoryMeta;
  /** Pre-compiled matchers so we compile once per process, not per article. */
  patterns: Array<{ re: RegExp; weight: number; term: string }>;
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const MATCHERS: Matcher[] = CATEGORIES.map((meta) => ({
  meta,
  patterns: meta.keywords.map((keyword) => {
    const term = keyword.trim();
    // Multi-word or punctuation-bearing terms match as substrings; single
    // words get word boundaries so "gan" does not match "organic".
    const isPhrase = /[\s.-]/.test(term);
    return {
      re: isPhrase
        ? new RegExp(escapeRegex(term), "i")
        : new RegExp(`\\b${escapeRegex(term)}\\b`, "i"),
      weight: isPhrase ? 2.5 : 1.5,
      term,
    };
  }),
}));

export interface Classification {
  category: CategoryId;
  /** All categories that matched, strongest first — used for tagging. */
  secondary: CategoryId[];
  /** Normalized confidence 0–1. */
  confidence: number;
  matchedTerms: string[];
}

/**
 * Scores every category against the article text and picks the strongest.
 * The source's own category acts as a prior so a niche article on a
 * specialised feed does not drift into a generic bucket.
 */
export function classify(
  title: string,
  body: string,
  feedCategories: string[],
  source: Pick<Source, "category">,
): Classification {
  // Title terms count triple: headlines carry the topic signal.
  const haystack = `${title} ${title} ${title} ${feedCategories.join(" ")} ${body.slice(0, 3000)}`;

  const scores = new Map<CategoryId, { score: number; terms: string[] }>();

  for (const matcher of MATCHERS) {
    let score = 0;
    const terms: string[] = [];
    for (const { re, weight, term } of matcher.patterns) {
      if (re.test(haystack)) {
        score += weight;
        terms.push(term);
        // Extra weight when the term is in the headline itself.
        if (re.test(title)) score += weight;
      }
    }
    if (score > 0) scores.set(matcher.meta.id, { score, terms });
  }

  // Source prior: meaningful but overridable by strong in-text evidence.
  const prior = scores.get(source.category);
  scores.set(source.category, {
    score: (prior?.score ?? 0) + 2.5,
    terms: prior?.terms ?? [],
  });

  const ranked = [...scores.entries()].sort((a, b) => b[1].score - a[1].score);
  const [topId, top] = ranked[0];
  const totalScore = ranked.reduce((sum, [, v]) => sum + v.score, 0) || 1;

  return {
    category: topId,
    secondary: ranked.slice(1, 4).filter(([, v]) => v.score >= 3).map(([id]) => id),
    confidence: Math.min(1, top.score / totalScore + 0.15),
    matchedTerms: unique(ranked.slice(0, 3).flatMap(([, v]) => v.terms)).slice(0, 8),
  };
}

/**
 * Technology entities worth surfacing as tags and as TECHNOLOGY SIGNALS.
 * Keys are the display tag; values are the patterns that imply it.
 */
const ENTITY_TAGS: Array<[string, RegExp]> = [
  ["HUMANOID", /\bhumanoids?\b/i],
  ["PHYSICAL AI", /\b(physical ai|embodied (ai|intelligence))\b/i],
  ["EDGE AI", /\b(edge ai|edge inference|on-device (ai|inference)|tinyml)\b/i],
  ["VLA", /\b(vision[- ]language[- ]action|vla models?)\b/i],
  ["ROS 2", /\bros\s?2\b/i],
  ["SLAM", /\bslam\b/i],
  ["LIDAR", /\blidar\b/i],
  ["IMU", /\b(imu|inertial measurement)\b/i],
  ["STM32", /\bstm32\w*\b/i],
  ["ESP32", /\besp32(-\w+)?\b/i],
  ["RP2040", /\brp2040\b|\brp2350\b/i],
  ["ARDUINO", /\barduino\b/i],
  ["RASPBERRY PI", /\braspberry pi\b/i],
  ["RISC-V", /\brisc-?v\b/i],
  ["CORTEX-M", /\bcortex-m\d*\b/i],
  ["FPGA", /\bfpga\b/i],
  ["ASIC", /\basic\b/i],
  ["GAN", /\bgan\b(?!\w)|\bgallium nitride\b/i],
  ["SIC", /\bsilicon carbide\b|\bsic\b(?!\w)/i],
  ["BLDC", /\b(bldc|brushless)\b/i],
  ["FOC", /\b(foc|field[- ]oriented control)\b/i],
  ["PID", /\bpid\b/i],
  ["MPC", /\b(mpc|model predictive control)\b/i],
  ["KALMAN", /\bkalman\b/i],
  ["CAN BUS", /\bcan bus\b|\bcan fd\b/i],
  ["ETHERCAT", /\bethercat\b/i],
  ["RTOS", /\b(rtos|freertos|zephyr)\b/i],
  ["EMBEDDED LINUX", /\b(embedded linux|yocto|buildroot)\b/i],
  ["ACTUATORS", /\bactuators?\b/i],
  ["MANIPULATION", /\b(manipulation|grasping|dexterous)\b/i],
  ["LOCOMOTION", /\b(locomotion|quadruped|bipedal|legged)\b/i],
  ["TEACHING", /\b(tutorial|how to build|getting started|guide)\b/i],
  ["SENSOR FUSION", /\bsensor fusion\b/i],
  ["TACTILE", /\btactile\b/i],
  ["MEMS", /\bmems\b/i],
  ["NPU", /\bnpu\b|\bneural processing unit\b/i],
  ["GPU", /\bgpu\b/i],
  ["HBM", /\bhbm\d?\b/i],
  ["CHIPLET", /\bchiplets?\b/i],
  ["FOUNDRY", /\bfoundry\b|\btsmc\b/i],
  ["LLM", /\b(llm|large language model)\b/i],
  ["REINFORCEMENT LEARNING", /\breinforcement learning\b|\brl\b(?!\w)/i],
  ["SIM-TO-REAL", /\bsim-?to-?real\b/i],
  ["DIGITAL TWIN", /\bdigital twins?\b/i],
  ["OPEN HARDWARE", /\bopen[- ]source hardware\b|\bopen hardware\b/i],
  ["POWER ELECTRONICS", /\b(power electronics|inverter|converter topology)\b/i],
  ["BATTERY", /\b(battery|batteries|cell chemistry)\b/i],
  ["MOTOR DRIVE", /\bmotor driv(e|er)\b/i],
  ["PCB", /\bpcb\b/i],
  ["ENCODER", /\bencoders?\b/i],
  ["TELEOPERATION", /\bteleoperation\b|\bteleop\b/i],
  ["WAREHOUSE", /\bwarehouse\b|\bfulfillment\b/i],
  ["DRONE", /\b(drone|uav|quadcopter)\b/i],
  ["AUTONOMOUS VEHICLE", /\b(autonomous vehicle|self-driving|robotaxi)\b/i],
];

/** Company/lab names worth tracking as their own signal. */
export const ORG_TAGS: Array<[string, RegExp]> = [
  ["NVIDIA", /\bnvidia\b/i],
  ["BOSTON DYNAMICS", /\bboston dynamics\b/i],
  ["FIGURE AI", /\bfigure (ai|01|02|03)\b/i],
  ["AGILITY", /\bagility robotics\b/i],
  ["UNITREE", /\bunitree\b/i],
  ["TESLA", /\btesla\b|\boptimus\b/i],
  ["ST", /\bstmicroelectronics\b/i],
  ["NXP", /\bnxp\b/i],
  ["TI", /\btexas instruments\b/i],
  ["MICROCHIP", /\bmicrochip\b/i],
  ["QUALCOMM", /\bqualcomm\b/i],
  ["ARM", /\barm (holdings|cortex|ltd)\b|\bArm's\b/],
  ["INTEL", /\bintel\b/i],
  ["AMD", /\bamd\b/i],
  ["TSMC", /\btsmc\b/i],
  ["SAMSUNG", /\bsamsung\b/i],
  ["GOOGLE", /\b(google|deepmind)\b/i],
  ["OPENAI", /\bopenai\b/i],
  ["META", /\bmeta (ai|platforms)\b/i],
  ["ABB", /\babb\b/i],
  ["FANUC", /\bfanuc\b/i],
  ["KUKA", /\bkuka\b/i],
  ["SIEMENS", /\bsiemens\b/i],
];

/**
 * Every tag `extractTags` is capable of emitting.
 *
 * Exported so that surfaces which accept a tag from the client — declaring a
 * stance on one, for instance — can check it against the registry instead of
 * trusting the request. A tag is a key in a per-user table; arbitrary text does
 * not belong there any more than it belongs in a query filter.
 *
 * Category-derived fallback labels are included because `extractTags` emits
 * those too when it finds few entities.
 */
export const KNOWN_TAGS: readonly string[] = [
  ...ENTITY_TAGS.map(([tag]) => tag),
  ...ORG_TAGS.map(([tag]) => tag),
  ...CATEGORIES.map((meta) => meta.id.replace(/_/g, " ")),
];

const KNOWN_TAG_SET = new Set(KNOWN_TAGS);

export function isKnownTag(value: string): boolean {
  return KNOWN_TAG_SET.has(value);
}

/**
 * The organisation names, as a set.
 *
 * This is the single registry. Event clustering previously kept its own
 * hand-copied duplicate of the same 23 names, which is a correctness hazard
 * rather than a style problem: adding a vendor here and forgetting there would
 * silently change how stories cluster, with nothing to catch the drift.
 */
export const ORG_TAG_NAMES: ReadonlySet<string> = new Set(ORG_TAGS.map(([tag]) => tag));

const CATEGORY_TAG_NAMES = new Set(CATEGORIES.map((meta) => meta.id.replace(/_/g, " ")));

/**
 * What kind of thing a tag names.
 *
 * `extractTags` emits three genuinely different sorts of label into one flat
 * array — a company, a technology, and a fallback category name — and until now
 * nothing downstream could tell them apart. Intelligence surfaces need to:
 * "NVIDIA" and "STM32" are not the same kind of claim.
 *
 * Unknown tags are reported as technologies. That is the safe default: it is
 * what an unrecognised entity almost always is, and it keeps a tag from
 * vanishing off a panel merely because the registry has not caught up.
 */
export type TagKind = "organization" | "technology" | "category";

export function tagKind(tag: string): TagKind {
  if (ORG_TAG_NAMES.has(tag)) return "organization";
  if (CATEGORY_TAG_NAMES.has(tag)) return "category";
  return "technology";
}

/**
 * Produces 3–8 display tags: category labels the article also touches, plus
 * concrete technology and organisation entities found in the text.
 */
export function extractTags(
  title: string,
  body: string,
  classification: Classification,
): string[] {
  const haystack = `${title} ${body.slice(0, 4000)}`;
  const tags: string[] = [];

  for (const [tag, re] of ENTITY_TAGS) {
    if (re.test(haystack)) tags.push(tag);
  }
  for (const [tag, re] of ORG_TAGS) {
    if (re.test(haystack)) tags.push(tag);
  }

  // Fill out with secondary categories when few entities were found.
  if (tags.length < 3) {
    for (const id of classification.secondary) {
      tags.push(id.replace(/_/g, " "));
    }
  }
  if (tags.length === 0) {
    tags.push(classification.category.replace(/_/g, " "));
  }

  return unique(tags).slice(0, 8);
}
