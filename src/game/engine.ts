import { GAME_CONFIG as C, COLORS } from "./config";
import {
  ENEMY_DEFS, PASSIVE_META, SCENARIOS, WEAPON_META,
} from "./content";
import { lbStats, fwStats, rlStats, k8sStats, weaponCardNumbers, passiveCardNumbers, magnetRadius, diskWearMult, provisionMult, dashCdFor, rebuildCdFor, rebuildDmgFor, gwStats, lambdaStats, chaosStats, TIER2_UNLOCK_LEVEL, maxWeaponSlotsForStage } from "./stats";
import { ROLE_MAP, PROTOCOL_LIST, PROTOCOL_MAP, protocolEligible, protocolHintFor, protocolReqShort, protocolOwnedLevel, runbookStats, runbookModCard, RUNBOOK_MOD_IDS, RUNBOOK_MAX_LV, FIELD_TACTIC_IDS, fieldTacticCard, type RoleId, type RunbookModId, type FieldTacticId, type RunbookStats } from "./builds";
import type { AudioSystem } from "./audio";
import { Input } from "./input";
import { SeededRng } from "./rng";
import { storage } from "./storage";
import type { Beam, BestRecord, ClusterState, Enemy, EnemyKind, HudSnapshot, Particle, PassiveId, Phase, Pickup, Projectile, Pulse, QualityTier, RunResult, ScenarioId, SsdDebris, UpgradeCard, WeaponHud, WeaponId, Zone, RouteId, RouteOption, RouteModifiers, CoreNode } from "./types";

interface WeaponRuntime {
  level: number;
  timer: number;
}

interface EnemySlot {
  enemy: Enemy;
  next: number;
}

const CELL = 4;
const GRID_N = 24;
const GRID_HALF = 48;

class DensePool<T> {
  readonly active: T[] = [];
  private free: T[];

  constructor(size: number, factory: () => T) {
    this.free = [];
    for (let i = 0; i < size; i++) this.free.push(factory());
  }

  obtain(): T | null {
    const item = this.free.pop();
    if (!item) return null;
    this.active.push(item);
    return item;
  }

  releaseAt(index: number): void {
    if (index < 0 || index >= this.active.length) return;
    const removed = this.active[index];
    const last = this.active.pop()!;
    if (index < this.active.length) this.active[index] = last;
    this.free.push(removed);
  }

