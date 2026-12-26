import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity, BookOpen, Bot, Check, ChevronRight, Clapperboard,
  Cpu, Download, Gauge, GitBranch, HardDrive, HeartPulse, Layers, MessageSquare,
  Network, Pause, Play, Radar, RefreshCw, Repeat2, AlertOctagon, RotateCcw, Server, Settings2, Shield,
  Flame, Crosshair, Hexagon, Route, CloudLightning, Atom, Shuffle, Skull, SlidersHorizontal, Sparkles, Terminal, Trophy, Volume2, VolumeX,
  Wind, Wrench, X, Zap,
} from "lucide-react";
import { startGame, stopGame, type GameController } from "@/game/boot";
import { CONCEPTS, ENEMY_DEFS, PASSIVE_META, SCENARIOS, SCENARIO_LIST, WEAPON_META } from "@/game/content";
import { formatRps, formatTime } from "@/game/engine";
import type { EnemyKind, HudSnapshot, QualityTier, ScenarioId } from "@/game/types";
import { ROLE_LIST, ROLE_MAP, PROTOCOL_MAP } from "@/game/builds";

type LocalModal = "handbook" | "concepts" | "settings" | null;

function iconFor(name: string, size = 20): ReactNode {
  switch (name) {
    case "network": return <Network size={size} />;
    case "shield": return <Shield size={size} />;
    case "gauge": return <Gauge size={size} />;
    case "server": return <Server size={size} />;
    case "harddrive": return <HardDrive size={size} />;
    case "layers": return <Layers size={size} />;
    case "wind": return <Wind size={size} />;
    case "radar": return <Radar size={size} />;
    case "gitbranch": return <GitBranch size={size} />;
    case "wrench": return <Wrench size={size} />;
    case "route": return <Route size={size} />;
    case "cloudzap": return <CloudLightning size={size} />;
    case "atom": return <Atom size={size} />;
    case "flame": return <Flame size={size} />;
    case "crosshair": return <Crosshair size={size} />;
    case "heart": return <HeartPulse size={size} />;
    case "refresh": return <RefreshCw size={size} />;
    case "repeat": return <Repeat2 size={size} />;
    case "sparkles": return <Sparkles size={size} />;
    case "zap": return <Zap size={size} />;
    default: return <Cpu size={size} />;
  }
}

function enemyIcon(kind: EnemyKind): ReactNode {
  switch (kind) {
    case "video": return <Clapperboard size={22} />;
    case "download": return <Download size={22} />;
    case "bot": return <Bot size={22} />;
    case "sqli": return <Terminal size={22} />;
    case "siege": return <Hexagon size={22} />;
    case "boss": return <Skull size={24} />;
    default: return <MessageSquare size={20} />;
  }
}

function colorHex(value: number): string {
  return `#${value.toString(16).padStart(6, "0")}`;
}

function formatGb(gb: number): string {
  return gb >= 1000 ? `${(gb / 1000).toFixed(2)} TB` : `${gb.toFixed(1)} GB`;
}

function SsdBank({ disks, activeIndex, compact = false }: { disks: number[]; activeIndex: number; compact?: boolean }) {
  return (
    <div className={`ssd-bank ${compact ? "compact" : ""}`} aria-label="Заряд SSD-дисков кластера">
      {disks.map((hp, i) => (
        <div
          key={i}
          className={`ssd-cell ${hp <= 0.1 ? "dead" : hp < 30 ? "critical" : hp < 60 ? "warn" : "ok"} ${i === activeIndex && hp > 0 ? "active" : ""}`}
          title={`NVMe #${i + 1}: ${Math.round(hp)}% ресурса`}
        >
          <span style={{ height: `${hp}%` }} />
        </div>
      ))}
    </div>
  );
}

function VirtualJoystick({ onMove }: { onMove: (x: number, yScreen: number) => void }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const updateFromEvent = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const max = rect.width * 0.32;
    const len = Math.hypot(dx, dy);
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    setKnob({ x: dx, y: dy });
    onMove(dx / max, dy / max);
  };

  const end = () => {
    pointerRef.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      ref={baseRef}
      className="joystick-base"
      role="application"
      aria-label="Сенсорный джойстик движения"
      onPointerDown={(e) => {
        e.preventDefault();
        pointerRef.current = e.pointerId;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ }
        updateFromEvent(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerRef.current === e.pointerId) updateFromEvent(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => { if (pointerRef.current === e.pointerId) end(); }}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <div className="joystick-cross" />
      <div className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}>
        <span />
      </div>
      <div className="joystick-caption">MOVE</div>
    </div>
  );
}

