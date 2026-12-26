const GAME_CODES = new Set([
  "KeyW", "KeyA", "KeyS", "KeyD",
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
  "Space", "KeyR", "KeyQ", "KeyE", "Escape", "KeyP", "Digit1", "Digit2", "Digit3",
]);

export class Input {
  private held = new Set<string>();
  private downAt = new Map<string, number>();
  private tapUntil = new Map<string, number>();
  private actions = new Set<string>();
  private joyX = 0;
  private joyZ = 0;
  private unsub: Array<() => void> = [];

  constructor() {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (document.body.dataset.uiModal === "1") return;
      if (GAME_CODES.has(e.code)) e.preventDefault();
      if (!e.repeat) {
        this.held.add(e.code);
        this.downAt.set(e.code, performance.now());
        this.tapUntil.delete(e.code);
        this.actions.add(e.code);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.held.delete(e.code);
      const pressedAt = this.downAt.get(e.code);
      if (pressedAt !== undefined && performance.now() - pressedAt < 220) {
        // Preserve quick taps that begin and end inside one long render frame.
        this.tapUntil.set(e.code, performance.now() + 240);
      }
      this.downAt.delete(e.code);
    };
    const reset = () => {
      this.held.clear();
      this.downAt.clear();
      this.tapUntil.clear();
      this.actions.clear();
      this.joyX = 0;
      this.joyZ = 0;
    };
    const onVisibility = () => {
      if (document.hidden) reset();
    };
    window.addEventListener("keydown", onKeyDown, { passive: false });
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", reset);
    document.addEventListener("visibilitychange", onVisibility);
    this.unsub.push(
      () => window.removeEventListener("keydown", onKeyDown),
      () => window.removeEventListener("keyup", onKeyUp),
      () => window.removeEventListener("blur", reset),
      () => document.removeEventListener("visibilitychange", onVisibility),
    );
  }

  private isDown(code: string): boolean {
    if (this.held.has(code)) return true;
    const until = this.tapUntil.get(code) ?? 0;
    if (until > performance.now()) return true;
    if (until !== 0) this.tapUntil.delete(code);
    return false;
  }

  get moveX(): number {
    let v = this.joyX;
    if (this.isDown("KeyA") || this.isDown("ArrowLeft")) v -= 1;
    if (this.isDown("KeyD") || this.isDown("ArrowRight")) v += 1;
    return Math.max(-1, Math.min(1, v));
  }

  /** Positive means forward: world -Z, i.e. up on the screen. */
  get moveZ(): number {
    let v = this.joyZ;
    if (this.isDown("KeyS") || this.isDown("ArrowDown")) v -= 1;
    if (this.isDown("KeyW") || this.isDown("ArrowUp")) v += 1;
    return Math.max(-1, Math.min(1, v));
  }

  setJoystick(nx: number, nyScreen: number): void {
    const len = Math.hypot(nx, nyScreen);
    const scale = len > 1 ? 1 / len : 1;
    this.joyX = nx * scale;
    this.joyZ = -nyScreen * scale;
  }

  trigger(code: string): void {
    this.actions.add(code);
  }

  consume(code: string): boolean {
    if (!this.actions.has(code)) return false;
    this.actions.delete(code);
    return true;
  }

  clearActions(): void {
    this.actions.clear();
  }

  dispose(): void {
    for (const off of this.unsub) off();
    this.unsub = [];
    this.held.clear();
    this.actions.clear();
  }
}