  clear(): void {
    while (this.active.length) this.releaseAt(this.active.length - 1);
  }
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export interface FloatText {
  active: boolean; x: number; y: number; z: number; vy: number;
  life: number; maxLife: number; text: string; color: string; scale: number;
}

export interface HazardZone {
  x: number; z: number; radius: number;
  warnTotal: number; warnLeft: number; burnLeft: number;
  damage: number; tickCd: number;
}

export interface FieldBeacon {
  id: number; x: number; z: number; radius: number;
  progress: number; required: number; life: number; maxLife: number;
}

function makeEnemy(): Enemy {
  return {
    uid: 0, kind: "text", x: 0, z: 0, vx: 0, vz: 0, hp: 1, maxHp: 1, radius: 0.6,
    speed: 1, angle: 0, spin: 0, age: 0, hitFlash: 0, slow: 0, throttle: 0,
    throttleTimer: 0, burn: 0, burnDps: 0, lane: 0, waveId: 0, bossPhase: 0,
    attackTimer: 2, bulletTimer: 2, stun: 0, castTime: 0, castDuration: 3.6, castDamage: 0,
    castTargetX: 0, castTargetZ: 0, vulnTime: 0, anchorX: 0, anchorZ: 0, siphonTick: 0, siphonLabelCd: 0, dead: false,
  };
}

export class GameEngine {
  readonly input = new Input();
  readonly enemiesPool = new DensePool<Enemy>(C.maxEnemies, makeEnemy);
  readonly projPool = new DensePool<Projectile>(C.maxProjectiles, () => ({
    uid: 0, x: 0, z: 0, px: 0, pz: 0, vx: 0, vz: 0, damage: 1, life: 0, maxLife: 1,
    radius: 0.3, pierce: 0, team: 0 as const, kind: "lb" as const, color: COLORS.cyan,
    chain: 0, hitIds: [], angle: 0,
  }));
  readonly partPool = new DensePool<Particle>(C.maxParticles, () => ({
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 1, size: 0.2, color: COLORS.cyan, gravity: 0,
  }));
  readonly pickupPool = new DensePool<Pickup>(C.maxPickups, () => ({ x: 0, z: 0, kind: "xp" as const, value: 1, life: 0, age: 0 }));
  readonly zonePool = new DensePool<Zone>(C.maxZones, () => ({ x: 0, z: 0, radius: 4, life: 0, maxLife: 1, tick: 0, level: 1 }));
  readonly pulsePool = new DensePool<Pulse>(C.maxPulses, () => ({ x: 0, z: 0, fromR: 1, toR: 6, life: 0, maxLife: 1, color: COLORS.cyan }));
  readonly beamPool = new DensePool<Beam>(C.maxBeams, () => ({ x1: 0, z1: 0, x2: 0, z2: 0, life: 0, maxLife: 0.2, color: COLORS.cyan, width: 0.16 }));
  readonly debrisPool = new DensePool<SsdDebris>(C.maxDebris, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, life: 0 }));

  readonly clusters: ClusterState[] = Array.from({ length: C.maxClusters }, (_, i) => ({
    id: i, active: false, x: 0, z: 0, deployAnim: 1, cooldown: 0, angle: 0,
    disks: Array(8).fill(100) as number[], activeDisk: 0, provisioning: 0,
    provisionMax: 4.5, failFlash: 0, muzzle: 0, moveCd: 0, hop: 0,
  }));

  phase: Phase = "title";
  scenarioId: ScenarioId = "viral";
  selectedScenario: ScenarioId = "viral";
  scenario = SCENARIOS.viral;
  time = 0;
  demoTime = 0;
  endless = false;
  level = 1;
  xp = 0;
  xpNext = 8;
  pendingLevels = 0;
  coreHp = C.coreMaxHp;
  coreMax = C.coreMaxHp;
  playerHp = C.playerMaxHp;
  playerMax = C.playerMaxHp;
  playerX = 0;
  playerZ = -10;
  playerAngle = 0;
  playerMoving = 0;
  playerInvuln = 0;
  lastHitAgo = 99;
  dashTime = 0;
  dashDirX = 0;
  dashDirZ = -1;
  dashCd = 0;
  dashCdMax = C.dashCooldown;
  rebuildCd = 0;
  rebuildCdMax = C.rebuildCooldown;
  hotSwapCd = 0;
  hotSwapMax = 4.6;
  overclock = 0;
  private lastLeakFloatAt = -10;
  campaignLevel = 1;
  completedStages = 0;
  runTime = 0;
  private killsAtStageStart = 0;
  private leaksAtStageStart = 0;
  routeModifiers: RouteModifiers = { id: "standard", title: "Основной контур", xpMult: 1, spawnMult: 1, hpMult: 1, botBias: 0, heavyBias: 0, extraBosses: 0, wearMult: 1, coresCount: 1 };
  routeOptions: RouteOption[] = [];
  supplyMode = false;
  private supplyGuarantee: WeaponId | null = null;
  private stageBossesSpawned = 0;
  readonly cores: CoreNode[] = [
    { x: 0, z: 0, active: true, index: 0 },
    { x: 13, z: 0, active: false, index: 1 },
    { x: 0, z: -17, active: false, index: 2 },
  ];
  readonly strikePool = new DensePool<{ x: number; z: number; life: number; maxLife: number; radius: number; color: number }>(24, () => ({ x: 0, z: 0, life: 0, maxLife: 0.4, radius: 4, color: 0xb98bff }));
  readonly hazardPool = new DensePool<HazardZone>(C.maxHazards, () => ({ x: 0, z: 0, radius: 3.8, warnTotal: 1.3, warnLeft: 1.3, burnLeft: 0, damage: 22, tickCd: 0 }));
  beacons: FieldBeacon[] = [];
  roleId: RoleId = (() => { const r = storage.get<RoleId>("oncall.role.v1", "network"); return ROLE_MAP[r] ? r : "network"; })();
  protocols = new Set<string>();
  runbookMods: Partial<Record<RunbookModId, number>> = {};
  runbookCharges = 2;
  runbookTimer = 0;
  runbookCasts = 0;
  coreShield = 0;
  coreShieldTimer = 0;
  throttleDebuff = 0;
  sprintTimer = 0;
  pickupSurge = 0;
  interrupts = 0;
  siphonsClosed = 0;
  siphonRate = 0;
  cardContext: "level" | "supply" | "cache" = "level";
  overtimeStacks = 0;
  provisionSeconds = 0;
  leaks = 0;
  streak = 0;
  upgradeNote: { id: number; title: string; detail: string } | null = null;
  private upgradeNoteTimer = 0;
  private upgradeNoteId = 1;
  readonly floatTexts: FloatText[] = Array.from({ length: 32 }, () => ({
    active: false, x: 0, y: 0, z: 0, vy: 0, life: 0, maxLife: 1, text: "", color: "#ffffff", scale: 1,
  }));
  private ftCursor = 0;
  private nextAmbushAt = 32;
  private diskPressureEvents = 0;

  kills = 0;
  rejects = 0;
  processedGb = 0;
  rps = 1800;
  peakRps = 0;
  disksReplaced = 0;
  clustersBuilt = 0;
  waveTitle = "УТРЕННИЙ ТРАФИК";
  announcement: { id: number; title: string; subtitle: string } | null = null;
  private announcementTimer = 0;
  private announcementId = 1;

  weapons: Partial<Record<WeaponId, WeaponRuntime>> = {};
  passives: Partial<Record<PassiveId, number>> = {};
  cards: UpgradeCard[] = [];
  rerollsLeft = 0;
  private rerollSerial = 0;
  result: RunResult | null = null;
  private savedResult = false;

  muted = false;
  shake = storage.get<boolean>("oncall.shake.v1", true);
  quality: QualityTier = storage.get<QualityTier>("oncall.quality.v1", "high") === "low" ? "low" : "high";
  best: Record<ScenarioId, BestRecord> = this.loadBest();

  fps = 60;
  drawCalls = 0;
  triangles = 0;

  private rng = new SeededRng(0x51a2026);
  private runSeed = 0x51a2026;
  private botOrbit = 0;
  private siegeTimer = 16;
  private botRouteChoices = 0;
  private siegeWaveIndex = 0;
  private hazardTimer = 4.5;
  private beaconsSpawnedThisStage = 0;
  private beaconSeq = 1;
  private bossCastAnnounceCd = 0;
  private prevOrbitAngle = 0;
  private orbitAngVel = 0;
  private prevOrbitRadius = 8.5;
  private orbitRadVel = 0;
  private castStartHp = new Map<number, number>();
  private pendingSubBlasts: Array<{ x: number; z: number; radius: number; damage: number; delay: number }> = [];
  private dashDropZone = false;
  private debugFreezeXp = false;
  private uidCounter = 1;
  private spawnTimer = 0.4;
  private spawnRateSmooth = 1;
  private eventCursor = 0;
  private waveCounter = 1;
  private fwPending = 0;
  private fwPendingTimer = 0;
  private cacheTick = 0;
  private ssdToastCd = 0;
  private hudTimer = 0;
  private gridHeads = new Int32Array(GRID_N * GRID_N);
  private gridSlots: EnemySlot[] = Array.from({ length: C.maxEnemies }, () => ({ enemy: null as unknown as Enemy, next: -1 }));
  private gridCount = 0;
  private targetScratch: Enemy[] = [];
  private eventFlags = new Uint8Array(12);
  private lastEndlessBoss = 0;
  private rafVisualTime = 0;
  private dbgShots = 0;
  private dbgHits = 0;
  private dbgLeaked = 0;

  constructor(private audio: AudioSystem, private onHud: (snapshot: HudSnapshot) => void) {
    this.gridHeads.fill(-1);
    this.muted = audio.muted;
    this.resetTitleWorld();
  }

  private loadBest(): Record<ScenarioId, BestRecord> {
    const fallback = (): Record<ScenarioId, BestRecord> => ({
      viral: { bestTime: 0, bestKills: 0, wins: 0 },
      cyber: { bestTime: 0, bestKills: 0, wins: 0 },
      friday: { bestTime: 0, bestKills: 0, wins: 0 },
    });
    const raw = storage.get<Record<ScenarioId, BestRecord>>("oncall.best.v1", fallback());
    const base = fallback();
    for (const id of ["viral", "cyber", "friday"] as ScenarioId[]) {
      const b = raw?.[id];
      if (b && Number.isFinite(b.bestTime) && Number.isFinite(b.bestKills)) {
        base[id] = {
          bestTime: Math.max(0, b.bestTime),
          bestKills: Math.max(0, Math.floor(b.bestKills)),
          wins: Math.max(0, Math.floor(b.wins || 0)),
          bestStage: Number.isFinite(b.bestStage) ? Math.max(0, Math.floor(b.bestStage!)) : 0,
        };
      }
    }
    return base;
  }

  private saveBest(victory: boolean): void {
    const b = this.best[this.scenarioId];
    b.bestTime = Math.max(b.bestTime, Math.floor(this.runTime));
    b.bestKills = Math.max(b.bestKills, this.kills);
    b.bestStage = Math.max(b.bestStage ?? 0, this.completedStages);
    if (victory) b.wins += 1;
    storage.set("oncall.best.v1", this.best);
  }

  private resetPools(): void {
    this.gridHeads.fill(-1);
    this.gridCount = 0;
    this.enemiesPool.clear();
    this.projPool.clear();
    this.partPool.clear();
    this.pickupPool.clear();
    this.zonePool.clear();
    this.pulsePool.clear();
    this.beamPool.clear();
    this.debrisPool.clear();
    this.strikePool.clear();
    this.hazardPool.clear();
    this.beacons = [];
    this.siphonRate = 0;
    this.pendingSubBlasts = [];
    this.castStartHp.clear();
    this.dashDropZone = false;
    for (const c of this.clusters) {
      c.active = false;
      c.disks.fill(100);
      c.activeDisk = 0;
      c.provisioning = 0;
      c.angle = 0;
      c.failFlash = 0;
      c.provisionMax = 4.5;
      c.deployAnim = 1;
      c.moveCd = 0;
      c.hop = 0;
    }
    for (const ft of this.floatTexts) ft.active = false;
  }

  private resetTitleWorld(): void {
    this.resetPools();
    this.playerX = 3.5;
    this.playerZ = -7;
    this.playerAngle = 0.4;
    this.coreHp = C.coreMaxHp;
    this.playerHp = C.playerMaxHp;
    this.campaignLevel = 1;
    this.botRouteChoices = 0;
    this.completedStages = 0;
    this.runTime = 0;
    this.layoutCores(1);
  }

  get duration(): number { return 105 + Math.min(20, (this.campaignLevel - 1) * 5); }

  selectScenario(id: ScenarioId): void {
    this.selectedScenario = id;
    if (this.phase === "title") {
      this.scenarioId = id;
      this.scenario = SCENARIOS[id];
      this.resetTitleWorld();
    }
    this.emitHud(true);
    this.audio.sfx("ui");
  }

  selectRole(roleId: RoleId): void {
    if (!ROLE_MAP[roleId]) return;
    this.roleId = roleId;
    storage.set("oncall.role.v1", roleId);
    this.emitHud(true);
    this.audio.sfx("ui");
  }

  startRun(id?: ScenarioId, seedOverride?: number): void {
    if (id) this.selectedScenario = id;
    this.scenarioId = this.selectedScenario;
    this.scenario = SCENARIOS[this.scenarioId];
    this.resetPools();
    this.runSeed = seedOverride ?? ((Date.now() ^ (this.scenarioId.charCodeAt(0) * 7919)) >>> 0);
    this.rng = new SeededRng(this.runSeed);
    this.uidCounter = 1;
    this.time = 0;
    this.demoTime = 0;
    for (const k of Object.keys(this.weaponReady)) this.weaponReady[k] = 1;
    this.dashDirX = 0;
    this.dashDirZ = -1;
    this.endless = false;
    this.campaignLevel = 1;
    this.botRouteChoices = 0;
    this.completedStages = 0;
    this.runTime = 0;
    this.killsAtStageStart = 0;
    this.leaksAtStageStart = 0;
    this.routeOptions = [];
    this.supplyMode = false;
    this.supplyGuarantee = null;
    this.stageBossesSpawned = 0;
    this.routeModifiers = { id: "standard", title: "Основной контур", xpMult: 1, spawnMult: 1, hpMult: 1, botBias: 0, heavyBias: 0, extraBosses: 0, wearMult: 1, coresCount: 1 };
    this.layoutCores(1);
    this.level = 1;
    this.xp = 0;
    this.xpNext = 12;
    this.pendingLevels = 0;
    this.debugFreezeXp = false;
    this.coreHp = this.coreMax = C.coreMaxHp;
    this.playerHp = this.playerMax = C.playerMaxHp;
    this.playerX = 0;
    this.playerZ = -8.8;
    this.playerAngle = 0;
    this.playerMoving = 0;
    this.playerInvuln = 1.5;
    this.lastHitAgo = 99;
    this.dashTime = 0;
    this.dashCd = 0;
    this.rebuildCd = 0;
    this.hotSwapCd = 0;
    this.overclock = 0;
    this.lastLeakFloatAt = -10;
    this.overtimeStacks = 0;
    this.protocols.clear();
    this.runbookMods = {};
    const rbInit = runbookStats({}, this.roleId, 1);
    this.runbookCharges = rbInit.maxCharges;
    this.runbookTimer = 0;
    this.runbookCasts = 0;
    this.coreShield = 0;
    this.coreShieldTimer = 0;
    this.throttleDebuff = 0;
    this.sprintTimer = 0;
    this.pickupSurge = 0;
    this.interrupts = 0;
    this.siphonsClosed = 0;
    this.siphonRate = 0;
    this.cardContext = "level";
    this.siegeTimer = 16;
    this.siegeWaveIndex = 0;
    this.hazardTimer = 9;
    this.beaconsSpawnedThisStage = 0;
    this.bossCastAnnounceCd = 6;
    this.prevOrbitAngle = Math.atan2(this.playerZ, this.playerX);
    this.orbitAngVel = 0;
    this.orbitRadVel = 0;
    this.prevOrbitRadius = Math.hypot(this.playerX, this.playerZ);
    this.provisionSeconds = 0;
    this.leaks = 0;
    this.streak = 0;
    this.upgradeNote = null;
    this.upgradeNoteTimer = 0;
    this.nextAmbushAt = 32;
    this.diskPressureEvents = 0;
    this.kills = 0;
    this.rejects = 0;
    this.dbgShots = 0;
    this.dbgHits = 0;
    this.dbgLeaked = 0;
    this.processedGb = 0;
    this.rps = 1800;
    this.peakRps = 1800;
    this.disksReplaced = 0;
    this.clustersBuilt = 0;
    this.waveTitle = "УТРЕННИЙ ТРАФИК";
    this.announcement = null;
    this.announcementTimer = 0;
    this.weapons = {};
    this.passives = {};
    for (const [k, lv] of Object.entries(this.scenario.startWeapons)) {
      if (lv) this.weapons[k as WeaponId] = { level: lv, timer: 0.25 };
    }
    const roleDef = ROLE_MAP[this.roleId] ?? ROLE_MAP.network;
    for (const [k, lv] of Object.entries(roleDef.loadout)) {
      if (!lv) continue;
      const id = k as WeaponId;
      this.weapons[id] = { level: Math.max(this.weapons[id]?.level ?? 0, lv), timer: 0.2 };
    }
    for (const [k, lv] of Object.entries(roleDef.passives)) {
      if (!lv) continue;
      const id = k as PassiveId;
      this.passives[id] = Math.max(this.passives[id] ?? 0, lv);
    }
    for (const key of ["lb", "fw", "rl", "k8s", "gw", "lambda", "chaos"] as WeaponId[]) {
      const w = this.weapons[key];
      if (w) w.timer = 0.2;
    }
    for (const c of this.clusters) {
      c.cooldown = 0.3;
      c.x = this.playerX; c.z = this.playerZ;
      c.failFlash = 0;
      c.muzzle = 0;
      c.moveCd = 0;
      c.hop = 0;
    }
    if (this.weapons.k8s) this.ensureClusters();
    this.result = null;
    this.savedResult = false;
    this.spawnTimer = 0.12;
    this.spawnRateSmooth = 2.2;
    this.spawnFan(Math.PI * 1.5, this.scenarioId === "cyber" ? "bot" : "text", 5, 1.5);
    this.spawnFan(0.15, "text", 3, 0.6);
    this.spawnFan(Math.PI - 0.15, "text", 3, 0.6);
    this.rebuildGrid();
    this.eventCursor = 0;
    this.eventFlags.fill(0);
    this.fwPending = 0;
    this.lastEndlessBoss = 0;
    this.rerollsLeft = 0;
    this.cards = [];
    this.input.clearActions();
    this.phase = "playing";
    this.announce("УРОВЕНЬ 1 · ДЕЖУРСТВО НАЧАЛОСЬ", `Удержите первый контур ${this.formatClock(this.duration)} — дальше выберите новый уровень и инструмент`);
    this.audio.startMusic();
    this.emitHud(true);
  }

  pause(): void {
    if (this.phase !== "playing") return;
    this.phase = "paused";
    this.input.clearActions();
    this.audio.sfx("ui");
    this.emitHud(true);
  }

  resume(): void {
    if (this.phase !== "paused") return;
    this.phase = "playing";
    this.input.clearActions();
    this.audio.sfx("ui");
    this.emitHud(true);
  }

  toTitle(): void {
    this.phase = "title";
    this.scenarioId = this.selectedScenario;
    this.scenario = SCENARIOS[this.scenarioId];
    this.resetTitleWorld();
    this.input.clearActions();
    this.audio.sfx("ui");
    this.emitHud(true);
  }

  private maxCoreOriginDist(): number {
    let m = 0;
    for (const c of this.cores) if (c.active) m = Math.max(m, Math.hypot(c.x, c.z));
    return m;
  }

  private spawnRingRadius(baseRadius: number): number {
    if (this.activeCoreCount() <= 1) return baseRadius;
    return Math.max(baseRadius, this.maxCoreOriginDist() + 22);
  }

  private layoutCores(count: number): void {
    const n = Math.max(1, Math.min(3, Math.round(count)));
    const layouts: Array<Array<[number, number]>> = [
      [],
      [[0, 0]],
      [[-6.75, 0], [6.75, 0]],
      [[-7.5, 4.5], [7.5, 4.5], [0, -8.5]],
    ];
    const pts = layouts[n] ?? layouts[1];
    for (let i = 0; i < this.cores.length; i++) {
      const p = pts[i] ?? pts[0];
      this.cores[i].active = i < n;
      this.cores[i].x = p[0];
      this.cores[i].z = p[1];
    }
  }

  private activeCoreCount(): number {
    let n = 0;
    for (const c of this.cores) if (c.active) n++;
    return n;
  }

  private nearestCore(x: number, z: number): { x: number; z: number; dist: number } {
    let bx = 0, bz = 0, bd = Infinity;
    for (const c of this.cores) {
      if (!c.active) continue;
      const dx = x - c.x, dz = z - c.z;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < bd) { bd = d; bx = c.x; bz = c.z; }
    }
    return { x: bx, z: bz, dist: bd };
  }

  private stageHpMult(): number { return (1 + (this.campaignLevel - 1) * 0.28) * this.routeModifiers.hpMult; }
  private stageSpawnMult(): number { return (1 + (this.campaignLevel - 1) * 0.15) * this.routeModifiers.spawnMult; }
  private stageSpeedMult(): number { return Math.min(1.32, 1 + (this.campaignLevel - 1) * 0.038); }

  continueEndless(): void {
    if (this.phase !== "victory") return;
    this.endless = true;
    this.result = null;
    this.savedResult = false;
    this.coreHp = Math.min(this.coreMax, this.coreHp + 20);
    this.playerHp = this.playerMax;
    this.playerInvuln = 3;
    // Clean arena and offer the route selection for the next endless stage.
    this.enemiesPool.clear(); this.projPool.clear(); this.zonePool.clear();
    this.hazardPool.clear(); this.beacons = []; this.siphonRate = 0;
    this.phase = "levelclear";
    this.routeOptions = this.buildRouteOptions();
    this.announce("ON-CALL ПРОДОЛЖАЕТСЯ", "Выберите следующий контур эскалации");
    this.emitHud(true);
  }

  trigger(code: string): void {
    if (this.phase === "levelup") {
      if (code === "Digit1") { this.selectCard(0); return; }
      if (code === "Digit2") { this.selectCard(1); return; }
      if (code === "Digit3") { this.selectCard(2); return; }
      if (code === "KeyR") { this.reroll(); return; }
    }
    if (this.phase === "levelclear") {
      if (code === "Digit1") { this.chooseRoute(0); return; }
      if (code === "Digit2") { this.chooseRoute(1); return; }
      if (code === "Digit3") { this.chooseRoute(2); return; }
    }
    this.input.trigger(code);
  }
  setJoystick(x: number, yScreen: number): void { this.input.setJoystick(x, yScreen); }

  toggleMute(): boolean {
    this.muted = this.audio.toggleMute();
    this.emitHud(true);
    return this.muted;
  }

  toggleShake(): boolean {
    this.shake = !this.shake;
    storage.set("oncall.shake.v1", this.shake);
    this.emitHud(true);
    return this.shake;
  }

  setQuality(q: QualityTier): void {
    this.quality = q;
    storage.set("oncall.quality.v1", q);
    this.emitHud(true);
  }

  dash(): void {
    if (this.phase !== "playing" || this.dashCd > 0) return;
    let mx = this.input.moveX;
    let mz = -this.input.moveZ;
    const len = Math.hypot(mx, mz);
    if (len > 0.1) {
      this.dashDirX = mx / len;
      this.dashDirZ = mz / len;
    } else {
      this.dashDirX = Math.sin(this.playerAngle);
      this.dashDirZ = Math.cos(this.playerAngle);
    }
    this.dashTime = C.dashDuration;
    this.dashCdMax = dashCdFor(this.passives.autoscale ?? 0);
    this.dashCd = this.dashCdMax;
    this.playerInvuln = Math.max(this.playerInvuln, C.dashDuration + 0.12);
    this.spawnPulse(this.playerX, this.playerZ, 0.4, 3.8, 0.32, COLORS.cyan);
    if (this.protocols.has("token-burst")) {
      this.detonateAllZones("РЫВОК 429");
      this.dashDropZone = true;
    }
    this.audio.sfx("dash");
  }

  hotSwap(): void {
    if (this.phase !== "playing" || this.hotSwapCd > 0) return;
    let swapped = 0;
    let relieved = 0;
    for (const c of this.clusters) {
      if (!c.active) continue;
      if (c.provisioning > 0) {
        c.provisioning = Math.max(0, c.provisioning - 3.2);
        relieved++;
        this.spawnPulse(c.x, c.z, 0.6, 3.8, 0.4, COLORS.cyan);
        if (c.provisioning <= 0) {
          c.provisioning = 0;
          c.disks.fill(100);
          c.activeDisk = 0;
          this.disksReplaced += 8;
        }
        continue;
      }
      // Put a fresh drive into the most worn live slot (usually the active one).
      let idx = c.activeDisk;
      if (c.disks[idx] >= 99) idx = c.disks.findIndex((v) => v > 0.1 && v < 99);
      if (idx >= 0 && c.disks[idx] < 99) {
        this.ejectSsd(c, c.activeDisk);
        c.disks[idx] = 100;
        c.activeDisk = idx;
        for (let i = 0; i < 8; i++) if (i !== idx && c.disks[i] > 0.1) c.disks[i] = Math.min(100, c.disks[i] + 15);
        c.failFlash = 0.3;
        swapped++;
        this.disksReplaced++;
      }
    }
    if (swapped === 0 && relieved === 0) {
      const hasDead = this.clusters.some((c) => c.active && c.disks.some((d) => d <= 0.1));
      this.spawnFloatText(this.playerX, 3.4, this.playerZ, hasDead ? "Мёртвые слоты: только NVMe" : "SSD 100%", hasDead ? "#ffb547" : "#58f5b8", 0.9);
      this.audio.sfx("ui");
      return;
    }
    this.hotSwapCd = this.hotSwapMax;
    for (const c of this.clusters) {
      if (!c.active) continue;
      c.cooldown = Math.min(c.cooldown, 0.05);
      this.spawnPulse(c.x, c.z, 0.8, 5.4, 0.36, COLORS.mint);
      this.damageArea(c.x, c.z, 4.8, 12 + (this.weapons.k8s?.level ?? 1) * 3, "cache");
    }
    this.audio.sfx("hotSwap");
    this.spawnFloatText(this.playerX, 4.4, this.playerZ, swapped > 0 ? "SSD HOT-SWAP!" : "DISK PRESSURE −3.2с", "#58f5b8", 1.1);
    this.emitHud(true);
  }

  rebuild(): void {
    if (this.phase !== "playing" || this.rebuildCd > 0) return;
    this.rebuildCdMax = rebuildCdFor(this.passives.bluegreen ?? 0);
    this.rebuildCd = this.rebuildCdMax;
    let replaced = 0;
    for (const c of this.clusters) {
      if (!c.active) continue;
      for (let i = 0; i < 8; i++) {
        if (c.disks[i] > 0.1 && c.disks[i] < 99) { c.disks[i] = Math.min(100, c.disks[i] + 30); replaced++; }
      }
      if (c.provisioning > 0) {
        c.provisioning = Math.max(0, c.provisioning - 5);
        if (c.provisioning <= 0) {
          c.provisioning = 0;
          c.disks.fill(100);
          this.disksReplaced += 4;
          replaced += 4;
        }
      }
      c.failFlash = 0;
      this.spawnPulse(c.x, c.z, 0.5, 5, 0.55, COLORS.mint);
    }
    this.disksReplaced += replaced;
    const radius = C.rebuildRadius;
    const damage = rebuildDmgFor(this.level, this.passives.bluegreen ?? 0);
    this.damageArea(this.playerX, this.playerZ, radius, damage, "rebuild");
    for (let i = 0; i < this.projPool.active.length; i++) {
      const p = this.projPool.active[i];
      if (p.team === 1 && Math.hypot(p.x - this.playerX, p.z - this.playerZ) < radius) p.life = 0;
    }
    this.spawnPulse(this.playerX, this.playerZ, 0.8, radius, 0.65, COLORS.cyan);
    this.burst(this.playerX, 0.8, this.playerZ, 34, COLORS.mint, 8, 7);
    this.audio.sfx("rebuild");
    this.toastReplenish(replaced);
  }

  private toastReplenish(replaced: number): void {
    this.announce("ROLLING RESTART", replaced > 0 ? `Восстановлено заряда SSD: +30% (${replaced} диск.) · ударная волна` : "Ударная волна Blue-Green очистила очередь");
  }

  reroll(): void {
    if (this.phase !== "levelup" || this.rerollsLeft <= 0) return;
    this.rerollsLeft -= 1;
    this.rerollSerial += 1;
    this.cards = this.buildCards(this.supplyMode, this.cardContext);
    this.audio.sfx("ui");
    this.emitHud(true);
  }

  selectCard(index: number): void {
    if (this.phase !== "levelup") return;
    const card = this.cards[index];
    if (!card) return;
    if (card.kind === "protocol") {
      this.protocols.add(card.id);
      this.announce(`ПРОТОКОЛ: ${card.title.toUpperCase()}`, card.deltas?.[0] ?? "Синергия систем активирована");
    } else if (card.kind === "runbook") {
      const m = card.id as RunbookModId;
      const prevMax = runbookStats(this.runbookMods, this.roleId, this.level).maxCharges;
      this.runbookMods[m] = Math.min(RUNBOOK_MAX_LV, (this.runbookMods[m] ?? 0) + 1);
      const st = runbookStats(this.runbookMods, this.roleId, this.level);
      if (st.maxCharges > prevMax) this.runbookCharges = st.maxCharges;
      else this.runbookCharges = Math.min(st.maxCharges, this.runbookCharges + 1);
    } else if (card.kind === "tactic") {
      this.applyTactic(card.id as FieldTacticId);
    } else if (card.kind === "weapon") {
      const id = card.id as WeaponId;
      const cur = this.weapons[id];
      if (cur) cur.level = Math.min(C.maxWeaponLevel, cur.level + 1);
      else this.weapons[id] = { level: 1, timer: 0.1 };
      if (id === "k8s") {
        this.ensureClusters();
        this.announce("K8S CLUSTER ONLINE", "Кластер развёрнут: 8 SSD на вооружении. Q — замена диска, R — Restart");
      }
    } else {
      const id = card.id as PassiveId;
      this.passives[id] = (this.passives[id] ?? 0) + 1;
      if (id === "bluegreen") this.coreHp = Math.min(this.coreMax, this.coreHp + this.coreMax * 0.08);
    }
    this.audio.sfx("rebuild");
    this.upgradeNote = {
      id: this.upgradeNoteId++,
      title: `${card.title} · Lv.${card.level}`,
      detail: card.deltas?.slice(0, 2).join(" · ") ?? card.subtitle,
    };
    this.upgradeNoteTimer = 5.5;
    this.spawnFloatText(this.playerX, 4.3, this.playerZ, `↑ ${card.title}`, card.accent, 1.2);
    this.spawnPulse(this.playerX, this.playerZ, 0.8, 6.5, 0.45, COLORS.cyan);
    this.burst(this.playerX, 1.2, this.playerZ, 26, COLORS.mint, 7, 6);
    if (card.kind === "weapon") {
      if (card.id === "lb" && this.weapons.lb) this.weapons.lb.timer = 0;
      else if (card.id === "fw" && this.weapons.fw) { this.fireFirewallPulse(1); this.weapons.fw.timer = Math.max(this.weapons.fw.timer, 0.9); }
      else if (card.id === "rl" && this.weapons.rl) { const spot = this.findDenseSpot(0); this.placeZone(spot?.x ?? this.playerX + 3, spot?.z ?? this.playerZ, this.weapons.rl.level); }
      else if (card.id === "k8s") { for (const c of this.clusters) if (c.active) c.cooldown = 0; }
      else if (card.id === "gw" && this.weapons.gw) this.weapons.gw.timer = 0;
      else if (card.id === "lambda" && this.weapons.lambda) this.weapons.lambda.timer = 0;
      else if (card.id === "chaos" && this.weapons.chaos) this.weapons.chaos.timer = 0;
    }
    if (this.pendingLevels > 0) {
      this.pendingLevels -= 1;
      this.rerollsLeft = 2;
      this.cardContext = "level";
      this.supplyMode = false;
      this.cards = this.buildCards(false, "level");
      this.emitHud(true);
      return;
    }
    this.cards = [];
    const wasSupply = this.supplyMode;
    this.supplyMode = false;
    this.supplyGuarantee = null;
    this.cardContext = "level";
    this.phase = "playing";
    this.input.clearActions();
    this.playerInvuln = Math.max(this.playerInvuln, 0.5);
    if (wasSupply) {
      this.playerInvuln = Math.max(this.playerInvuln, 2.5);
      this.announce(`УРОВЕНЬ ${this.campaignLevel} · ${this.routeModifiers.title.toUpperCase()}`, `Новый контур запущен — держитесь ${this.formatClock(this.duration)} до следующего перехода`);
      this.audio.sfx("ui");
    }
    this.emitHud(true);
  }

  private applyTactic(id: FieldTacticId): void {
    const rs = runbookStats(this.runbookMods, this.roleId, this.level);
    switch (id) {
      case "tac-sla":
        this.coreHp = Math.min(this.coreMax, this.coreHp + this.coreMax * 0.14);
        this.coreShield = Math.min(40, this.coreShield + 6);
        this.coreShieldTimer = Math.max(this.coreShieldTimer, 14);
        this.throttleDebuff = Math.max(this.throttleDebuff, 14);
        break;
      case "tac-pipeline":
        this.runbookCharges = rs.maxCharges;
        this.runbookTimer = 0;
        this.dashCd = 0;
        this.hotSwapCd = 0;
        this.playerHp = Math.min(this.playerMax, this.playerHp + 25);
        break;
      case "tac-ssd":
        if (this.weapons.k8s) {
          for (const c of this.clusters) {
            if (!c.active) continue;
            let revived = 0;
            for (let i = 0; i < 8 && revived < 2; i++) {
              if (c.disks[i] <= 0.1) { c.disks[i] = 100; revived++; this.disksReplaced++; }
            }
            for (let i = 0; i < 8; i++) if (c.disks[i] > 0.1) c.disks[i] = Math.min(100, c.disks[i] + 40);
            if (c.provisioning > 0) {
              c.provisioning = Math.max(0, c.provisioning - 5);
              if (c.provisioning <= 0) { c.provisioning = 0; c.disks.fill(100); }
            }
            if (c.disks[c.activeDisk] <= 0.1) c.activeDisk = Math.max(0, c.disks.findIndex((v) => v > 0.1));
          }
        } else {
          this.xp += 45;
          this.overclock = Math.max(this.overclock, 6);
        }
        break;
      case "tac-overclock":
        this.overclock = Math.max(this.overclock, 10);
        this.runbookTimer = Math.min(rs.recharge, this.runbookTimer + 3);
        this.hotSwapCd = Math.max(0, this.hotSwapCd - 2);
        break;
      default: {
        for (const p of this.pickupPool.active) {
          if (p.kind !== "xp") continue;
          const dx = this.playerX - p.x, dz = this.playerZ - p.z;
          const d = Math.hypot(dx, dz) || 1;
          p.x = this.playerX - (dx / d) * 0.6;
          p.z = this.playerZ - (dz / d) * 0.6;
        }
        this.sprintTimer = Math.max(this.sprintTimer, 15);
      }
    }
  }

  private openLevelUp(): void {
    this.phase = "levelup";
    this.supplyMode = false;
    this.cardContext = "level";
    this.rerollsLeft = 2;
    this.rerollSerial += 1;
    this.input.clearActions();
    this.cards = this.buildCards(false, "level");
    this.audio.sfx("levelup");
    this.emitHud(true);
  }

  private openCacheModal(): void {
    this.phase = "levelup";
    this.supplyMode = false;
    this.cardContext = "cache";
    this.rerollsLeft = 1;
    this.rerollSerial += 1;
    this.input.clearActions();
    this.cards = this.buildCards(false, "cache");
    this.audio.sfx("levelup");
    this.emitHud(true);
  }

  private weaponCardFor(id: WeaponId, owned: number, tagOverride?: string): UpgradeCard {
    const meta = WEAPON_META[id];
    const isNew = owned === 0;
    const level = owned + 1;
    const spec = weaponCardNumbers(id, owned);
    const isTier2 = (TIER2_UNLOCK_LEVEL[id] ?? 1) > 1;
    return {
      key: `w-${id}`, kind: "weapon", id, title: meta.name,
      subtitle: tagOverride ?? (isNew ? (isTier2 ? `Инструмент Уровня ${TIER2_UNLOCK_LEVEL[id]}` : "Установить систему") : `Уровень ${owned} → ${level}`),
      description: spec.desc,
      deltas: spec.deltas, impact: spec.impact,
      synergyHint: protocolHintFor("weapon", id, level, this.weapons, this.passives, this.campaignLevel, this.protocols) ?? undefined,
      tag: tagOverride ?? (isNew ? (isTier2 ? `TIER-2 · НОВЫЙ УРОВЕНЬ` : "НОВАЯ СИСТЕМА") : meta.role),
      level, maxLevel: C.maxWeaponLevel,
      accent: meta.accent, icon: meta.icon,
    };
  }

  private buildCards(isSupply = false, context: "level" | "supply" | "cache" = this.cardContext): UpgradeCard[] {
    const candidates: Array<{ card: UpgradeCard; weight: number }> = [];
    const totalOwnedWeapons = Object.keys(this.weapons).length;
    const slotCap = maxWeaponSlotsForStage(this.campaignLevel);
    const allIds: WeaponId[] = ["lb", "fw", "rl", "k8s", "gw", "lambda", "chaos"];
    for (const id of allIds) {
      const owned = this.weapons[id]?.level ?? 0;
      if (owned >= C.maxWeaponLevel) continue;
      if (owned === 0) {
        if ((TIER2_UNLOCK_LEVEL[id] ?? 1) > this.campaignLevel) continue;
        if (totalOwnedWeapons >= slotCap) continue;
      }
      const card = this.weaponCardFor(id, owned);
      const isNew = owned === 0;
      const isTier2 = (TIER2_UNLOCK_LEVEL[id] ?? 1) > 1;
      let weight = isNew ? (isTier2 ? 5.5 : (id === "k8s" ? 4.0 : 3.6)) : 7.5;
      if (card.synergyHint) weight += 2.2;
      candidates.push({ weight, card });
    }
    for (const id of Object.keys(PASSIVE_META) as PassiveId[]) {
      const owned = this.passives[id] ?? 0;
      if (owned >= C.maxPassiveLevel) continue;
      const meta = PASSIVE_META[id];
      const spec = passiveCardNumbers(id, owned);
      const hint = protocolHintFor("passive", id, owned + 1, this.weapons, this.passives, this.campaignLevel, this.protocols) ?? undefined;
      candidates.push({
        weight: (id === "bluegreen" && this.coreHp < 65 ? 7.5 : 3.0) + (hint ? 2.2 : 0),
        card: {
          key: `p-${id}`, kind: "passive", id, title: meta.name,
          subtitle: owned ? `Практика ${owned} → ${owned + 1}` : "Новая практика",
          description: spec.desc, deltas: spec.deltas, impact: spec.impact, synergyHint: hint, tag: "ПРАТИКА SRE", level: owned + 1,
          maxLevel: C.maxPassiveLevel, accent: meta.accent, icon: meta.icon,
        },
      });
    }
    for (const def of PROTOCOL_LIST) {
      if (!protocolEligible(def, this.campaignLevel, this.weapons, this.passives, this.protocols)) continue;
      candidates.push({
        weight: context === "cache" ? 28 : 11,
        card: {
          key: `proto-${def.id}`, kind: "protocol", id: def.id, title: def.title,
          subtitle: def.tag, description: def.desc, deltas: def.deltas, impact: def.impact,
          tag: "ПРОТОКОЛ СИНЕРГИИ", level: 1, maxLevel: 1, accent: def.accent, icon: def.icon,
        },
      });
    }
    for (const id of RUNBOOK_MOD_IDS) {
      const curLv = this.runbookMods[id] ?? 0;
      if (curLv >= RUNBOOK_MAX_LV) continue;
      candidates.push({
        weight: context === "cache" ? 13 : 4.8,
        card: runbookModCard(id, curLv, this.roleId, this.level),
      });
    }

    const chosen: UpgradeCard[] = [];
    const usedKeys = new Set<string>();
    let pool = candidates.slice();

    const pickWeighted = (pred: (c: UpgradeCard) => boolean): boolean => {
      const indices: number[] = [];
      let total = 0;
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i].card;
        if (usedKeys.has(c.key) || !pred(c)) continue;
        indices.push(i);
        total += pool[i].weight;
      }
      if (!indices.length) return false;
      let r = this.rng.next() * total;
      let chosenIdx = indices[0];
      for (const idx of indices) {
        r -= pool[idx].weight;
        if (r <= 0) { chosenIdx = idx; break; }
      }
      const card = pool[chosenIdx].card;
      chosen.push(card);
      usedKeys.add(card.key);
      pool = pool.filter((_, i) => i !== chosenIdx);
      return true;
    };

    if (isSupply) {
      if (this.supplyGuarantee) {
        const gId = this.supplyGuarantee;
        const gc = this.weaponCardFor(gId, this.weapons[gId]?.level ?? 0, "БОНУС ПЕРЕХОДА");
        chosen.push(gc);
        usedKeys.add(gc.key);
        pool = pool.filter((p) => p.card.key !== gc.key);
      }
      if (!pickWeighted((c) => c.kind === "protocol")) pickWeighted((c) => c.kind === "runbook");
    } else if (context === "cache") {
      if (!pickWeighted((c) => c.kind === "protocol")) pickWeighted((c) => c.kind === "runbook");
      if (!pickWeighted((c) => c.kind === "runbook")) pickWeighted((c) => c.kind === "protocol");
    } else {
      // Guaranteed protocol/runbook slot whenever any synergy is unlocked (no dead 3-identical fallbacks).
      if (this.rng.next() < 0.6) {
        if (!pickWeighted((c) => c.kind === "protocol")) pickWeighted((c) => c.kind === "runbook");
      } else {
        if (!pickWeighted((c) => c.kind === "runbook" || c.kind === "protocol")) pickWeighted((c) => c.kind === "protocol");
      }
    }

    if (!isSupply && context === "level" && !this.weapons.k8s && this.level <= 3 && chosen.length === 0 && totalOwnedWeapons < 2) {
      pickWeighted((c) => c.kind === "weapon" && c.id === "k8s");
    }
    while (chosen.length < 3 && pool.length > 0) {
      if (!pickWeighted(() => true)) break;
    }

    // Distinct tactical decisions as fallback — Overtime filler is removed permanently.
    const tacticIds = FIELD_TACTIC_IDS.slice();
    for (let i = tacticIds.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      [tacticIds[i], tacticIds[j]] = [tacticIds[j], tacticIds[i]];
    }
    const deadDisks = this.clusters.reduce((acc, c) => acc + (c.active ? c.disks.filter((d) => d <= 0.1).length : 0), 0);
    for (const tid of tacticIds) {
      if (chosen.length >= 3) break;
      if (usedKeys.has(tid)) continue;
      chosen.push(fieldTacticCard(tid, { hasK8s: Boolean(this.weapons.k8s), coreHp: this.coreHp, coreMax: this.coreMax, deadDisks }));
      usedKeys.add(tid);
    }
    return chosen.slice(0, 3);
  }

  private openSupply(): void {
    this.input.clearActions();
    this.phase = "levelup";
    this.supplyMode = true;
    this.cardContext = "supply";
    this.rerollsLeft = 1;
    this.rerollSerial += 1;
    this.cards = [];
    const slotCap = maxWeaponSlotsForStage(this.campaignLevel);
    const ownedCount = Object.keys(this.weapons).length;
    const canPick = (id: WeaponId) => {
      const lv = this.weapons[id]?.level ?? 0;
      if (lv >= C.maxWeaponLevel) return false;
      return lv > 0 || ownedCount < slotCap;
    };
    // Rotating Tier-2 supply bonus among unlocked tools (prefers unowned, no fixed script every run).
    const t2: Array<{ id: WeaponId; w: number }> = [];
    for (const id of ["gw", "lambda", "chaos"] as WeaponId[]) {
      if ((TIER2_UNLOCK_LEVEL[id] ?? 1) > this.campaignLevel) continue;
      if (!canPick(id)) continue;
      t2.push({ id, w: (this.weapons[id] ? 2 : 5) + (id === "lambda" && this.activeCoreCount() > 1 ? 2 : 0) });
    }
    this.supplyGuarantee = null;
    if (t2.length) {
      const total = t2.reduce((a, x) => a + x.w, 0);
      let r = this.rng.next() * total;
      for (const item of t2) { r -= item.w; if (r <= 0) { this.supplyGuarantee = item.id; break; } }
      if (!this.supplyGuarantee) this.supplyGuarantee = t2[0].id;
    }
    this.cards = this.buildCards(true, "supply");
    this.audio.sfx("levelup");
    this.emitHud(true);
  }

  private routeDef(id: RouteId): { opt: RouteOption; mod: RouteModifiers } {
    const defs: Record<RouteId, { opt: RouteOption; mod: RouteModifiers }> = {
      standard: {
        opt: {
          id, title: "Основной контур", tag: "СТАБИЛЬНЫЙ ВАРИАНТ", accent: "#36e4ff", icon: "network",
          desc: "Возвращаемся к защите одного центрального PROD Core. Трафик растёт за счёт базовой сложности нового уровня.",
          deltas: ["Ядер PROD: 1", "Трафик: базовый ×1.0", "Ремонт SLA: ещё +8%"],
          impact: "Меньше беготни между точками. Подходит, если SLA просел и нужно собраться.",
        },
        mod: { id, title: "Основной контур", xpMult: 1, spawnMult: 1, hpMult: 1, botBias: 0, heavyBias: 0, extraBosses: 0, wearMult: 1, coresCount: 1 },
      },
      "dual-prod": {
        opt: {
          id, title: "Два прода: Multi-Region", tag: "2 ЯДРА · РИСК / НАГРАДА", accent: "#58f5b8", icon: "layers",
          desc: "Второй независимый Prod Core на арене. Шлюзы делят атаку между двумя контурами, но SLA у них общий.",
          deltas: ["Ядер PROD: 2 (в 13,5 м друг от друга)", "Опыт с телеметрии: +30%", "Поток +14% · HP +6%"],
          impact: "LB и WAF работают только рядом с вами — придётся постоянно патрулировать между двумя прода́ми.",
        },
        mod: { id, title: "Два прода", xpMult: 1.3, spawnMult: 1.14, hpMult: 1.06, botBias: 0, heavyBias: 0, extraBosses: 0, wearMult: 1.05, coresCount: 2 },
      },
      "triple-prod": {
        opt: {
          id, title: "Три прода: Multi-Cloud", tag: "3 ЯДРА · ХАРДКОР", accent: "#ffb547", icon: "server",
          desc: "Мульти-облачная топология: три Prod Core треугольником. Трафик бьёт по самому слабому флангу.",
          deltas: ["Ядер PROD: 3", "Опыт с телеметрии: +50%", "Поток +28% · HP +12%"],
          impact: "Максимальный риск и самая быстрая прокачка. Возьмите Lambda Storm — она бьёт без привязки к вашим ногам.",
        },
        mod: { id, title: "Три прода", xpMult: 1.5, spawnMult: 1.28, hpMult: 1.12, botBias: 0, heavyBias: 0, extraBosses: 0, wearMult: 1.12, coresCount: 3 },
      },
      "hacker-front": {
        opt: {
          id, title: "Хакерский фронт", tag: "ОХОТНИКИ ЗА ВАМИ", accent: "#ff4d6d", icon: "shield",
          desc: "Атакующие концентрируются на инженере: много ботов DDoS и SQL-инъекций, которые преследуют именно вас.",
          deltas: ["Доля ботов и SQLi: +38%", "Поток запросов: +15%", "Опыт с телеметрии: +18%"],
          impact: "Один Prod Core, но за голову инженера объявлена награда. Firewall/WAF здесь на вес золота.",
        },
        mod: { id, title: "Хакерский фронт", xpMult: 1.18, spawnMult: 1.15, hpMult: 1, botBias: 0.38, heavyBias: 0, extraBosses: 0, wearMult: 1, coresCount: 1 },
      },
      "heavy-traffic": {
        opt: {
          id, title: "Шторм тяжёлых данных", tag: "ВИДЕО И АРХИВЫ", accent: "#d38bff", icon: "download",
          desc: "Массовое скачивание и 4K-стримы: тяжёлые бронированные запросы сильнее жгут диски кластеров, но роняют больше NVMe.",
          deltas: ["Доля видео и архивов: +45%", "Износ SSD в K8s: +25%", "Опыт с телеметрии: +20%"],
          impact: "Испытание для ваших SSD. Следите за Hot-Swap (Q) и подбирайте плашки NVMe с поля.",
        },
        mod: { id, title: "Шторм данных", xpMult: 1.2, spawnMult: 1.05, hpMult: 1, botBias: 0, heavyBias: 0.45, extraBosses: 0, wearMult: 1.25, coresCount: 1 },
      },
      "ddos-siege": {
        opt: {
          id, title: "Осадный DDoS", tag: "ДОП. БОССЫ P0", accent: "#e85dff", icon: "atom",
          desc: "Два дополнительных босса-инцидента P0 выходят на периметр в середине и к финалу уровня.",
          deltas: ["Дополнительные боссы: +2", "HP всех запросов: +18%", "Опыт с телеметрии: +40%"],
          impact: "Дополнительные боссы чаще кастуют P0-удары и залпы по ядрам. Закрытый босс чинит +10% SLA.",
        },
        mod: { id, title: "Осадный DDoS", xpMult: 1.4, spawnMult: 1.2, hpMult: 1.18, botBias: 0, heavyBias: 0, extraBosses: 2, wearMult: 1.05, coresCount: 1 },
      },
    };
    return defs[id];
  }

  private buildRouteOptions(): RouteOption[] {
    const nextLvl = this.campaignLevel + 1;
    // Guaranteed baseline (decline modifiers) + guaranteed multi-Prod option + one random hazard/bonus contract.
    const corePick: RouteId = nextLvl >= 3 && this.rng.next() < 0.45 ? "triple-prod" : "dual-prod";
    const hazardPool: RouteId[] = ["hacker-front", "heavy-traffic"];
    if (nextLvl >= 3) hazardPool.push("ddos-siege");
    if (corePick === "dual-prod" && nextLvl >= 3) hazardPool.push("triple-prod");
    const hazard = hazardPool[Math.floor(this.rng.next() * hazardPool.length)];
    return [this.routeDef("standard").opt, this.routeDef(corePick).opt, this.routeDef(hazard).opt];
  }

  private completeStage(): void {
    if (this.phase !== "playing") return;
    this.completedStages = Math.max(this.completedStages, this.campaignLevel);
    this.saveBest(false);
    // Clear surviving traffic cleanly (no free XP bomb on boundary).
    for (let i = 0; i < this.enemiesPool.active.length; i += 3) {
      const e = this.enemiesPool.active[i];
      this.burst(e.x, 1, e.z, 4, COLORS.mint, 4, 2);
    }
    this.enemiesPool.clear();
    this.projPool.clear();
    this.zonePool.clear();
    this.hazardPool.clear();
    this.beacons = [];
    this.siphonRate = 0;
    this.pendingSubBlasts = [];
    this.pendingLevels = 0;
    this.cards = [];
    this.rerollsLeft = 0;
    this.playerHp = Math.min(this.playerMax, this.playerHp + 25);
    this.coreHp = Math.min(this.coreMax, this.coreHp + 10);
    this.overclock = Math.max(this.overclock, 5);
    this.announcement = null;
    if (this.campaignLevel >= C.victoryStage && !this.endless) {
      this.endRun(true, `Вы устояли все ${C.victoryStage} контуров релизного цикла! Кампания выиграна — можно продолжить бесконечную эскалацию.`);
      return;
    }
    this.phase = "levelclear";
    this.supplyMode = false;
    this.routeOptions = this.buildRouteOptions();
    this.audio.sfx("levelup");
    this.emitHud(true);
  }

  chooseRoute(index: number): void {
    if (this.phase !== "levelclear") return;
    const opt = this.routeOptions[index];
    if (!opt) return;
    this.routeModifiers = this.routeDef(opt.id).mod;
    if (opt.id === "standard") this.coreHp = Math.min(this.coreMax, this.coreHp + 8);
    this.campaignLevel += 1;
    this.time = 0;
    this.eventCursor = 0;
    this.eventFlags.fill(0);
    this.stageBossesSpawned = 0;
    this.siegeTimer = 16;
    this.siegeWaveIndex = 0;
    this.hazardTimer = 5.5;
    this.beaconsSpawnedThisStage = 0;
    this.bossCastAnnounceCd = 5;
    this.hazardPool.clear();
    this.beacons = [];
    this.siphonRate = 0;
    this.spawnTimer = 0.5;
    this.spawnRateSmooth = 3;
    this.nextAmbushAt = 32;
    this.lastEndlessBoss = 0;
    this.killsAtStageStart = this.kills;
    this.leaksAtStageStart = this.leaks;
    this.layoutCores(this.routeModifiers.coresCount);
    let cx = 0, cz = 0;
    for (const c of this.cores) if (c.active) { cx += c.x; cz += c.z; }
    cx /= this.activeCoreCount(); cz /= this.activeCoreCount();
    this.playerX = this.activeCoreCount() === 1 ? 0 : cx;
    this.playerZ = this.activeCoreCount() === 1 ? -8.8 : cz;
    this.playerAngle = 0;
    this.playerInvuln = 3.5;
    for (const c of this.cores) if (c.active) this.spawnPulse(c.x, c.z, 0.6, 7, 0.6, COLORS.cyan);
    this.routeOptions = [];
    this.spawnFan(Math.PI * 1.5, this.scenarioId === "cyber" ? "bot" : "text", 5, 1.4);
    this.spawnFan(0.2, "text", 3, 0.8);
    this.rebuildGrid();
    this.openSupply();
  }

  fixedUpdate(dt: number): void {
    this.demoTime += dt;
    if (this.phase === "title") {
      this.updateTitleDemo(dt);
      return;
    }
    if (this.phase !== "playing") return;

    this.time += dt;
    this.runTime += dt;
    this.lastHitAgo += dt;
    if (this.lastHitAgo > 5 && this.playerHp < this.playerMax) {
      this.playerHp = Math.min(this.playerMax, this.playerHp + 1.3 * dt);
    }
    this.playerInvuln = Math.max(0, this.playerInvuln - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.rebuildCd = Math.max(0, this.rebuildCd - dt);
    this.hotSwapCd = Math.max(0, this.hotSwapCd - dt);
    this.overclock = Math.max(0, this.overclock - dt);
    this.coreShieldTimer = Math.max(0, this.coreShieldTimer - dt);
    if (this.coreShieldTimer <= 0) this.coreShield = 0;
    this.throttleDebuff = Math.max(0, this.throttleDebuff - dt);
    this.sprintTimer = Math.max(0, this.sprintTimer - dt);
    this.pickupSurge = Math.max(0, this.pickupSurge - dt);
    this.bossCastAnnounceCd = Math.max(0, this.bossCastAnnounceCd - dt);
    this.updateRunbook(dt);
    if (this.upgradeNoteTimer > 0) {
      this.upgradeNoteTimer -= dt;
      if (this.upgradeNoteTimer <= 0) this.upgradeNote = null;
    }
    for (const ft of this.floatTexts) {
      if (!ft.active) continue;
      ft.life -= dt;
      ft.y += ft.vy * dt;
      ft.vy *= 0.94;
      if (ft.life <= 0) ft.active = false;
    }
    if (this.announcementTimer > 0) {
      this.announcementTimer -= dt;
      if (this.announcementTimer <= 0) this.announcement = null;
    }

    if (this.input.consume("Space")) this.dash();
    if (this.input.consume("KeyR")) this.rebuild();
    if (this.input.consume("KeyQ")) this.hotSwap();
    if (this.input.consume("KeyE")) this.runbook();
    if (this.input.consume("Escape") || this.input.consume("KeyP")) {
      this.pause();
      return;
    }

    this.updatePlayer(dt);
    this.updateDirector(dt);
    if (this.phase === "playing" && this.time >= this.nextAmbushAt) {
      this.nextAmbushAt = this.time + 34;
      this.spawnPlayerAmbush();
    }
    this.updateEnemies(dt);
    this.rebuildGrid();
    this.updateZones(dt);
    this.updateClusters(dt);
    this.updateWeapons(dt);
    this.updateProjectiles(dt);
    this.checkPlayerContact();
    this.sweepDeadEnemies();
    this.updateEffects(dt);
    this.updatePickups(dt);
    if (this.phase !== "playing") return;
    this.updateHazards(dt);
    if (this.coreHp <= 0) {
      this.endRun(false, "Prod ушёл в 503: телеметрические удары и прорыв трафика сожгли SLA.");
      return;
    }
    this.updateBeacons(dt);
    if (this.phase !== "playing") return;

    const active = this.enemiesPool.active.length;
    const targetRps = (active * 1950 + this.spawnRateSmooth * 3100) * this.scenario.rpsScale * (1 + this.time * 0.0025);
    this.rps += (targetRps - this.rps) * Math.min(1, dt * 2.2);
    this.peakRps = Math.max(this.peakRps, this.rps);
    this.audio.updateMusic(dt, clamp(this.time / 220 + active / 400, 0.1, 1), true);

    if (this.coreHp <= 0) {
      this.endRun(false, "Prod ушёл в 503: SLA полностью сгорел. Трафик прорвался сквозь периметр.");
      return;
    }
    if (this.playerHp <= 0) {
      this.endRun(false, "Инженер выгорел под ручными разборами инцидента. Кластеры остались без оператора.");
      return;
    }
    if (this.time >= this.duration) {
      this.completeStage();
      return;
    }

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) {
      this.hudTimer = 0.09;
      this.emitHud(false);
    }
  }

  private updateTitleDemo(dt: number): void {
    const t = this.demoTime;
    this.playerX = Math.cos(t * 0.38) * 7.5;
    this.playerZ = Math.sin(t * 0.38) * 7.5 - 1.5;
    this.playerAngle = -t * 0.38 + Math.PI;
    this.playerMoving = 0.45;
    if (this.announcementTimer > 0) {
      this.announcementTimer -= dt;
      if (this.announcementTimer <= 0) this.announcement = null;
    }
    // Ambient traffic streams orbit and converge for the live title diorama.
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.enemiesPool.active.length < 54) {
      this.spawnTimer = 0.24;
      const kinds: EnemyKind[] = ["text", "text", "text", "video", "download", "bot"];
      const kind = kinds[this.enemiesPool.active.length % kinds.length];
      this.spawnEnemy(kind, this.rng.range(0, Math.PI * 2), 26 + this.rng.range(0, 8), 0, 0.6);
    }
    for (let i = 0; i < this.enemiesPool.active.length; i++) {
      const e = this.enemiesPool.active[i];
      e.age += dt;
      e.spin += dt * 1.8;
      const r = Math.hypot(e.x, e.z);
      const tangentX = -e.z / Math.max(1, r);
      const tangentZ = e.x / Math.max(1, r);
      const speed = e.speed * 0.72;
      e.x += ((-e.x / r) * 0.75 + tangentX * 0.66) * speed * dt;
      e.z += ((-e.z / r) * 0.75 + tangentZ * 0.66) * speed * dt;
      e.angle = Math.atan2(-e.x, -e.z);
      if (r < 5.5) {
        e.dead = true;
        this.burst(e.x, 0.8, e.z, 7, ENEMY_DEFS[e.kind].color, 4, 3);
        this.spawnPulse(0, 0, 3.2, 5.4, 0.45, COLORS.cyan);
      }
    }
    this.sweepDeadEnemies(false);
    this.updateEffects(dt);
    if (Math.floor(t * 1.4) !== Math.floor((t - dt) * 1.4)) {
      const angle = t * 0.9;
      this.spawnBeam(Math.cos(angle) * 5, Math.sin(angle) * 5, Math.cos(angle) * 15, Math.sin(angle) * 15, COLORS.cyan, 0.18);
    }
  }

  private updatePlayer(dt: number): void {
    const autoscale = this.passives.autoscale ?? 0;
    let speed = C.playerSpeed * (1 + autoscale * 0.09);
    if (this.protocols.has("cache-stampede")) speed *= 0.88;
    if (this.sprintTimer > 0) speed *= 1.15;
    let mx = this.input.moveX;
    let mz = -this.input.moveZ;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }

    if (this.dashTime > 0) {
      this.dashTime -= dt;
      this.playerX += this.dashDirX * C.dashSpeed * dt;
      this.playerZ += this.dashDirZ * C.dashSpeed * dt;
      this.playerAngle = Math.atan2(this.dashDirX, this.dashDirZ);
      this.playerMoving = 1;
      this.spawnParticle(this.playerX, 0.55, this.playerZ, -this.dashDirX * 2, 1.5, -this.dashDirZ * 2, 0.28, 0.42, COLORS.cyan, 0);
      if (this.dashTime <= 0 && this.dashDropZone) {
        this.dashDropZone = false;
        if (this.weapons.rl) this.placeZone(this.playerX, this.playerZ, this.weapons.rl.level);
      }
    } else if (len > 0.06) {
      this.playerX += mx * speed * dt;
      this.playerZ += mz * speed * dt;
      this.playerAngle = Math.atan2(mx, mz);
      this.playerMoving = Math.min(1, len);
    } else {
      this.playerMoving *= 0.85;
    }
    const r = Math.hypot(this.playerX, this.playerZ);
    if (r > C.arenaRadius - 1) {
      this.playerX *= (C.arenaRadius - 1) / r;
      this.playerZ *= (C.arenaRadius - 1) / r;
    }
    // Track polar angular velocity around nearest core for predictive trajectory telegraphs.
    const pc = this.nearestCore(this.playerX, this.playerZ);
    const ang = Math.atan2(this.playerZ - pc.z, this.playerX - pc.x);
    let da = ang - this.prevOrbitAngle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    this.orbitAngVel += (da / Math.max(0.001, dt) - this.orbitAngVel) * Math.min(1, dt * 6);
    this.orbitRadVel += ((pc.dist - this.prevOrbitRadius) / Math.max(0.001, dt) - this.orbitRadVel) * Math.min(1, dt * 6);
    this.prevOrbitAngle = ang;
    this.prevOrbitRadius = pc.dist;
    // Solid core collision against every active Prod Core.
    const minCoreDist = C.coreRadius + 0.65;
    for (const c of this.cores) {
      if (!c.active) continue;
      const dx = this.playerX - c.x, dz = this.playerZ - c.z;
      const cd = Math.hypot(dx, dz);
      if (cd < minCoreDist) {
        if (cd > 0.001) { this.playerX = c.x + (dx / cd) * minCoreDist; this.playerZ = c.z + (dz / cd) * minCoreDist; }
        else { this.playerX = c.x; this.playerZ = c.z + minCoreDist; }
      }
    }
  }

  private runbookStatsNow(): RunbookStats {
    return runbookStats(this.runbookMods, this.roleId, this.level);
  }

  private updateRunbook(dt: number): void {
    const rs = this.runbookStatsNow();
    if (this.runbookCharges < rs.maxCharges) {
      this.runbookTimer += dt;
      while (this.runbookTimer >= rs.recharge && this.runbookCharges < rs.maxCharges) {
        this.runbookTimer -= rs.recharge;
        this.runbookCharges += 1;
      }
      if (this.runbookCharges >= rs.maxCharges) this.runbookTimer = 0;
    } else {
      this.runbookTimer = 0;
    }
    for (let i = this.pendingSubBlasts.length - 1; i >= 0; i--) {
      const sb = this.pendingSubBlasts[i];
      sb.delay -= dt;
      if (sb.delay <= 0) {
        this.pendingSubBlasts.splice(i, 1);
        this.executeRunbookBlast(sb.x, sb.z, sb.radius, sb.damage, false);
      }
    }
  }

  // Manual Runbook with smart auto-aim (keyboard E / mobile button) — casting boss first, then sieges, then clusters.
  runbook(): void {
    if (this.phase !== "playing" || this.runbookCharges <= 0) return;
    const rs = this.runbookStatsNow();
    let tx = NaN, tz = NaN;
    let bestBoss: Enemy | null = null;
    let bestBossScore = -Infinity;
    for (const e of this.enemiesPool.active) {
      if (e.dead || e.kind !== "boss") continue;
      const d = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
      if (d > rs.range + 4) continue;
      const sc = (e.castTime > 0 ? 5000 : 0) + (rs.range - d) * 3;
      if (sc > bestBossScore) { bestBossScore = sc; bestBoss = e; }
    }
    if (bestBoss && (bestBoss.castTime > 0 || bestBossScore > 0)) {
      if (bestBoss.castTime > 0 || !this.findChannelingSiege(rs.range)) {
        tx = bestBoss.x; tz = bestBoss.z;
      }
    }
    if (Number.isNaN(tx)) {
      const siege = this.findChannelingSiege(rs.range);
      if (siege) { tx = siege.x; tz = siege.z; }
    }
    if (Number.isNaN(tx)) {
      const spot = this.findDenseSpot(0);
      tx = spot?.x ?? this.playerX + Math.sin(this.playerAngle) * 8;
      tz = spot?.z ?? this.playerZ + Math.cos(this.playerAngle) * 8;
    }
    this.castRunbook(tx, tz);
  }

  private findChannelingSiege(maxDist: number): Enemy | null {
    let best: Enemy | null = null;
    let bestD = maxDist;
    for (const e of this.enemiesPool.active) {
      if (e.dead || e.kind !== "siege") continue;
      const d = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
      if (d > bestD) continue;
      const channeling = Math.hypot(e.x - e.anchorX, e.z - e.anchorZ) < 1.6 && e.stun <= 0;
      const scoreD = channeling ? d : d + 7;
      if (scoreD < bestD) { bestD = scoreD; best = e; }
    }
    return best;
  }

  // Aimed manual Runbook cast at world coordinates (clamped to skill range).
  castRunbook(tx: number, tz: number): boolean {
    if (this.phase !== "playing" || this.runbookCharges <= 0) return false;
    const rs = this.runbookStatsNow();
    let dx = tx - this.playerX, dz = tz - this.playerZ;
    const dist = Math.hypot(dx, dz);
    if (dist > rs.range) { dx *= rs.range / dist; dz *= rs.range / dist; }
    let bx = this.playerX + dx, bz = this.playerZ + dz;
    const ar = Math.hypot(bx, bz);
    if (ar > C.arenaRadius - 2) { bx *= (C.arenaRadius - 2) / ar; bz *= (C.arenaRadius - 2) / ar; }

    this.runbookCharges -= 1;
    this.runbookCasts += 1;
    if (this.runbookCharges < rs.maxCharges - 1 || this.runbookTimer <= 0) this.runbookTimer = 0;
    this.executeRunbookBlast(bx, bz, rs.radius, rs.damage, true);

    for (let i = 0; i < rs.subBlasts; i++) {
      const a = (i / Math.max(1, rs.subBlasts)) * Math.PI * 2 + this.runbookCasts * 0.7;
      const r = rs.radius * 0.95;
      this.pendingSubBlasts.push({
        x: bx + Math.cos(a) * r, z: bz + Math.sin(a) * r,
        radius: rs.radius * 0.74, damage: rs.damage * 0.62, delay: 0.16 * (i + 1),
      });
    }
    this.emitHud(true);
    return true;
  }

  private executeRunbookBlast(bx: number, bz: number, radius: number, damage: number, primary: boolean): void {
    const rs = this.runbookStatsNow();
    const role = ROLE_MAP[this.roleId] ?? ROLE_MAP.network;
    const roleColor = this.roleId === "firefighter" ? 0xff6b35 : this.roleId === "network" ? 0x36e4ff : 0x58f5b8;
    const nearCore = this.nearestCore(bx, bz).dist <= rs.shieldRadius;

    this.spawnStrikeVisual(bx, bz, radius, roleColor);
    this.spawnPulse(bx, bz, 0.6, radius, 0.45, roleColor);
    this.burst(bx, 1.2, bz, primary ? 34 : 18, roleColor, 9, 6);

    for (const e of this.enemiesPool.active) {
      if (e.dead) continue;
      const d = Math.hypot(e.x - bx, e.z - bz);
      if (d > radius + e.radius) continue;
      let dmg = damage;
      if (e.kind === "siege") dmg *= 1.85;
      if (nearCore === false) dmg *= rs.farDamageMult;
      this.dealDamage(e, dmg, false, false, "runbook");
      if (!e.dead) {
        e.stun = Math.max(e.stun, e.kind === "boss" ? 0.5 : e.kind === "siege" ? 3.4 : 1.8);
        if (role.runbookKind === "fire" || (this.roleId === "firefighter")) {
          e.burn = Math.max(e.burn, 4.5);
          e.burnDps = Math.max(e.burnDps, 22 + this.level * 1.4);
        }
      }
      if (e.kind === "boss" && e.castTime > 0 && !e.dead) this.interruptBoss(e, true);
    }

    if (role.runbookKind === "chain") {
      const targets: Enemy[] = [];
      for (const e of this.enemiesPool.active) {
        if (e.dead || targets.length >= 5) continue;
        if (Math.hypot(e.x - bx, e.z - bz) <= radius + 7.5) targets.push(e);
      }
      let lx = bx, lz = bz;
      for (const t of targets) {
        this.spawnBeam(lx, lz, t.x, t.z, 0x36e4ff, 0.3, 0.3);
        this.dealDamage(t, damage * 0.55, false, false, "runbook");
        if (!t.dead) t.stun = Math.max(t.stun, 1.1);
        lx = t.x; lz = t.z;
      }
    } else if (role.runbookKind === "shrapnel") {
      const count = 12;
      const baseA = this.playerAngle + this.runbookCasts * 0.37;
      for (let i = 0; i < count; i++) {
        const a = baseA + (i / count) * Math.PI * 2;
        this.spawnProjectile(bx + Math.sin(a) * 0.8, bz + Math.cos(a) * 0.8, Math.sin(a) * 29, Math.cos(a) * 29, damage * 0.34, "lb", 0x58f5b8, 3, 0, 0.85, 0.5);
      }
    }

    if (rs.shieldPct > 0 && nearCore) {
      this.coreShield = Math.min(40, this.coreShield + rs.shieldPct);
      this.coreShieldTimer = 14;
      this.spawnFloatText(bx, 5.5, bz, `ЩИТ +${rs.shieldPct}% SLA`, "#58f5b8", 1.3);
      this.spawnPulse(bx, bz, radius, radius + 3, 0.6, COLORS.mint);
    }
    // Clear enemy bullets caught in the blast.
    for (const p of this.projPool.active) {
      if (p.team === 1 && Math.hypot(p.x - bx, p.z - bz) < radius + 3) p.life = 0;
    }
    this.audio.sfx("runbook");
  }

  private interruptBoss(e: Enemy, byRunbook: boolean): void {
    if (e.kind !== "boss" || e.dead) return;
    const wasCasting = e.castTime > 0;
    e.castTime = 0;
    e.stun = Math.max(e.stun, byRunbook ? 2.2 : 1.5);
    e.vulnTime = Math.max(e.vulnTime, byRunbook ? 4.5 : 3.2);
    e.attackTimer = Math.max(e.attackTimer, 6.5);
    this.castStartHp.delete(e.uid);
    if (wasCasting) {
      this.interrupts += 1;
      this.spawnFloatText(e.x, 5.2, e.z, "CAST ПРЕРВАН!", "#58f5b8", 1.5);
      this.spawnPulse(e.x, e.z, 1, 8, 0.5, COLORS.mint);
      this.burst(e.x, 2, e.z, 26, COLORS.mint, 8, 5);
      this.audio.sfx("siphon");
    }
  }

  private applyCoreDamage(amount: number): void {
    let rem = amount;
    if (this.coreShield > 0) {
      const absorbed = Math.min(this.coreShield, rem);
      this.coreShield -= absorbed;
      rem -= absorbed;
      if (absorbed > 0.2) this.spawnFloatText(this.cores[0].x, 7.4, this.cores[0].z, `Щит −${absorbed.toFixed(0)}`, "#58f5b8", 0.9);
    }
    this.coreHp = Math.max(0, this.coreHp - rem);
  }

  private updateHazards(dt: number): void {
    for (let i = this.hazardPool.active.length - 1; i >= 0; i--) {
      const h = this.hazardPool.active[i];
      if (h.warnLeft > 0) {
        h.warnLeft -= dt;
        if (h.warnLeft <= 0) {
          h.warnLeft = 0;
          h.burnLeft = 3.0;
          h.tickCd = 0;
          if (Math.hypot(this.playerX - h.x, this.playerZ - h.z) < h.radius && this.playerInvuln <= 0) {
            this.hurtPlayer(h.damage);
          }
          this.spawnPulse(h.x, h.z, h.radius * 0.3, h.radius, 0.4, COLORS.red);
          this.burst(h.x, 0.8, h.z, 24, COLORS.orange, 8, 7);
          this.audio.sfx("limiter");
          for (const c of this.clusters) {
            if (c.active && Math.hypot(c.x - h.x, c.z - h.z) < h.radius + 1.5) {
              this.drainClusterDisk(c, 14, this.weapons.k8s?.level ?? 1);
            }
          }
        }
        continue;
      }
      h.burnLeft -= dt;
      h.tickCd -= dt;
      if (h.tickCd <= 0) {
        h.tickCd = 0.45;
        if (Math.hypot(this.playerX - h.x, this.playerZ - h.z) < h.radius && this.playerInvuln <= 0) {
          this.hurtPlayer(h.damage * 0.12);
        }
        for (const c of this.clusters) {
          if (c.active && Math.hypot(c.x - h.x, c.z - h.z) < h.radius) this.drainClusterDisk(c, 2.2, this.weapons.k8s?.level ?? 1);
        }
      }
      if (h.burnLeft <= 0) this.hazardPool.releaseAt(i);
    }
  }

  private spawnPredictiveHazard(): void {
    const h = this.hazardPool.obtain();
    if (!h) return;
    const pc = this.nearestCore(this.playerX, this.playerZ);
    const warn = Math.max(1.2, 1.7 - (this.campaignLevel - 1) * 0.1);
    const a0 = Math.atan2(this.playerZ - pc.z, this.playerX - pc.x);
    const a1 = a0 + clamp(this.orbitAngVel, -2.4, 2.4) * warn * 0.95;
    const r1 = clamp(pc.dist + clamp(this.orbitRadVel, -12, 12) * warn * 0.7, C.coreRadius + 1.2, C.arenaRadius - 4);
    let x = pc.x + Math.cos(a1) * r1;
    let z = pc.z + Math.sin(a1) * r1;
    // Small random scatter so repeated identical motion can't fully trivialise it.
    x += this.rng.range(-1.1, 1.1);
    z += this.rng.range(-1.1, 1.1);
    const ar = Math.hypot(x, z);
    if (ar > C.arenaRadius - 2.5) { x *= (C.arenaRadius - 2.5) / ar; z *= (C.arenaRadius - 2.5) / ar; }
    h.x = x; h.z = z;
    h.radius = 3.25 + (this.campaignLevel >= 4 ? 0.3 : 0);
    h.warnTotal = warn; h.warnLeft = warn; h.burnLeft = 0;
    h.damage = 13 + this.campaignLevel * 2.1;
    h.tickCd = 0;
  }

  private updateBeacons(dt: number): void {
    for (let i = this.beacons.length - 1; i >= 0; i--) {
      const b = this.beacons[i];
      b.life -= dt;
      const d = Math.hypot(this.playerX - b.x, this.playerZ - b.z);
      if (d <= b.radius) {
        b.progress += dt;
        if (Math.floor(b.progress * 4) !== Math.floor((b.progress - dt) * 4)) {
          this.spawnPulse(b.x, b.z, b.radius * 0.4, b.radius, 0.35, COLORS.cyan);
        }
      } else {
        b.progress = Math.max(0, b.progress - dt * 0.75);
      }
      if (b.progress >= b.required) {
        this.beacons.splice(i, 1);
        this.spawnFloatText(b.x, 4.2, b.z, "PATCH CACHE ВЗЯТ!", "#58f5b8", 1.3);
        this.burst(b.x, 1.2, b.z, 28, COLORS.cyan, 7, 5);
        this.openCacheModal();
        return;
      }
      if (b.life <= 0) {
        this.beacons.splice(i, 1);
        this.burst(b.x, 1, b.z, 10, COLORS.cyan, 3, 3);
      }
    }
  }

  private spawnPlayerAmbush(): void {
    const count = Math.min(26, 6 + Math.floor(this.time / 22) + (this.campaignLevel - 1) * 2);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + this.rng.range(-0.1, 0.1);
      const r = this.rng.range(13, 15.5);
      const kind: EnemyKind = this.time > 55 && i % 3 === 0 ? "sqli" : "bot";
      const e = this.spawnEnemy(kind, a, r, i % 6, 1);
      if (!e) break;
      let px = this.playerX + Math.cos(a) * r;
      let pz = this.playerZ + Math.sin(a) * r;
      const pr = Math.hypot(px, pz);
      if (pr > C.arenaRadius - 2) { px *= (C.arenaRadius - 2) / pr; pz *= (C.arenaRadius - 2) / pr; }
      e.x = px; e.z = pz;
      e.slow = 0.3;
      this.spawnPulse(px, pz, 0.3, 1.8, 0.55, COLORS.red);
    }
    this.announce("БОТНЕТ НАВЕДЁН НА ВАС", `${count} вредоносных запроса идут лично на инженера — смените позицию`);
    this.audio.sfx("limiter");
  }

  private spawnFloatText(x: number, y: number, z: number, text: string, color: string, scale = 1): void {
    const ft = this.floatTexts[this.ftCursor];
    this.ftCursor = (this.ftCursor + 1) % this.floatTexts.length;
    ft.active = true;
    ft.x = x; ft.y = y; ft.z = z;
    ft.vy = 3.6;
    ft.maxLife = ft.life = scale > 1.05 ? 1.05 : 0.72;
    ft.text = text;
    ft.color = color;
    ft.scale = scale;
  }

  private updateDirector(dt: number): void {
    const t = this.time;
    const dur = this.duration;
    const frac = t / dur;
    this.waveTitle = frac < 0.14 ? "УТРЕННИЙ ТРАФИК" : frac < 0.36 ? "ОРГАНИЧЕСКИЙ РОСТ" : frac < 0.58 ? "ВИРУСНЫЙ ПИК" : frac < 0.8 ? "ПЕРЕГРУЗ ПЕРИМЕТРА" : "ФИНАЛЬНЫЙ ШТУРМ";

    const milestones = [
      [8, "ПЕРВЫЙ ПИК RPS", "Внешний мир заметил релиз — держите периметр"],
      [20, "4K LIVE ТРАНСЛЯЦИЯ", "Видеопакеты тяжелее текста — нужен CDN или огонь"],
      [44, "СКАЧИВАНИЕ АРХИВОВ", "Бронированные архивы бьют больно по SLA"],
      [74, "DDOS БОТНЕТ", "Вредоносный трафик: Firewall/WAF бьёт его ×2.3"],
      [106, "SQL-ИНЪЕКЦИЯ", "SQLi виляет и идёт прямо к базе — Rate Limiter ловит их"],
      [142, "РЕТВИТ ОТ ИНФЛЮЕНСЕРА", "Плотный смешанный поток со всех шести шлюзов"],
      [168, "P0: MONOLITH 500", "На периметре монолит с незакрытым инцидентом"],
      [196, "ПРЕДРЕЛИЗНЫЙ ХАОС", "Все типы нагрузки одновременно"],
      [218, "ФИНАЛЬНЫЙ ROOT CAUSE", "Продержитесь до конца таймера — последний рывок"],
    ] as const;
    while (this.eventCursor < milestones.length && t >= milestones[this.eventCursor][0] * (dur / 240)) {
      const idx = this.eventCursor++;
      this.announce(milestones[idx][1], milestones[idx][2]);
      this.runScriptedEvent(idx);
    }

    if (this.routeModifiers.extraBosses > this.stageBossesSpawned) {
      const bossFracs = [0.52, 0.76, 0.64, 0.86];
      const f = bossFracs[this.stageBossesSpawned % bossFracs.length];
      if (t >= dur * f) {
        this.stageBossesSpawned++;
        this.spawnBoss(this.stageBossesSpawned % 2 === 0 ? "ROOT CAUSE" : "MONOLITH 500");
        this.audio.sfx("boss");
      }
    }

    const interval = Math.max(0.13, 1.08 - frac * 0.55) / (this.scenario.rpsScale * this.stageSpawnMult());
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer += interval;
      const batch = Math.min(11, 1 + Math.floor(frac * 2.2) + Math.floor((this.campaignLevel - 1) / 2));
      this.spawnRateSmooth += (batch / Math.max(0.2, interval) - this.spawnRateSmooth) * 0.15;
      for (let b = 0; b < batch; b++) {
        if (this.enemiesPool.active.length >= C.maxEnemies - 20) break;
        const kind = this.pickSpawnKind(t);
        const lane = this.rng.int(0, 5);
        const baseAngle = (lane / 6) * Math.PI * 2 + (this.scenarioId === "cyber" ? 0.52 : 0);
        const angle = baseAngle + this.rng.range(-0.24, 0.24);
        this.spawnEnemy(kind, angle, C.spawnRadius + this.rng.range(-1.5, 3), lane, this.rng.range(0.8, 1.35));
      }
    }

    // Siege siphon squads: anchor outside melee and drain SLA until killed or stunned by Runbook.
    this.siegeTimer -= dt;
    if (this.siegeTimer <= 0) {
      this.siegeTimer = Math.max(20, 34 - (this.campaignLevel - 1) * 2);
      this.siegeWaveIndex += 1;
      const squadCap = this.campaignLevel <= 1 ? 2 : this.campaignLevel <= 3 ? 3 : 4;
      const baseSquad = this.campaignLevel === 1 ? 1 : 2 + Math.floor((this.campaignLevel - 2) / 2);
      const count = Math.min(squadCap, baseSquad + (this.siegeWaveIndex >= 3 ? 1 : 0));
      const baseAngle = this.rng.range(0, Math.PI * 2);
      let spawned = 0;
      for (let s = 0; s < count; s++) {
        const a = baseAngle + (s - (count - 1) / 2) * 0.36;
        if (this.spawnEnemy("siege", a, 34, s % 6, 1)) spawned++;
      }
      if (spawned > 0) {
        this.announce(this.siegeWaveIndex === 1 ? "ОСАДНЫЕ СИФОНЫ SLA!" : `ВОЛНА СИФОНОВ ×${spawned}`, "Узлы на периметре качают SLA — подойдите и убейте или бросьте Runbook (E / клик)");
        this.audio.sfx("boss");
      }
    }

    // Predictive incident strikes: punish fixed trajectories (straight or circular) and linger on the ground.
    this.hazardTimer -= dt;
    if (this.hazardTimer <= 0) {
      this.hazardTimer = Math.max(2.4, 4.3 - (this.campaignLevel - 1) * 0.35);
      this.spawnPredictiveHazard();
      if (this.campaignLevel >= 2 || this.time > 72) this.spawnPredictiveHazard();
      if (this.campaignLevel >= 4 && this.time > 35) this.spawnPredictiveHazard();
    }

    // Field Patch Caches: stand inside ring to earn a build-defining modal choice mid-stage.
    const beaconFracs = [0.30, 0.68];
    if (this.beaconsSpawnedThisStage < beaconFracs.length && t >= dur * beaconFracs[this.beaconsSpawnedThisStage]) {
      this.beaconsSpawnedThisStage += 1;
      if (this.beacons.length < 3) {
        const a = this.rng.range(0, Math.PI * 2);
        const r = this.rng.range(12, 16.5);
        let bx = Math.cos(a) * r, bz = Math.sin(a) * r;
        const bc = this.cores.find((c) => c.active) ?? this.cores[0];
        bx += bc.x * 0.5; bz += bc.z * 0.5;
        const br = Math.hypot(bx, bz);
        if (br > C.arenaRadius - 6) { bx *= (C.arenaRadius - 6) / br; bz *= (C.arenaRadius - 6) / br; }
        this.beacons.push({ id: this.beaconSeq++, x: bx, z: bz, radius: 3.8, progress: 0, required: 1.5, life: 23, maxLife: 23 });
        this.announce("PATCH CACHE НА ПОЛЕ", "Встаньте в бирюзовое кольцо на 1.5с — получите выбор протокола или Runbook");
      }
    }
  }

  private pickSpawnKind(t: number): EnemyKind {
    const tt = t * (110 / this.duration);
    const m = this.routeModifiers;
    const weights: Array<[EnemyKind, number]> = [];
    const s = this.scenarioId;
    if (s === "cyber") {
      weights.push(["bot", tt < 20 ? 55 : 38], ["sqli", tt < 50 ? 22 : 30], ["text", 20], ["video", tt < 40 ? 4 : 10], ["download", tt < 55 ? 2 : 7]);
    } else if (s === "friday") {
      weights.push(["download", 30], ["video", 26], ["text", 22], ["bot", 12], ["sqli", 10]);
    } else if (tt < 18) {
      weights.push(["text", 100]);
    } else if (tt < 34) {
      weights.push(["text", 88], ["bot", 12]);
    } else if (tt < 70) {
      weights.push(["text", 56], ["video", 24], ["download", 20]);
    } else if (tt < 110) {
      weights.push(["text", 40], ["video", 21], ["download", 16], ["bot", 23]);
    } else {
      weights.push(["text", 30], ["video", 19], ["download", 15], ["bot", 20], ["sqli", 16]);
    }
    const extraW: Array<[EnemyKind, number]> = [];
    for (const [kind, w] of weights) {
      let mult = 1;
      if (kind === "bot" || kind === "sqli") mult += m.botBias * 2.2;
      if (kind === "video" || kind === "download") mult += m.heavyBias * 2.0;
      extraW.push([kind, w * mult]);
    }
    const total = extraW.reduce((a, kv) => a + kv[1], 0);
    let r = this.rng.next() * total;
    for (const [kind, w] of extraW) { r -= w; if (r <= 0) return kind; }
    return extraW[0][0];
  }

  private runScriptedEvent(index: number): void {
    const angles = [0.3, 1.34, 2.4, 3.44, 4.5, 5.56];
    switch (index) {
      case 0:
        this.spawnFan(0, "text", 9, 0.65);
        break;
      case 1:
        this.spawnFan(2.2, "video", this.scenarioId === "viral" ? 8 : 6, 1.2);
        break;
      case 2:
        this.spawnFan(4.1, "download", 5, 0.95);
        this.spawnFan(4.4, "text", 12, 1.8);
        break;
      case 3:
        this.spawnRing(this.scenarioId === "cyber" ? 24 : 18, "bot", 31, 0.24);
        this.audio.sfx("boss");
        break;
      case 4:
        this.spawnFan(0.8, "sqli", 9, 0.85);
        this.spawnFan(3.9, "sqli", 9, 0.85);
        break;
      case 5: {
        const perGate = this.campaignLevel === 1 ? 3 : 7;
        for (let g = 0; g < 6; g++) {
          this.spawnFan(angles[g], g % 3 === 0 ? "video" : g % 3 === 1 ? "download" : "text", perGate, 0.65);
        }
        break;
      }
      case 6:
        this.spawnBoss("MONOLITH 500");
        this.audio.sfx("boss");
        break;
      case 7:
        for (let g = 0; g < 6; g++) {
          const kinds: EnemyKind[] = ["bot", "video", "sqli", "download", "text", "bot"];
          this.spawnFan(angles[g] + 0.2, kinds[g], 7, 0.72);
        }
        break;
      case 8:
        if (this.campaignLevel === 1) {
          this.spawnRing(12, "text", 32, 0.2);
          break;
        }
        this.spawnBoss("ROOT CAUSE");
        this.spawnRing(20, "bot", 32, 0.1);
        this.audio.sfx("boss");
        break;
    }
  }

  private spawnFan(centerAngle: number, kind: EnemyKind, count: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      if (this.enemiesPool.active.length >= C.maxEnemies) break;
      const u = count <= 1 ? 0 : i / (count - 1) - 0.5;
      const lane = Math.floor(((centerAngle / (Math.PI * 2)) * 6 + 6) % 6);
      this.spawnEnemy(kind, centerAngle + u * spread + this.rng.range(-0.04, 0.04), C.spawnRadius + this.rng.range(-1, 2), lane, this.rng.range(0.92, 1.12));
    }
  }

  private spawnRing(count: number, kind: EnemyKind, radius: number, offset: number): void {
    for (let i = 0; i < count; i++) {
      if (this.enemiesPool.active.length >= C.maxEnemies) break;
      const a = offset + (i / count) * Math.PI * 2;
      this.spawnEnemy(kind, a, radius + this.rng.range(-1, 1), i % 6, 1.1);
    }
  }

  private spawnBoss(name: string): void {
    const e = this.spawnEnemy("boss", this.rng.range(0, Math.PI * 2), 33, 0, 1);
    if (e) {
      e.waveId = name.startsWith("ENDLESS") ? 3 : name === "ROOT CAUSE" ? 2 : 1;
      e.maxHp = e.hp = 2900 * this.scenario.hpScale * this.stageHpMult() * (e.waveId === 2 ? 1.45 : 1) * (this.endless ? 1.3 : 1);
      e.attackTimer = 4.5;
      e.bulletTimer = 2.4;
      e.castTime = 0;
      e.castDuration = 3.6;
      e.castDamage = 11 + this.campaignLevel * 1.4;
    }
  }

  private spawnEnemy(kind: EnemyKind, angle: number, radius: number, lane: number, variance: number): Enemy | null {
    const e = this.enemiesPool.obtain();
    if (!e) return null;
    const def = ENEMY_DEFS[kind];
    const hpScale = this.scenario.hpScale * this.stageHpMult() * (1 + this.time * 0.0038) * (kind === "boss" ? 1 : variance);
    const rSpawn = this.spawnRingRadius(radius);
    e.uid = this.uidCounter++;
    e.kind = kind;
    e.x = Math.cos(angle) * rSpawn;
    e.z = Math.sin(angle) * rSpawn;
    e.vx = 0;
    e.vz = 0;
    e.maxHp = def.hp * hpScale;
    e.hp = e.maxHp;
    e.radius = def.radius;
    e.speed = def.speed * this.scenario.speedScale * this.stageSpeedMult() * (0.92 + variance * 0.1);
    e.angle = Math.atan2(-e.x, -e.z);
    e.spin = this.rng.range(0, Math.PI * 2);
    e.age = 0;
    e.hitFlash = 0;
    e.slow = 0;
    e.throttle = 0;
    e.throttleTimer = 0;
    e.burn = 0;
    e.burnDps = 0;
    e.lane = lane;
    e.waveId = 0;
    e.bossPhase = 0;
    e.attackTimer = 3.4;
    e.bulletTimer = 2.6;
    e.stun = 0;
    e.castTime = 0;
    e.castDuration = 3.6;
    e.castDamage = 0;
    e.castTargetX = 0;
    e.castTargetZ = 0;
    e.vulnTime = 0;
    e.anchorX = 0;
    e.anchorZ = 0;
    e.siphonTick = 0;
    e.siphonLabelCd = 0;
    if (kind === "siege") {
      const nc = this.nearestCore(e.x, e.z);
      const dx = e.x - nc.x, dz = e.z - nc.z;
      const d = Math.hypot(dx, dz) || 1;
      let ax = nc.x + (dx / d) * 11.5, az = nc.z + (dz / d) * 11.5;
      const ar = Math.hypot(ax, az);
      if (ar > C.arenaRadius - 3) { ax *= (C.arenaRadius - 3) / ar; az *= (C.arenaRadius - 3) / ar; }
      e.anchorX = ax; e.anchorZ = az;
      e.speed = Math.max(5.2, e.speed);
    }
    e.dead = false;
    return e;
  }

  private updateEnemies(dt: number): void {
    this.siphonRate = 0;
    const list = this.enemiesPool.active;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead) continue;
      e.age += dt;
      e.spin += dt * (e.kind === "video" ? 3.2 : 2.1);
      e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.slow > 0) {
        e.throttleTimer -= dt;
        if (e.throttleTimer <= 0) e.slow = Math.max(0, e.slow - dt * 0.4);
      }
      if (e.burn > 0) {
        e.burn -= dt;
        e.hp -= e.burnDps * dt;
        if (Math.floor((e.burn + dt) * 5) !== Math.floor(e.burn * 5)) {
          this.spawnParticle(e.x, 0.8, e.z, this.rng.range(-1, 1), 3, this.rng.range(-1, 1), 0.35, 0.3, COLORS.orange, 2);
        }
        if (e.hp <= 0) {
          this.killEnemy(e, false);
          continue;
        }
      }

      e.vulnTime = Math.max(0, e.vulnTime - dt);
      if (e.stun > 0) {
        e.stun = Math.max(0, e.stun - dt);
        e.vx = 0; e.vz = 0;
        continue;
      }

      const nc = this.nearestCore(e.x, e.z);
      const distCore = Math.max(0.001, nc.dist);
      let dirX = (nc.x - e.x) / distCore;
      let dirZ = (nc.z - e.z) / distCore;

      if (e.kind === "siege") {
        const adx = e.anchorX - e.x, adz = e.anchorZ - e.z;
        const ad = Math.hypot(adx, adz);
        if (ad > 0.85) {
          e.vx = (adx / ad) * e.speed;
          e.vz = (adz / ad) * e.speed;
          e.x += e.vx * dt;
          e.z += e.vz * dt;
          e.angle = Math.atan2(e.vx, e.vz);
          e.siphonLabelCd = 0;
        } else {
          const baseDrain = 1.45 + (this.campaignLevel - 1) * 0.5;
          const drain = baseDrain * (1 - clamp(e.slow, 0, 0.75) * 0.8);
          e.siphonTick -= dt;
          e.siphonLabelCd -= dt;
          if (e.siphonTick <= 0) {
            e.siphonTick = 0.22;
            this.spawnBeam(e.x, e.z, nc.x, nc.z, 0xff2e63, 0.24, 0.24);
            this.applyCoreDamage(drain * 0.22);
          }
          this.siphonRate += drain;
          if (e.siphonLabelCd <= 0) {
            e.siphonLabelCd = 1.55;
            this.spawnFloatText(nc.x + (this.rng.next() - 0.5) * 2, 7.4, nc.z, `СИФОН −${drain.toFixed(1)}%/с`, "#ff2e63", 1.15);
            this.audio.sfx("siphon");
          }
        }
        continue;
      }

      if (e.kind === "boss") {
        // Radial bullet barrage on its own timer.
        e.bulletTimer -= dt;
        if (e.bulletTimer <= 0 && distCore < 30) {
          e.bulletTimer = e.waveId >= 2 ? 3.2 : 4.3;
          const count = e.waveId >= 2 ? 16 : 12;
          const base = e.spin;
          for (let k = 0; k < count; k++) {
            const a = base + (k / count) * Math.PI * 2;
            this.spawnEnemyBullet(e.x, e.z, Math.cos(a) * 8.5, Math.sin(a) * 8.5);
          }
          this.spawnPulse(e.x, e.z, 1, 4.5, 0.45, COLORS.red);
          this.audio.sfx("limiter");
        }
        // Interruptible P0 cast that slams the targeted Prod Core's SLA.
        if (e.castTime > 0) {
          dirX = dirZ = 0;
          e.castTime -= dt;
          if (e.castTime <= 0) {
            e.castTime = 0;
            this.castStartHp.delete(e.uid);
            const slam = e.castDamage;
            this.applyCoreDamage(slam);
            this.spawnPulse(e.castTargetX, e.castTargetZ, 2, 13, 0.65, COLORS.red);
            this.burst(e.castTargetX, 1.6, e.castTargetZ, 44, COLORS.red, 11, 6);
            this.spawnFloatText(e.castTargetX, 7.8, e.castTargetZ, `P0 УДАР −${slam.toFixed(0)}% SLA!`, "#ff2e63", 1.6);
            this.audio.sfx("hurt");
            e.attackTimer = e.waveId >= 2 ? 9.5 : 11.5;
          }
        } else if (distCore < 11.5) {
          dirX = dirZ = 0;
          e.attackTimer -= dt;
          if (e.attackTimer <= 0) {
            e.castDuration = 3.6;
            e.castTime = e.castDuration;
            e.castDamage = (e.waveId >= 2 ? 11.5 : 8) + this.campaignLevel * 1.1;
            e.castTargetX = nc.x; e.castTargetZ = nc.z;
            this.castStartHp.set(e.uid, e.hp);
            this.spawnPulse(nc.x, nc.z, 2, 11, 1.2, COLORS.magenta);
            if (this.bossCastAnnounceCd <= 0) {
              this.bossCastAnnounceCd = 9;
              this.announce("P0 ГОТОВИТ УДАР ПО SLA!", "Уроните 15% HP босса во время каста или бросьте Runbook (E / клик) — иначе −SLA ядру!");
            }
          }
        }
      } else {
        if (e.kind === "sqli") {
          const weave = Math.sin(e.age * 4.4 + e.lane) * 0.85;
          const px = -dirZ, pz = dirX;
          dirX += px * weave;
          dirZ += pz * weave;
          const l = Math.hypot(dirX, dirZ) || 1;
          dirX /= l; dirZ /= l;
        }
        if (e.kind === "bot" || (e.kind === "sqli" && Math.hypot(this.playerX - e.x, this.playerZ - e.z) < 22)) {
          const toPlayerX = this.playerX - e.x, toPlayerZ = this.playerZ - e.z;
          const pd = Math.hypot(toPlayerX, toPlayerZ);
          if (pd > 0.1) {
            const w = e.kind === "bot" ? 0.85 : 0.75;
            dirX = (toPlayerX / pd) * w + Math.cos(e.age * 3.2 + e.uid) * 0.18;
            dirZ = (toPlayerZ / pd) * w + Math.sin(e.age * 3.2 + e.uid) * 0.18;
            const l = Math.hypot(dirX, dirZ) || 1;
            dirX /= l; dirZ /= l;
          }
        }
      }

      const slowFactor = 1 - clamp(e.slow, 0, 0.66);
      const move = e.speed * slowFactor;
      e.vx = dirX * move;
      e.vz = dirZ * move;
      e.x += e.vx * dt;
      e.z += e.vz * dt;
      e.angle = Math.atan2(e.vx, e.vz);

      // Soft neighbor separation through the spatial grid, bounded per enemy.
      let checked = 0;
      const gx = this.gridX(e.x), gz = this.gridZ(e.z);
      for (let dz = -1; dz <= 1 && checked < 8; dz++) {
        for (let dx = -1; dx <= 1 && checked < 8; dx++) {
          const cx = gx + dx, cz = gz + dz;
          if (cx < 0 || cz < 0 || cx >= GRID_N || cz >= GRID_N) continue;
          let h = this.gridHeads[cz * GRID_N + cx];
          while (h >= 0 && checked < 8) {
            const other = this.gridSlots[h].enemy;
            h = this.gridSlots[h].next;
            if (!other || other === e || other.dead) continue;
            checked++;
            const ox = e.x - other.x, oz = e.z - other.z;
            const minD = (e.radius + other.radius) * 0.85;
            const d2 = ox * ox + oz * oz;
            if (d2 > 0.001 && d2 < minD * minD) {
              const d = Math.sqrt(d2);
              const push = (minD - d) * 2.4 * dt;
              e.x += (ox / d) * push;
              e.z += (oz / d) * push;
            }
          }
        }
      }

      if (e.kind !== "boss" && distCore < C.coreRadius + e.radius * 0.45) {
        this.dbgLeaked++;
        this.leaks++;
        this.streak = 0;
        const dmg = ENEMY_DEFS[e.kind].slaDamage * (1 + this.time / 600 + (this.campaignLevel - 1) * 0.09);
        this.coreHp = Math.max(0, this.coreHp - dmg);
        this.burst(e.x, 1, e.z, 16, COLORS.red, 6, 5);
        this.spawnPulse(nc.x, nc.z, C.coreRadius, C.coreRadius + 3.6, 0.42, COLORS.red);
        if (this.time - this.lastLeakFloatAt >= 0.42) {
          this.lastLeakFloatAt = this.time;
          this.spawnFloatText(nc.x + (this.rng.next() - 0.5) * 2.2, 6.9 + this.rng.next() * 0.9, nc.z + (this.rng.next() - 0.5) * 2.2, `-${dmg.toFixed(1)}% SLA`, "#ff4d6d", 1.3);
        }
        e.dead = true;
        this.audio.sfx("hurt");
      }
    }
  }

  private gridX(x: number): number {
    return clamp(Math.floor((x + GRID_HALF) / CELL), 0, GRID_N - 1);
  }
  private gridZ(z: number): number {
    return clamp(Math.floor((z + GRID_HALF) / CELL), 0, GRID_N - 1);
  }

  private rebuildGrid(): void {
    this.gridHeads.fill(-1);
    const list = this.enemiesPool.active;
    const count = Math.min(list.length, C.maxEnemies);
    this.gridCount = count;
    for (let i = 0; i < count; i++) {
      const e = list[i];
      const idx = this.gridZ(e.z) * GRID_N + this.gridX(e.x);
      const slot = this.gridSlots[i];
      slot.enemy = e;
      slot.next = this.gridHeads[idx];
      this.gridHeads[idx] = i;
    }
  }

  private findNearest(x: number, z: number, maxRange: number, exclude: Enemy[] | null = null, heavyBias = false): Enemy | null {
    let best: Enemy | null = null;
    let bestScore = Infinity;
    const minX = this.gridX(x - maxRange), maxX = this.gridX(x + maxRange);
    const minZ = this.gridZ(z - maxRange), maxZ = this.gridZ(z + maxRange);
    const maxD2 = maxRange * maxRange;
    for (let gz = minZ; gz <= maxZ; gz++) {
      for (let gx = minX; gx <= maxX; gx++) {
        let h = this.gridHeads[gz * GRID_N + gx];
        while (h >= 0) {
          const e = this.gridSlots[h].enemy;
          h = this.gridSlots[h].next;
          if (e.dead) continue;
          if (exclude && exclude.includes(e)) continue;
          const dx = e.x - x, dz = e.z - z;
          const d2 = dx * dx + dz * dz;
          if (d2 > maxD2) continue;
          let score = d2;
          if (e.kind === "siege") score *= 0.48;
          if (heavyBias && (e.kind === "video" || e.kind === "download")) score *= 0.62;
          if (heavyBias && e.kind === "boss") score *= 0.18;
          if (exclude && exclude.length === 0 && this.nearestCore(e.x, e.z).dist < 10) score *= 0.7;
          if (score < bestScore) { bestScore = score; best = e; }
        }
      }
    }
    return best;
  }

  private updateZones(dt: number): void {
    const zones = this.zonePool.active;
    for (let i = zones.length - 1; i >= 0; i--) {
      const z = zones[i];
      z.life -= dt;
      if (z.life <= 0) { this.zonePool.releaseAt(i); continue; }
      const rst = rlStats(z.level);
      z.tick -= dt;
      const shouldTick = z.tick <= 0;
      if (shouldTick) z.tick = Math.max(0.24, 0.52 - z.level * 0.028);

      const minX = this.gridX(z.x - z.radius), maxX = this.gridX(z.x + z.radius);
      const minZ = this.gridZ(z.z - z.radius), maxZ = this.gridZ(z.z + z.radius);
      const r2 = z.radius * z.radius;
      for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
          let h = this.gridHeads[gz * GRID_N + gx];
          while (h >= 0) {
            const e = this.gridSlots[h].enemy;
            h = this.gridSlots[h].next;
            if (e.dead) continue;
            const dx = e.x - z.x, dz = e.z - z.z;
            if (dx * dx + dz * dz > r2) continue;
            e.slow = Math.max(e.slow, rst.slow);
            e.throttleTimer = 1.2;
            if (shouldTick) {
              e.throttle += 1;
              const threshold = rst.tokens;
              if (e.throttle >= threshold) {
                e.throttle = 0;
                const blastR = 3.2 + z.level * 0.25;
                const blastDmg = rst.blastDmg * this.passiveDamageScale(e);
                this.damageArea(e.x, e.z, blastR, blastDmg, "reject");
                if (this.protocols.has("zero-trust")) {
                  const fws = fwStats(this.weapons.fw?.level ?? 1);
                  for (const o of this.enemiesPool.active) {
                    if (!o.dead && Math.hypot(o.x - e.x, o.z - e.z) <= blastR + o.radius) {
                      o.burn = Math.max(o.burn, fws.burnTime);
                      o.burnDps = Math.max(o.burnDps, fws.burnDps * 0.7);
                    }
                  }
                }
                this.spawnFloatText(e.x, 1.8, e.z, "429", "#ffb547", 1.05);
                this.spawnPulse(e.x, e.z, 0.4, blastR, 0.28, COLORS.amber);
                this.burst(e.x, 0.7, e.z, 7, COLORS.amber, 4, 3);
                this.audio.sfx("reject");
              }
            }
          }
        }
      }
    }
  }

  private passiveDamageScale(e: Enemy): number {
    const cdn = this.passives.cdn ?? 0;
    if ((e.kind === "video" || e.kind === "download") && cdn > 0) return 1 + cdn * 0.15;
    return 1;
  }

  private weaponRateMult(): number {
    return (this.overclock > 0 ? 1.3 : 1) * (this.throttleDebuff > 0 ? 0.8 : 1);
  }

  private detonateAllZones(label: string): number {
    const zones = this.zonePool.active.slice();
    if (!zones.length) return 0;
    for (const z of zones) {
      if (z.life <= 0) continue;
      const rst = rlStats(z.level);
      const blastR = z.radius * 1.2;
      this.damageArea(z.x, z.z, blastR, rst.blastDmg * 1.75, "reject");
      this.spawnPulse(z.x, z.z, 0.5, blastR, 0.35, COLORS.amber);
      this.burst(z.x, 0.8, z.z, 14, COLORS.orange, 6, 4);
      z.life = 0;
    }
    this.spawnFloatText(this.playerX, 4.4, this.playerZ, label, "#ffb547", 1.15);
    this.audio.sfx("reject");
    return zones.length;
  }

  private updateWeapons(dt: number): void {
    const rate = this.weaponRateMult();
    const hasMesh = this.protocols.has("mesh");
    const lb = this.weapons.lb;
    if (lb) {
      const lbS = lbStats(lb.level);
      const cd = lbS.cooldown;
      lb.timer -= dt * rate;
      if (lb.timer <= 0) {
        const targetCount = hasMesh ? Math.max(1, lbS.targets - 1) : lbS.targets;
        this.targetScratch.length = 0;
        let firedAny = false;
        for (let t = 0; t < targetCount; t++) {
          const target = this.findNearest(this.playerX, this.playerZ, lbS.range, this.targetScratch, true);
          if (!target) break;
          this.targetScratch.push(target);
          const dx = target.x - this.playerX, dz = target.z - this.playerZ;
          const d = Math.hypot(dx, dz) || 1;
          const speed = 30 + lb.level * 1.2;
          this.spawnProjectile(
            this.playerX + (dx / d) * 0.9, this.playerZ + (dz / d) * 0.9,
            (dx / d) * speed, (dz / d) * speed,
            lbS.damage, "lb", COLORS.cyan, lbS.pierce,
            lbS.chain, 0.85, 0.42,
          );
          firedAny = true;
        }
        if (this.targetScratch.length) {
          this.spawnBeam(this.playerX, this.playerZ, this.targetScratch[0].x, this.targetScratch[0].z, COLORS.cyan, 0.09);
        }
        if (hasMesh) {
          const excl: Enemy[] = [];
          for (const c of this.cores) {
            if (!c.active) continue;
            excl.length = 0;
            for (let k = 0; k < 2; k++) {
              const target = this.findNearest(c.x, c.z, 16, excl, false);
              if (!target) break;
              excl.push(target);
              const dx = target.x - c.x, dz = target.z - c.z;
              const d = Math.hypot(dx, dz) || 1;
              this.spawnProjectile(
                c.x + (dx / d) * 2.4, c.z + (dz / d) * 2.4,
                (dx / d) * 30, (dz / d) * 30,
                lbS.damage * 0.75, "lb", 0x58f5b8, lbS.pierce, 0, 0.85, 0.4,
              );
              firedAny = true;
            }
          }
        }
        if (firedAny) {
          this.audio.sfx("shoot");
          lb.timer = cd;
        } else {
          lb.timer = 0.12;
        }
      }
      this.weaponReady.lb = 1 - Math.max(0, lb.timer) / cd;
    }

    const fw = this.weapons.fw;
    if (fw) {
      const fwS = fwStats(fw.level);
      const cd = fwS.cooldown * (this.protocols.has("zero-trust") ? 1.15 : 1);
      fw.timer -= dt * rate;
      if (fw.timer <= 0) {
        this.fireFirewallPulse(1);
        this.fwPending = fwS.waves - 1;
        this.fwPendingTimer = 0.34;
        fw.timer = cd;
      }
      if (this.fwPending > 0) {
        this.fwPendingTimer -= dt;
        if (this.fwPendingTimer <= 0) {
          this.fwPending--;
          this.fwPendingTimer = 0.34;
          this.fireFirewallPulse(0.85);
        }
      }
      this.weaponReady.fw = 1 - Math.max(0, fw.timer) / cd;
    }

    const rl = this.weapons.rl;
    if (rl) {
      const rlS = rlStats(rl.level);
      const cd = rlS.cooldown;
      rl.timer -= dt * rate;
      if (rl.timer <= 0) {
        const count = rlS.zones;
        let placed = 0;
        for (let k = 0; k < count; k++) {
          const target = this.findDenseSpot(k);
          if (!target) break;
          this.placeZone(target.x, target.z, rl.level);
          placed++;
        }
        if (placed === 0) this.placeZone(this.playerX + Math.sin(this.playerAngle) * 5, this.playerZ + Math.cos(this.playerAngle) * 5, rl.level);
        rl.timer = cd;
        this.audio.sfx("limiter");
      }
      this.weaponReady.rl = 1 - Math.max(0, rl.timer) / cd;
    }

    const cdn = this.passives.cdn ?? 0;
    if (cdn > 0) {
      this.cacheTick -= dt;
      if (this.cacheTick <= 0) {
        this.cacheTick = 0.34;
        const shards = Math.min(7, 1 + cdn);
        for (let i = 0; i < shards; i++) {
          const a = this.demoTime * 2.3 + (i / shards) * Math.PI * 2;
          const sx = this.playerX + Math.cos(a) * (2.5 + cdn * 0.14);
          const sz = this.playerZ + Math.sin(a) * (2.5 + cdn * 0.14);
          const stamp = this.protocols.has("cache-stampede");
          this.damageArea(sx, sz, stamp ? 1.76 : 1.35, (8 + cdn * 5) * (stamp ? 1.6 : 1), "cache");
        }
      }
      this.weaponReady.cache = this.cacheTick / 0.34;
    }

    this.updateTier2Weapons(dt);
  }

  private updateTier2Weapons(dt: number): void {
    const rate = this.weaponRateMult();

    const gw = this.weapons.gw;
    if (gw) {
      const gs = gwStats(gw.level);
      gw.timer -= dt * rate;
      if (gw.timer <= 0) {
        const fired = this.fireGatewayBeams(gw.level);
        gw.timer = fired > 0 ? gs.cooldown : 0.2;
      }
      this.weaponReady.gw = 1 - Math.max(0, gw.timer) / gs.cooldown;
    }

    const lm = this.weapons.lambda;
    if (lm) {
      const ls = lambdaStats(lm.level);
      lm.timer -= dt * rate;
      if (lm.timer <= 0) {
        const hit = this.fireLambdaStorm(lm.level);
        lm.timer = hit > 0 ? ls.cooldown : 0.35;
      }
      this.weaponReady.lambda = 1 - Math.max(0, lm.timer) / ls.cooldown;
    }

    const ch = this.weapons.chaos;
    if (ch) {
      const cs = chaosStats(ch.level);
      ch.timer -= dt * rate;
      if (ch.timer <= 0) {
        this.fireChaosEngineering(ch.level);
        const chCd = cs.cooldown * (this.protocols.has("chaos-vortex") ? 1.15 : 1);
        ch.timer = chCd;
      }
      const chCd = cs.cooldown * (this.protocols.has("chaos-vortex") ? 1.15 : 1);
      this.weaponReady.chaos = 1 - Math.max(0, ch.timer) / chCd;
    }
  }

  private fireGatewayBeams(level: number): number {
    const gs = gwStats(level);
    const usedAngles: number[] = [];
    let fired = 0;
    for (let k = 0; k < gs.beams; k++) {
      // Pick a direction with high-value targets, separated from already chosen beam angles.
      let bestAngle: number | null = null, bestScore = 0;
      const list = this.enemiesPool.active;
      const stride = Math.max(1, Math.floor(list.length / 80));
      for (let i = k % stride; i < list.length; i += stride) {
        const e = list[i];
        if (e.dead) continue;
        const dx = e.x - this.playerX, dz = e.z - this.playerZ;
        const d = Math.hypot(dx, dz);
        if (d < 0.5 || d > gs.range * 0.75) continue;
        const ang = Math.atan2(dx, dz);
        let clash = false;
        for (const ua of usedAngles) {
          let da = Math.abs(ang - ua) % (Math.PI * 2);
          if (da > Math.PI) da = Math.PI * 2 - da;
          if (da < 0.42) { clash = true; break; }
        }
        if (clash) continue;
        const score = (e.kind === "boss" ? 900 : e.hp + 25) * (16 / (d + 4));
        if (score > bestScore) { bestScore = score; bestAngle = ang; }
      }
      if (bestAngle === null) break;
      usedAngles.push(bestAngle);
      fired++;
      const ux = Math.sin(bestAngle), uz = Math.cos(bestAngle);
      const sx = this.playerX + ux * 1.1, sz = this.playerZ + uz * 1.1;
      const ex = this.playerX + ux * gs.range, ez = this.playerZ + uz * gs.range;
      for (const e of this.enemiesPool.active) {
        if (e.dead) continue;
        const px = e.x - sx, pz = e.z - sz;
        const proj = clamp(px * ux + pz * uz, 0, gs.range);
        const cx = sx + ux * proj, cz = sz + uz * proj;
        const dist = Math.hypot(e.x - cx, e.z - cz);
        if (dist > gs.width * 0.5 + e.radius) continue;
        this.dealDamage(e, gs.damage * this.passiveDamageScale(e), false, false, "gw");
        if (!e.dead && e.kind !== "boss") {
          const kb = this.protocols.has("anti-siege") && e.kind === "siege" ? 5.5 : 2.2;
          e.x += ux * kb; e.z += uz * kb;
          e.slow = Math.max(e.slow, 0.3);
        }
        if (dist < 8 || e.dead) this.spawnParticle(e.x, 1.2, e.z, ux * 5, 4, uz * 5, 0.3, 0.45, COLORS.cyan, 0);
      }
      this.spawnBeam(sx, sz, ex, ez, COLORS.cyan, 0.55, gs.width * 0.85);
      this.spawnBeam(sx, sz, ex, ez, 0xeaf7ff, 0.36, gs.width * 0.32);
      this.spawnPulse(this.playerX, this.playerZ, 1, gs.width * 1.9, 0.32, COLORS.cyan);
    }
    if (fired > 0) this.audio.sfx("laser");
    return fired;
  }

  private fireLambdaStorm(level: number): number {
    const ls = lambdaStats(level);
    const lnet = this.protocols.has("lambda-net");
    const strikes = ls.strikes + (lnet ? 3 : 0);
    const damage = ls.damage * (lnet ? 0.82 : 1);
    const pts: Array<{ x: number; z: number }> = [];
    const list = this.enemiesPool.active;
    const stride = Math.max(1, Math.floor(list.length / 48));
    for (let k = 0; k < strikes; k++) {
      let bestX = NaN, bestZ = NaN, bestScore = -1;
      for (let i = (k * 5) % stride; i < list.length; i += stride) {
        const e = list[i];
        if (e.dead) continue;
        const dp = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
        const nc = this.nearestCore(e.x, e.z);
        if (!lnet && dp > ls.range && nc.dist > ls.range * 0.85) continue;
        let tooClose = false;
        for (const pt of pts) if (Math.hypot(pt.x - e.x, pt.z - e.z) < ls.radius * 1.15) { tooClose = true; break; }
        if (tooClose) continue;
        const score = lnet
          ? (e.kind === "siege" ? 160 : e.kind === "boss" ? 120 : 10) + Math.max(0, 18 - nc.dist) * 14 + this.rng.next() * 14
          : (e.kind === "boss" ? 80 : e.kind === "siege" ? 42 : 10) + (nc.dist < 11 ? 45 : 10) + (1 / (dp + 5)) * 20 + this.rng.next() * 14;
        if (score > bestScore) { bestScore = score; bestX = e.x; bestZ = e.z; }
      }
      if (Number.isNaN(bestX)) break;
      pts.push({ x: bestX, z: bestZ });
    }
    for (const pt of pts) {
      const st = this.strikePool.obtain();
      if (st) {
        st.x = pt.x; st.z = pt.z;
        st.life = st.maxLife = 0.62;
        st.radius = ls.radius;
        st.color = 0xb98bff;
      }
      this.spawnPulse(pt.x, pt.z, 0.4, ls.radius, 0.36, COLORS.magenta);
      this.burst(pt.x, 1.2, pt.z, 14, 0xb98bff, 7, 6);
      this.damageArea(pt.x, pt.z, ls.radius, damage, "rebuild", 0.7);
    }
    if (pts.length) this.audio.sfx("strike");
    return pts.length;
  }

  private fireChaosEngineering(level: number): void {
    const cs = chaosStats(level);
    for (let k = 0; k < cs.bursts; k++) {
      const a = this.rng.range(0, Math.PI * 2);
      const r = this.rng.range(3.5, 17 + level * 0.8);
      const x = this.playerX + Math.cos(a) * r;
      const z = this.playerZ + Math.sin(a) * r;
      this.chaosBurst(x, z, cs.radius, cs.damage, cs.cascade, 0);
    }
    this.audio.sfx("explosion");
  }

  private chaosBurst(cx: number, cz: number, radius: number, damage: number, cascade: number, depth: number): void {
    this.spawnPulse(cx, cz, 0.5, radius, 0.4, depth ? COLORS.magenta : COLORS.orange);
    this.burst(cx, 1.2, cz, depth ? 12 : 20, depth ? 0xe85dff : 0xff8c42, 7, 6);
    let killed = 0;
    for (const e of this.enemiesPool.active) {
      if (e.dead) continue;
      const dx = e.x - cx, dz = e.z - cz;
      if (dx * dx + dz * dz > (radius + e.radius) * (radius + e.radius)) continue;
      this.dealDamage(e, damage * this.passiveDamageScale(e), false, false);
      if (e.dead) killed++;
      else if (e.kind !== "boss" && Math.hypot(dx, dz) > 0.05) {
        const d = Math.hypot(dx, dz);
        if (this.protocols.has("chaos-vortex")) {
          const pull = Math.min(3, Math.max(0, d - 0.4));
          e.x -= (dx / d) * pull; e.z -= (dz / d) * pull;
          e.slow = Math.max(e.slow, 0.65); e.throttleTimer = 2.5;
        } else {
          e.x += (dx / d) * 1.4; e.z += (dz / d) * 1.4;
        }
      }
    }
    for (const p of this.projPool.active) {
      if (p.team === 1 && Math.hypot(p.x - cx, p.z - cz) < radius + 1) p.life = 0;
    }
    if (depth === 0 && killed > 0) {
      const chains = Math.min(3, Math.floor(killed * cascade));
      for (let c = 0; c < chains; c++) {
        const a = this.rng.range(0, Math.PI * 2);
        const r = this.rng.range(radius * 0.3, radius * 0.75);
        this.chaosBurst(cx + Math.cos(a) * r, cz + Math.sin(a) * r, radius * 0.85, damage * 0.65, 0, 1);
      }
    }
  }

  private spawnStrikeVisual(x: number, z: number, radius: number, color: number): void {
    const st = this.strikePool.obtain();
    if (!st) return;
    st.x = x; st.z = z; st.radius = radius; st.color = color; st.life = st.maxLife = 0.4;
  }

  readonly weaponReady: Record<string, number> = { lb: 1, fw: 1, rl: 1, k8s: 1, gw: 1, lambda: 1, chaos: 1, cache: 1 };

  private findDenseSpot(ordinal: number): { x: number; z: number } | null {
    const list = this.enemiesPool.active;
    if (!list.length) return null;
    let best: Enemy | null = null;
    let bestScore = -1;
    const stride = Math.max(1, Math.floor(list.length / 36));
    for (let i = ordinal % stride; i < list.length; i += stride) {
      const e = list[i];
      if (e.dead) continue;
      const dp = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
      if (dp > 25) continue;
      let score = 0;
      const gx = this.gridX(e.x), gz = this.gridZ(e.z);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = gx + dx, cz = gz + dz;
          if (cx < 0 || cz < 0 || cx >= GRID_N || cz >= GRID_N) continue;
          let h = this.gridHeads[cz * GRID_N + cx];
          while (h >= 0) {
            const o = this.gridSlots[h].enemy;
            h = this.gridSlots[h].next;
            if (!o.dead && Math.hypot(o.x - e.x, o.z - e.z) < 4.5) score++;
          }
        }
      }
      score -= dp * 0.12;
      if (score > bestScore) { bestScore = score; best = e; }
    }
    return best ? { x: best.x, z: best.z } : null;
  }

  private placeZone(x: number, z: number, level: number): void {
    let zObj = this.zonePool.obtain();
    if (!zObj) {
      // Recycle the zone closest to expiry.
      let idx = 0;
      for (let i = 1; i < this.zonePool.active.length; i++) {
        if (this.zonePool.active[i].life < this.zonePool.active[idx].life) idx = i;
      }
      zObj = this.zonePool.active[idx];
      this.zonePool.releaseAt(idx);
      zObj = this.zonePool.obtain();
    }
    if (!zObj) return;
    zObj.x = x;
    zObj.z = z;
    zObj.radius = rlStats(level).radius * (this.protocols.has("token-burst") ? 0.85 : 1);
    zObj.maxLife = zObj.life = 4.6 + (level >= 3 ? 1.2 : 0);
    zObj.tick = 0.08;
    zObj.level = level;
  }

  private fireFirewallPulse(levelScale: number): void {
    if (levelScale >= 1 && this.protocols.has("zero-trust")) {
      this.detonateAllZones("ZERO-TRUST 429!");
    }
    const lv = this.weapons.fw?.level ?? 1;
    const fws = fwStats(lv);
    const radius = fws.radius;
    const dmg = fws.damage * levelScale;
    const list = this.enemiesPool.active;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead) continue;
      const d = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
      if (d <= radius + e.radius) {
        const mult = ENEMY_DEFS[e.kind].malicious ? 2.3 : 1;
        this.dealDamage(e, dmg * mult * this.passiveDamageScale(e), false);
        if (!e.dead) {
          e.burn = Math.max(e.burn, fws.burnTime);
          e.burnDps = fws.burnDps;
        }
      }
    }
    this.spawnPulse(this.playerX, this.playerZ, 1.2, radius, 0.42, COLORS.orange);
    const sparks = this.quality === "low" ? 14 : 26;
    for (let i = 0; i < sparks; i++) {
      const a = (i / sparks) * Math.PI * 2;
      this.spawnParticle(
        this.playerX + Math.cos(a) * 1.8, 0.5, this.playerZ + Math.sin(a) * 1.8,
        Math.cos(a) * radius * 1.7, this.rng.range(1, 4), Math.sin(a) * radius * 1.7,
        0.48, 0.42, COLORS.orange, 3,
      );
    }
    this.audio.sfx("firewall");
  }

  private ensureClusters(): void {
    const lv = this.weapons.k8s?.level ?? 1;
    const desired = k8sStats(lv).clusters;
    let count = 0;
    for (const c of this.clusters) if (c.active) count++;
    while (count < desired) {
      const slot = this.clusters.find((c) => !c.active);
      if (!slot) break;
      const spot = this.findClusterSpot();
      slot.active = true;
      slot.x = spot.x;
      slot.z = spot.z;
      slot.deployAnim = 0;
      slot.cooldown = 0.35;
      slot.disks.fill(100);
      slot.activeDisk = 0;
      slot.provisioning = 0;
      slot.moveCd = 2.5;
      slot.hop = 0.6;
      this.clustersBuilt++;
      count++;
      this.spawnPulse(slot.x, slot.z, 0.5, 4, 0.55, COLORS.mint);
      this.burst(slot.x, 0.5, slot.z, 20, COLORS.mint, 5, 4);
    }
  }

  private findClusterSpot(): { x: number; z: number } {
    let bestX = this.playerX + 5, bestZ = this.playerZ;
    let bestScore = Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + this.playerAngle;
      const x = this.playerX + Math.cos(a) * 5.5;
      const z = this.playerZ + Math.sin(a) * 5.5;
      if (Math.hypot(x, z) < 7.2 || Math.hypot(x, z) > 30) continue;
      let tooClose = false;
      for (const other of this.clusters) {
        if (other.active && Math.hypot(other.x - x, other.z - z) < 5.2) { tooClose = true; break; }
      }
      if (tooClose) continue;
      let crowd = 0;
      for (const other of this.clusters) {
        if (other.active && Math.hypot(x - other.x, z - other.z) < 5.5) tooClose = true;
      }
      if (tooClose) continue;
      for (const e of this.enemiesPool.active) {
        if (!e.dead && Math.hypot(x - e.x, z - e.z) < 6) crowd++;
      }
      if (crowd < bestScore) { bestScore = crowd; bestX = x; bestZ = z; }
    }
    return { x: bestX, z: bestZ };
  }

  private updateClusters(dt: number): void {
    const lv = this.weapons.k8s?.level ?? 0;
    this.weaponReady.k8s = 1;
    if (!lv) return;
    this.ensureClusters();
    const ks = k8sStats(lv);
    const interval = ks.interval * (this.protocols.has("burn-rate") ? 0.8 : 1);
    for (const c of this.clusters) {
      if (!c.active) continue;
      c.deployAnim = Math.min(1, c.deployAnim + dt * 1.4);
      c.angle += dt * (1.1 + lv * 0.06);
      c.failFlash = Math.max(0, c.failFlash - dt);
      c.muzzle = Math.max(0, c.muzzle - dt * 6);
      c.moveCd = Math.max(0, c.moveCd - dt);
      c.hop = Math.max(0, c.hop - dt * 1.6);
      if (c.moveCd <= 0 && Math.hypot(c.x - this.playerX, c.z - this.playerZ) > 13.5) {
        const spot = this.findClusterSpot();
        this.burst(c.x, 0.8, c.z, 10, COLORS.cyan, 5, 3);
        c.x = spot.x; c.z = spot.z;
        c.hop = 1;
        c.moveCd = 3.2;
        this.spawnPulse(c.x, c.z, 0.5, 3.2, 0.4, COLORS.mint);
      }

      if (c.provisioning > 0) {
        c.provisioning -= dt;
        this.provisionSeconds += dt;
        this.weaponReady.k8s = Math.min(this.weaponReady.k8s, 1 - c.provisioning / c.provisionMax);
        if (c.provisioning <= 0) {
          c.provisioning = 0;
          // Passive rebuild only restores 4 of 8 slots; full racks come from player action.
          c.disks = [100, 100, 100, 100, 0, 0, 0, 0];
          c.activeDisk = 0;
          this.disksReplaced += 4;
          this.spawnFloatText(c.x, 3.2, c.z, "Резерв 4/8 SSD", "#ffb547", 1.0);
          this.spawnPulse(c.x, c.z, 0.6, 4.5, 0.45, COLORS.mint);
          this.audio.sfx("rebuild");
        }
        continue;
      }

      // Nearby enemies chew I/O: exposed clusters burn disks faster.
      let nearby = 0;
      const gx = this.gridX(c.x), gz = this.gridZ(c.z);
      for (let dz = -1; dz <= 0 && nearby < 8; dz++) {
        for (let dx = -1; dx <= 1 && nearby < 8; dx++) {
          const cx = gx + dx, cz = gz + dz;
          if (cx < 0 || cz < 0 || cx >= GRID_N || cz >= GRID_N) continue;
          let h = this.gridHeads[cz * GRID_N + cx];
          while (h >= 0 && nearby < 8) {
            const e = this.gridSlots[h].enemy;
            h = this.gridSlots[h].next;
            if (!e.dead && Math.hypot(e.x - c.x, e.z - c.z) < 2.7) nearby++;
          }
        }
      }
      if (nearby > 0) this.drainClusterDisk(c, nearby * 4.0 * dt, lv);

      c.cooldown -= dt * this.weaponRateMult();
      if (c.cooldown <= 0 && c.provisioning <= 0) {
        const target = this.findNearest(c.x, c.z, 18 + lv * 0.5, null, true);
        if (target) {
          const podCount = ks.pods;
          const baseAngle = Math.atan2(target.x - c.x, target.z - c.z);
          for (let k = 0; k < podCount; k++) {
            const spread = (k - (podCount - 1) / 2) * 0.075;
            const a = baseAngle + spread;
            const speed = 25;
            this.spawnProjectile(
              c.x + Math.sin(a) * 1.2, c.z + Math.cos(a) * 1.2,
              Math.sin(a) * speed, Math.cos(a) * speed,
              ks.podDamage, "pod", COLORS.mint, lv >= 6 ? 2 : 1,
              0, 1.15, 0.38,
            );
          }
          c.muzzle = 1;
          this.drainClusterDisk(c, ks.wear * (this.protocols.has("burn-rate") ? 1.2 : 1) * this.scenario.diskWearScale * this.routeModifiers.wearMult * diskWearMult(this.passives.nvme ?? 0), lv);
          this.audio.sfx("shoot");
          c.cooldown = interval;
        } else {
          c.cooldown = 0.2;
        }
      }
    }
  }

  private drainClusterDisk(c: ClusterState, amount: number, level: number): void {
    if (c.provisioning > 0 || amount <= 0) return;
    let idx = c.activeDisk;
    if (c.disks[idx] <= 0) {
      idx = c.disks.findIndex((v) => v > 0);
      if (idx < 0) { this.startProvisioning(c, level); return; }
      c.activeDisk = idx;
    }
    c.disks[idx] -= amount;
    if (c.disks[idx] <= 0) {
      c.disks[idx] = 0;
      c.failFlash = 0.65;
      this.ejectSsd(c, idx);
      this.burst(c.x, 1.25, c.z, 20, COLORS.orange, 6, 5);
      if (this.protocols.has("burn-rate")) {
        this.damageArea(c.x, c.z, 7.5, 150 + level * 6, "reject");
        this.spawnPulse(c.x, c.z, 0.8, 7.5, 0.4, COLORS.amber);
        this.spawnFloatText(c.x, 3.4, c.z, "SSD BLAST!", "#ffb547", 1.15);
      }
      this.audio.sfx("diskFail");
      const next = c.disks.findIndex((v) => v > 0);
      if (next < 0) this.startProvisioning(c, level);
      else {
        c.activeDisk = next;
        c.cooldown = Math.max(c.cooldown, 0.55);
        this.spawnFloatText(c.x, 3.2, c.z, "SSD 0% → след.", "#ff6b35", 0.95);
      }
    }
  }

  private ejectSsd(c: ClusterState, diskIdx: number): void {
    const d = this.debrisPool.obtain();
    const angle = c.angle * 0.3 + (diskIdx / 8) * Math.PI * 2;
    const sx = c.x + Math.cos(angle) * 1.25;
    const sz = c.z + Math.sin(angle) * 1.25;
    if (d) {
      d.x = sx; d.y = 1.3; d.z = sz;
      d.vx = Math.cos(angle) * this.rng.range(4, 8);
      d.vz = Math.sin(angle) * this.rng.range(4, 8);
      d.vy = this.rng.range(6, 10);
      d.rx = this.rng.range(0, 6);
      d.ry = this.rng.range(0, 6);
      d.life = 1.8;
    }
  }

  private startProvisioning(c: ClusterState, level: number): void {
    this.diskPressureEvents++;
    c.provisionMax = Math.max(5.5, (9.5 - level * 0.2) * provisionMult(this.passives.nvme ?? 0));
    c.provisioning = c.provisionMax;
    this.spawnFloatText(c.x, 2.7, c.z, "DISK PRESSURE!", "#ff4d6d", 1.2);
    this.spawnPulse(c.x, c.z, 1, 4.2, 0.6, COLORS.red);
  }

  private spawnProjectile(
    x: number, z: number, vx: number, vz: number, damage: number,
    kind: Projectile["kind"], color: number, pierce: number, chain: number,
    life: number, radius: number,
  ): void {
    const p = this.projPool.obtain();
    if (!p) return;
    p.uid = this.uidCounter++;
    p.x = p.px = x; p.z = p.pz = z;
    p.vx = vx; p.vz = vz;
    p.damage = damage;
    p.kind = kind;
    p.color = color;
    p.pierce = pierce;
    p.chain = chain;
    p.life = p.maxLife = life;
    p.radius = radius;
    p.team = 0;
    this.dbgShots++;
    p.angle = Math.atan2(vx, vz);
    p.hitIds.length = 0;
  }

  private spawnEnemyBullet(x: number, z: number, vx: number, vz: number): void {
    const p = this.projPool.obtain();
    if (!p) return;
    p.uid = this.uidCounter++;
    p.x = p.px = x; p.z = p.pz = z;
    p.vx = vx; p.vz = vz;
    p.damage = 13;
    p.life = p.maxLife = 5.5;
    p.radius = 0.45;
    p.pierce = 0;
    p.team = 1;
    p.kind = "enemy";
    p.color = COLORS.red;
    p.chain = 0;
    p.angle = Math.atan2(vx, vz);
    p.hitIds.length = 0;
  }

  private updateProjectiles(dt: number): void {
    const list = this.projPool.active;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) { this.projPool.releaseAt(i); continue; }
      p.px = p.x; p.pz = p.z;
      p.x += p.vx * dt;
      p.z += p.vz * dt;

      if (p.team === 1) {
        if (Math.hypot(p.x - this.playerX, p.z - this.playerZ) < p.radius + C.playerRadius) {
          if (this.playerInvuln <= 0) this.hurtPlayer(p.damage);
          this.projPool.releaseAt(i);
          continue;
        }
        if (this.nearestCore(p.x, p.z).dist < C.coreRadius + 0.3) {
          this.applyCoreDamage(0.45);
          this.burst(p.x, 1, p.z, 5, COLORS.red, 3, 3);
          this.projPool.releaseAt(i);
          continue;
        }
        continue;
      }

      let remove = false;
      const minX = this.gridX(p.x - p.radius - 1.4), maxX = this.gridX(p.x + p.radius + 1.4);
      const minZ = this.gridZ(p.z - p.radius - 1.4), maxZ = this.gridZ(p.z + p.radius + 1.4);
      outer:
      for (let gz = minZ; gz <= maxZ; gz++) {
        for (let gx = minX; gx <= maxX; gx++) {
          let h = this.gridHeads[gz * GRID_N + gx];
          while (h >= 0) {
            const e = this.gridSlots[h].enemy;
            h = this.gridSlots[h].next;
            if (e.dead || p.hitIds.includes(e.uid)) continue;
            const dx = e.x - p.x, dz = e.z - p.z;
            const rr = e.radius + p.radius + 0.25;
            if (dx * dx + dz * dz > rr * rr) continue;
            p.hitIds.push(e.uid);
            this.dbgHits++;
            this.dealDamage(e, p.damage * this.passiveDamageScale(e), false, p.kind === "lb", p.kind);
            this.burst(p.x, 0.8, p.z, 3, p.color, 2.5, 2);
            if (p.chain > 0) this.chainLightning(e, p.chain, p.damage * 0.62, p.color);
            if (p.pierce > 0) p.pierce -= 1;
            else { remove = true; break outer; }
          }
        }
      }
      if (remove || Math.abs(p.x) > 48 || Math.abs(p.z) > 48) this.projPool.releaseAt(i);
    }
  }

  private chainLightning(from: Enemy, jumps: number, damage: number, color: number): void {
    let cur = from;
    let jumped = 0;
    this.targetScratch.length = 0;
    this.targetScratch.push(from);
    while (jumped < jumps) {
      const next = this.findNearest(cur.x, cur.z, 6.2, this.targetScratch);
      if (!next) break;
      this.targetScratch.push(next);
      this.spawnBeam(cur.x, cur.z, next.x, next.z, color, 0.18);
      this.dealDamage(next, damage, false);
      cur = next;
      damage *= 0.85;
      jumped++;
    }
    this.targetScratch.length = 0;
  }

  private damageArea(cx: number, cz: number, radius: number, damage: number, source: "rebuild" | "reject" | "cache", slowAmount = 0): void {
    const minX = this.gridX(cx - radius - 2), maxX = this.gridX(cx + radius + 2);
    const minZ = this.gridZ(cz - radius - 2), maxZ = this.gridZ(cz + radius + 2);
    for (let gz = minZ; gz <= maxZ; gz++) {
      for (let gx = minX; gx <= maxX; gx++) {
        let h = this.gridHeads[gz * GRID_N + gx];
        while (h >= 0) {
          const e = this.gridSlots[h].enemy;
          h = this.gridSlots[h].next;
          if (e.dead) continue;
          const dx = e.x - cx, dz = e.z - cz;
          if (dx * dx + dz * dz > (radius + e.radius) * (radius + e.radius)) continue;
          if (slowAmount > 0) e.slow = Math.max(e.slow, slowAmount);
          this.dealDamage(e, damage * this.passiveDamageScale(e), source === "reject", source === "reject");
        }
      }
    }
  }

  private dealDamage(e: Enemy, damage: number, byReject: boolean, lbBonus = false, sourceKind = ""): void {
    if (e.dead) return;
    let d = damage * (1 + this.overtimeStacks * 0.08);
    if (this.protocols.has("anti-siege") && (sourceKind === "gw" || sourceKind === "pod")) {
      d *= e.kind === "siege" ? 1.8 : 0.9;
    }
    if (e.vulnTime > 0) d *= 1.35;
    if (lbBonus && e.slow > 0) d *= 1.3;
    const critChance = 0.04 + (this.passives.observability ?? 0) * 0.1;
    const crit = this.rng.next() < critChance;
    if (crit) d *= 2.1;
    const showNum = crit || byReject || e.hitFlash <= 0.02 || e.kind === "boss";
    e.hp -= d;
    if (e.kind === "boss" && e.castTime > 0) {
      const startHp = this.castStartHp.get(e.uid);
      if (startHp !== undefined && startHp - e.hp >= e.maxHp * 0.15) this.interruptBoss(e, false);
    }
    e.hitFlash = 0.11;
    if (showNum) {
      this.spawnFloatText(e.x, 1.9 + e.radius * 0.6, e.z, crit ? `${Math.round(d)}!` : `${Math.round(d)}`, crit ? "#ffb547" : byReject ? "#ff8c42" : "#eaf7ff", crit ? 1.15 : 0.85);
    }
    if (crit) this.spawnBeam(this.playerX, this.playerZ, e.x, e.z, COLORS.magenta, 0.12);
    this.audio.sfx("hit");
    if (e.hp <= 0) this.killEnemy(e, byReject);
  }

  private killEnemy(e: Enemy, byReject: boolean): void {
    if (e.dead) return;
    e.dead = true;
    this.kills += 1;
    this.streak++;
    if (byReject) this.rejects += 1;
    if (this.streak % 30 === 0) {
      this.overclock = 7;
      this.rebuildCd = Math.max(0, this.rebuildCd - 1.5);
      this.hotSwapCd = Math.max(0, this.hotSwapCd - 1.5);
      this.spawnFloatText(this.playerX, 4.2, this.playerZ, `СТРИК ${this.streak} · OVERCLOCK!`, "#ffb547", 1.25);
      this.spawnPulse(this.playerX, this.playerZ, 1.2, 5, 0.4, COLORS.amber);
    }
    this.processedGb += ENEMY_DEFS[e.kind].payloadGb;
    const obs = this.passives.observability ?? 0;
    const livePatch = this.protocols.has("live-patching");
    const xpScale = livePatch && e.kind !== "siege" && e.kind !== "boss" ? 0.85 : 1;
    this.spawnPickup(e.x, e.z, "xp", Math.max(1, Math.round(ENEMY_DEFS[e.kind].xp * (1 + obs * 0.12) * xpScale)));
    if (e.kind === "siege") {
      this.siphonsClosed += 1;
      this.coreHp = Math.min(this.coreMax, this.coreHp + 0.5);
      this.pickupSurge = 2.8;
      this.spawnPulse(e.x, e.z, 0.8, 7, 0.45, COLORS.magenta);
      this.spawnFloatText(e.x, 3.8, e.z, "СИФОН ЗАКРЫТ · СЛИВ ОСТАНОВЛЕН", "#58f5b8", 1.15);
    }
    if (livePatch && (e.kind === "siege" || e.kind === "boss")) {
      this.hotSwapCd = 0;
      this.rebuildCd = 0;
      this.runbookCharges = this.runbookStatsNow().maxCharges;
      this.runbookTimer = 0;
      this.spawnPickup(e.x + 1.4, e.z - 1, "xp", 20);
      this.spawnFloatText(e.x, 4.8, e.z, "LIVE PATCH: CD RESET", "#b98bff", 1.2);
    }
    const spareChance = (e.kind === "download" ? 0.14 : e.kind === "video" ? 0.035 : e.kind === "sqli" ? 0.045 : 0.012) * (this.scenarioId === "friday" ? 1.5 : 1);
    if (this.rng.next() < spareChance || this.kills % 30 === 0 || e.kind === "boss") {
      this.spawnPickup(e.x + 0.8, e.z, "ssd", 1);
      if (e.kind === "boss") {
        this.spawnPickup(e.x - 1.2, e.z + 0.8, "ssd", 1);
        this.spawnPickup(e.x + 1.1, e.z - 0.9, "ssd", 1);
      }
    }
    if (this.rng.next() < (this.playerHp < 45 ? 0.022 : 0.009) || e.kind === "boss") {
      this.spawnPickup(e.x, e.z + 0.9, "coffee", 1);
    }
    const def = ENEMY_DEFS[e.kind];
    this.burst(e.x, 0.8, e.z, e.kind === "boss" ? 60 : 8, def.color, e.kind === "boss" ? 11 : 4.5, e.kind === "boss" ? 6 : 4);
    if (e.kind === "boss") {
      this.spawnPulse(e.x, e.z, 1, 14, 0.8, COLORS.amber);
      this.audio.sfx("explosion");
      this.spawnFloatText(e.x, 5, e.z, "P0 РЕШЁН!", "#58f5b8", 1.5);
      this.coreHp = Math.min(this.coreMax, this.coreHp + 10);
      this.announce("ИНЦИДЕНТ ЗАКРЫТ", `${e.waveId === 3 ? "ENDLESS MONOLITH" : e.waveId === 2 ? "ROOT CAUSE" : "MONOLITH 500"} закрыт · +8% SLA восстановлено`);
      for (let i = 0; i < this.projPool.active.length; i++) {
        if (this.projPool.active[i].team === 1) this.projPool.active[i].life = 0;
      }
    }
  }

  private sweepDeadEnemies(countStats = true): void {
    void countStats;
    const list = this.enemiesPool.active;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].dead) this.enemiesPool.releaseAt(i);
    }
  }

  private checkPlayerContact(): void {
    const minX = this.gridX(this.playerX - 3), maxX = this.gridX(this.playerX + 3);
    const minZ = this.gridZ(this.playerZ - 3), maxZ = this.gridZ(this.playerZ + 3);
    for (let gz = minZ; gz <= maxZ; gz++) {
      for (let gx = minX; gx <= maxX; gx++) {
        let h = this.gridHeads[gz * GRID_N + gx];
        while (h >= 0) {
          const e = this.gridSlots[h].enemy;
          h = this.gridSlots[h].next;
          if (e.dead) continue;
          const dx = e.x - this.playerX, dz = e.z - this.playerZ;
          const rr = e.radius + C.playerRadius;
          if (dx * dx + dz * dz < rr * rr && this.playerInvuln <= 0) {
            this.hurtPlayer(ENEMY_DEFS[e.kind].contactDamage);
            const d = Math.sqrt(dx * dx + dz * dz) || 1;
            this.playerX -= (dx / d) * 1.25;
            this.playerZ -= (dz / d) * 1.25;
            e.x += (dx / d) * 1.1;
            e.z += (dz / d) * 1.1;
            break;
          }
        }
      }
    }
  }

  private hurtPlayer(amount: number): void {
    if (this.playerInvuln > 0) return;
    this.playerHp = Math.max(0, this.playerHp - amount);
    this.playerInvuln = 0.72;
    this.lastHitAgo = 0;
    this.spawnFloatText(this.playerX, 3.6, this.playerZ, `-${Math.round(amount)} ФОКУС`, "#ff4d6d", 1.05);
    this.burst(this.playerX, 1, this.playerZ, 14, COLORS.red, 5, 4);
    this.spawnPulse(this.playerX, this.playerZ, 0.4, 3.2, 0.35, COLORS.red);
    this.audio.sfx("hurt");
  }

  private spawnPickup(x: number, z: number, kind: Pickup["kind"], value: number): void {
    const p = this.pickupPool.obtain();
    if (!p) return;
    p.x = x; p.z = z; p.kind = kind; p.value = value;
    p.life = 55; p.age = this.rng.range(0, 5);
  }

  private updatePickups(dt: number): void {
    const magnet = magnetRadius(this.passives.autoscale ?? 0) * (this.pickupSurge > 0 ? 5 : 1);
    const list = this.pickupPool.active;
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      p.age += dt;
      if (p.life <= 0) { this.pickupPool.releaseAt(i); continue; }
      const dx = this.playerX - p.x, dz = this.playerZ - p.z;
      const d = Math.hypot(dx, dz);
      if (d < magnet && d > 0.01) {
        const pull = p.kind === "xp" ? 24 : 14;
        p.x += (dx / d) * pull * dt;
        p.z += (dz / d) * pull * dt;
      }
      if (d < 1.3) {
        if (p.kind === "xp") {
          this.xp += p.value;
          this.audio.sfx("pickup");
        } else if (p.kind === "ssd") {
          this.collectSpareSsd();
        } else {
          this.playerHp = Math.min(this.playerMax, this.playerHp + 32);
          this.coreHp = Math.min(this.coreMax, this.coreHp + 1.5);
          this.burst(this.playerX, 1.2, this.playerZ, 16, COLORS.mint, 5, 4);
          this.audio.sfx("rebuild");
        }
        this.pickupPool.releaseAt(i);
      }
    }

    while (this.xp >= this.xpNext && this.phase === "playing") {
      this.xp -= this.xpNext;
      this.level += 1;
      this.xpNext = Math.floor(7 + this.level * 4.5 + this.level * this.level * 0.32);
      this.pendingLevels += 1;
    }
    if (this.pendingLevels > 0 && this.phase === "playing" && !this.debugFreezeXp) {
      this.pendingLevels -= 1;
      this.openLevelUp();
    }
  }

  private collectSpareSsd(): void {
    // One physical NVMe cartridge services the neediest cluster (not every rack at once).
    let best: ClusterState | null = null;
    let bestScore = -1;
    for (const c of this.clusters) {
      if (!c.active) continue;
      const avg = c.disks.reduce((a, b) => a + b, 0) / 8;
      const score = (c.provisioning > 0 ? 200 : 0) + (100 - avg) + (8 - c.disks.filter((v) => v > 0.1).length) * 8;
      if (score > bestScore) { bestScore = score; best = c; }
    }
    let revived = 0;
    if (best && (best.provisioning > 0 || best.disks.some((v) => v < 99))) {
      const deadIdx = best.disks.findIndex((v) => v <= 0.1);
      if (deadIdx >= 0) { best.disks[deadIdx] = 100; revived++; this.disksReplaced++; }
      for (let i = 0; i < 8; i++) if (best.disks[i] > 0.1) best.disks[i] = Math.min(100, best.disks[i] + 25);
      if (best.provisioning > 0) {
        best.provisioning = Math.max(0, best.provisioning - 4);
        if (best.provisioning <= 0) { best.provisioning = 0; best.disks.fill(100); }
      }
      if (best.disks[best.activeDisk] <= 0.1) best.activeDisk = Math.max(0, best.disks.findIndex((v) => v > 0.1));
      this.spawnPulse(best.x, best.z, 0.6, 4.2, 0.45, COLORS.mint);
      this.burst(best.x, 1.3, best.z, 16, COLORS.mint, 5, 4);
    }
    this.spawnFloatText(this.playerX, 3.8, this.playerZ, revived > 0 ? "+NVMe · +1 слот K8s" : bestScore >= 0 ? "+25% заряда K8s" : "+4% SLA", "#58f5b8", 0.95);
    if (bestScore < 0 || !best || best.disks.every((v) => v >= 99)) this.coreHp = Math.min(this.coreMax, this.coreHp + 4);
    if (this.ssdToastCd <= 0) {
      this.ssdToastCd = 3.5;
      this.announce("SPARE NVME INSTALLED", revived > 0 ? "Новый SSD установлен в самый изношенный кластер" : "Подзарядка наиболее изношенного кластера (+25%)");
    }
    this.burst(this.playerX, 1, this.playerZ, 14, COLORS.mint, 5, 4);
    this.audio.sfx("rebuild");
  }

  private updateEffects(dt: number): void {
    this.ssdToastCd = Math.max(0, this.ssdToastCd - dt);
    for (let i = this.partPool.active.length - 1; i >= 0; i--) {
      const p = this.partPool.active[i];
      p.life -= dt;
      if (p.life <= 0) { this.partPool.releaseAt(i); continue; }
      p.vy -= p.gravity * dt;
      p.vx *= 0.97; p.vz *= 0.97;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.08) { p.y = 0.08; p.vy = Math.abs(p.vy) * 0.35; }
    }
    for (let i = this.pulsePool.active.length - 1; i >= 0; i--) {
      const p = this.pulsePool.active[i];
      p.life -= dt;
      if (p.life <= 0) this.pulsePool.releaseAt(i);
    }
    for (let i = this.beamPool.active.length - 1; i >= 0; i--) {
      const b = this.beamPool.active[i];
      b.life -= dt;
      if (b.life <= 0) this.beamPool.releaseAt(i);
    }
    for (let i = this.strikePool.active.length - 1; i >= 0; i--) {
      const st = this.strikePool.active[i];
      st.life -= dt;
      if (st.life <= 0) this.strikePool.releaseAt(i);
    }
    for (let i = this.debrisPool.active.length - 1; i >= 0; i--) {
      const d = this.debrisPool.active[i];
      d.life -= dt;
      if (d.life <= 0) { this.debrisPool.releaseAt(i); continue; }
      d.vy -= 22 * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      d.rx += dt * 9; d.ry += dt * 6;
      if (d.y < 0.12) { d.y = 0.12; d.vy = Math.abs(d.vy) * 0.38; d.vx *= 0.7; d.vz *= 0.7; }
    }
  }

  private spawnParticle(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, color: number, gravity: number): void {
    const cap = this.quality === "low" ? 320 : C.maxParticles;
    if (this.partPool.active.length >= cap) return;
    const p = this.partPool.obtain();
    if (!p) return;
    p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz;
    p.life = p.maxLife = life; p.size = size; p.color = color; p.gravity = gravity;
  }

  private burst(x: number, y: number, z: number, count: number, color: number, speed: number, gravity: number): void {
    const scale = this.quality === "low" ? 0.5 : 1;
    const n = Math.max(2, Math.round(count * scale));
    for (let i = 0; i < n; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const s = this.rng.range(speed * 0.25, speed);
      this.spawnParticle(x, y, z, Math.cos(a) * s, this.rng.range(1.5, speed * 0.85), Math.sin(a) * s, this.rng.range(0.3, 0.7), this.rng.range(0.16, 0.34), color, gravity);
    }
  }

  private spawnPulse(x: number, z: number, fromR: number, toR: number, life: number, color: number): void {
    const p = this.pulsePool.obtain();
    if (!p) return;
    p.x = x; p.z = z; p.fromR = fromR; p.toR = toR;
    p.life = p.maxLife = life; p.color = color;
  }

  private spawnBeam(x1: number, z1: number, x2: number, z2: number, color: number, life: number, width = 0.16): void {
    const b = this.beamPool.obtain();
    if (!b) return;
    b.x1 = x1; b.z1 = z1; b.x2 = x2; b.z2 = z2;
    b.life = b.maxLife = life; b.color = color; b.width = width;
  }

  private announce(title: string, subtitle: string): void {
    this.announcementId += 1;
    this.announcement = { id: this.announcementId, title, subtitle };
    this.announcementTimer = 3.6;
    this.emitHud(true);
  }

  private endRun(victory: boolean, reason: string): void {
    if (this.phase === "gameover" || this.phase === "victory") return;
    this.phase = victory ? "victory" : "gameover";
    this.playerHp = Math.max(0, this.playerHp);
    this.coreHp = Math.max(0, this.coreHp);
    this.result = {
      victory, reason, time: this.runTime, kills: this.kills, rejects: this.rejects, leaks: this.leaks,
      completedStages: this.completedStages, finalStage: this.campaignLevel,
      processedGb: this.processedGb, peakRps: this.peakRps, level: this.level,
      disksReplaced: this.disksReplaced, clustersBuilt: this.clustersBuilt,
      roleTitle: (ROLE_MAP[this.roleId] ?? ROLE_MAP.network).title,
      interrupts: this.interrupts, siphonsClosed: this.siphonsClosed, protocolsTaken: this.protocols.size,
    };
    if (!this.savedResult) {
      this.saveBest(victory);
      this.savedResult = true;
    }
    this.audio.sfx(victory ? "win" : "lose");
    this.emitHud(true);
  }

  private formatClock(sec: number): string {
    const s = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }

  private getActiveSsdPct(): number {
    let sum = 0, count = 0;
    for (const c of this.clusters) {
      if (!c.active || c.provisioning > 0) continue;
      const idx = c.disks[c.activeDisk] > 0.1 ? c.activeDisk : c.disks.findIndex((v) => v > 0.1);
      if (idx >= 0) { sum += c.disks[idx]; count++; }
    }
    return count ? Math.round(sum / count) : 0;
  }

  emitHud(force: boolean): void {
    void force;
    const weaponHud: WeaponHud[] = [];
    for (const id of ["lb", "fw", "rl", "k8s", "gw", "lambda", "chaos"] as WeaponId[]) {
      const w = this.weapons[id];
      if (!w) continue;
      const item: WeaponHud = { id, level: w.level, readyRatio: this.weaponReady[id] ?? 1 };
      if (id === "k8s") {
        const activeClusters = this.clusters.filter((c) => c.active);
        const primary = activeClusters.find((c) => c.provisioning <= 0) ?? activeClusters[0];
        if (primary) {
          item.cluster = {
            disks: primary.disks.slice(),
            aliveCount: primary.disks.filter((d) => d > 0).length,
            activeIndex: primary.activeDisk,
            provisioning: primary.provisioning > 0,
            reloadRatio: primary.provisioning > 0 ? 1 - primary.provisioning / primary.provisionMax : 0,
            secondsLeft: primary.provisioning,
            clusterCount: activeClusters.length,
          };
        }
      }
      weaponHud.push(item);
    }
    let boss: Enemy | null = null;
    for (const e of this.enemiesPool.active) {
      if (e.dead || e.kind !== "boss") continue;
      if (!boss || (e.castTime > 0 && boss.castTime <= 0)) boss = e;
    }
    const roleDef = ROLE_MAP[this.roleId] ?? ROLE_MAP.network;
    const rs = this.runbookStatsNow();
    let siphonCount = 0;
    for (const e of this.enemiesPool.active) {
      if (!e.dead && e.kind === "siege" && e.stun <= 0 && Math.hypot(e.x - e.anchorX, e.z - e.anchorZ) < 1.6) siphonCount++;
    }
    const tracker = PROTOCOL_LIST
      .filter((p) => !this.protocols.has(p.id) && p.minStage <= this.campaignLevel + 1)
      .map((p) => ({
        p,
        doneCount: p.reqs.filter((r) => protocolOwnedLevel(r.kind, r.id, this.weapons, this.passives) >= r.level).length,
      }))
      .sort((a, b) => (b.doneCount / b.p.reqs.length) - (a.doneCount / a.p.reqs.length) || a.p.minStage - b.p.minStage)
      .slice(0, 4)
      .map(({ p }) => ({
        id: p.id, title: p.title, accent: p.accent,
        reqs: p.reqs.map((r) => ({ label: protocolReqShort(r), done: protocolOwnedLevel(r.kind, r.id, this.weapons, this.passives) >= r.level })),
      }));
    this.onHud({
      phase: this.phase,
      scenarioId: this.scenarioId,
      time: this.time,
      duration: this.duration,
      endless: this.endless,
      campaignLevel: this.campaignLevel,
      completedStages: this.completedStages,
      runTime: this.runTime,
      stageKills: this.kills - this.killsAtStageStart,
      stageLeaks: this.leaks - this.leaksAtStageStart,
      coresCount: this.activeCoreCount(),
      maxWeapons: maxWeaponSlotsForStage(this.campaignLevel),
      routeTitle: this.routeModifiers.title,
      routeOptions: this.routeOptions,
      supplyMode: this.supplyMode,
      cardContext: this.cardContext,
      roleId: this.roleId,
      roleTitle: roleDef.title,
      runbookName: roleDef.runbookName,
      runbookShort: roleDef.runbookShort,
      runbookCharges: this.runbookCharges,
      runbookMaxCharges: rs.maxCharges,
      runbookTimerRatio: this.runbookCharges >= rs.maxCharges ? 1 : clamp(this.runbookTimer / rs.recharge, 0, 1),
      runbookRecharge: rs.recharge,
      coreShield: this.coreShield,
      siphonRate: this.siphonRate,
      siphonCount,
      interrupts: this.interrupts,
      protocols: Array.from(this.protocols).map((id) => PROTOCOL_MAP[id]?.title ?? id),
      protocolTracker: tracker,
      level: this.level,
      xp: this.xp,
      xpNext: this.xpNext,
      coreHp: this.coreHp,
      coreMax: this.coreMax,
      playerHp: this.playerHp,
      playerMax: this.playerMax,
      kills: this.kills,
      rejects: this.rejects,
      leaks: this.leaks,
      streak: this.streak,
      overclock: this.overclock,
      hotSwapCd: this.hotSwapCd,
      hotSwapMax: this.hotSwapMax,
      activeSsdPct: this.getActiveSsdPct(),
      upgradeNote: this.upgradeNote,
      processedGb: this.processedGb,
      rps: this.rps,
      peakRps: this.peakRps,
      waveTitle: this.waveTitle,
      announcement: this.announcement,
      boss: boss ? { name: boss.waveId === 3 ? "ENDLESS MONOLITH" : boss.waveId === 2 ? "ROOT CAUSE" : "MONOLITH 500", hp: Math.max(0, boss.hp), maxHp: boss.maxHp, castRatio: boss.castTime > 0 ? clamp(boss.castTime / boss.castDuration, 0, 1) : 0 } : null,
      weapons: weaponHud,
      passives: { ...this.passives },
      dashCd: this.dashCd,
      dashMax: this.dashCdMax,
      rebuildCd: this.rebuildCd,
      rebuildMax: this.rebuildCdMax,
      cards: this.cards,
      rerollsLeft: this.rerollsLeft,
      result: this.result,
      muted: this.muted,
      shake: this.shake,
      quality: this.quality,
      best: this.best,
      perf: { fps: this.fps, calls: this.drawCalls, triangles: this.triangles, enemies: this.enemiesPool.active.length },
    });
  }

  // Non-visual verification helpers, used by automated browser checks only.
  debugPeak(): void {
    if (this.phase === "title" || this.phase === "gameover" || this.phase === "victory") this.startRun("friday");
    this.weapons.lb = { level: 6, timer: 0.1 };
    this.weapons.fw = { level: 5, timer: 0.1 };
    this.weapons.rl = { level: 5, timer: 0.1 };
    this.weapons.k8s = { level: 5, timer: 0.1 };
    this.weapons.gw = { level: 4, timer: 0.1 };
    this.weapons.lambda = { level: 4, timer: 0.2 };
    this.weapons.chaos = { level: 4, timer: 0.2 };
    this.passives.cdn = 3;
    this.ensureClusters();
    this.clusters[0].disks = [100, 100, 64, 0, 0, 0, 0, 0];
    this.clusters[0].activeDisk = 2;
    for (let i = 0; i < 210; i++) {
      const kinds: EnemyKind[] = ["text", "video", "download", "bot", "sqli"];
      const a = (i / 210) * Math.PI * 2 * 4.5 + this.rng.range(-0.08, 0.08);
      const r = 8 + (i % 14) * 1.6 + this.rng.range(0, 1.5);
      const e = this.spawnEnemy(kinds[i % kinds.length], a, r, i % 6, 1.1);
      if (e && i % 7 === 0) e.slow = 0.45;
    }
    this.rebuildGrid();
    this.time = Math.min(72, this.duration * 0.62);
    this.xp = 13;
    this.xpNext = Math.floor(10 + this.level * 6.5 + this.level * this.level * 0.42);
    this.debugFreezeXp = true;
    this.eventCursor = 7;
    this.rps = 420000;
    this.announce("ПИКОВЫЙ ТРАФИК: 420K RPS", "Все системы в бою · проверьте перегрев дисков");
    this.emitHud(true);
  }

  debugLevelUp(): void {
    if (this.phase !== "playing") return;
    this.debugFreezeXp = false;
    this.openLevelUp();
  }

  debugVictory(): void {
    if (this.phase === "title" || this.phase === "gameover") this.startRun();
    this.coreHp = 68;
    this.campaignLevel = C.victoryStage;
    this.completedStages = C.victoryStage;
    this.runTime = Math.max(this.runTime, this.duration);
    this.endRun(true, `Вы устояли все ${C.victoryStage} контуров релизного цикла! Кампания выиграна.`);
  }

  debugClearStage(): void {
    if (this.phase === "title" || this.phase === "gameover" || this.phase === "victory") this.startRun();
    this.time = this.duration + 0.1;
    if (this.phase === "playing") this.completeStage();
  }

  debugGameOver(): void {
    if (this.phase === "title") this.startRun();
    this.coreHp = 0;
    this.endRun(false, "Prod ушёл в 503: SLA полностью сгорел. Трафик прорвался сквозь периметр.");
  }

  debugSpawnBoss(): void {
    if (this.phase === "title") this.startRun("cyber");
    this.endless = false;
    this.spawnBoss("MONOLITH 500");
    for (let i = this.enemiesPool.active.length - 1; i >= 0; i--) {
      const e = this.enemiesPool.active[i];
      if (e.kind === "boss") { e.x = this.playerX + 6; e.z = this.playerZ - 11; break; }
    }
    this.emitHud(true);
  }

  debugDrainOneDisk(): void {
    for (const c of this.clusters) {
      if (!c.active) continue;
      const idx = c.disks.findIndex((d) => d > 0);
      if (idx >= 0) this.drainClusterDisk(c, 101, this.weapons.k8s?.level ?? 1);
      break;
    }
    this.emitHud(true);
  }

  debugInspect(): Record<string, unknown> {
    return {
      phase: this.phase, time: this.time, runTime: this.runTime, player: [this.playerX, this.playerZ],
      stageDuration: this.duration, endless: this.endless,
      cards: this.cards.map((c) => ({ kind: c.kind, id: c.id, title: c.title, tag: c.tag, key: c.key, synergyHint: c.synergyHint ?? null })),
      campaignLevel: this.campaignLevel, completedStages: this.completedStages,
      supplyMode: this.supplyMode, cores: this.cores.filter((c) => c.active).map((c) => [c.x, c.z]),
      routeOptions: this.routeOptions.map((o) => o.id),
      routeModifiers: this.routeModifiers,
      weapons: Object.fromEntries(Object.entries(this.weapons).map(([k, w]) => [k, w ? { level: w.level, timer: w.timer, ready: this.weaponReady[k] } : null])),
      enemyCount: this.enemiesPool.active.length, activeBeams: this.beamPool.active.length, activeStrikes: this.strikePool.active.length,
      enemies: [...this.enemiesPool.active].sort((a, b) => (b.kind === "boss" ? 1 : 0) - (a.kind === "boss" ? 1 : 0) || (b.castTime > 0 ? 1 : 0) - (a.castTime > 0 ? 1 : 0)).slice(0, 12).map((e) => ({ kind: e.kind, x: +e.x.toFixed(2), z: +e.z.toFixed(2), hp: +e.hp.toFixed(1), castTime: +e.castTime.toFixed(2), stun: +e.stun.toFixed(2), dead: e.dead })),
      projectileCount: this.projPool.active.length,
      projectiles: this.projPool.active.slice(0, 8).map((p) => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2), life: +p.life.toFixed(2), kind: p.kind })),
      clusters: this.clusters.filter((c) => c.active).map((c) => ({ x: +c.x.toFixed(1), z: +c.z.toFixed(1), cd: +c.cooldown.toFixed(2), disks: c.disks.map((d) => Math.round(d)), prov: +c.provisioning.toFixed(2) })),
      kills: this.kills, xp: this.xp, coreHp: this.coreHp, leaks: this.leaks, streak: this.streak, hotSwapCd: this.hotSwapCd,
      roleId: this.roleId, cardContext: this.cardContext, protocols: Array.from(this.protocols),
      runbookCharges: this.runbookCharges, runbookMaxCharges: this.runbookStatsNow().maxCharges, runbookMods: { ...this.runbookMods },
      runbookCasts: this.runbookCasts, coreShield: this.coreShield, siphonRate: +this.siphonRate.toFixed(2),
      interrupts: this.interrupts, siphonsClosed: this.siphonsClosed,
      hazards: this.hazardPool.active.map((h) => ({ x: +h.x.toFixed(1), z: +h.z.toFixed(1), warnLeft: +h.warnLeft.toFixed(2), burnLeft: +h.burnLeft.toFixed(2) })),
      beacons: this.beacons.map((b) => ({ x: +b.x.toFixed(1), z: +b.z.toFixed(1), progress: +b.progress.toFixed(2) })),
      shots: this.dbgShots, hits: this.dbgHits, leaked: this.dbgLeaked, accuracy: this.dbgShots ? +(this.dbgHits / this.dbgShots).toFixed(2) : 0,
    };
  }

  debugMaxBuild(): void {
    if (this.phase === "title" || this.phase === "gameover" || this.phase === "victory") this.startRun();
    for (const id of ["lb", "fw", "rl", "k8s", "gw", "lambda", "chaos"] as WeaponId[]) this.weapons[id] = { level: C.maxWeaponLevel, timer: 0.1 };
    for (const id of Object.keys(PASSIVE_META) as PassiveId[]) this.passives[id] = C.maxPassiveLevel;
    for (const p of PROTOCOL_LIST) this.protocols.add(p.id);
    for (const m of RUNBOOK_MOD_IDS) this.runbookMods[m] = RUNBOOK_MAX_LV;
    this.runbookCharges = this.runbookStatsNow().maxCharges;
    this.ensureClusters();
    this.pendingLevels = 0;
    this.debugFreezeXp = true;
    this.supplyMode = false;
    this.cardContext = "level";
    this.phase = "levelup";
    this.rerollsLeft = 0;
    this.cards = this.buildCards(false, "level");
    this.emitHud(true);
  }

  debugBuildShowcase(): void {
    if (this.phase === "title" || this.phase === "gameover" || this.phase === "victory") this.startRun();
    this.weapons.lb = { level: 2, timer: 0.1 };
    this.weapons.fw = { level: 2, timer: 0.1 };
    this.weapons.rl = { level: 2, timer: 0.1 };
    this.weapons.k8s = { level: 2, timer: 0.1 };
    this.passives.nvme = 1;
    this.passives.cdn = 1;
    this.passives.autoscale = 1;
    this.ensureClusters();
    this.pendingLevels = 0;
    this.debugFreezeXp = true;
    this.supplyMode = false;
    this.cardContext = "level";
    this.phase = "levelup";
    this.rerollsLeft = 2;
    this.cards = this.buildCards(false, "level");
    for (let i = 0; i < 25 && this.cards.filter((c) => c.kind === "protocol").length < 2; i++) {
      this.rerollSerial += 1;
      this.cards = this.buildCards(false, "level");
    }
    this.emitHud(true);
  }

  debugSpawnSieges(count = 3): void {
    if (this.phase === "title" || this.phase === "gameover" || this.phase === "victory") this.startRun();
    const cores = this.cores.filter((c) => c.active);
    for (let i = 0; i < count; i++) {
      const e = this.spawnEnemy("siege", (i / count) * Math.PI * 2 + 0.4, 33, i % 6, 1);
      if (!e) continue;
      const c = cores[i % cores.length] ?? this.cores[0];
      const a = (i / count) * Math.PI * 2 + 0.4;
      e.anchorX = c.x + Math.cos(a) * 11.5;
      e.anchorZ = c.z + Math.sin(a) * 11.5;
      e.x = e.anchorX; e.z = e.anchorZ;
    }
    if (this.phase !== "playing") this.phase = "playing";
    this.debugFreezeXp = true;
    this.playerInvuln = 4;
    this.playerX = cores[0].x + Math.cos(0.4) * 9.0;
    this.playerZ = cores[0].z + Math.sin(0.4) * 9.0;
    this.emitHud(true);
  }

  debugBossCast(): void {
    if (this.phase !== "playing") this.startRun(this.selectedScenario);
    this.spawnBoss("MONOLITH 500");
    const core = this.cores.find((c) => c.active) ?? this.cores[0];
    const e = [...this.enemiesPool.active].reverse().find((x) => x.kind === "boss" && !x.dead);
    if (!e) return;
    e.x = core.x + 8.5;
    e.z = core.z;
    e.hp = e.maxHp = 6000;
    e.castDuration = 3.6;
    e.castTime = 3.6;
    e.castDamage = 15;
    e.castTargetX = core.x; e.castTargetZ = core.z;
    e.attackTimer = 12; e.bulletTimer = 8;
    this.castStartHp.set(e.uid, e.hp);
    this.playerX = core.x + 4.5; this.playerZ = core.z + 2;
    this.playerInvuln = 8;
    this.debugFreezeXp = true;
    this.runbookCharges = this.runbookStatsNow().maxCharges;
    this.emitHud(true);
  }

  debugSpawnBeaconAtPlayer(): void {
    if (this.phase !== "playing") this.startRun(this.selectedScenario);
    this.debugFreezeXp = true;
    this.playerInvuln = 5;
    this.beacons.push({ id: this.beaconSeq++, x: this.playerX, z: this.playerZ, radius: 3.8, progress: 0, required: 1.2, life: 30, maxLife: 30 });
    this.emitHud(true);
  }

  debugSimulate(seconds: number, seed?: number, mode: "active" | "passive" | "negligent" | "circle" | "circle-rb" | "rookie" = "active", scenario?: ScenarioId, routeStrategy: "mixed" | "cores" | "safe" = "mixed") {
    if (seed !== undefined || scenario !== undefined || this.phase === "title") { this.startRun(scenario ?? this.scenarioId, seed); this.botOrbit = 0; }
    const dt = 1 / 60;
    const steps = Math.ceil(seconds / dt - 1e-6);
    let maxEnemiesSeen = 0;
    let nanFound = false;
    const scoreCard = (c: (typeof this.cards)[number]): number => {
      if (c.kind === "protocol") return 26;
      if (c.kind === "runbook") return c.id === "rb-power" || c.id === "rb-haste" ? 14 : 11;
      if (c.kind === "tactic") {
        if (c.id === "tac-sla") return this.coreHp < 50 ? 15 : 2.5;
        if (c.id === "tac-pipeline") return 5;
        if (c.id === "tac-ssd") return this.weapons.k8s ? 7 : 4;
        if (c.id === "tac-overclock") return 5.5;
        return 4.5;
      }
      if (c.kind === "weapon") {
        const w = c.id as WeaponId;
        const owned = this.weapons[w];
        const prio: Record<WeaponId, number> = { lb: 10, k8s: 10.5, fw: 9.5, rl: 8.5, gw: 13, lambda: 13.5, chaos: 12 };
        const grow = owned ? (owned.level < 5 ? 7 - owned.level * 0.5 : owned.level < 7 ? 3 : 0.5) : 3.5;
        return prio[w] + grow + (c.synergyHint ? 4.5 : 0);
      }
      const prio: Record<string, number> = { nvme: 6.2, cdn: 6.0, observability: 5.2, autoscale: 4.6, bluegreen: this.coreHp < 65 ? 6.5 : 4.0 };
      const lv = this.passives[c.id as PassiveId] ?? 0;
      return (lv < 5 ? (prio[c.id] ?? 5) - lv * 0.5 : 0.5) + (c.synergyHint ? 4.5 : 0);
    };
    for (let i = 0; i < steps; i++) {
      if (this.phase === "levelclear") {
        if (this.routeOptions.length === 0) break;
        let idx = 0;
        if (routeStrategy === "cores") {
          let bestC = -1;
          for (let k = 0; k < this.routeOptions.length; k++) {
            const id = this.routeOptions[k].id;
            const cc = id === "triple-prod" ? 3 : id === "dual-prod" ? 2 : 1;
            if (cc > bestC) { bestC = cc; idx = k; }
          }
        } else if (routeStrategy === "safe") {
          const si = this.routeOptions.findIndex((o) => o.id === "standard");
          idx = si >= 0 ? si : 0;
        } else {
          if (this.coreHp < 42) {
            const si = this.routeOptions.findIndex((o) => o.id === "standard");
            idx = si >= 0 ? si : 0;
          } else {
            const want = ["dual-prod", "hacker-front", "heavy-traffic", "triple-prod", "ddos-siege"][this.botRouteChoices % 5];
            const wi = this.routeOptions.findIndex((o) => o.id === want);
            idx = wi >= 0 ? wi : this.botRouteChoices % this.routeOptions.length;
          }
          this.botRouteChoices++;
        }
        this.chooseRoute(idx);
        continue;
      }
      if (this.phase === "levelup") {
        if (mode === "passive") { this.selectCard(0); }
        else if (mode === "circle" || mode === "circle-rb") {
          let best = 0, bestSc = -1;
          for (let k = 0; k < this.cards.length; k++) {
            const c = this.cards[k];
            const ownedW = c.kind === "weapon" ? (this.weapons[c.id as WeaponId]?.level ?? 0) : 0;
            const ownedP = c.kind === "passive" && (c.id in this.passives) ? (this.passives[c.id as PassiveId] ?? 0) : 0;
            const numOwnedW = Object.keys(this.weapons).length;
            let sc = c.kind === "weapon" ? (ownedW > 0 ? 20 + ownedW : (numOwnedW < 3 ? 11 : 2)) : c.kind === "passive" ? (ownedP > 0 ? 10 : 7) : c.kind === "protocol" ? 5 : c.kind === "runbook" ? 3 : 2;
            if (sc > bestSc) { bestSc = sc; best = k; }
          }
          this.selectCard(best);
        } else if (mode === "rookie") {
          // Casual player heuristic: grab 3–4 weapon types, level them, sprinkle useful passives.
          let best = 0, bestSc = -1;
          for (let k = 0; k < this.cards.length; k++) {
            const c = this.cards[k];
            const numOwnedW = Object.keys(this.weapons).filter((w) => (this.weapons as Record<string, { level: number } | undefined>)[w]).length;
            let sc = 4;
            if (c.kind === "weapon") {
              const owned = this.weapons[c.id as WeaponId]?.level ?? 0;
              const isT2 = c.id === "gw" || c.id === "lambda" || c.id === "chaos";
              sc = owned > 0 ? 16 - owned * 0.9 : (numOwnedW < 4 || isT2 ? 18 - numOwnedW * 1.5 : 2);
              if (c.id === "lb" || c.id === "fw" || c.id === "k8s") sc += 2;
              if (isT2 && owned === 0) sc = 26;
            } else if (c.kind === "passive") {
              const lv = (this.passives as Record<string, number | undefined>)[c.id] ?? 0;
              sc = lv < 3 ? (c.id === "nvme" || c.id === "autoscale" ? 12 : 10) - lv * 2 : 4;
            } else if (c.kind === "runbook") {
              sc = this.runbookMods[c.id as keyof typeof this.runbookMods] ? 7 : 8.5;
            } else if (c.kind === "protocol") {
              sc = 6.5;
            } else if (c.kind === "tactic") {
              sc = c.id === "tac-sla" ? 14 : 9;
            }
            if (sc > bestSc) { bestSc = sc; best = k; }
          }
          this.selectCard(best);
        } else {
          let bestIdx = 0, bestScore = -1;
          for (let k = 0; k < this.cards.length; k++) {
            const sc = scoreCard(this.cards[k]);
            if (sc > bestScore) { bestScore = sc; bestIdx = k; }
          }
          this.selectCard(bestIdx);
        }
      }
      if (this.phase !== "playing") break;
      if (mode === "passive") {
        this.setJoystick(0, 0);
        this.fixedUpdate(dt);
      } else if (mode === "circle" || mode === "circle-rb") {
        if (mode === "circle-rb" && this.runbookCharges >= 1) this.runbook();
        this.botOrbit += dt * 0.55;
        let cx = 0, cz = 0, cn = 0;
        for (const c of this.cores) if (c.active) { cx += c.x; cz += c.z; cn++; }
        cx /= Math.max(1, cn); cz /= Math.max(1, cn);
        const targetX = cx + Math.cos(this.botOrbit) * 8.5;
        const targetZ = cz + Math.sin(this.botOrbit) * 8.5;
        const mx = targetX - this.playerX, mz = targetZ - this.playerZ;
        const l = Math.hypot(mx, mz) || 1;
        this.setJoystick(mx / l, mz / l);
        this.fixedUpdate(dt);
      } else if (mode === "rookie") {
        // Imperfect human-like player: ~0.85s telegraph reaction, stays near core, engages nearby sieges.
        const rs = this.runbookStatsNow();
        let castBossNear = false;
        for (const e of this.enemiesPool.active) {
          if (!e.dead && e.kind === "boss" && e.castTime > 0 && e.castTime < 3.1 && Math.hypot(e.x - this.playerX, e.z - this.playerZ) <= rs.range + 3) castBossNear = true;
        }
        const siegeInRb = this.findChannelingSiege(Math.min(rs.range, 21));
        if (this.runbookCharges > 0 && (castBossNear || (siegeInRb && this.runbookCharges >= 2) || (this.runbookCharges >= rs.maxCharges && siegeInRb))) {
          this.runbook();
        }
        const nc = this.nearestCore(this.playerX, this.playerZ);
        const sway = 0.32 + 0.22 * Math.sin(this.runTime * 0.21) - 0.1 * Math.sin(this.runTime * 0.53);
        this.botOrbit += dt * sway;
        const rad = 6.4 + Math.sin(this.runTime * 0.19) * 1.4;
        let targetX = nc.x + Math.cos(this.botOrbit) * rad;
        let targetZ = nc.z + Math.sin(this.botOrbit) * rad;

        // Walk out to the nearest siphon if reasonably close to the core perimeter.
        let nearS: Enemy | null = null, nearSD = 14;
        for (const e of this.enemiesPool.active) {
          if (e.dead || e.kind !== "siege") continue;
          const d = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
          if (d < nearSD) { nearSD = d; nearS = e; }
        }
        if (nearS) {
          const dps = Math.hypot(nearS.x - this.playerX, nearS.z - this.playerZ) || 1;
          if (dps > 7.5) {
            targetX = nearS.x + ((this.playerX - nearS.x) / dps) * 6.8;
            targetZ = nearS.z + ((this.playerZ - nearS.z) / dps) * 6.8;
          } else {
            targetX = this.playerX + Math.cos(this.botOrbit * 2) * 2;
            targetZ = this.playerZ + Math.sin(this.botOrbit * 2) * 2;
          }
        } else if (this.cores.filter((c) => c.active).length > 1) {
          // Multi-Prod awareness: if far Prod core has enemies closing in, run to help defend it.
          let worstC: { x: number; z: number } | null = null, worstThreat = 3;
          for (const c of this.cores) {
            if (!c.active) continue;
            let cnt = 0;
            for (const e of this.enemiesPool.active) {
              if (e.dead || e.kind === "siege" || e.kind === "boss") continue;
              const d = Math.hypot(e.x - c.x, e.z - c.z);
              if (d < 10) cnt += e.kind === "download" || e.kind === "video" ? 1.6 : 1;
            }
            if (cnt > worstThreat) { worstThreat = cnt; worstC = c; }
          }
          if (worstC) {
            targetX = targetX * 0.35 + (worstC.x + Math.cos(this.botOrbit) * 5) * 0.65;
            targetZ = targetZ * 0.35 + (worstC.z + Math.sin(this.botOrbit) * 5) * 0.65;
          }
        }
        if (!nearS) {
          // Pick up XP/NVMe that drops reasonably close.
          let bestVal = 0;
          for (const p of this.pickupPool.active) {
            if (p.kind !== "xp" && p.kind !== "ssd") continue;
            const d = Math.hypot(p.x - this.playerX, p.z - this.playerZ);
            if (d > 8.5) continue;
            const v = (p.kind === "ssd" ? 18 : p.value) / (d + 3);
            if (v > bestVal) { bestVal = v; targetX = p.x; targetZ = p.z; }
          }
        }

        let mx = (targetX - this.playerX) * 1.4, mz = (targetZ - this.playerZ) * 1.4;
        for (const h of this.hazardPool.active) {
          const activeWarn = h.warnLeft > 0 && h.warnLeft < 0.88;
          const burn = h.burnLeft > 0;
          if (!activeWarn && !burn) continue;
          const ex = this.playerX - h.x, ez = this.playerZ - h.z;
          const d = Math.hypot(ex, ez);
          if (d < h.radius + 0.5) {
            mx += (ex / (d || 1)) * (h.radius + 0.5 - d) * 7;
            mz += (ez / (d || 1)) * (h.radius + 0.5 - d) * 7;
          }
        }
        for (const e of this.enemiesPool.active) {
          if (e.kind === "siege") continue;
          const ex = this.playerX - e.x, ez = this.playerZ - e.z;
          const d = Math.hypot(ex, ez);
          if (d < 2.4 && d > 0.01) { mx += (ex / d) * (2.4 - d) * 3; mz += (ez / d) * (2.4 - d) * 3; }
        }
        const l = Math.hypot(mx, mz) || 1;
        this.setJoystick(mx / l, mz / l);
        if (this.hotSwapCd <= 0 && this.clusters.some((c) => c.active && (c.provisioning > 3 || c.disks.some((d, i) => i === c.activeDisk && d < 35)))) this.hotSwap();
        if (this.rebuildCd <= 0 && (this.enemiesPool.active.filter((e) => !e.dead && Math.hypot(e.x - this.playerX, e.z - this.playerZ) < 8).length >= 18 || this.clusters.some((c) => c.active && c.provisioning > 4))) this.rebuild();
        this.fixedUpdate(dt);
      } else {
        const rs = this.runbookStatsNow();
        // Use manual Runbook decisively: casting boss, channeling sieges, or full-charge overflow.
        const hasSiegeInRange = Boolean(this.findChannelingSiege(rs.range));
        const castingBoss = this.enemiesPool.active.some((e) => !e.dead && e.kind === "boss" && e.castTime > 0 && Math.hypot(e.x - this.playerX, e.z - this.playerZ) <= rs.range + 3);
        if (this.runbookCharges > 0 && (castingBoss || hasSiegeInRange || (this.runbookCharges >= rs.maxCharges && this.enemiesPool.active.length > 24))) {
          this.runbook();
        }
        this.botOrbit += dt * 0.38;
        let homeX = 0, homeZ = 0, bestHomeD = Infinity;
        let secX = 0, secZ = 0, secD = Infinity;
        for (const c of this.cores) {
          if (!c.active) continue;
          const hd = Math.hypot(c.x - this.playerX, c.z - this.playerZ);
          if (hd < bestHomeD) {
            secD = bestHomeD; secX = homeX; secZ = homeZ;
            bestHomeD = hd; homeX = c.x; homeZ = c.z;
          } else if (hd < secD) { secD = hd; secX = c.x; secZ = c.z; }
        }
        if (secD < 1e8) { homeX = homeX * 0.68 + secX * 0.32; homeZ = homeZ * 0.68 + secZ * 0.32; }
        let targetX = homeX + Math.cos(this.botOrbit) * 6.2;
        let targetZ = homeZ + Math.sin(this.botOrbit) * 6.2;

        // Priority 1: intercept channeling sieges within reasonable reach.
        let siegeTarget: Enemy | null = null;
        let siegeBestD = 26;
        for (const e of this.enemiesPool.active) {
          if (e.dead || e.kind !== "siege") continue;
          const d = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
          if (d < siegeBestD) { siegeBestD = d; siegeTarget = e; }
        }
        if (siegeTarget) {
          targetX = targetX * 0.15 + siegeTarget.x * 0.85;
          targetZ = targetZ * 0.15 + siegeTarget.z * 0.85;
        } else {
          // Priority 2: grab field Patch Cache beacons when available.
          for (const b of this.beacons) {
            const d = Math.hypot(b.x - this.playerX, b.z - this.playerZ);
            if (d < 24) { targetX = b.x; targetZ = b.z; break; }
          }
        }

        let threat: Enemy | null = null; let threatD = 12.5; let tncX = 0, tncZ = 0;
        for (const e of this.enemiesPool.active) {
          if (e.dead || e.kind === "boss" || e.kind === "siege") continue;
          const nc = this.nearestCore(e.x, e.z);
          if (nc.dist < threatD) { threatD = nc.dist; threat = e; tncX = nc.x; tncZ = nc.z; }
        }
        if (!siegeTarget) {
          let bestVal = 0;
          for (const p of this.pickupPool.active) {
            if (p.kind !== "xp" && p.kind !== "ssd") continue;
            const d = Math.hypot(p.x - this.playerX, p.z - this.playerZ);
            const pickupRange = p.kind === "ssd" ? 15 : 10.5;
            if (d > pickupRange) continue;
            const val = (p.kind === "ssd" ? 26 : p.value) * 3 / (d + 2);
            if (val > bestVal) { bestVal = val; targetX = p.x; targetZ = p.z; }
          }
          if (threat && threatD < 6.5) {
            const dx = threat.x - tncX, dz = threat.z - tncZ;
            const tl = Math.hypot(dx, dz) || 1;
            targetX = tncX + (dx / tl) * Math.max(C.coreRadius + 1.4, tl - 2.2);
            targetZ = tncZ + (dz / tl) * Math.max(C.coreRadius + 1.4, tl - 2.2);
          } else if (threat && threatD < 9.5) {
            targetX = targetX * 0.3 + threat.x * 0.7; targetZ = targetZ * 0.3 + threat.z * 0.7;
          }
        }

        let mx = targetX - this.playerX, mz = targetZ - this.playerZ;
        let closeThreats = 0;
        let hazardDanger = 0;
        for (const h of this.hazardPool.active) {
          const ex = this.playerX - h.x, ez = this.playerZ - h.z;
          const d = Math.hypot(ex, ez);
          const dangerR = h.radius + 2.4;
          if (d < dangerR) {
            const w = h.warnLeft > 0 ? 9 * (1.4 - Math.min(1, h.warnLeft / h.warnTotal)) : 14;
            mx += (ex / (d || 1)) * (dangerR - d) * w;
            mz += (ez / (d || 1)) * (dangerR - d) * w;
            hazardDanger += (dangerR - d) / dangerR;
          }
        }
        for (const e of this.enemiesPool.active) {
          const ex = this.playerX - e.x, ez = this.playerZ - e.z;
          const d = Math.hypot(ex, ez);
          if (d < 3.4 && d > 0.01) {
            mx += (ex / d) * (3.4 - d) * 3.5; mz += (ez / d) * (3.4 - d) * 3.5;
            if (d < 2.6) closeThreats++;
          }
        }
        const len = Math.hypot(mx, mz) || 1;
        this.setJoystick(mx / len, mz / len);
        const needsSwap = this.clusters.some((c) => c.active && (c.provisioning > 2.2 || (c.provisioning <= 0 && c.disks.some((d, i) => (i === c.activeDisk ? d < 65 : d > 0.1 && d < 30)))));
        if (mode !== "negligent" && this.hotSwapCd <= 0 && needsSwap) this.hotSwap();
        const deadSlots = this.clusters.reduce((acc, c) => acc + (c.active ? c.disks.filter((d) => d <= 0.1).length : 0), 0);
        const needsRebuild = this.clusters.some((c) => c.active && c.provisioning > 4.5) || deadSlots >= 6 || (this.playerHp < 55 && closeThreats >= 3);
        if (mode !== "negligent" && this.rebuildCd <= 0 && needsRebuild) this.rebuild();
        if (this.dashCd <= 0 && (hazardDanger > 1.1 || (this.playerInvuln <= 0 && closeThreats >= 4))) this.dash();
        this.fixedUpdate(dt);
      }
      maxEnemiesSeen = Math.max(maxEnemiesSeen, this.enemiesPool.active.length);
      if (!Number.isFinite(this.playerX) || !Number.isFinite(this.coreHp)) { nanFound = true; break; }
    }
    this.setJoystick(0, 0);
    return {
      phase: this.phase, time: Math.round(this.runTime * 10) / 10, stageTime: Math.round(this.time * 10) / 10,
      campaignLevel: this.campaignLevel, completedStages: this.completedStages, coresCount: this.activeCoreCount(),
      coreHp: Math.round(this.coreHp * 10) / 10, playerHp: Math.round(this.playerHp * 10) / 10, level: this.level,
      kills: this.kills, leaks: this.leaks, maxEnemiesSeen, nanFound, disksReplaced: this.disksReplaced, overtimeStacks: this.overtimeStacks, passiveCount: Object.values(this.passives).reduce((a, b) => a + (b || 0), 0),
      diskPressureEvents: this.diskPressureEvents, provisionSeconds: Math.round(this.provisionSeconds * 10) / 10,
      protocols: Array.from(this.protocols), interrupts: this.interrupts, siphonsClosed: this.siphonsClosed, runbookCasts: this.runbookCasts,
      weapons: Object.fromEntries(Object.entries(this.weapons).map(([k, w]) => [k, w?.level ?? 0])),
    };
  }

  dispose(): void {
    this.input.dispose();
  }
}

export function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function formatRps(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 10_000) return `${(v / 1000).toFixed(0)}K`;
  if (v >= 1000) return `${(v / 1000).toFixed(1)}K`;
  return String(Math.round(v));
}
