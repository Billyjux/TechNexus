import type { CategoryId } from "./types";

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  /** Compact label for dense table/badge contexts. */
  short: string;
  /** CSS custom-property name holding this category's accent hue. */
  accent: string;
  description: string;
  /**
   * Lowercase match terms used by the rule-based classifier. Multi-word terms
   * are matched as substrings; single words are matched on word boundaries.
   */
  keywords: string[];
  /** Baseline relevance for the target user (EE student heading into robotics). */
  priority: number;
}

/**
 * The 17 canonical categories. `accent` maps into the palette declared in
 * globals.css so every category stays inside the cyberpunk system rather than
 * introducing arbitrary colors.
 */
export const CATEGORIES: CategoryMeta[] = [
  {
    id: "ROBOTICS",
    label: "ROBOTICS",
    short: "ROBO",
    accent: "--acc-cyan",
    description: "Robot platforms, humanoids, manipulation, locomotion, robot companies.",
    keywords: [
      "robot", "robotics", "humanoid", "manipulator", "quadruped", "legged robot",
      "cobot", "end effector", "gripper", "teleoperation", "boston dynamics",
      "unitree", "figure ai", "agility robotics", "tesla bot", "optimus",
      "ros 2", "ros2", "moveit", "locomotion", "grasping", "mobile robot", "agv", "amr",
    ],
    priority: 10,
  },
  {
    id: "EMBEDDED",
    label: "EMBEDDED",
    short: "EMBD",
    accent: "--acc-green",
    description: "Firmware, RTOS, bare-metal development, embedded toolchains.",
    keywords: [
      "embedded", "firmware", "rtos", "freertos", "zephyr", "bare metal",
      "bootloader", "device driver", "hal ", "bsp", "toolchain", "cross-compile",
      "embedded linux", "yocto", "buildroot", "jtag", "swd", "debugger probe",
    ],
    priority: 9,
  },
  {
    id: "ELECTRONICS",
    label: "ELECTRONICS",
    short: "ELEC",
    accent: "--acc-amber",
    description: "Circuits, PCB design, power electronics, analog and RF.",
    keywords: [
      "circuit", "pcb", "schematic", "kicad", "altium", "soldering", "oscilloscope",
      "power electronics", "analog", "op-amp", "opamp", "voltage regulator", "buck converter",
      "boost converter", "rf ", "antenna", "emc", "emi", "passive component", "capacitor",
      "inductor", "mosfet", "gan ", "sic ", "teardown",
    ],
    priority: 8,
  },
  {
    id: "AI",
    label: "AI",
    short: "AI",
    accent: "--acc-violet",
    description: "Machine learning, foundation models, training and inference.",
    keywords: [
      "artificial intelligence", "machine learning", "deep learning", "neural network",
      "llm", "large language model", "transformer", "foundation model", "generative ai",
      "inference", "training run", "fine-tun", "openai", "anthropic", "deepmind",
      "diffusion model", "reinforcement learning", "multimodal",
    ],
    priority: 9,
  },
  {
    id: "PHYSICAL_AI",
    label: "PHYSICAL AI",
    short: "PHYS",
    accent: "--acc-magenta",
    description: "Embodied intelligence: AI that perceives and acts in the physical world.",
    keywords: [
      "physical ai", "embodied ai", "embodied intelligence", "world model",
      "vision-language-action", "vla model", "robot foundation model", "sim-to-real",
      "isaac gr00t", "gr00t", "robot learning", "imitation learning", "behavior cloning",
      "dexterous manipulation", "digital twin",
    ],
    priority: 10,
  },
  {
    id: "SEMICONDUCTORS",
    label: "SEMICONDUCTORS",
    short: "SEMI",
    accent: "--acc-blue",
    description: "Chips, fabs, process nodes, packaging, silicon supply chain.",
    keywords: [
      "semiconductor", "chipmaker", "foundry", "tsmc", "wafer", "process node",
      "nanometer", "3nm", "2nm", "euv", "lithography", "asml", "packaging",
      "chiplet", "hbm", "die ", "fab ", "yield", "silicon", "intel", "samsung foundry",
      "gaafet", "transistor",
    ],
    priority: 8,
  },
  {
    id: "MICROCONTROLLERS",
    label: "MICROCONTROLLERS",
    short: "MCU",
    accent: "--acc-green",
    description: "MCUs and SoCs: STM32, ESP32, RP2040, Arm Cortex-M, RISC-V cores.",
    keywords: [
      "microcontroller", "mcu", "stm32", "esp32", "esp32-s3", "rp2040", "rp2350",
      "cortex-m", "atmega", "avr", "pic32", "nrf52", "nrf54", "risc-v", "arduino",
      "raspberry pi pico", "renesas ra", "psoc", "msp430",
    ],
    priority: 10,
  },
  {
    id: "FPGA",
    label: "FPGA",
    short: "FPGA",
    accent: "--acc-teal",
    description: "Programmable logic, HDL, hardware acceleration, ASIC flows.",
    keywords: [
      "fpga", "verilog", "systemverilog", "vhdl", "hdl", "bitstream", "lattice",
      "xilinx", "altera", "zynq", "yosys", "nextpnr", "asic", "rtl design",
      "high-level synthesis", "programmable logic",
    ],
    priority: 7,
  },
  {
    id: "CONTROL_SYSTEMS",
    label: "CONTROL SYSTEMS",
    short: "CTRL",
    accent: "--acc-cyan",
    description: "Feedback control, motor control, state estimation, dynamics.",
    keywords: [
      "control system", "pid", "feedback control", "state estimation", "kalman filter",
      "model predictive control", "mpc ", "servo", "motor control", "foc ",
      "field-oriented control", "bldc", "torque control", "impedance control",
      "actuator control", "closed-loop", "trajectory optimization", "inverse kinematics",
    ],
    priority: 9,
  },
  {
    id: "AUTOMATION",
    label: "AUTOMATION",
    short: "AUTO",
    accent: "--acc-amber",
    description: "Factory automation, PLCs, warehouse robotics, process control.",
    keywords: [
      "automation", "plc", "scada", "warehouse robot", "fulfillment", "assembly line",
      "manufacturing automation", "industrial robot arm", "pick and place",
      "conveyor", "opc ua", "factory floor", "lights-out factory",
    ],
    priority: 7,
  },
  {
    id: "COMPUTER_VISION",
    label: "COMPUTER VISION",
    short: "CV",
    accent: "--acc-violet",
    description: "Perception, depth, SLAM, detection, visual servoing.",
    keywords: [
      "computer vision", "object detection", "image segmentation", "slam",
      "visual odometry", "depth camera", "stereo vision", "point cloud", "lidar",
      "pose estimation", "optical flow", "visual servoing", "yolo", "image sensor pipeline",
    ],
    priority: 8,
  },
  {
    id: "SENSORS",
    label: "SENSORS",
    short: "SENS",
    accent: "--acc-teal",
    description: "Sensing elements, MEMS, IMUs, encoders, signal conditioning.",
    keywords: [
      "sensor", "imu", "accelerometer", "gyroscope", "magnetometer", "mems",
      "encoder", "load cell", "strain gauge", "tactile sensing", "force sensor",
      "proximity sensor", "time-of-flight", "tof sensor", "thermopile", "adc ",
      "signal conditioning", "torque sensor",
    ],
    priority: 8,
  },
  {
    id: "IOT",
    label: "IoT",
    short: "IOT",
    accent: "--acc-blue",
    description: "Connected devices, wireless protocols, edge connectivity.",
    keywords: [
      "iot", "internet of things", "lorawan", "zigbee", "matter protocol", "thread protocol",
      "ble ", "bluetooth low energy", "mqtt", "nb-iot", "wi-fi 6", "mesh network",
      "connected device", "smart home", "telemetry",
    ],
    priority: 6,
  },
  {
    id: "INDUSTRIAL",
    label: "INDUSTRIAL TECH",
    short: "INDL",
    accent: "--acc-amber",
    description: "Industrial systems, energy, grid, transport, heavy engineering.",
    keywords: [
      "industrial", "grid ", "power grid", "energy storage", "battery pack",
      "electric vehicle", "ev charging", "aerospace", "supply chain", "infrastructure",
      "data center power", "cooling system", "motor drive", "inverter",
    ],
    priority: 6,
  },
  {
    id: "ENGINEERING",
    label: "ENGINEERING",
    short: "ENGR",
    accent: "--acc-cyan",
    description: "Engineering practice, tooling, education, methods.",
    keywords: [
      "engineering", "engineer", "design process", "prototype", "cad ", "simulation",
      "finite element", "tolerance", "manufacturing process", "3d printing",
      "cnc ", "mechanical design", "materials science",
    ],
    priority: 6,
  },
  {
    id: "RESEARCH",
    label: "RESEARCH",
    short: "RSCH",
    accent: "--acc-magenta",
    description: "Papers, preprints, lab results, academic breakthroughs.",
    keywords: [
      "research", "paper", "preprint", "arxiv", "study finds", "researchers",
      "university", "laboratory", "peer-review", "nature ", "science journal",
      "benchmark results", "state-of-the-art",
    ],
    priority: 7,
  },
  {
    id: "OPEN_SOURCE",
    label: "OPEN SOURCE",
    short: "OSS",
    accent: "--acc-green",
    description: "Open hardware and software: licenses, releases, community tooling.",
    keywords: [
      "open source", "open-source", "open hardware", "github", "gitlab", "apache 2.0",
      "mit license", "gpl", "cern ohl", "community project", "repository release",
      "hackaday", "diy build", "maker",
    ],
    priority: 7,
  },
];

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as CategoryId[];