function SettingsBlock({ hud, controller }: { hud: HudSnapshot; controller: GameController }) {
  return (
    <div className="settings-block">
      <div className="setting-row">
        <div>
          <strong>Звук и синтвейв-пульс</strong>
          <span>Синтезируется прямо в браузере</span>
        </div>
        <button className="toggle-btn" onClick={() => controller.toggleMute()} aria-pressed={!hud.muted}>
          {hud.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          {hud.muted ? "Выкл" : "Вкл"}
        </button>
      </div>
      <div className="setting-row">
        <div>
          <strong>Тряска камеры</strong>
          <span>Толчки при уроне по SLA и инженеру</span>
        </div>
        <button className="toggle-btn" onClick={() => controller.toggleShake()} aria-pressed={hud.shake}>
          <Activity size={18} /> {hud.shake ? "Вкл" : "Выкл"}
        </button>
      </div>
      <div className="setting-row stacked">
        <div>
          <strong>Графика</strong>
          <span>Эконом-режим отключает тени и снижает частицы</span>
        </div>
        <div className="segmented">
          {(["high", "low"] as QualityTier[]).map((q) => (
            <button key={q} className={hud.quality === q ? "active" : ""} onClick={() => controller.setQuality(q)}>
              {q === "high" ? "Высокие" : "Эконом"}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Handbook({ tab, setTab }: { tab: "weapons" | "traffic" | "ssd"; setTab: (t: "weapons" | "traffic" | "ssd") => void }) {
  return (
    <div className="handbook">
      <div className="tab-bar" role="tablist" aria-label="Разделы справочника">
        <button role="tab" aria-selected={tab === "weapons"} className={tab === "weapons" ? "active" : ""} onClick={() => setTab("weapons")}>Системы</button>
        <button role="tab" aria-selected={tab === "traffic"} className={tab === "traffic" ? "active" : ""} onClick={() => setTab("traffic")}>Типы трафика</button>
        <button role="tab" aria-selected={tab === "ssd"} className={tab === "ssd" ? "active" : ""} onClick={() => setTab("ssd")}>Кластер и SSD</button>
      </div>

      {tab === "weapons" && (
        <div className="handbook-grid">
          {Object.values(WEAPON_META).map((w) => (
            <article key={w.id} className="info-card" style={{ borderTopColor: w.accent }}>
              <div className="info-card-head" style={{ color: w.accent }}>{iconFor(w.icon, 24)}<h3>{w.name}</h3></div>
              <p>{w.desc}</p>
              <div className="synergy-line"><Zap size={15} /> {w.synergy}</div>
            </article>
          ))}
          <article className="info-card wide campaign-guide-card">
            <h3>Контуры эскалации и Tier-2</h3>
            <p>Устояли 1:45 — выбираете следующий контур защиты: спокойный, с <strong>двумя</strong> или <strong>тремя Prod</strong> (общий SLA!), штурмом ботов или осадой боссов. За риск вы получаете больше телеметрии. На уровнях 2, 3 и 4 открываются Tier-2 системы: <strong>API Gateway</strong>, <strong>Lambda Storm</strong> и <strong>Chaos Monkey</strong>, а лимит слотов растёт с 4 до 7. Пройденный контур восстанавливает 25% фокуса инженера и даёт снабжение с ротацией Tier-2 бонусов.</p>
          </article>
          <article className="info-card wide campaign-guide-card">
            <h3>Как выжить после первого уровня: ручной Runbook, сифоны и протоколы</h3>
            <p>Бег по кругу больше не побеждает сам: <strong>осадные сифоны SLA</strong> встают в 11,5 м от ядра и качают SLA лучом (авто-оружие стреляет по ним в приоритете, но помогайте и бросайте Runbook [E] — замедление от Rate Limiter снижает слив), <strong>красные телеграфы</strong> предсказывают вашу траекторию и оставляют горящую зону (меняйте направление и режьте круг!), а боссы кастуют <strong>удар P0 по SLA</strong>. Закрывайте кольца <strong>Patch Cache</strong> на поле — они дают выбор протоколов прямо в бою.</p>
            <p><strong>Протоколы синергии</strong> открываются при комбинации инструментов (например, LB 2 открывает «BGP Mesh» — ядра сами стреляют пакетами). Каждый протокол и ветка Runbook имеют осознанный минус. Карточек-заглушек «Овертайм» в игре больше нет — любые три предложения всегда разные.</p>
          </article>
          <article className="info-card wide">
            <h3>Ручные команды инженера</h3>
            <div className="controls-grid">
              <div><kbd>WASD</kbd> или <kbd>↑↓←→</kbd><span>Движение (на телефоне — джойстик)</span></div>
              <div><kbd>SPACE</kbd><span>SSH-туннель: короткий неуязвимый рывок</span></div>
              <div><kbd>Q</kbd><span>Hot-Swap SSD: свежий диск в изношенный слот +15% живым (или −3.2с к DISK PRESSURE)</span></div>
              <div><kbd>R</kbd><span>Rolling Restart: ударная волна, +30% живым SSD и −5с к DISK PRESSURE</span></div>
              <div><kbd>E</kbd> или <kbd>ЛКМ</kbd><span>Ручной Runbook: клик по арене бьёт точно в точку; клавиша E/кнопка — авто-приоритет по кастам P0 и сифонам</span></div>
              <div><kbd>ESC</kbd> / <kbd>P</kbd><span>Пауза дежурства</span></div>
              <div><kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd><span>Выбор карты при апгрейде / снабжении или маршрута перехода</span></div>
              <div><kbd>R</kbd><span>Перетасовка карт (в окне улучшения и снабжения)</span></div>
            </div>
          </article>
        </div>
      )}

      {tab === "traffic" && (
        <div className="handbook-grid traffic-grid">
          {(Object.keys(ENEMY_DEFS) as EnemyKind[]).map((kind) => {
            const e = ENEMY_DEFS[kind];
            return (
              <article key={kind} className="info-card enemy-info" style={{ borderTopColor: colorHex(e.color) }}>
                <div className="info-card-head" style={{ color: colorHex(e.accent) }}>
                  <span className="enemy-glyph" style={{ background: colorHex(e.color) }}>{enemyIcon(kind)}</span>
                  <div><h3>{e.name}</h3><small>{e.tag}</small></div>
                </div>
                <div className="stat-chips">
                  <span>HP {e.hp}</span><span>SLA −{e.slaDamage}</span><span>{e.payloadGb} GB</span>
                </div>
                <p>{kind === "text" && "Основа нагрузки: летят плотными очередями с шести ingress-шлюзов к ядру Prod."}
                  {kind === "video" && "Тяжёлый поток с большим HP. Хорошо растапливается связкой CDN + Rate Limiter."}
                  {kind === "download" && "Медленный бронированный архив. Если дойдёт до ядра — сразу снимает заметный кусок SLA, но роняет запчасти NVMe."}
                  {kind === "bot" && "Распределённый DDoS: ускоряется в сторону инженера. Firewall/WAF наносит по нему ×2.3 урона."}
                  {kind === "sqli" && "Пытается добраться до базы, виляя при движении. Опасен для SLA. Держите его в зонах 429."}
                  {kind === "siege" && "Осадный узел-сифон: встаёт в 11,5 м от Prod Core и непрерывно выкачивает общий SLA (замедление Rate Limiter снижает слив, Runbook бьёт их с бонусом). Останавливает слив SLA, даёт опыт и сильный магнит кристаллов."}
                  {kind === "boss" && "P0-монолит: пуляет радиальными волнами 500-х и раз в ~10с начинает каст удара по SLA (3.6с). Сбейте каст Runbook (мгновенно + стун) или уроном в 15% его HP, иначе ядро потеряет 12–20% SLA."}</p>
              </article>
            );
          })}
        </div>
      )}

      {tab === "ssd" && (
        <div className="ssd-guide">
          <div className="ssd-demo-card">
            <div className="demo-label">КАССЕТА КЛАСТЕРА · ПРИМЕР</div>
            <SsdBank disks={[100, 100, 82, 46, 19, 0, 0, 0]} activeIndex={2} />
            <div className="demo-legend">
              <span className="c-mint">Новый</span><span className="c-cyan">Активный</span><span className="c-amber">Износ</span><span className="c-red">Отказ</span>
            </div>
          </div>
          <ol className="ssd-steps">
            <li><strong>1 SSD = 3 залпа.</strong> Плашка NVMe гаснет и вылетает с искрами буквально каждые несколько секунд боя — следите за 8 слотами кластера в HUD. Близкие враги дополнительно жгут I/O.</li>
            <li><strong>Ноль дисков — это DISK PRESSURE.</strong> Все 8 слотов пусты: кластер молчит ~8–9 секунд. Если просто переждать, стойка перезапустится лишь с <strong>4 дисками из 8</strong> и скоро снова замолчит.</li>
            <li><strong>Q — Hot-Swap (кулдаун 4.6с).</strong> Мгновенно ставит свежий SSD (100%) в самый изношенный живой слот, даёт +15% остальным живым дискам и бьёт кэш-импульсом вокруг кластера. Во время DISK PRESSURE срезает 3.2с ожидания.</li>
            <li><strong>Сгоревшие диски возвращают ваши ноги.</strong> Подобранная на поле зелёная плашка NVMe обслуживает самый изношенный кластер: воскрешает 1 мёртвый слот, даёт +25% живым и −4с простоя. NVMe падают из тяжёлых запросов и каждые 30 убийств.</li>
            <li><strong>R — Rolling Restart (кулдаун 15с).</strong> Ударная волна вокруг вас, сжигает вражеские пули, чинит живые SSD на +30% и срезает 5с DISK PRESSURE. Полный сброс стойки даёт лишь её полный перезапуск.</li>
          </ol>
        </div>
      )}
    </div>
  );
}

function ConceptsView({ onPlay }: { onPlay: () => void }) {
  const [active, setActive] = useState(0);
  const concept = CONCEPTS[active];
  return (
    <div className="concepts-view">
      <div className="tab-bar concepts-tabs" role="tablist" aria-label="Три концепта Bullet Heaven">
        {CONCEPTS.map((c, i) => (
          <button key={c.id} role="tab" aria-selected={active === i} className={active === i ? "active" : ""} onClick={() => setActive(i)}>
            <span>0{i + 1}</span> {i === 0 ? "OVERLOAD" : i === 1 ? "KERNEL PANIC" : "SHIP IT"}
          </button>
        ))}
      </div>
      <article className="concept-card">
        <div className="concept-topline">
          <span className={`concept-status ${active === 0 ? "live" : ""}`}>{concept.status}</span>
          <span className="mono muted">BULLET HEAVEN × BIGTECH</span>
        </div>
        <h3>{concept.title}</h3>
        <p className="concept-premise">{concept.premise}</p>
        <div className="concept-columns">
          <div><h4>Наступающий поток</h4><ul>{concept.horde.map((x) => <li key={x}>{x}</li>)}</ul></div>
          <div><h4>Оружие инженера</h4><ul>{concept.arsenal.map((x) => <li key={x}>{x}</li>)}</ul></div>
        </div>
        <div className="concept-hook"><Sparkles size={20} /><div><strong>Фишка с патронами</strong><p>{concept.hook}</p></div></div>
        <div className="concept-bosses"><Skull size={17} /><span><strong>Боссы:</strong> {concept.bosses}</span></div>
        {active === 0 && (
          <button className="btn primary concept-play" onClick={onPlay}><Play size={19} /> Играть этот концепт сейчас</button>
        )}
      </article>
    </div>
  );
}

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controllerRef = useRef<GameController | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [localModal, setLocalModal] = useState<LocalModal>(null);
  const [bookTab, setBookTab] = useState<"weapons" | "traffic" | "ssd">("weapons");
  const [bootError, setBootError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBootError(null);
    let controller: GameController | null = null;
    try {
      controller = startGame(canvas, (snapshot) => setHud(snapshot));
      controllerRef.current = controller;
    } catch (err) {
      console.warn("WebGL initialization failed:", err);
      setBootError("Браузер не смог создать WebGL-контекст. Включите аппаратное ускорение в настройках браузера и нажмите «Повторить».");
    }
    return () => {
      controllerRef.current = null;
      stopGame();
      delete document.body.dataset.uiModal;
    };
  }, [retryCount]);

  useEffect(() => {
    document.body.dataset.uiModal = localModal ? "1" : "0";
    const phase = hud?.phase;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.key === "Escape" && localModal) {
        e.preventDefault();
        setLocalModal(null);
        return;
      }
      if (localModal) return;
      if (phase === "levelup" || phase === "levelclear") {
        const codes = phase === "levelup" ? ["Digit1", "Digit2", "Digit3", "KeyR"] : ["Digit1", "Digit2", "Digit3"];
        if (codes.includes(e.code)) {
          e.preventDefault();
          controllerRef.current?.trigger(e.code);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [localModal, hud?.phase]);

  const c = controllerRef.current;
  const isPlaying = hud?.phase === "playing";
  const scenario = hud ? SCENARIOS[hud.scenarioId] : SCENARIOS.viral;

  const openBook = (tab: "weapons" | "traffic" | "ssd" = "weapons") => {
    setBookTab(tab);
    setLocalModal("handbook");
  };

  return (
    <div id="game-root" className="game-shell">
      <canvas
        id="game-canvas"
        ref={canvasRef}
        onPointerDown={(e) => {
          if (!isPlaying || localModal) return;
          if (e.pointerType === "mouse" && e.button !== 0) return;
          controllerRef.current?.castRunbookAt(e.clientX, e.clientY);
        }}
      />
      <div className="fx-vignette" aria-hidden="true" />

      {!hud && !bootError && <div className="boot-screen"><span className="pulse-dot" /> BOOTSTRAP PROD…</div>}
      {bootError && (
        <div className="modal-backdrop">
          <section className="modal-panel" role="alert">
            <div className="modal-kicker">GRAPHICS CONTEXT OFFLINE</div>
            <h2>Нужен WebGL</h2>
            <p className="modal-lead">{bootError}</p>
            <button className="btn primary" onClick={() => setRetryCount((n) => n + 1)}><RefreshCw size={18} /> Повторить инициализацию</button>
          </section>
        </div>
      )}

      {/* TITLE */}
      {hud?.phase === "title" && !localModal && (
        <main className="title-screen">
          <div className="title-inner">
            <section className="hero-copy">
              <div className="build-pill"><span className="pulse-dot" /> BIGTECH CORP · INCIDENT SIMULATOR</div>
              <h1 className="game-logo">ON-CALL<span>OVERLOAD</span></h1>
              <p className="hero-lead">Инженер против бесконечного RPS — ручной Runbook, сифоны и протоколы билда.</p>
              <p className="hero-body">Пять контуров релизного цикла. Уничтожайте осадные сифоны, уходите с предсказанных ударов, сбивайте касты боссов Runbook и собирайте синергии протоколов под выбранную роль.</p>

              <div className="hero-actions">
                <button className="btn primary hero-start" onClick={() => controllerRef.current?.startScenario()}>
                  <Play size={22} fill="currentColor" />
                  <span>ПРИНЯТЬ ДЕЖУРСТВО<small>{scenario.title} · кампания из 5 контуров</small></span>
                  <kbd>SPACE</kbd>
                </button>
                <div className="secondary-actions">
                  <button className="btn ghost" onClick={() => setLocalModal("concepts")}><Layers size={18} /> 3 концепта игр</button>
                  <button className="btn ghost" onClick={() => openBook("weapons")}><BookOpen size={18} /> Как играть</button>
                  <button className="btn icon-btn" aria-label="Настройки" onClick={() => setLocalModal("settings")}><Settings2 size={20} /></button>
                </div>
              </div>

              <div className="controls-ribbon">
                <span><kbd>WASD</kbd> движение</span>
                <span><kbd>SPACE</kbd> SSH-рывок</span>
                <span><kbd>Q</kbd> Hot-Swap SSD</span>
                <span><kbd>R</kbd> Rolling Restart</span>
                <span><kbd>E</kbd> / <kbd>ЛКМ</kbd> Runbook</span>
              </div>
              <p className="local-note">Авто-огонь · рекорды и настройки хранятся только в этом браузере.</p>
            </section>

            <section className="scenario-dock" aria-label="Выбор инцидента">
              <div className="dock-header">
                <div><span className="eyebrow">ВЫБЕРИТЕ ИНЦИДЕНТ</span><h2>Три варианта катастрофы</h2></div>
                <span className="dock-count">03</span>
              </div>
              <div className="role-picker" aria-label="Роль инженера">
                <div className="role-picker-head"><span className="eyebrow">РОЛЬ ИНЖЕНЕРА</span><span className="role-runbook-tag">Runbook: {ROLE_MAP[hud.roleId]?.runbookName}</span></div>
                <div className="role-grid-3">
                  {ROLE_LIST.map((r) => {
                    const active = hud.roleId === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        className={`role-btn ${active ? "active" : ""}`}
                        style={{ "--role-accent": r.accent } as React.CSSProperties}
                        onClick={() => controllerRef.current?.selectRole(r.id)}
                        aria-pressed={active}
                        title={r.talent}
                      >
                        <span className="role-btn-icon" style={{ color: r.accent }}>{iconFor(r.icon, 18)}</span>
                        <strong>{r.short === "SRE" ? "SRE-пожарный" : r.short === "NET" ? "Сетевик" : "Platform"}</strong>
                      </button>
                    );
                  })}
                </div>
                <p className="role-talent-line">{ROLE_MAP[hud.roleId]?.talent}</p>
              </div>
              <div className="scenario-list">
                {SCENARIO_LIST.map((s) => {
                  const active = s.id === hud.scenarioId;
                  return (
                    <button
                      key={s.id}
                      className={`scenario-card ${active ? "active" : ""}`}
                      style={{ "--scenario-accent": s.accent } as React.CSSProperties}
                      onClick={() => controllerRef.current?.selectScenario(s.id)}
                      aria-pressed={active}
                    >
                      <span className="scenario-radio">{active && <Check size={14} strokeWidth={3} />}</span>
                      <div className="scenario-content">
                        <div className="scenario-title-row"><strong>{s.title}</strong><span className="difficulty-tag">{s.difficulty}</span></div>
                        <span className="scenario-subtitle">{s.subtitle}</span>
                        <p>{s.description}</p>
                        <div className="loadout-tags">
                          {Array.from(new Set([...Object.keys(ROLE_MAP[hud.roleId]?.loadout ?? {}), ...Object.keys(s.startWeapons)])).map((w) => <span key={w}>{WEAPON_META[w as keyof typeof WEAPON_META].short}</span>)}
                          <span>1:45 на контур</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="dock-record">
                <Trophy size={16} />
                {hud.best[hud.scenarioId].bestTime > 0
                  ? <span>Лучший отчёт: <strong>{formatTime(hud.best[hud.scenarioId].bestTime)}</strong> · контуров пройдено: <strong>{hud.best[hud.scenarioId].bestStage ?? 0}</strong> · убито {hud.best[hud.scenarioId].bestKills} · побед {hud.best[hud.scenarioId].wins}</span>
                  : <span>По этому инциденту пока нет отчётов. Смените цифры.</span>}
              </div>
            </section>
          </div>
          <div className="diorama-badge"><span className="pulse-dot" /> LIVE 3D // K8s NVME HOT-SWAP</div>
        </main>
      )}

      {/* IN-GAME HUD */}
      {hud && hud.phase !== "title" && (
        <div className="ui-layer">
          <header className="hud-top">
            <div className="status-panel glass-panel">
              <div className="status-brand"><span className={`pulse-dot ${hud.coreHp < 35 ? "danger" : ""}`} /> BIGTECH // {hud.coresCount > 1 ? `${hud.coresCount} PROD CORES` : "PROD CORE"}</div>
              <div className="meter-row">
                <div className="meter-label"><span><Server size={14} /> SLA / Uptime {hud.coreShield > 0 && <em className="shield-badge" title="Временный щит поглощает урон по SLA">Щит +{hud.coreShield.toFixed(0)}%</em>}</span><strong className={hud.coreHp < 30 ? "c-red" : ""}>{hud.coreHp.toFixed(hud.coreHp < 20 ? 1 : 0)}%</strong></div>
                <div className="meter-track sla"><div className={`meter-fill ${hud.coreHp < 30 ? "danger" : hud.coreHp < 60 ? "warn" : ""}`} style={{ width: `${Math.max(0, (hud.coreHp / hud.coreMax) * 100)}%` }} /></div>
              </div>
              <div className="meter-row compact-meter">
                <div className="meter-label"><span><HeartPulse size={13} /> Фокус инженера</span><strong>{Math.ceil(hud.playerHp)}</strong></div>
                <div className="meter-track focus"><div className="meter-fill focus-fill" style={{ width: `${Math.max(0, (hud.playerHp / hud.playerMax) * 100)}%` }} /></div>
              </div>
            </div>

            <div className="center-hud">
              <div className="timer-panel glass-panel">
                <div className="timer-main">{formatTime(hud.time)}</div>
                <div className="timer-sub">{hud.endless ? `БЕСКОНЕЧНАЯ ЭСКАЛАЦИЯ · УР. ${hud.campaignLevel}` : `КОНТУР ${hud.campaignLevel} · ДО РЕЛИЗА ${formatTime(Math.max(0, hud.duration - hud.time))}`}</div>
                <div className="rps-row"><Activity size={14} /><strong>{formatRps(hud.rps)}</strong><span>RPS · {hud.waveTitle}</span></div>
                <div className="route-mini-row"><span>{hud.routeTitle}</span>{hud.coresCount > 1 && <b className="cores-badge">PROD ×{hud.coresCount}</b>}</div>
              </div>
              {hud.boss && (
                <div className="boss-bar glass-panel">
                  <div className="boss-label"><span><Skull size={14} /> {hud.boss.name}</span><span>P0 INCIDENT</span></div>
                  <div className="meter-track boss"><div className="meter-fill danger" style={{ width: `${Math.max(0, (hud.boss.hp / hud.boss.maxHp) * 100)}%` }} /></div>
                  {hud.boss.castRatio > 0 && (
                    <div className="boss-cast-track" role="alert">
                      <div className="boss-cast-fill" style={{ width: `${hud.boss.castRatio * 100}%` }} />
                      <span>КАСТ P0 ПО SLA — Runbook [E] / клик или 15% HP босса!</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="hud-actions">
              <div className="mini-kills glass-panel" title="200 OK — отбитые запросы. 5xx — прорвавшиеся к ядру утечки.">
                <span>200 OK</span><strong>{hud.kills}</strong>
                <small className={hud.leaks > 0 ? "leak-counter" : ""}><AlertOctagon size={10} /> {hud.leaks} утеч.</small>
              </div>
              <button className="hud-icon-btn" onClick={() => controllerRef.current?.toggleMute()} aria-label={hud.muted ? "Включить звук" : "Выключить звук"}>
                {hud.muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
              </button>
              <button className="hud-icon-btn" onClick={() => controllerRef.current?.pause()} aria-label="Пауза" disabled={!isPlaying}>
                <Pause size={20} />
              </button>
            </div>
          </header>

          {isPlaying && hud.siphonCount > 0 && (
            <div className="siphon-alert glass-panel" role="alert">
              <AlertOctagon size={16} />
              <div>
                <strong>СИФОНЫ КАЧАЮТ SLA: −{hud.siphonRate.toFixed(1)}%/с ({hud.siphonCount})</strong>
                <span>Уничтожьте или киньте Runbook [E]</span>
              </div>
            </div>
          )}

          {hud.announcement && isPlaying && (
            <div className="incident-banner" key={hud.announcement.id}>
              <span>INCIDENT BROADCAST</span>
              <strong>{hud.announcement.title}</strong>
              <p>{hud.announcement.subtitle}</p>
            </div>
          )}

          <aside className="loadout-panel" aria-label="Активные системы">
            {hud.weapons.map((w) => {
              const meta = WEAPON_META[w.id];
              return (
                <div key={w.id} className={`weapon-chip glass-panel ${w.cluster?.provisioning ? "provisioning" : ""}`} style={{ borderLeftColor: meta.accent }}>
                  <div className="weapon-chip-head">
                    <span className="weapon-chip-icon" style={{ color: meta.accent }}>{iconFor(meta.icon, 17)}</span>
                    <strong>{meta.name}</strong>
                    <span className="level-badge">Lv.{w.level}</span>
                  </div>
                  {w.cluster ? (
                    <>
                      <SsdBank disks={w.cluster.disks} activeIndex={w.cluster.activeIndex} compact />
                      <div className={`ssd-status ${w.cluster.provisioning ? "danger-text" : ""}`}>
                        {w.cluster.provisioning
                          ? `DISK PRESSURE · ${w.cluster.secondsLeft.toFixed(1)}с`
                          : `${w.cluster.aliveCount}/8 живы · SSD ${Math.round(w.cluster.disks[w.cluster.activeIndex] ?? 0)}%`}
                      </div>
                    </>
                  ) : (
                    <div className="weapon-cd-track"><span style={{ width: `${Math.round(w.readyRatio * 100)}%`, background: meta.accent }} /></div>
                  )}
                </div>
              );
            })}
            {Object.keys(hud.passives).length > 0 && (
              <div className="passive-strip">
                {(Object.entries(hud.passives) as Array<[keyof typeof PASSIVE_META, number]>).map(([id, lv]) => (
                  <span key={id} title={`${PASSIVE_META[id].name} · ур. ${lv}`} style={{ color: PASSIVE_META[id].accent }}>{iconFor(PASSIVE_META[id].icon, 15)}<small>{lv}</small></span>
                ))}
              </div>
            )}
            {(hud.protocols.length > 0 || hud.protocolTracker.length > 0) && (
              <div className="protocol-tracker glass-panel" aria-label="Протоколы синергии">
                <div className="protocol-tracker-head"><GitBranch size={12} /> ПРОТОКОЛЫ {hud.protocols.length > 0 && <b>{hud.protocols.length}/9</b>}</div>
                {hud.protocols.length > 0 && (
                  <div className="protocol-owned-list">
                    {hud.protocols.map((title) => (
                      <span key={title} style={{ color: PROTOCOL_MAP[Object.keys(PROTOCOL_MAP).find((k) => PROTOCOL_MAP[k].title === title) ?? ""]?.accent ?? "#58f5b8" }} title={title}>◆ {title}</span>
                    ))}
                  </div>
                )}
                <div className="protocol-req-list">
                  {hud.protocolTracker.slice(0, 3).map((pt) => (
                    <div key={pt.id} className="protocol-req-row">
                      <span style={{ color: pt.accent }}>{pt.title}</span>
                      <div className="protocol-req-tags">
                        {pt.reqs.map((r) => <small key={r.label} className={r.done ? "done" : ""}>{r.done ? "✓ " : ""}{r.label}</small>)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </aside>

          {isPlaying && hud.upgradeNote && (
            <div className="upgrade-note glass-panel" key={hud.upgradeNote.id}>
              <strong>{hud.upgradeNote.title}</strong><span>{hud.upgradeNote.detail}</span>
            </div>
          )}

          {isPlaying && hud.time < 21 && (
            <div className="coach-strip glass-panel">
              <span className="desktop-coach">
                {hud.time < 6 ? "E или клик по арене — ручной Runbook: мощный удар со стуном по сифонам и боссам"
                  : hud.time < 13 ? "Следите за красными кольцами — снаряд летит туда, где вы будете через секунду"
                  : "Сифоны (бордовые обелиски) качают SLA с дистанции — выходите на них или кидайте Runbook"}
              </span>
              <span className="mobile-coach">Тап по арене или кнопка Runbook — точечный удар. Сбивает сифоны и касты P0</span>
            </div>
          )}

          <div className="xp-dock glass-panel">
            <div className="xp-info"><strong>LVL {hud.level}</strong>{hud.overclock > 0 ? <span className="streak-hot overclock-badge">⚡ OVERCLOCK ×1.3 · {hud.overclock.toFixed(1)}с</span> : <span className={hud.streak >= 20 ? "streak-hot" : ""} title="30 отбитых запросов подряд без утечки в ядро = OVERCLOCK (+30% скорости огня на 7с) и −1.5с к перезарядке Q и R">Стрик {hud.streak}/30 · OVERCLOCK</span>}<span>{hud.xp}/{hud.xpNext}</span></div>
            <div className="meter-track xp"><div className="meter-fill xp-fill" style={{ width: `${Math.min(100, (hud.xp / hud.xpNext) * 100)}%` }} /></div>
          </div>

          <div className="ability-dock">
            <button
              className="ability-btn glass-panel runbook-btn"
              onClick={() => controllerRef.current?.runbook()}
              disabled={!isPlaying || hud.runbookCharges <= 0}
              title={`${hud.runbookName} — ${hud.runbookShort}. Клавиша E (авто-приоритет) или клик/тап по точке арены. Зарядов: ${hud.runbookCharges}/${hud.runbookMaxCharges}, откат ${hud.runbookRecharge.toFixed(1)}с`}
            >
              <span className="ability-icon"><Crosshair size={22} /></span>
              <span className="ability-text"><strong>Runbook</strong><small>{hud.runbookCharges}/{hud.runbookMaxCharges} · {hud.runbookShort}</small></span>
              <span className="runbook-pips" aria-label={`Заряды Runbook: ${hud.runbookCharges} из ${hud.runbookMaxCharges}`}>
                {Array.from({ length: hud.runbookMaxCharges }, (_, i) => <i key={i} className={i < hud.runbookCharges ? "on" : ""} />)}
              </span>
              <kbd>E</kbd>
              {hud.runbookCharges < hud.runbookMaxCharges && <span className="runbook-recharge-bar" style={{ width: `${Math.round(hud.runbookTimerRatio * 100)}%` }} />}
            </button>
            <button className="ability-btn glass-panel" onClick={() => controllerRef.current?.dash()} disabled={!isPlaying || hud.dashCd > 0}>
              <span className="ability-icon"><Zap size={21} /></span>
              <span className="ability-text"><strong><span className="lbl-desktop">SSH-туннель</span><span className="lbl-mobile">Рывок</span></strong><small>{hud.dashCd > 0 ? `Перезарядка ${hud.dashCd.toFixed(1)}с` : "Готов к рывку"}</small></span>
              <kbd>SPACE</kbd>
              {hud.dashCd > 0 && <span className="ability-cd-fill" style={{ height: `${(hud.dashCd / hud.dashMax) * 100}%` }} />}
            </button>
            {(() => {
              const hasK8s = hud.weapons.some((w) => w.id === "k8s");
              return (
                <button className="ability-btn glass-panel hotswap-btn" onClick={() => controllerRef.current?.hotSwap()} disabled={!isPlaying || hud.hotSwapCd > 0 || !hasK8s} title="Q — свежий SSD в самый изношенный живой слот (+15% остальным живым) или −3.2с к DISK PRESSURE">
                  <span className="ability-icon"><Repeat2 size={21} /></span>
                  <span className="ability-text"><strong><span className="lbl-desktop">Hot-Swap SSD</span><span className="lbl-mobile">Hot-Swap</span></strong><small>{hud.hotSwapCd > 0 ? `Перезарядка ${hud.hotSwapCd.toFixed(1)}с` : !hasK8s ? "Нужен кластер K8s" : hud.activeSsdPct < 99 ? `SSD ${hud.activeSsdPct}% → 100%` : "Готов · стойка полна"}</small></span>
                  <kbd>Q</kbd>
                  {hud.hotSwapCd > 0 && <span className="ability-cd-fill" style={{ height: `${(hud.hotSwapCd / hud.hotSwapMax) * 100}%` }} />}
                </button>
              );
            })()}
            <button className="ability-btn glass-panel rebuild-btn" onClick={() => controllerRef.current?.rebuild()} disabled={!isPlaying || hud.rebuildCd > 0}>
              <span className="ability-icon"><HardDrive size={21} /></span>
              <span className="ability-text"><strong><span className="lbl-desktop">Rolling Restart</span><span className="lbl-mobile">Restart</span></strong><small>{hud.rebuildCd > 0 ? `Ожидание ${hud.rebuildCd.toFixed(1)}с` : "+30% живым SSD + волна"}</small></span>
              <kbd>R</kbd>
              {hud.rebuildCd > 0 && <span className="ability-cd-fill" style={{ height: `${(hud.rebuildCd / hud.rebuildMax) * 100}%` }} />}
            </button>
          </div>

          {isPlaying && <div className="touch-joystick-wrap"><VirtualJoystick onMove={(x, y) => controllerRef.current?.setJoystick(x, y)} /></div>}
        </div>
      )}

      {/* PAUSE */}
      {hud?.phase === "paused" && !localModal && (
        <div className="modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) controllerRef.current?.resume(); }}>
          <section className="modal-panel pause-panel" role="dialog" aria-modal="true" aria-label="Пауза">
            <div className="modal-kicker"><span className="pulse-dot" /> INCIDENT PAUSED</div>
            <h2>Пауза дежурства</h2>
            <p className="modal-lead">{scenario.title} · {formatTime(hud.time)} · {hud.kills} запросов обработано</p>
            <div className="pause-actions">
              <button className="btn primary" onClick={() => controllerRef.current?.resume()}><Play size={19} /> Продолжить <kbd>ESC</kbd></button>
              <button className="btn secondary" onClick={() => controllerRef.current?.restart()}><RotateCcw size={18} /> Начать заново</button>
            </div>
            <SettingsBlock hud={hud} controller={controllerRef.current!} />
            <div className="pause-footer">
              <button className="btn ghost" onClick={() => openBook("weapons")}><BookOpen size={17} /> Полевой справочник</button>
              <button className="btn ghost" onClick={() => controllerRef.current?.toTitle()}>В главное меню</button>
            </div>
          </section>
        </div>
      )}

      {/* LEVEL UP */}
      {hud?.phase === "levelup" && (
        <div className="modal-backdrop levelup-backdrop">
          <section className="levelup-panel" role="dialog" aria-modal="true" aria-label="Выбор улучшения">
            <div className="levelup-header">
              <div>
                {hud.cardContext === "supply"
                  ? <><div className="modal-kicker supply-kicker"><Sparkles size={15} /> СНАБЖЕНИЕ ПЕРЕХОДА · КОНТУР {hud.campaignLevel}</div><h2>Экипируемся перед уровнем {hud.campaignLevel}</h2></>
                  : hud.cardContext === "cache"
                    ? <><div className="modal-kicker mint-kicker"><Crosshair size={15} /> PATCH CACHE ОТКРЫТ · ПОЛЕВОЙ БОНУС</div><h2>Патч из кэша: синергии и Runbook</h2></>
                    : <><div className="modal-kicker mint-kicker"><GitBranch size={15} /> MERGE APPROVED · УРОВЕНЬ {hud.level}</div><h2>Что деплоим на прод?</h2></>}
              </div>
              <div className="key-hint"><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> или тап</div>
            </div>
            <div className="upgrade-grid">
              {hud.cards.map((card, i) => (
                <button key={card.key} className={`upgrade-card card-${card.kind}`} style={{ "--card-accent": card.accent } as React.CSSProperties} onClick={() => controllerRef.current?.selectCard(i)}>
                  <div className="upgrade-topline"><span className="upgrade-tag">{card.tag}</span><kbd>{i + 1}</kbd></div>
                  <div className="upgrade-icon" style={{ color: card.accent }}>{iconFor(card.icon, 30)}</div>
                  <h3>{card.title}</h3>
                  <span className="upgrade-subtitle" style={{ color: card.accent }}>{card.subtitle}</span>
                  <p className="card-desc">{card.description}</p>
                  {card.synergyHint && <div className="card-synergy-hint"><GitBranch size={12} /> {card.synergyHint}</div>}
                  {card.deltas && <div className="card-deltas">{card.deltas.map((d, k) => <span key={k}>{d}</span>)}</div>}
                  {card.impact && <div className="card-impact">{card.impact}</div>}
                  {card.kind !== "protocol" && card.kind !== "tactic" && (
                    <div className="upgrade-pips" aria-label={`Уровень ${card.level} из ${card.maxLevel}`}>
                      {Array.from({ length: card.maxLevel }, (_, k) => <span key={k} className={k < card.level ? "filled" : ""} />)}
                    </div>
                  )}
                  <div className="upgrade-select">ВЫБРАТЬ <ChevronRight size={16} /></div>
                </button>
              ))}
            </div>
            <div className="levelup-footer">
              <button className="btn secondary" onClick={() => controllerRef.current?.reroll()} disabled={hud.rerollsLeft <= 0}>
                <Shuffle size={17} /> Перетасовать пул <kbd>R</kbd>
              </button>
              <span className="reroll-count">{hud.cardContext === "supply" ? "Карта «Бонус перехода» — мощный Tier-2 инструмент" : hud.cardContext === "cache" ? `Патчи из кэша уникальны · перетасовок: ${hud.rerollsLeft}` : `Все карты разные · бесплатных перетасовок: ${hud.rerollsLeft} / 2`}</span>
            </div>
          </section>
        </div>
      )}

      {/* LEVEL CLEAR / ROUTE CHOICE */}
      {hud?.phase === "levelclear" && (() => {
        const nextLevel = hud.campaignLevel + 1;
        const nextCap = Math.min(7, 4 + Math.floor(nextLevel / 2));
        const nextUnlock = nextLevel === 2 ? "API Gateway" : nextLevel === 3 ? "Lambda Storm" : nextLevel === 4 ? "Chaos Monkey" : null;
        return (
          <div className="modal-backdrop levelclear-backdrop">
            <section className="levelup-panel levelclear-panel" role="dialog" aria-modal="true" aria-label="Выбор следующего уровня">
              <div className="levelup-header levelclear-header">
                <div>
                  <div className="modal-kicker mint-kicker"><Check size={15} /> КОНТУР {hud.campaignLevel} УСТОЯЛ · SLA {hud.coreHp.toFixed(0)}%</div>
                  <h2>{`Куда переносим on-call? Уровень ${nextLevel}`}</h2>
                </div>
                <div className="key-hint"><kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> или тап</div>
              </div>
              <div className="stage-summary-strip">
                <span>Обработано за контур: <strong>{hud.stageKills}</strong></span>
                <span>Утечек 5xx: <strong className={hud.stageLeaks > 0 ? "c-red" : ""}>{hud.stageLeaks}</strong></span>
                <span>Общий SLA: <strong>{hud.coreHp.toFixed(1)}%</strong></span>
                <span>Переход: <strong className="c-mint">+10% SLA · +25 фокус · +5с оверклок</strong></span>
              </div>
              <p className="route-intro">Выберите следующий контур защиты. Базовая сложность растёт (HP запросов +28%, поток +15%), но вы получаете снабжение и более мощные инструменты.</p>
              <div className="route-grid">
                {hud.routeOptions.map((opt, i) => (
                  <button key={opt.id} className="route-card" style={{ "--route-accent": opt.accent } as React.CSSProperties} onClick={() => controllerRef.current?.chooseRoute(i)}>
                    <div className="route-topline"><span className="route-tag">{opt.tag}</span><kbd>{i + 1}</kbd></div>
                    <div className="route-title-row">
                      <span className="route-icon" style={{ color: opt.accent }}>{iconFor(opt.icon, 26)}</span>
                      <h3>{opt.title}</h3>
                    </div>
                    <p className="route-desc">{opt.desc}</p>
                    <div className="route-deltas">{opt.deltas.map((d, k) => <span key={k}>{d}</span>)}</div>
                    <div className="route-impact">{opt.impact}</div>
                    <div className="route-select">ПРИНЯТЬ КОНТРАКТ <ChevronRight size={16} /></div>
                  </button>
                ))}
              </div>
              <div className="levelclear-footer">
                <span>Следом: лимит систем <strong>{nextCap}</strong>{nextUnlock ? <> · новый Tier-2 в снабжении: <strong className="c-mint">{nextUnlock}</strong></> : <> · Tier-2 инструменты уже в пуле</>}</span>
              </div>
            </section>
          </div>
        );
      })()}

      {/* RESULTS */}
      {hud && (hud.phase === "victory" || hud.phase === "gameover") && hud.result && (
        <div className="modal-backdrop result-backdrop">
          <section className={`modal-panel result-panel ${hud.result.victory ? "win" : "lose"}`} role="dialog" aria-modal="true" aria-label="Отчёт об инциденте">
            <div className="result-icon">{hud.result.victory ? <Trophy size={36} /> : <Skull size={36} />}</div>
            <div className="modal-kicker">{hud.result.victory ? "POSTMORTEM · ALL GREEN" : "POSTMORTEM · OUTAGE"}</div>
            <h2>{hud.result.victory ? "РЕЛИЗНЫЙ ЦИКЛ УСТОЯЛ" : "ПРОД УШЁЛ В 503"}</h2>
            <p className="modal-lead">{hud.result.reason}</p>
            <div className="result-stats">
              <div><span>Время</span><strong>{formatTime(hud.result.time)}</strong></div>
              <div><span>Обработано</span><strong>{hud.result.kills}</strong></div>
              <div><span>Отказов 429</span><strong>{hud.result.rejects}</strong></div>
              <div><span>Утечек 5xx</span><strong className={hud.result.leaks > 0 ? "c-red" : ""}>{hud.result.leaks}</strong></div>
              <div><span>Пик RPS</span><strong>{formatRps(hud.result.peakRps)}</strong></div>
              <div><span>Трафик</span><strong>{formatGb(hud.result.processedGb)}</strong></div>
              <div><span>Пройдено контуров</span><strong>{hud.result.completedStages}</strong></div>
              <div><span>Уровень инженера</span><strong>{hud.result.level}</strong></div>
            </div>
            <div className="result-footline">{hud.result.roleTitle} · Развёрнуто кластеров: {hud.result.clustersBuilt} · Заменено SSD: {hud.result.disksReplaced}</div>
            <div className="result-footline sub">Сбито кастов P0: <strong>{hud.result.interrupts}</strong> · Закрыто сифонов: <strong>{hud.result.siphonsClosed}</strong> · Протоколов собрано: <strong>{hud.result.protocolsTaken}</strong></div>
            <div className="result-actions">
              {hud.result.victory && <button className="btn primary" onClick={() => controllerRef.current?.continueEndless()}><Activity size={19} /> Продолжить эскалацию</button>}
              <button className={`btn ${hud.result.victory ? "secondary" : "primary"}`} onClick={() => controllerRef.current?.restart()}><RotateCcw size={18} /> Ещё дежурство</button>
              <button className="btn ghost" onClick={() => controllerRef.current?.toTitle()}>Сменить инцидент</button>
            </div>
          </section>
        </div>
      )}

      {/* LOCAL MODALS */}
      {localModal && (
        <div className="modal-backdrop local-modal-backdrop" onClick={(e) => { if (e.target === e.currentTarget) setLocalModal(null); }}>
          <section className={`modal-panel local-modal-panel ${localModal === "concepts" ? "wide-modal" : ""}`} role="dialog" aria-modal="true">
            <div className="modal-titlebar">
              <div>
                <div className="modal-kicker">
                  {localModal === "handbook" && "SRE FIELD MANUAL"}
                  {localModal === "concepts" && "THREE BULLET HEAVEN PITCHES"}
                  {localModal === "settings" && "LOCAL CONFIG"}
                </div>
                <h2>{localModal === "handbook" && "Полевой справочник инженера"}
                  {localModal === "concepts" && "Три игры про BigTech Corp"}
                  {localModal === "settings" && "Настройки дежурства"}</h2>
              </div>
              <button className="hud-icon-btn close-modal" onClick={() => setLocalModal(null)} aria-label="Закрыть"><X size={22} /></button>
            </div>
            {localModal === "handbook" && <Handbook tab={bookTab} setTab={setBookTab} />}
            {localModal === "concepts" && (
              <ConceptsView onPlay={() => {
                setLocalModal(null);
                controllerRef.current?.selectScenario("viral");
                controllerRef.current?.startScenario("viral");
              }} />
            )}
            {localModal === "settings" && hud && (
              <div>
                <SettingsBlock hud={hud} controller={controllerRef.current!} />
                <div className="settings-controls-note">
                  <SlidersHorizontal size={18} />
                  <p>Управление: WASD/стрелки или сенсорный джойстик. Оружие стреляет автоматически. Во время выбора апгрейда работают клавиши 1, 2, 3.</p>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

    </div>
  );
}
