import type { Article, CategoryId, ResearchPaper } from "@/lib/types";
import { hashString } from "@/lib/utils";

/**
 * DEMO CORPUS.
 *
 * Every record here has `is_demo: true` and is rendered with a DEMO badge. These
 * are illustrative engineering scenarios written for development and screenshots
 * — they are NOT real news and are never presented as such. `url` points at the
 * publication's real homepage rather than a fabricated deep link.
 *
 * The in-process store discards this seed entirely the first time a real
 * ingestion run adds articles, so demo and live records are never mixed.
 */

interface DemoSeed {
  title: string;
  source_id: string;
  source_name: string;
  url: string;
  category: CategoryId;
  description: string;
  content: string;
  tags: string[];
  importance: number;
  hoursAgo: number;
  author?: string;
}

const DEMO_SEEDS: DemoSeed[] = [
  {
    title: "Sample: humanoid actuator module pairs quasi-direct-drive gearing with on-joint FOC control",
    source_id: "the-robot-report",
    source_name: "The Robot Report",
    url: "https://www.therobotreport.com",
    category: "ROBOTICS",
    description:
      "An illustrative demo record describing a joint module that integrates a BLDC motor, planetary reducer, dual encoders and a field-oriented control loop running on the joint itself.",
    content:
      "This is sample data used for local development. The scenario: a humanoid joint module combines a high-torque-density BLDC motor with a low-ratio planetary reducer (quasi-direct-drive), which keeps reflected inertia low enough for force control without a dedicated torque sensor. Two encoders are used — one on the motor rotor for commutation, one on the output shaft for backlash compensation. Field-oriented control runs at 20 kHz on an STM32G4 co-located with the motor, and the module reports joint state over CAN FD at 1 kHz. The engineering interest is in the control-bandwidth trade-off: higher gear ratios raise torque but degrade backdrivability and transparency, which matters for contact-rich manipulation.",
    tags: ["HUMANOID", "ACTUATORS", "FOC", "BLDC", "CAN FD", "STM32"],
    importance: 94,
    hoursAgo: 2,
  },
  {
    title: "Sample: edge inference SoC claims 40 TOPS at 8 W for on-robot vision-language-action models",
    source_id: "nvidia-developer",
    source_name: "NVIDIA Developer",
    url: "https://developer.nvidia.com/blog/",
    category: "PHYSICAL_AI",
    description:
      "Demo record covering an edge accelerator positioned for running VLA policies on-board rather than streaming perception to a server.",
    content:
      "Sample data for local development. The scenario describes an edge module targeting embodied policies: a GPU-class inference block plus a dedicated vision pipeline, sharing LPDDR5 with the application processor. The design point is running a vision-language-action model at 10–30 Hz on the robot, which removes the network round trip from the control loop. Key engineering constraints are memory bandwidth (VLA models are bandwidth-bound, not FLOP-bound), thermal envelope inside a sealed robot chassis, and deterministic latency — a policy that occasionally takes 200 ms is unusable for contact control even if its average is 30 ms.",
    tags: ["EDGE AI", "VLA", "INFERENCE", "PHYSICAL AI", "SOC"],
    importance: 91,
    hoursAgo: 5,
  },
  {
    title: "Sample: open-source RISC-V motor control core released under CERN-OHL",
    source_id: "hackaday",
    source_name: "Hackaday",
    url: "https://hackaday.com",
    category: "OPEN_SOURCE",
    description:
      "Demo record about an open hardware motor controller with a RISC-V soft core handling commutation on an FPGA fabric.",
    content:
      "Sample data for local development. The scenario: a motor controller design published under CERN-OHL-S, pairing a small RISC-V soft core with hardware FOC blocks synthesized onto a low-cost FPGA. The Park and Clarke transforms run as fixed-function logic while the soft core handles supervisory control and CAN messaging. This split is a recurring embedded pattern — put the deterministic inner loop in hardware, keep the mutable outer loop in software.",
    tags: ["OPEN HARDWARE", "RISC-V", "FPGA", "FOC", "CERN-OHL"],
    importance: 82,
    hoursAgo: 8,
  },
  {
    title: "Sample: STM32 family adds a Cortex-M55 part with Helium DSP extensions for TinyML",
    source_id: "st-blog",
    source_name: "STMicroelectronics",
    url: "https://blog.st.com",
    category: "MICROCONTROLLERS",
    description:
      "Demo record on an MCU line targeting always-on sensor inference within a milliwatt-class power budget.",
    content:
      "Sample data for local development. The scenario covers an MCU using Arm's Helium (MVE) vector extensions to accelerate int8 inference without a separate NPU. For an EE student, the relevant concepts are quantization (float32 to int8 with per-channel scales), the memory hierarchy (whether the model fits in TCM versus external flash determines real throughput), and duty cycling — an always-on wake-word or anomaly detector spends most of its life in a low-power state, so average current is dominated by sleep, not by inference.",
    tags: ["STM32", "CORTEX-M55", "TINYML", "HELIUM", "QUANTIZATION"],
    importance: 88,
    hoursAgo: 11,
  },
  {
    title: "Sample: ROS 2 release improves real-time executor determinism for control workloads",
    source_id: "ros-discourse",
    source_name: "ROS Discourse",
    url: "https://discourse.ros.org",
    category: "ROBOTICS",
    description:
      "Demo record describing executor and DDS QoS changes aimed at bounded latency in ROS 2 control stacks.",
    content:
      "Sample data for local development. The scenario: a ROS 2 distribution reworks the callback executor to reduce jitter for periodic control nodes, plus DDS quality-of-service defaults tuned for lossy wireless links. The engineering lesson is that ROS 2 is not itself real-time — determinism comes from the underlying RTOS or PREEMPT_RT kernel, the DDS configuration, and avoiding allocation in the hot path. Hard real-time inner loops usually stay on a microcontroller while ROS 2 handles the 100 Hz-and-slower supervisory layer.",
    tags: ["ROS 2", "REAL-TIME", "DDS", "EXECUTOR", "CONTROL"],
    importance: 86,
    hoursAgo: 14,
  },
  {
    title: "Sample: tactile skin using capacitive taxels reaches 1 kHz over a two-wire bus",
    source_id: "ieee-spectrum",
    source_name: "IEEE Spectrum",
    url: "https://spectrum.ieee.org",
    category: "SENSORS",
    description:
      "Demo record on a distributed tactile sensing array for robot manipulation with in-skin signal conditioning.",
    content:
      "Sample data for local development. The scenario describes a robot skin built from capacitive taxels, each with local analog front-end conditioning, multiplexed onto a two-wire differential bus. Distributing the ADC into the skin rather than routing analog signals back to a central board is the key move: it kills the noise pickup that makes large analog sensor arrays impractical. Relevant concepts include capacitive sensing, charge amplifiers, shielding and guard traces, bus arbitration, and the calibration drift problem across temperature.",
    tags: ["TACTILE", "SENSORS", "CAPACITIVE", "MANIPULATION", "ADC"],
    importance: 84,
    hoursAgo: 18,
  },
  {
    title: "Sample: 2 nm-class process ramps with backside power delivery",
    source_id: "semiengineering",
    source_name: "Semiconductor Engineering",
    url: "https://semiengineering.com",
    category: "SEMICONDUCTORS",
    description:
      "Demo record on gate-all-around transistors and backside power delivery networks entering volume production.",
    content:
      "Sample data for local development. The scenario covers the transition from FinFET to gate-all-around nanosheet devices alongside backside power delivery, which moves the power rails beneath the wafer so signal routing on the front side gets more room. For an EE student the useful ideas are IR drop, the interconnect resistance wall that now dominates scaling, and why packaging and chiplets increasingly matter more than raw transistor density.",
    tags: ["GAAFET", "2NM", "BACKSIDE POWER", "FOUNDRY", "PACKAGING"],
    importance: 83,
    hoursAgo: 21,
  },
  {
    title: "Sample: model predictive control runs at 500 Hz on a dual-core MCU for legged locomotion",
    source_id: "arxiv-sy",
    source_name: "arXiv eess.SY // Systems & Control",
    url: "https://arxiv.org/list/eess.SY/recent",
    category: "CONTROL_SYSTEMS",
    description:
      "Demo record on a condensed MPC formulation small enough for embedded deployment on a quadruped.",
    content:
      "Sample data for local development. The scenario: a convex MPC formulation for a quadruped, condensed so the QP has few enough variables to solve within a 2 ms budget on a Cortex-M7 pair. Concepts worth studying are the single rigid body dynamics approximation, contact scheduling, warm-starting the solver from the previous solution, and the split between a slow MPC generating reference wrenches and a fast whole-body controller tracking them.",
    tags: ["MPC", "LOCOMOTION", "QUADRUPED", "QP SOLVER", "EMBEDDED"],
    importance: 87,
    hoursAgo: 26,
  },
  {
    title: "Sample: Zephyr adds a unified sensor abstraction with per-channel streaming",
    source_id: "zephyr-project",
    source_name: "Zephyr Project",
    url: "https://www.zephyrproject.org",
    category: "EMBEDDED",
    description:
      "Demo record on an RTOS sensor subsystem redesign supporting FIFO streaming and hardware triggers.",
    content:
      "Sample data for local development. The scenario: an RTOS sensor API reworked so drivers expose hardware FIFOs and interrupt triggers directly instead of forcing synchronous polling. This matters for battery-powered devices — letting an IMU buffer 100 samples and wake the CPU once is often a 10x power win over reading every sample. Concepts: device tree bindings, driver model abstraction, DMA-backed transfers, and the latency/power trade in batching.",
    tags: ["ZEPHYR", "RTOS", "SENSORS", "DMA", "LOW POWER"],
    importance: 80,
    hoursAgo: 30,
  },
  {
    title: "Sample: monocular depth model achieves metric accuracy without a stereo rig",
    source_id: "arxiv-cv",
    source_name: "arXiv cs.CV // Vision",
    url: "https://arxiv.org/list/cs.CV/recent",
    category: "COMPUTER_VISION",
    description:
      "Demo record on metric monocular depth estimation and its implications for low-cost robot perception.",
    content:
      "Sample data for local development. The scenario describes a monocular depth network producing metric (not just relative) depth by conditioning on camera intrinsics. If robust, this reduces the bill of materials for mobile robots — one camera instead of a stereo pair or a depth sensor. The engineering caveats are the usual ones: failure on reflective and transparent surfaces, degraded accuracy at range, and the fact that a learned depth estimate has no meaningful uncertainty bound unless one is explicitly modeled.",
    tags: ["DEPTH", "MONOCULAR", "PERCEPTION", "SLAM", "ROBOT VISION"],
    importance: 79,
    hoursAgo: 34,
  },
  {
    title: "Sample: GaN half-bridge modules cut motor drive losses in compact robot joints",
    source_id: "edn",
    source_name: "EDN",
    url: "https://www.edn.com",
    category: "ELECTRONICS",
    description:
      "Demo record on wide-bandgap power devices in high-density motor drives.",
    content:
      "Sample data for local development. The scenario: GaN half-bridge modules replacing silicon MOSFETs in a joint-integrated inverter. Faster switching means smaller magnetics and lower switching loss, but the dv/dt is brutal — layout parasitics, gate loop inductance and EMI all become first-order design problems. Study points: gate driver design, dead-time optimization, thermal path to the chassis, and common-mode currents through motor bearings.",
    tags: ["GAN", "POWER ELECTRONICS", "MOTOR DRIVE", "EMI", "INVERTER"],
    importance: 81,
    hoursAgo: 39,
  },
  {
    title: "Sample: warehouse fleet moves to on-robot autonomy after latency issues with centralized planning",
    source_id: "the-robot-report",
    source_name: "The Robot Report",
    url: "https://www.therobotreport.com",
    category: "AUTOMATION",
    description:
      "Demo record on the architectural shift from fleet-server planning to distributed on-robot decision making.",
    content:
      "Sample data for local development. The scenario covers a warehouse operator moving path planning from a central server onto the robots after wireless congestion made centralized replanning unreliable at scale. The general lesson is a classic distributed-systems trade: centralized planning gives globally better routes but couples every robot to network health, while local autonomy degrades gracefully. Concepts: multi-agent path finding, traffic deadlock resolution, and designing for partial connectivity.",
    tags: ["WAREHOUSE", "AMR", "FLEET", "PATH PLANNING", "AUTONOMY"],
    importance: 76,
    hoursAgo: 44,
  },
  {
    title: "Sample: low-cost FPGA toolchain gains open-source place-and-route for a new device family",
    source_id: "hackaday",
    source_name: "Hackaday",
    url: "https://hackaday.com",
    category: "FPGA",
    description:
      "Demo record on open-source synthesis and place-and-route support expanding to another FPGA family.",
    content:
      "Sample data for local development. The scenario: an open toolchain (Yosys for synthesis, nextpnr for place and route) adding a device family, so bitstreams can be built without vendor software. This matters for reproducible builds and for teaching — students can see every stage from RTL to bitstream. Concepts: synthesis versus place-and-route, timing closure, LUT/BRAM/DSP resource budgeting.",
    tags: ["FPGA", "YOSYS", "NEXTPNR", "OPEN SOURCE", "BITSTREAM"],
    importance: 75,
    hoursAgo: 50,
  },
  {
    title: "Sample: UWB ranging module targets sub-10 cm indoor robot localization",
    source_id: "fierce-electronics",
    source_name: "Fierce Electronics",
    url: "https://www.fierceelectronics.com",
    category: "IOT",
    description:
      "Demo record on ultra-wideband time-of-flight ranging for indoor positioning where GNSS fails.",
    content:
      "Sample data for local development. The scenario describes a UWB module doing two-way time-of-flight ranging against fixed anchors. Accuracy comes from the wide bandwidth resolving multipath that narrowband RSSI methods cannot. Concepts to study: time-of-flight versus time-difference-of-arrival, clock drift compensation, anchor geometry and dilution of precision, and fusing UWB with an IMU in an EKF because raw UWB updates are slow and occasionally lost.",
    tags: ["UWB", "LOCALIZATION", "TDOA", "EKF", "INDOOR POSITIONING"],
    importance: 72,
    hoursAgo: 56,
  },
  {
    title: "Sample: benchmark suite exposes sim-to-real gap in learned manipulation policies",
    source_id: "berkeley-bair",
    source_name: "Berkeley BAIR",
    url: "https://bair.berkeley.edu/blog/",
    category: "PHYSICAL_AI",
    description:
      "Demo record on evaluating robot learning policies under real-world perturbations rather than in simulation alone.",
    content:
      "Sample data for local development. The scenario: a benchmark that runs identical manipulation tasks in simulation and on hardware, reporting the gap. Policies that score well in sim often collapse under real lighting changes, calibration error and contact dynamics that the simulator smooths over. Concepts: domain randomization, system identification, the reality gap, and why held-out real-world evaluation is the only trustworthy metric in robot learning.",
    tags: ["SIM-TO-REAL", "BENCHMARK", "MANIPULATION", "ROBOT LEARNING"],
    importance: 85,
    hoursAgo: 62,
  },
  {
    title: "Sample: single-board computer pairs an application processor with a real-time co-processor",
    source_id: "linuxgizmos",
    source_name: "LinuxGizmos",
    url: "https://linuxgizmos.com",
    category: "EMBEDDED",
    description:
      "Demo record on heterogeneous SoCs running Linux and an RTOS side by side for robot control.",
    content:
      "Sample data for local development. The scenario covers an asymmetric multiprocessing board: Cortex-A cores running Linux for perception and networking, plus Cortex-M cores running an RTOS for the deterministic control loop, communicating through shared memory and mailboxes. This is the standard architecture for serious robots. Concepts: AMP versus SMP, OpenAMP/RPMsg, cache coherency across the boundary, and boot orchestration.",
    tags: ["AMP", "RPMSG", "EMBEDDED LINUX", "RTOS", "SBC"],
    importance: 78,
    hoursAgo: 68,
  },
  {
    title: "Sample: teardown finds sensor fusion ASIC replacing three discrete parts in a consumer IMU",
    source_id: "ee-times",
    source_name: "EE Times",
    url: "https://www.eetimes.com",
    category: "ELECTRONICS",
    description:
      "Demo record on integration trends in inertial sensing packages.",
    content:
      "Sample data for local development. The scenario: a teardown showing accelerometer, gyroscope and a fusion DSP integrated into one package, with the fusion filter running on-die. Integration reduces board area and inter-chip timing skew, which is the real enemy in sensor fusion — a few hundred microseconds of misalignment between accel and gyro samples corrupts orientation estimates far more than raw noise does. Concepts: MEMS structures, bias stability, Allan variance, and complementary versus Kalman filtering.",
    tags: ["IMU", "MEMS", "SENSOR FUSION", "TEARDOWN", "ALLAN VARIANCE"],
    importance: 74,
    hoursAgo: 74,
  },
  {
    title: "Sample: grid-scale inverter firmware update improves fault ride-through behavior",
    source_id: "electronics-weekly",
    source_name: "Electronics Weekly",
    url: "https://www.electronicsweekly.com",
    category: "INDUSTRIAL",
    description:
      "Demo record on grid-forming inverter control and stability requirements for renewable-heavy grids.",
    content:
      "Sample data for local development. The scenario: grid-forming inverter control replacing grid-following behavior, so the inverter establishes voltage and frequency rather than tracking them. As synchronous generators leave the grid, so does their rotational inertia, and inverters must synthesize it. Concepts: phase-locked loops, droop control, virtual synchronous machines, and fault ride-through requirements.",
    tags: ["GRID", "INVERTER", "DROOP CONTROL", "PLL", "RENEWABLES"],
    importance: 70,
    hoursAgo: 80,
  },
];