const CATEGORY_MAP = new Map<CategoryId, CategoryMeta>(CATEGORIES.map((c) => [c.id, c]));

export function getCategory(id: CategoryId | string | null | undefined): CategoryMeta {
  const found = id ? CATEGORY_MAP.get(id as CategoryId) : undefined;
  return found ?? CATEGORY_MAP.get("ENGINEERING")!;
}

export function isCategoryId(value: string): value is CategoryId {
  return CATEGORY_MAP.has(value as CategoryId);
}

/** Slug used in URLs, e.g. `physical-ai`. */
export function categorySlug(id: CategoryId): string {
  return id.toLowerCase().replace(/_/g, "-");
}

export function categoryFromSlug(slug: string): CategoryId | null {
  const target = slug.toUpperCase().replace(/-/g, "_");
  return isCategoryId(target) ? target : null;
}

/**
 * The category a set of articles predominantly falls into.
 *
 * Used wherever a signal has no intrinsic category of its own — a technology
 * tag, an organisation, an AI answer grounded in retrieved sources — and the
 * corpus has to be asked rather than guessed at. Ties break alphabetically so
 * the answer is deterministic.
 *
 * Returns null for an empty set: no articles is not evidence of interest in
 * anything, and recording a fallback category there would be inventing signal.
 */
