import type { RoleId } from "./builds";

export type Phase = "title" | "playing" | "paused" | "levelup" | "levelclear" | "victory" | "gameover";
export type ScenarioId = "viral" | "cyber" | "friday";
export type EnemyKind = "text" | "video" | "download" | "bot" | "sqli" | "siege" | "boss";
export type WeaponId = "lb" | "fw" | "rl" | "k8s" | "gw" | "lambda" | "chaos";
export type RouteId = "standard" | "dual-prod" | "triple-prod" | "hacker-front" | "heavy-traffic" | "ddos-siege";

export interface RouteOption {
  id: RouteId;
  title: string;
  tag: string;
  accent: string;
  icon: string;
  desc: string;
  deltas: string[];
  impact: string;
}

export interface CoreNode { x: number; z: number; active: boolean; index: number }

export interface RouteModifiers {
  id: RouteId;
  title: string;
  xpMult: number;
  spawnMult: number;
  hpMult: number;
  botBias: number;
  heavyBias: number;
  extraBosses: number;
  wearMult: number;
  coresCount: number;
}
export type PassiveId = "nvme" | "cdn" | "autoscale" | "observability" | "bluegreen";
export type QualityTier = "high" | "low";

export interface ScenarioConfig {
  id: ScenarioId;
  code: string;
  title: string;
  subtitle: string;
  description: string;
  accent: string;
  difficulty: string;
  duration: number;
  rpsScale: number;
  hpScale: number;
  speedScale: number;
  diskWearScale: number;
  startWeapons: Partial<Record<WeaponId, number>>;
  featuredEnemy: EnemyKind;
}

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  tag: string;
  color: number;
  accent: number;
  hp: number;
  speed: number;
  radius: number;
  xp: number;
  payloadGb: number;
  slaDamage: number;
  contactDamage: number;
  malicious: boolean;
  scale: number;
}

export interface Enemy {
  uid: number;
  kind: EnemyKind;
  x: number;
  z: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  radius: number;
  speed: number;
  angle: number;
  spin: number;
  age: number;
  hitFlash: number;
  slow: number;
  throttle: number;
  throttleTimer: number;
  burn: number;
  burnDps: number;
  lane: number;
  waveId: number;
  bossPhase: number;
  attackTimer: number;
  bulletTimer: number;
  stun: number;
  castTime: number;
  castDuration: number;
  castDamage: number;
  castTargetX: number;
  castTargetZ: number;
  vulnTime: number;
  anchorX: number;
  anchorZ: number;
  siphonTick: number;
  siphonLabelCd: number;
  dead: boolean;
}

export interface Projectile {
  uid: number;
  x: number;
  z: number;
  px: number;
  pz: number;
  vx: number;
  vz: number;
  damage: number;
  life: number;
  maxLife: number;
  radius: number;
  pierce: number;
  team: 0 | 1;
  kind: "lb" | "pod" | "cache" | "enemy";
  color: number;
  chain: number;
  hitIds: number[];
  angle: number;
}

export interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
  gravity: number;
}

export interface Pickup {
  x: number;
  z: number;
  kind: "xp" | "ssd" | "coffee";
  value: number;
  life: number;
  age: number;
}

export interface Zone {
  x: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
  tick: number;
  level: number;
}

export interface Pulse {
  x: number;
  z: number;
  fromR: number;
  toR: number;
  life: number;
  maxLife: number;
  color: number;
}

export interface Beam {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  life: number;
  maxLife: number;
  color: number;
  width: number;
}

export interface SsdDebris {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  life: number;
}

export interface ClusterState {
  id: number;
  active: boolean;
  x: number;
  z: number;
  deployAnim: number;
  cooldown: number;
  angle: number;
  disks: number[];
  activeDisk: number;
  provisioning: number;
  provisionMax: number;
  failFlash: number;
  muzzle: number;
  moveCd: number;
  hop: number;
}

export interface WeaponHud {
  id: WeaponId;
  level: number;
  readyRatio: number;
  cluster?: {
    disks: number[];
    aliveCount: number;
    activeIndex: number;
    provisioning: boolean;
    reloadRatio: number;
    secondsLeft: number;
    clusterCount: number;
  };
}

export interface UpgradeCard {
  key: string;
  kind: "weapon" | "passive" | "protocol" | "runbook" | "tactic";
  id: string;
  title: string;
  subtitle: string;
  description: string;
  tag: string;
  level: number;
  maxLevel: number;
  accent: string;
  icon: string;
  deltas?: string[];
  impact?: string;
  synergyHint?: string;
}

export interface RunResult {
  victory: boolean;
  reason: string;
  time: number;
  kills: number;
  rejects: number;
  leaks: number;
  completedStages: number;
  finalStage: number;
  processedGb: number;
  peakRps: number;
  level: number;
  disksReplaced: number;
  clustersBuilt: number;
  roleTitle: string;
  interrupts: number;
  siphonsClosed: number;
  protocolsTaken: number;
}

export interface BestRecord {
  bestTime: number;
  bestKills: number;
  wins: number;
  bestStage?: number;
}

export interface HudSnapshot {
  phase: Phase;
  scenarioId: ScenarioId;
  time: number;
  duration: number;
  endless: boolean;
  campaignLevel: number;
  completedStages: number;
  runTime: number;
  stageKills: number;
  stageLeaks: number;
  coresCount: number;
  maxWeapons: number;
  routeTitle: string;
  routeOptions: RouteOption[];
  supplyMode: boolean;
  cardContext: "level" | "supply" | "cache";
  roleId: RoleId;
  roleTitle: string;
  runbookName: string;
  runbookShort: string;
  runbookCharges: number;
  runbookMaxCharges: number;
  runbookTimerRatio: number;
  runbookRecharge: number;
  coreShield: number;
  siphonRate: number;
  siphonCount: number;
  interrupts: number;
  protocols: string[];
  protocolTracker: Array<{ id: string; title: string; accent: string; reqs: Array<{ label: string; done: boolean }> }>;
  level: number;
  xp: number;
  xpNext: number;
  coreHp: number;
  coreMax: number;
  playerHp: number;
  playerMax: number;
  kills: number;
  rejects: number;
  processedGb: number;
  rps: number;
  peakRps: number;
  waveTitle: string;
  announcement: { id: number; title: string; subtitle: string } | null;
  boss: { name: string; hp: number; maxHp: number; castRatio: number } | null;
  weapons: WeaponHud[];
  passives: Partial<Record<PassiveId, number>>;
  leaks: number;
  streak: number;
  overclock: number;
  hotSwapCd: number;
  hotSwapMax: number;
  activeSsdPct: number;
  upgradeNote: { id: number; title: string; detail: string } | null;
  dashCd: number;
  dashMax: number;
  rebuildCd: number;
  rebuildMax: number;
  cards: UpgradeCard[];
  rerollsLeft: number;
  result: RunResult | null;
  muted: boolean;
  shake: boolean;
  quality: QualityTier;
  best: Record<ScenarioId, BestRecord>;
  perf: { fps: number; calls: number; triangles: number; enemies: number };
}
