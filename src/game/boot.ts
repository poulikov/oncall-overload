import { AudioSystem } from "./audio";
import { GameEngine } from "./engine";
import { WorldView } from "./scene";
import type { HudSnapshot, QualityTier, ScenarioId } from "./types";
import type { RoleId } from "./builds";

export interface GameController {
  startScenario(id?: ScenarioId): void;
  pause(): void;
  resume(): void;
  restart(): void;
  toTitle(): void;
  selectCard(index: number): void;
  reroll(): void;
  dash(): void;
  hotSwap(): void;
  chooseRoute(index: number): void;
  rebuild(): void;
  toggleMute(): void;
  toggleShake(): void;
  setQuality(q: QualityTier): void;
  selectScenario(id: ScenarioId): void;
  selectRole(roleId: RoleId): void;
  runbook(): void;
  castRunbookAt(clientX: number, clientY: number): void;
  continueEndless(): void;
  setJoystick(x: number, yScreen: number): void;
  trigger(code: string): void;
}

declare global {
  interface Window {
    __gameProbe?: () => { x: number; y: number; z: number; phase?: string };
    __GAME_READY__?: boolean;
    __gameDebug?: {
      peak: () => void;
      levelUp: () => void;
      victory: () => void;
      gameOver: () => void;
      boss: () => void;
      drainDisk: () => void;
      simulate: (seconds: number, seed?: number, mode?: string, scenario?: string, routeStrategy?: string) => unknown;
      clearStage: () => void;
      maxBuild: () => void;
      buildShowcase: () => void;
      spawnSieges: (count?: number) => void;
      bossCast: () => void;
      spawnBeacon: () => void;
      inspect: () => Record<string, unknown>;
      renderer: string;
      stats: () => { fps: number; calls: number; triangles: number; enemies: number; phase: string };
    };
  }
}

let activeSession: { dispose: () => void } | null = null;

export function startGame(canvas: HTMLCanvasElement, onHud?: (snapshot: HudSnapshot) => void): GameController {
  stopGame();
  const audio = new AudioSystem();
  let hudCallback = onHud ?? (() => {});
  const engine = new GameEngine(audio, (s) => hudCallback(s));
  const view = new WorldView(canvas, engine);

  let raf = 0;
  let running = true;
  let last = performance.now();
  let accumulator = 0;
  const STEP = 1 / 60;
  const frame = (now: number) => {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    let delta = (now - last) / 1000;
    last = now;
    if (delta > 0.2) delta = 0.2;

    // Handle modal/title transitions once per animation frame.
    if (engine.input.consume("Escape") || engine.input.consume("KeyP")) {
      if (engine.phase === "playing") engine.pause();
      else if (engine.phase === "paused") engine.resume();
    }
    if (engine.phase === "title" && engine.input.consume("Space")) engine.startRun();
    if (engine.phase === "levelup") {
      if (engine.input.consume("Digit1")) engine.selectCard(0);
      else if (engine.input.consume("Digit2")) engine.selectCard(1);
      else if (engine.input.consume("Digit3")) engine.selectCard(2);
      if (engine.input.consume("KeyR")) engine.reroll();
    }

    if (!document.hidden) {
      accumulator += delta;
      let steps = 0;
      while (accumulator >= STEP && steps < 6) {
        engine.fixedUpdate(STEP);
        accumulator -= STEP;
        steps++;
      }
      if (steps >= 6) accumulator = 0;
    } else {
      accumulator = 0;
    }
    view.render(delta);
    if (!window.__GAME_READY__) {
      window.__GAME_READY__ = true;
      engine.emitHud(true);
    }
  };

  // Remove the unused template-loop instance reference and run the custom smooth render loop.
  raf = requestAnimationFrame(frame);

  const onVisibility = () => {
    if (document.hidden && engine.phase === "playing") engine.pause();
  };
  document.addEventListener("visibilitychange", onVisibility);

  const controller: GameController = {
    startScenario: (id) => engine.startRun(id),
    pause: () => engine.pause(),
    resume: () => engine.resume(),
    restart: () => engine.startRun(),
    toTitle: () => engine.toTitle(),
    selectCard: (i) => engine.selectCard(i),
    reroll: () => engine.reroll(),
    dash: () => engine.dash(),
    hotSwap: () => engine.hotSwap(),
    chooseRoute: (index: number) => engine.chooseRoute(index),
    rebuild: () => engine.rebuild(),
    toggleMute: () => { engine.toggleMute(); },
    toggleShake: () => { engine.toggleShake(); },
    setQuality: (q) => { engine.setQuality(q); view.applyQuality(q); },
    selectScenario: (id) => engine.selectScenario(id),
    selectRole: (roleId) => engine.selectRole(roleId),
    runbook: () => engine.runbook(),
    castRunbookAt: (clientX, clientY) => {
      if (engine.phase !== "playing") return;
      const pt = view.screenToGround(clientX, clientY);
      if (pt) engine.castRunbook(pt.x, pt.z);
    },
    continueEndless: () => engine.continueEndless(),
    setJoystick: (x, y) => engine.setJoystick(x, y),
    trigger: (code) => engine.trigger(code),
  };

  engine.emitHud(true);
  window.__gameProbe = () => ({ x: engine.playerX, y: 0, z: engine.playerZ, phase: engine.phase });
  window.__gameDebug = {
    peak: () => engine.debugPeak(),
    levelUp: () => engine.debugLevelUp(),
    victory: () => engine.debugVictory(),
    gameOver: () => engine.debugGameOver(),
    boss: () => engine.debugSpawnBoss(),
    drainDisk: () => engine.debugDrainOneDisk(),
    simulate: (seconds: number, seed?: number, mode?: string, scenario?: string, routeStrategy?: string) => engine.debugSimulate(seconds, seed, ((mode === "passive" || mode === "negligent" || mode === "circle" || mode === "circle-rb" || mode === "rookie" ? mode : "active")), (scenario === "viral" || scenario === "cyber" || scenario === "friday" ? scenario : undefined), (routeStrategy === "cores" || routeStrategy === "safe" ? routeStrategy : "mixed")),
    clearStage: () => engine.debugClearStage(),
    maxBuild: () => engine.debugMaxBuild(),
    buildShowcase: () => engine.debugBuildShowcase(),
    spawnSieges: (count = 3) => engine.debugSpawnSieges(count),
    bossCast: () => engine.debugBossCast(),
    spawnBeacon: () => engine.debugSpawnBeaconAtPlayer(),
    inspect: () => engine.debugInspect(),
    renderer: view.rendererName,
    stats: () => ({
      fps: Math.round(engine.fps), calls: engine.drawCalls, triangles: engine.triangles,
      enemies: engine.enemiesPool.active.length, phase: engine.phase,
    }),
  };

  const dispose = () => {
    if (!running) return;
    running = false;
    cancelAnimationFrame(raf);
    document.removeEventListener("visibilitychange", onVisibility);
    engine.dispose();
    view.dispose();
    audio.dispose();
    delete window.__gameProbe;
    delete window.__gameDebug;
    window.__GAME_READY__ = false;
    if (activeSession?.dispose === dispose) activeSession = null;
  };
  activeSession = { dispose };
  void hudCallback;
  return controller;
}

export function stopGame(): void {
  activeSession?.dispose();
  activeSession = null;
}