const DEMO_PAPER_SEEDS: Array<{
  title: string;
  authors: string[];
  abstract: string;
  topics: string[];
  category: string;
  daysAgo: number;
}> = [
  {
    title: "Sample: Contact-Implicit Trajectory Optimization for Dexterous In-Hand Manipulation",
    authors: ["A. Demo", "B. Sample", "C. Placeholder"],
    abstract:
      "Sample record for local development. Describes a trajectory optimization formulation that treats contact events as complementarity constraints rather than requiring a pre-specified contact schedule, evaluated on in-hand reorientation tasks.",
    topics: ["Manipulation", "Control", "Optimization"],
    category: "cs.RO",
    daysAgo: 1,
  },
  {
    title: "Sample: Quantization-Aware Training for Sub-Milliwatt Keyword Spotting on Cortex-M",
    authors: ["D. Example", "E. Fixture"],
    abstract:
      "Sample record for local development. Studies int8 and int4 quantization-aware training for always-on audio models under a strict SRAM budget, reporting accuracy against energy per inference on microcontroller-class hardware.",
    topics: ["Embedded AI", "Machine Learning"],
    category: "cs.LG",
    daysAgo: 2,
  },
  {
    title: "Sample: Tightly-Coupled Visual-Inertial SLAM with Event Cameras Under Aggressive Motion",
    authors: ["F. Mock", "G. Stub", "H. Seed"],
    abstract:
      "Sample record for local development. Presents a visual-inertial odometry pipeline fusing event-camera streams with IMU measurements, targeting motion blur regimes where frame-based cameras fail.",
    topics: ["SLAM", "Computer Vision", "Robotics"],
    category: "cs.RO",
    daysAgo: 3,
  },
  {
    title: "Sample: Learning Compliant Assembly Policies from Force-Torque Demonstrations",
    authors: ["I. Sample", "J. Demo"],
    abstract:
      "Sample record for local development. Learns impedance parameters for peg-in-hole assembly from human kinesthetic demonstrations, comparing behavior cloning against residual reinforcement learning on real hardware.",
    topics: ["Manipulation", "Robotics", "Human-Robot Interaction"],
    category: "cs.RO",
    daysAgo: 4,
  },
  {
    title: "Sample: A Benchmark for Distribution Shift in Vision-Language-Action Robot Policies",
    authors: ["K. Placeholder", "L. Fixture", "M. Example"],
    abstract:
      "Sample record for local development. Introduces an evaluation protocol measuring how vision-language-action policies degrade under lighting, viewpoint and object-instance shift on physical robots.",
    topics: ["Robotics", "AI", "Computer Vision"],
    category: "cs.RO",
    daysAgo: 6,
  },
];

