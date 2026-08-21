import type { CategoryId } from "@/lib/types";

/**
 * Curated engineering knowledge graph.
 *
 * Serves three consumers:
 *  1. TECHNOLOGY MAP — the node tree and its edges are rendered directly.
 *  2. LEARNING MODE — when no AI provider is configured, guides are assembled
 *     from these prerequisite/learning chains rather than invented.
 *  3. Article matching — `keywords` link live articles to a technology node.
 *
 * Depth is deliberate: an EE student should be able to click ROBOTICS and land
 * on a concrete path down to STM32 and back up to PHYSICAL AI.
 */
export interface TechNode {
  id: string;
  label: string;
  parent: string | null;
  category: CategoryId;
  blurb: string;
  /** Lowercase terms used to attach live articles to this node. */
  keywords: string[];
  /** Node ids that should be understood first. */
  prerequisites: string[];
  /** Ordered, concrete study steps. */
  learn: string[];
  /** Hardware you would actually buy to work on this. */
  components: string[];
  /** Buildable projects that exercise the node. */
  projects: string[];
  /** Companies and labs active here — surfaced on the node detail panel. */
  organizations: string[];
}

export const TECH_NODES: TechNode[] = [
  {
    id: "ai",
    label: "ARTIFICIAL INTELLIGENCE",
    parent: null,
    category: "AI",
    blurb:
      "Systems that learn functions from data instead of having them specified. The root of the modern robotics stack.",
    keywords: ["artificial intelligence", "machine learning", "deep learning", "neural network"],
    prerequisites: ["linear-algebra-note"],
    learn: [
      "Linear algebra: matrices, eigenvectors, least squares",
      "Probability: distributions, Bayes rule, expectation",
      "Gradient descent and backpropagation from scratch",
      "Train a small classifier in PyTorch end to end",
      "Read a modern architecture paper and reimplement one block",
    ],
    components: ["Any GPU or a Colab notebook"],
    projects: ["Train an MNIST classifier without a framework", "Fine-tune a small vision model on your own photos"],
    organizations: ["NVIDIA", "Google DeepMind", "OpenAI", "Meta AI"],
  },
  {
    id: "physical-ai",
    label: "PHYSICAL AI",
    parent: "ai",
    category: "PHYSICAL_AI",
    blurb:
      "AI that closes the loop with the physical world: perception in, actuation out, under real-time and safety constraints.",
    keywords: ["physical ai", "embodied ai", "world model", "vision-language-action", "robot foundation model"],
    prerequisites: ["ai", "robotics"],
    learn: [
      "Understand the perception → policy → control decomposition",
      "Study imitation learning and behavior cloning",
      "Learn what the sim-to-real gap is and how domain randomization addresses it",
      "Run a policy in Isaac Sim or MuJoCo, then deploy it to real hardware",
      "Measure latency budgets: a policy is useless if it misses the control deadline",
    ],
    components: ["Jetson Orin Nano", "RGB-D camera", "A small manipulator or mobile base"],
    projects: [
      "Collect teleoperation demonstrations and train a behavior-cloning policy",
      "Benchmark the same policy in simulation and on hardware, and quantify the gap",
    ],
    organizations: ["NVIDIA", "Figure AI", "Physical Intelligence", "Google DeepMind", "Tesla"],
  },
  {
    id: "robotics",
    label: "ROBOTICS",
    parent: "physical-ai",
    category: "ROBOTICS",
    blurb:
      "Integration discipline: mechanisms, sensing, control and software combined into a machine that acts in the world.",
    keywords: ["robot", "robotics", "manipulator", "mobile robot", "humanoid"],
    prerequisites: ["control-systems", "embedded-systems"],
    learn: [
      "Rigid body transforms, homogeneous matrices, quaternions",
      "Forward and inverse kinematics for a serial arm",
      "Jacobians and velocity/force relationships",
      "Robot dynamics and why torque control differs from position control",
      "ROS 2 nodes, topics, services, actions and TF",
    ],
    components: ["Raspberry Pi 5 or Jetson", "Servo or BLDC actuators", "IMU", "Depth camera"],
    projects: [
      "Build a 3-DoF arm and solve its inverse kinematics",
      "Make a differential-drive robot that navigates with ROS 2 Nav2",
    ],
    organizations: ["Boston Dynamics", "Unitree", "Agility Robotics", "ABB", "FANUC", "KUKA"],
  },
  {
    id: "humanoid-robotics",
    label: "HUMANOID ROBOTICS",
    parent: "robotics",
    category: "ROBOTICS",
    blurb:
      "Bipedal, human-form robots. The hardest integration problem in the field: high DoF, unstable dynamics, tight power budgets.",
    keywords: ["humanoid", "bipedal", "optimus", "figure", "whole-body control"],
    prerequisites: ["robotics", "control-systems", "actuators"],
    learn: [
      "Zero moment point and capture point theory",
      "Whole-body control and hierarchical QP formulations",
      "Contact scheduling and gait generation",
      "Series elastic vs. quasi-direct-drive actuation trade-offs",
      "State estimation for floating-base systems",
    ],
    components: ["High torque-density BLDC actuators", "Harmonic or planetary reducers", "Force/torque sensors"],
    projects: [
      "Simulate a planar biped and implement a linear inverted pendulum walking controller",
      "Build a single leg with two actuated joints and achieve stable hopping",
    ],
    organizations: ["Figure AI", "Tesla", "Boston Dynamics", "Agility Robotics", "Unitree", "Apptronik"],
  },
  {
    id: "manipulation",
    label: "MANIPULATION",
    parent: "robotics",
    category: "ROBOTICS",
    blurb: "Grasping and moving objects — contact-rich, hard to model, and the main target of robot learning.",
    keywords: ["manipulation", "grasping", "gripper", "dexterous", "end effector", "pick and place"],
    prerequisites: ["robotics", "computer-vision", "control-systems"],
    learn: [
      "Grasp quality metrics and force closure",
      "Impedance and admittance control for contact tasks",
      "Visual servoing: image-based vs. position-based",
      "Learning from demonstration for contact-rich assembly",
    ],
    components: ["Parallel-jaw gripper", "Force/torque sensor", "Wrist camera"],
    projects: ["Peg-in-hole insertion with force feedback", "Vision-guided pick and place with a suction gripper"],
    organizations: ["Robotiq", "Schunk", "Google DeepMind", "Physical Intelligence"],
  },
  {
    id: "computer-vision",
    label: "COMPUTER VISION",
    parent: "physical-ai",
    category: "COMPUTER_VISION",
    blurb: "Turning pixels into geometry and semantics — where a robot's world model starts.",
    keywords: ["computer vision", "object detection", "segmentation", "depth", "camera", "perception"],
    prerequisites: ["ai"],
    learn: [
      "Camera model, intrinsics, extrinsics and calibration",
      "Feature detection, matching and epipolar geometry",
      "CNNs and vision transformers for detection and segmentation",
      "Depth from stereo, structured light and time of flight",
      "Real-time inference: quantization, batching, and pipeline latency",
    ],
    components: ["USB or MIPI camera", "Intel RealSense or OAK-D", "Jetson or a laptop GPU"],
    projects: ["Calibrate a camera and measure real distances", "Run a detector at 30 FPS on an edge device"],
    organizations: ["Intel", "Luxonis", "NVIDIA", "Stereolabs"],
  },
  {
    id: "slam",
    label: "SLAM",
    parent: "computer-vision",
    category: "COMPUTER_VISION",
    blurb: "Simultaneous localization and mapping: building a map while tracking your pose inside it.",
    keywords: ["slam", "visual odometry", "mapping", "localization", "loop closure", "point cloud"],
    prerequisites: ["computer-vision", "sensors", "state-estimation"],
    learn: [
      "Pose graph optimization and bundle adjustment",
      "Visual-inertial odometry and why IMU fusion is essential",
      "Loop closure detection and drift correction",
      "Occupancy grids vs. signed distance fields",
    ],
    components: ["Stereo or RGB-D camera", "IMU", "2D LiDAR"],
    projects: ["Run ORB-SLAM3 on your own footage", "Build a 2D mapping robot with a cheap LiDAR and ROS 2"],
    organizations: ["Slamcore", "Ouster", "Velodyne", "Intel"],
  },
  {
    id: "control-systems",
    label: "CONTROL SYSTEMS",
    parent: "robotics",
    category: "CONTROL_SYSTEMS",
    blurb: "Making a physical system track a reference despite disturbance, delay and model error.",
    keywords: ["control", "pid", "feedback", "controller", "stability", "closed-loop"],
    prerequisites: ["signals-note"],
    learn: [
      "Laplace transforms, transfer functions, poles and zeros",
      "PID: what each term does and how to tune it properly",
      "Stability margins, Bode and Nyquist analysis",
      "State-space representation, controllability, LQR",
      "Discretization: sample rate, aliasing and zero-order hold effects",
    ],
    components: ["Motor + encoder test rig", "Oscilloscope or logic analyzer"],
    projects: ["Tune a PID speed controller on a DC motor and plot the step response", "Balance an inverted pendulum"],
    organizations: ["MathWorks", "dSPACE", "Siemens"],
  },
  {
    id: "motor-control",
    label: "MOTOR CONTROL",
    parent: "control-systems",
    category: "CONTROL_SYSTEMS",
    blurb: "Commutating and regulating electric machines — the layer where robotics meets power electronics.",
    keywords: ["motor control", "foc", "field-oriented", "bldc", "pmsm", "commutation", "torque control"],
    prerequisites: ["control-systems", "power-electronics", "sensors"],
    learn: [
      "DC, BLDC and PMSM machine fundamentals",
      "Clarke and Park transforms — the core of field-oriented control",
      "Current loop design and PWM generation with dead time",
      "Rotor position sensing: hall sensors, encoders, sensorless observers",
      "Torque, velocity and position cascade loop tuning",
    ],
    components: ["BLDC motor", "3-phase inverter board (e.g. SimpleFOC shield, ODrive)", "AS5047 magnetic encoder", "STM32 or ESP32"],
    projects: [
      "Implement FOC on an STM32 driving a gimbal motor",
      "Build a backdrivable robotic joint with torque control",
    ],
    organizations: ["Texas Instruments", "STMicroelectronics", "ODrive Robotics", "Infineon"],
  },
  {
    id: "state-estimation",
    label: "STATE ESTIMATION",
    parent: "control-systems",
    category: "CONTROL_SYSTEMS",
    blurb: "Recovering the true state of a system from noisy, partial and delayed measurements.",
    keywords: ["kalman", "estimation", "sensor fusion", "observer", "filter", "ekf"],
    prerequisites: ["control-systems", "sensors"],
    learn: [
      "Complementary filters — the cheapest useful fusion",
      "The Kalman filter derived from least squares",
      "Extended and unscented variants for nonlinear systems",
      "Tuning process and measurement noise covariances in practice",
      "Handling asynchronous and dropped sensor updates",
    ],
    components: ["IMU (MPU-6050 or BMI270)", "Magnetometer", "Wheel encoders"],
    projects: ["Fuse accelerometer and gyro into a stable attitude estimate", "Dead-reckoning odometry with an EKF"],
    organizations: ["Bosch Sensortec", "TDK InvenSense", "Analog Devices"],
  },
  {
    id: "actuators",
    label: "ACTUATORS",
    parent: "robotics",
    category: "SENSORS",
    blurb: "The output stage: converting electrical energy into controlled motion and force.",
    keywords: ["actuator", "motor", "servo", "gearbox", "harmonic drive", "transmission", "torque density"],
    prerequisites: ["motor-control"],
    learn: [
      "Torque density, thermal limits and duty cycle",
      "Gear reduction: planetary, cycloidal, harmonic — backlash vs. efficiency",
      "Backdrivability and why it matters for safe contact",
      "Series elastic actuation and force sensing through deflection",
      "Thermal modelling: most actuators are limited by heat, not by torque",
    ],
    components: ["Gimbal or hobby BLDC motor", "Planetary gearbox", "Magnetic encoder", "Motor driver"],
    projects: ["Build a quasi-direct-drive joint module", "Characterize a motor's torque-speed curve on a dyno"],
    organizations: ["Harmonic Drive", "maxon", "T-Motor", "MyActuator"],
  },
  {
    id: "sensors",
    label: "SENSORS",
    parent: "robotics",
    category: "SENSORS",
    blurb: "The input stage: transducing physical quantities into signals a processor can use.",
    keywords: ["sensor", "imu", "encoder", "lidar", "force sensor", "tactile", "mems", "adc"],
    prerequisites: ["electronics"],
    learn: [
      "Transducer principles: resistive, capacitive, inductive, optical",
      "Signal conditioning: amplification, filtering, shielding",
      "ADC fundamentals: resolution, sampling rate, aliasing, ENOB",
      "Noise, drift, hysteresis and calibration",
      "Digital sensor buses: I2C, SPI, and when each breaks down",
    ],
    components: ["IMU breakout", "Magnetic rotary encoder", "Load cell + HX711", "Time-of-flight sensor"],
    projects: ["Build a torque sensor from a strain gauge and characterize its drift", "Log IMU noise and compute Allan variance"],
    organizations: ["Bosch Sensortec", "STMicroelectronics", "TDK InvenSense", "ams OSRAM"],
  },
  {
    id: "embedded-systems",
    label: "EMBEDDED SYSTEMS",
    parent: "robotics",
    category: "EMBEDDED",
    blurb:
      "Software running directly on hardware under real-time, memory and power constraints. The spine of every robot.",
    keywords: ["embedded", "firmware", "rtos", "bare metal", "driver", "interrupt", "bootloader"],
    prerequisites: ["electronics", "c-programming-note"],
    learn: [
      "C fundamentals: pointers, memory layout, volatile, alignment",
      "Bare-metal register programming — write a GPIO driver without a HAL",
      "Interrupts, priorities and what is safe inside an ISR",
      "DMA and why polling wastes your power budget",
      "RTOS concepts: tasks, priorities, mutexes, priority inversion",
      "Debugging with SWD/JTAG, not printf",
    ],
    components: ["STM32 Nucleo or Blackpill board", "ST-Link or J-Link debugger", "Logic analyzer", "Multimeter"],
    projects: [
      "Blink an LED with direct register writes, no library",
      "Write a UART driver with a ring buffer and DMA",
      "Port a task to FreeRTOS or Zephyr and measure jitter",
    ],
    organizations: ["STMicroelectronics", "NXP", "Renesas", "Zephyr Project"],
  },
  {
    id: "mcu",
    label: "MICROCONTROLLERS",
    parent: "embedded-systems",
    category: "MICROCONTROLLERS",
    blurb: "Single-chip computers with integrated peripherals — where deterministic control loops actually run.",
    keywords: ["microcontroller", "mcu", "cortex-m", "peripheral", "gpio", "timer", "adc"],
    prerequisites: ["embedded-systems"],
    learn: [
      "Arm Cortex-M architecture: core registers, NVIC, SysTick",
      "Clock trees, PLLs and why your timer is not the frequency you think",
      "Timer peripherals: PWM generation, input capture, encoder mode",
      "Communication peripherals: UART, SPI, I2C, CAN",
      "Low-power modes and measuring real current draw",
    ],
    components: ["STM32 Nucleo", "ESP32-S3 devkit", "Raspberry Pi Pico (RP2350)"],
    projects: ["Generate complementary PWM with dead time for a half-bridge", "Read a quadrature encoder in hardware timer mode"],
    organizations: ["STMicroelectronics", "Espressif", "Raspberry Pi", "Microchip", "Nordic Semiconductor"],
  },
  {
    id: "stm32",
    label: "STM32",
    parent: "mcu",
    category: "MICROCONTROLLERS",
    blurb:
      "The Arm Cortex-M family that dominates motor control and robotics firmware. Deep peripheral set, excellent tooling.",
    keywords: ["stm32", "cubemx", "hal", "nucleo", "stm32g4", "stm32h7", "stm32f4"],
    prerequisites: ["mcu"],
    learn: [
      "Pick your line: F4 general purpose, G4 for motor control, H7 for performance",
      "STM32CubeMX for pin/clock configuration, then read the generated code",
      "The advanced-control timer (TIM1/TIM8) for 3-phase PWM",
      "ADC injected conversions synchronized to PWM for current sampling",
      "CORDIC and FMAC accelerators on the G4 for FOC math",
    ],
    components: ["NUCLEO-G431RB", "B-G431B-ESC1 motor control kit", "ST-Link V3"],
    projects: ["Run FOC on a G4 using the ST motor control SDK, then rewrite the current loop yourself"],
    organizations: ["STMicroelectronics"],
  },
  {
    id: "fpga",
    label: "FPGA",
    parent: "embedded-systems",
    category: "FPGA",
    blurb: "Reconfigurable logic for genuinely parallel, cycle-deterministic work that a CPU cannot do.",
    keywords: ["fpga", "verilog", "vhdl", "hdl", "bitstream", "rtl", "lattice", "zynq"],
    prerequisites: ["digital-logic-note", "embedded-systems"],
    learn: [
      "Digital logic: combinational vs. sequential, setup/hold timing",
      "Verilog or VHDL — describe hardware, do not write a program",
      "Synthesis, place and route, and reading timing reports",
      "Clock domain crossing and why naive designs fail intermittently",
      "Soft cores and hardware/software partitioning",
    ],
    components: ["iCEBreaker or TinyFPGA", "Lattice or Xilinx dev board", "Logic analyzer"],
    projects: ["Implement a quadrature decoder in Verilog", "Build a hardware PWM generator with sub-cycle resolution"],
    organizations: ["AMD Xilinx", "Lattice Semiconductor", "Altera", "YosysHQ"],
  },
  {
    id: "edge-ai",
    label: "EDGE AI",
    parent: "embedded-systems",
    category: "AI",
    blurb: "Running inference on the device — required whenever latency, privacy or connectivity rule out a server.",
    keywords: ["edge ai", "tinyml", "on-device", "npu", "quantization", "inference", "tflite"],
    prerequisites: ["embedded-systems", "ai"],
    learn: [
      "Quantization: float32 → int8, per-tensor vs. per-channel scales",
      "Operator support: what your target NPU can and cannot accelerate",
      "Memory budgeting — models are usually SRAM-bound, not compute-bound",
      "TFLite Micro, CMSIS-NN, ExecuTorch and vendor SDKs",
      "Measuring energy per inference, not just latency",
    ],
    components: ["ESP32-S3", "STM32N6 or H7", "Coral / Hailo accelerator", "Jetson Orin Nano"],
    projects: ["Deploy a keyword spotter on a Cortex-M and measure current draw", "Run object detection on ESP32-S3 with a camera"],
    organizations: ["Arm", "Google", "Hailo", "NVIDIA", "STMicroelectronics"],
  },
  {
    id: "ros",
    label: "ROS 2",
    parent: "robotics",
    category: "ROBOTICS",
    blurb: "The middleware and ecosystem most robotics software is built on: DDS transport, node graph, standard tooling.",
    keywords: ["ros", "ros 2", "rclcpp", "rclpy", "nav2", "moveit", "dds", "rviz", "gazebo"],
    prerequisites: ["robotics", "linux-note"],
    learn: [
      "Nodes, topics, services, actions, parameters",
      "TF2 and the transform tree — the source of most beginner bugs",
      "Launch files and composition for real deployments",
      "QoS profiles and what they do on a lossy link",
      "Nav2 for navigation, MoveIt 2 for manipulation, ros2_control for hardware",
    ],
    components: ["Ubuntu machine or container", "A robot or Gazebo simulation"],
    projects: ["Write a publisher/subscriber pair in both C++ and Python", "Bring up a simulated robot in Nav2 and tune the local planner"],
    organizations: ["Open Robotics", "Intrinsic", "PickNik", "Canonical"],
  },
  {
    id: "electronics",
    label: "ELECTRONICS",
    parent: "embedded-systems",
    category: "ELECTRONICS",
    blurb: "Circuits: the physical substrate everything else runs on.",
    keywords: ["circuit", "pcb", "analog", "resistor", "capacitor", "op-amp", "schematic", "layout"],
    prerequisites: [],
    learn: [
      "Ohm's law, KVL/KCL, Thevenin equivalents",
      "RC/RL transients and frequency response",
      "Diodes, BJTs, MOSFETs and their switching behaviour",
      "Op-amp circuits: amplification, filtering, comparators",
      "PCB layout: ground planes, decoupling, return paths",
    ],
    components: ["Breadboard and jumpers", "Bench PSU", "Multimeter", "Oscilloscope", "Soldering iron"],
    projects: ["Design and order a 2-layer breakout board in KiCad", "Build a linear regulator and measure its load regulation"],
    organizations: ["Analog Devices", "Texas Instruments", "KiCad"],
  },
  {
    id: "power-electronics",
    label: "POWER ELECTRONICS",
    parent: "electronics",
    category: "ELECTRONICS",
    blurb: "Converting and switching electrical power efficiently — the hard, high-stakes end of analog design.",
    keywords: ["power electronics", "converter", "inverter", "buck", "boost", "gan", "sic", "mosfet", "gate driver"],
    prerequisites: ["electronics"],
    learn: [
      "Buck, boost and buck-boost topologies with waveform analysis",
      "Switching losses vs. conduction losses",
      "Gate driver design, dead time and shoot-through",
      "Magnetics: inductor selection, saturation, core loss",
      "Layout for high di/dt: loop area is everything",
      "Wide-bandgap devices (GaN, SiC) and their EMI consequences",
    ],
    components: ["Half-bridge eval board", "Gate driver IC", "Current probe", "Differential probe"],
    projects: ["Build a synchronous buck converter and measure efficiency vs. load", "Drive a BLDC with a 3-phase inverter"],
    organizations: ["Infineon", "Texas Instruments", "onsemi", "Navitas"],
  },
  {
    id: "semiconductors",
    label: "SEMICONDUCTORS",
    parent: "electronics",
    category: "SEMICONDUCTORS",
    blurb: "How the devices themselves are made — process nodes, packaging, and the economics that shape what you can buy.",
    keywords: ["semiconductor", "foundry", "wafer", "transistor", "lithography", "packaging", "chiplet", "nm"],
    prerequisites: ["electronics"],
    learn: [
      "PN junctions, MOS capacitors and MOSFET physics",
      "CMOS fabrication flow at a block level",
      "FinFET → gate-all-around scaling and why it slowed",
      "Advanced packaging: 2.5D, 3D stacking, HBM",
      "Why interconnect resistance now limits performance more than transistors",
    ],
    components: ["(Study topic — no bench hardware required)"],
    projects: ["Trace a chip's datasheet back to its process node and package", "Compare two MCUs on the same node and explain the power difference"],
    organizations: ["TSMC", "Intel", "Samsung", "ASML", "Arm"],
  },
  {
    id: "automation",
    label: "INDUSTRIAL AUTOMATION",
    parent: "robotics",
    category: "AUTOMATION",
    blurb: "Robots and control systems deployed at production scale, where uptime and safety dominate.",
    keywords: ["automation", "plc", "scada", "industrial robot", "conveyor", "ethercat", "opc ua", "warehouse"],
    prerequisites: ["control-systems", "embedded-systems"],
    learn: [
      "PLC programming: ladder logic and structured text (IEC 61131-3)",
      "Fieldbuses: EtherCAT, PROFINET, CANopen",
      "Functional safety basics and safety-rated I/O",
      "Cell design, cycle time analysis and throughput modelling",
    ],
    components: ["A small PLC or CODESYS on a Raspberry Pi", "EtherCAT slave board"],
    projects: ["Control a conveyor and sensor with a PLC", "Drive a servo over EtherCAT from a Linux master"],
    organizations: ["Siemens", "Beckhoff", "Rockwell", "ABB", "FANUC"],
  },
  {
    id: "open-hardware",
    label: "OPEN SOURCE HARDWARE",
    parent: "electronics",
    category: "OPEN_SOURCE",
    blurb: "Designs published with their sources — the fastest way to learn from real, working engineering.",
    keywords: ["open source hardware", "open hardware", "kicad", "cern-ohl", "github", "reproducible"],
    prerequisites: ["electronics"],
    learn: [
      "Read a real open-source schematic end to end (ODrive, SimpleFOC, Prusa)",
      "Licensing: CERN-OHL variants, MIT, GPL and what they require of you",
      "Version control for hardware: what git does and does not handle",
      "Documenting a design so someone else can actually build it",
    ],
    components: ["KiCad", "A JLCPCB/PCBWay account"],
    projects: ["Fork an open motor driver, modify it, and publish your changes", "Publish your own board with full BOM and assembly notes"],
    organizations: ["OSHWA", "CERN", "SimpleFOC", "ODrive Robotics"],
  },
];