export function dominantCategory(
  articles: Array<{ category: CategoryId }>,
): CategoryId | null {
  if (!articles.length) return null;
  const counts = new Map<CategoryId, number>();
  for (const article of articles) {
    counts.set(article.category, (counts.get(article.category) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

/** Default interest profile for the target user, 0–10 per category. */
export const DEFAULT_INTERESTS: Partial<Record<CategoryId, number>> = {
  ROBOTICS: 10,
  PHYSICAL_AI: 9,
  EMBEDDED: 9,
  MICROCONTROLLERS: 9,
  AI: 8,
  CONTROL_SYSTEMS: 8,
  ELECTRONICS: 7,
  COMPUTER_VISION: 7,
  SEMICONDUCTORS: 6,
  SENSORS: 6,
  OPEN_SOURCE: 6,
  RESEARCH: 6,
  AUTOMATION: 5,
  FPGA: 5,
  ENGINEERING: 4,
  IOT: 3,
  INDUSTRIAL: 3,
};

/**
 * Best-effort category inference from free text.
 *
 * Used to turn a search query into interest signal without retaining the query
 * itself: the matched categories are recorded, the text is discarded. Shares the
 * same keyword table the ingestion classifier uses, so a query and an article
 * about the same subject land in the same place.
 */
export function inferCategories(text: string, limit = 2): CategoryId[] {
  const haystack = text.toLowerCase();
  if (haystack.trim().length < 2) return [];

  const scored = CATEGORIES.map((meta) => {
    let score = 0;
    for (const keyword of meta.keywords) {
      const term = keyword.trim();
      if (!term) continue;
      // Phrases match as substrings; single words need word boundaries so a
      // short term like "gan" does not match inside "organic".
      const isPhrase = /[\s.-]/.test(term);
      const hit = isPhrase
        ? haystack.includes(term)
        : new RegExp(String.raw`\b${escapeRegex(term)}\b`).test(haystack);
      if (hit) score += isPhrase ? 2 : 1;
    }
    if (haystack.includes(meta.label.toLowerCase())) score += 3;
    return { id: meta.id, score };
  })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limit).map((entry) => entry.id);
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Maps an arXiv primary category onto the app's own taxonomy. */
export function categoryFromArxiv(primary: string): CategoryId {
  const key = primary.toLowerCase();
  if (key.startsWith("cs.ro")) return "ROBOTICS";
  if (key.startsWith("cs.cv")) return "COMPUTER_VISION";
  if (key.startsWith("eess.sy") || key.startsWith("eess.sp")) return "CONTROL_SYSTEMS";
  if (key.startsWith("cs.ai") || key.startsWith("cs.lg") || key.startsWith("stat.ml")) return "AI";
  if (key.startsWith("cs.ar") || key.startsWith("cs.et")) return "SEMICONDUCTORS";
  return "RESEARCH";
}