function buildArticle(seed: DemoSeed): Article {
  const publishedAt = new Date(Date.now() - seed.hoursAgo * 3600_000).toISOString();
  const id = `demo_${hashString(seed.title)}`;
  return {
    id,
    title: seed.title,
    url: seed.url,
    source_id: seed.source_id,
    source_name: seed.source_name,
    author: seed.author ?? null,
    published_at: publishedAt,
    description: seed.description,
    content: seed.content,
    image_url: null,
    category: seed.category,
    tags: seed.tags,
    importance_score: seed.importance,
    ai_summary: null,
    url_hash: hashString(`demo:${seed.title}`),
    is_demo: true,
    source_type: "RSS",
    metadata: {},
    event_id: null,
    created_at: publishedAt,
    updated_at: publishedAt,
  };
}

/** Freshly dated on each call so the demo feed never looks stale. */
export function demoArticles(): Article[] {
  return DEMO_SEEDS.map(buildArticle);
}

export function demoPapers(): ResearchPaper[] {
  return DEMO_PAPER_SEEDS.map((seed) => {
    const publishedAt = new Date(Date.now() - seed.daysAgo * 86400_000).toISOString();
    return {
      id: `demo_paper_${hashString(seed.title)}`,
      arxiv_id: `demo.${hashString(seed.title).slice(0, 8)}`,
      title: seed.title,
      authors: seed.authors,
      published_at: publishedAt,
      abstract: seed.abstract,
      topics: seed.topics,
      url: "https://arxiv.org",
      pdf_url: null,
      ai_summary: null,
      primary_category: seed.category,
      is_demo: true,
      created_at: publishedAt,
    };
  });
}