/** Pseudo-nodes referenced as prerequisites but not rendered on the map. */
export const PREREQ_NOTES: Record<string, string> = {
  "linear-algebra-note": "Linear algebra (matrices, eigenvectors, least squares)",
  "signals-note": "Signals & systems (Laplace, frequency response)",
  "c-programming-note": "C programming (pointers, memory, structs)",
  "digital-logic-note": "Digital logic (gates, flip-flops, timing)",
  "linux-note": "Linux command line and build tooling",
};

const NODE_MAP = new Map(TECH_NODES.map((n) => [n.id, n]));

export function getNode(id: string): TechNode | null {
  return NODE_MAP.get(id) ?? null;
}

export function childrenOf(id: string | null): TechNode[] {
  return TECH_NODES.filter((n) => n.parent === id);
}

/** Root-to-node path, used for breadcrumbs on the map detail panel. */
export function pathTo(id: string): TechNode[] {
  const out: TechNode[] = [];
  let current = NODE_MAP.get(id);
  const guard = new Set<string>();
  while (current && !guard.has(current.id)) {
    guard.add(current.id);
    out.unshift(current);
    current = current.parent ? NODE_MAP.get(current.parent) : undefined;
  }
  return out;
}

/** Resolves a prerequisite id to a display label, node or pseudo-node. */
export function prerequisiteLabel(id: string): string {
  return NODE_MAP.get(id)?.label ?? PREREQ_NOTES[id] ?? id;
}

/**
 * Ranks nodes by how well they match free text — used to attach an article to
 * the technology map and to seed the heuristic learning guide.
 */
export function matchNodes(text: string, limit = 3): TechNode[] {
  const haystack = text.toLowerCase();
  const scored = TECH_NODES.map((node) => {
    let score = 0;
    for (const keyword of node.keywords) {
      if (haystack.includes(keyword)) score += keyword.includes(" ") ? 3 : 2;
    }
    if (haystack.includes(node.label.toLowerCase())) score += 4;
    return { node, score };
  })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.node);
}
