import type { PassiveId, UpgradeCard, WeaponId } from "./types";
import { TIER2_UNLOCK_LEVEL } from "./stats";

export type RoleId = "firefighter" | "network" | "platform";
export type RunbookKind = "failover" | "fire" | "chain" | "shrapnel";

export interface RoleDef {
  id: RoleId;
  title: string;
  short: string;
  tag: string;
  accent: string;
  icon: string;
  desc: string;
  runbookName: string;
  runbookShort: string;
  runbookKind: RunbookKind;
  loadout: Partial<Record<WeaponId, number>>;
  passives: Partial<Record<PassiveId, number>>;
  talent: string;
  runbookCdMult: number;
}

export const ROLE_LIST: RoleDef[] = [
  {
    id: "firefighter",
    title: "SRE-пожарный",
    short: "SRE",
    tag: "WAF · СЖИГАНИЕ · ЩИТЫ",
    accent: "#ff6b35",
    icon: "flame",
    desc: "Начинает с Firewall/WAF и Blue-Green 1 ур. Ручной Runbook — зажигательный фейловер с сильным ожогом.",
    runbookName: "Огненный Failover",
    runbookShort: "Огонь + стун",
    runbookKind: "fire",
    loadout: { fw: 1 },
    passives: { bluegreen: 1 },
    talent: "Blue-Green 1 ур. со старта; Runbook поджигает врагов и перезаряжается на 15% быстрее.",
    runbookCdMult: 0.85,
  },
  {
    id: "network",
    title: "Сетевой архитектор",
    short: "NET",
    tag: "МОЛНИИ · МОБИЛЬНОСТЬ",
    accent: "#36e4ff",
    icon: "network",
    desc: "Начинает с Load Balancer и Auto-scaling 1 ур. Ручной Runbook — точечный удар с дугами молний по 5 целям.",
    runbookName: "BGP-Импульс",
    runbookShort: "Цепные молнии",
    runbookKind: "chain",
    loadout: { lb: 1 },
    passives: { autoscale: 1 },
    talent: "Auto-scaling 1 ур. со старта; Runbook бьёт цепными молниями до 5 целей рядом с точкой попадания.",
    runbookCdMult: 1,
  },
  {
    id: "platform",
    title: "Platform-инженер",
    short: "PLAT",
    tag: "K8s · ОСКОЛКИ SSD",
    accent: "#58f5b8",
    icon: "server",
    desc: "Начинает с кластера K8s и NVMe RAID 1 ур. Ручной Runbook — взрыв с веером пробивающих SSD-осколков.",
    runbookName: "Drain & Shred",
    runbookShort: "Взрыв + осколки",
    runbookKind: "shrapnel",
    loadout: { k8s: 1 },
    passives: { nvme: 1 },
    talent: "NVMe RAID 1 ур. со старта; Runbook выпускает 12 пробивающих SSD-осколков по кругу из точки удара.",
    runbookCdMult: 1,
  },
];

export const ROLE_MAP: Record<RoleId, RoleDef> = {
  firefighter: ROLE_LIST[0],
  network: ROLE_LIST[1],
  platform: ROLE_LIST[2],
};

export type ProtocolId =
  | "mesh" | "zero-trust" | "burn-rate" | "cache-stampede" | "live-patching" | "token-burst"
  | "anti-siege" | "lambda-net" | "chaos-vortex";

export interface ProtocolReq {
  kind: "weapon" | "passive";
  id: WeaponId | PassiveId;
  level: number;
}

export interface ProtocolDef {
  id: ProtocolId;
  title: string;
  tag: string;
  accent: string;
  icon: string;
  minStage: number;
  reqs: ProtocolReq[];
  desc: string;
  deltas: string[];
  impact: string;
  synergyDesc: string;
}

const SHORT_NAME: Record<string, string> = {
  lb: "LB", fw: "WAF", rl: "RL", k8s: "K8s", gw: "GW", lambda: "LMD", chaos: "CHA",
  nvme: "NVMe", cdn: "CDN", autoscale: "Auto", observability: "Obs", bluegreen: "BG",
};

export function protocolReqShort(req: ProtocolReq): string {
  return `${SHORT_NAME[req.id] ?? req.id} ${req.level}`;
}

export const PROTOCOL_LIST: ProtocolDef[] = [
  {
    id: "mesh",
    title: "BGP Mesh",
    tag: "ПРОТОКОЛ · СЕТЬ",
    accent: "#36e4ff",
    icon: "network",
    minStage: 1,
    reqs: [{ kind: "weapon", id: "lb", level: 2 }],
    desc: "Каждый Prod Core сам становится узлом Load Balancer: при каждом залпе LB каждое ядро выпускает до 2 пакетов по врагам в радиусе 16 м от себя.",
    deltas: ["Пакеты из каждого Prod Core: 2 шт.", "Ваша личная очередь LB: −1 цель"],
    impact: "Протокол защищает ядра, пока вы бежите к осадным сифонам или кэшам. Платите шириной личного залпа.",
    synergyDesc: "Открывает протокол «BGP Mesh»: ядра сами стреляют пакетами LB",
  },
  {
    id: "zero-trust",
    title: "Zero-Trust WAF",
    tag: "ПРОТОКОЛ · СИНЕРГИЯ WAF+RL",
    accent: "#ff6b35",
    icon: "shield",
    minStage: 1,
    reqs: [{ kind: "weapon", id: "fw", level: 2 }, { kind: "weapon", id: "rl", level: 1 }],
    desc: "Firewall/WAF подхватывает зоны Rate Limiter: каждая волна WAF детонирует все активные зоны 429, а сами взрывы 429 поджигают врагов.",
    deltas: ["Волна WAF = мгновенный взрыв всех зон 429", "Взрывы 429 поджигают врагов", "Кулдаун WAF: +15%"],
    impact: "Сильнейшая связка контроля и урона. Требует держать врагов в зонах RL и брать кулдаун WAF на себя.",
    synergyDesc: "Для протокола «Zero-Trust WAF» нужно ещё: Rate Limiter",
  },
  {
    id: "burn-rate",
    title: "Burn-Rate Blast",
    tag: "ПРОТОКОЛ · SSD КАК ОРУЖИЕ",
    accent: "#ffb547",
    icon: "harddrive",
    minStage: 1,
    reqs: [{ kind: "weapon", id: "k8s", level: 2 }, { kind: "passive", id: "nvme", level: 1 }],
    desc: "Отказ SSD превращается в оружие: каждый сгоревший диск детонирует по области вокруг кластера, а поды атакуют быстрее.",
    deltas: ["Взрыв сгоревшего SSD: радиус 7.5 м", "Скорострельность кластеров: +22%", "Износ SSD за залп: +20%"],
    impact: "Диски становятся боеприпасами-ловушками. Q и подбор NVMe теперь решают, когда взрывать, а когда беречь стойку.",
    synergyDesc: "Для протокола «Burn-Rate Blast» нужен кластер K8s (и NVMe RAID)",
  },
  {
    id: "cache-stampede",
    title: "Cache Stampede",
    tag: "ПРОТОКОЛ · CDN+LB",
    accent: "#58f5b8",
    icon: "layers",
    minStage: 1,
    reqs: [{ kind: "passive", id: "cdn", level: 1 }, { kind: "weapon", id: "lb", level: 1 }],
    desc: "Тяжёлые edge-серверы усиливают орбитальные cache-шарды: они бьют на 60% больнее и с увеличенным радиусом, но инженеру тяжелее бегать.",
    deltas: ["Урон cache-шардов: +60%", "Радиус поражения шардов: +30%", "Скорость бега инженера: −12%"],
    impact: "Билд на агрессивное сближение с толпой. Круговое бегство становится медленнее, зато контакт с врагом смертельно опасен для него.",
    synergyDesc: "Открывает протокол «Cache Stampede»: усиленные шарды вокруг инженера",
  },
  {
    id: "live-patching",
    title: "Live Patching",
    tag: "ПРОТОКОЛ · ОХОТА НА ЭЛИТУ",
    accent: "#b98bff",
    icon: "zap",
    minStage: 1,
    reqs: [{ kind: "passive", id: "observability", level: 2 }],
    desc: "Убийство осадного сифона или босса мгновенно сбрасывает кулдауны Q и R, восстанавливает все заряды Runbook и даёт пакет телеметрии.",
    deltas: ["Сифон/босс = полный заряд Q, R и Runbook", "Бонусный опыт за сифон/босса", "Опыт с обычных запросов: −15%"],
    impact: "Игра на приоритетных целях: охотитесь на осадные узлы и боссов ради сброса ультимативных кулдаунов, а не пылесосите мусор.",
    synergyDesc: "Для протокола «Live Patching» нужно: Observability 2 ур.",
  },
  {
    id: "token-burst",
    title: "Token-Burst Dash",
    tag: "ПРОТОКОЛ · РЫВОК+429",
    accent: "#58f5b8",
    icon: "gauge",
    minStage: 1,
    reqs: [{ kind: "weapon", id: "rl", level: 2 }, { kind: "passive", id: "autoscale", level: 1 }],
    desc: "Каждый ваш рывок SSH-туннель мгновенно детонирует все активные зоны Rate Limiter на карте, а новые зоны ставятся в точке финиша рывка.",
    deltas: ["Рывок взрывает все зоны 429", "Рывок ставит зону RL на финише", "Радиус зон RL: −15%"],
    impact: "Превращает рывок из кнопки побега в наступательный комбо-инструмент: ведёте толпу в зоны и детонируете их рывком.",
    synergyDesc: "Открывает протокол «Token-Burst Dash»: рывок взрывает зоны 429",
  },
  {
    id: "anti-siege",
    title: "Anti-Siege Edge",
    tag: "ПРОТОКОЛ TIER-2 · ЗАЩИТА ПЕРИМЕТРА",
    accent: "#36e4ff",
    icon: "route",
    minStage: 2,
    reqs: [{ kind: "weapon", id: "gw", level: 2 }],
    desc: "API Gateway и поды K8s переходят на профиль борьбы с осадными узлами: бьют их почти вдвое больнее и сильно отбрасывают лучами GW, но чуть слабее против обычного мусора.",
    deltas: ["Урон GW и подов по сифонам: ×1.8", "GW сильнее отбрасывает осадные узлы", "Урон GW и подов по обычным врагам: −10%"],
    impact: "Вы и ваши системы разделяете роли: автоматика разгребает осаду на периметре, пока вы решаете, где нужен ручной Runbook.",
    synergyDesc: "Открывает протокол «Anti-Siege Edge»: GW и поды специализируются на сифонах",
  },
  {
    id: "lambda-net",
    title: "Global Lambda Grid",
    tag: "ПРОТОКОЛ TIER-2 · ГЛОБАЛЬНАЯ СЕТКА",
    accent: "#b98bff",
    icon: "cloudzap",
    minStage: 3,
    reqs: [{ kind: "weapon", id: "lambda", level: 2 }],
    desc: "Lambda Storm перестаёт целиться рядом с вами: удары уходят в первую очередь к тому Prod Core, которому угрожает больше всего врагов, и их становится больше.",
    deltas: ["Дополнительных столбов Lambda: +3", "Приоритет — самому уязвимому Prod Core", "Урон одного столба: −18%"],
    impact: "Глобальная страховка мульти-Prod и сифонов: ядра прикрыты автоматически, даже если вы в другом конце арены.",
    synergyDesc: "Открывает протокол «Global Lambda Grid»: глобальная защита ядер",
  },
  {
    id: "chaos-vortex",
    title: "Chaos Vortex",
    tag: "ПРОТОКОЛ TIER-2 · ВОРОНКА ХАОСА",
    accent: "#ff8c42",
    icon: "atom",
    minStage: 4,
    reqs: [{ kind: "weapon", id: "chaos", level: 2 }],
    desc: "Взрывы Chaos Monkey создают гравитационный коллапс: стягивают выживших врагов к эпицентру и оставляют зону замедления, но циклятся дольше.",
    deltas: ["Стягивание выживших в центр взрыва: 3 м", "Мини-зоны замедления после взрывов", "Кулдаун Chaos Monkey: +15%"],
    impact: "Собирает разрозненных врагов в идеальный шар под лучи Gateway и ручной Runbook.",
    synergyDesc: "Открывает протокол «Chaos Vortex»: взрывы стягивают толпу в одну точку",
  },
];

export const PROTOCOL_MAP: Record<string, ProtocolDef> = Object.fromEntries(
  PROTOCOL_LIST.map((p) => [p.id, p]),
) as Record<string, ProtocolDef>;

export function protocolOwnedLevel(kind: "weapon" | "passive", id: WeaponId | PassiveId, weapons: Partial<Record<WeaponId, { level: number }>>, passives: Partial<Record<PassiveId, number>>): number {
  return kind === "weapon" ? (weapons[id as WeaponId]?.level ?? 0) : (passives[id as PassiveId] ?? 0);
}

export function protocolEligible(def: ProtocolDef, stage: number, weapons: Partial<Record<WeaponId, { level: number }>>, passives: Partial<Record<PassiveId, number>>, ownedIds: ReadonlySet<string> | string[]): boolean {
  if (stage < def.minStage) return false;
  const set = Array.isArray(ownedIds) ? new Set(ownedIds) : (ownedIds as ReadonlySet<string>);
  if (set.has(def.id)) return false;
  for (const r of def.reqs) {
    if (protocolOwnedLevel(r.kind, r.id, weapons, passives) < r.level) return false;
  }
  return true;
}

// ---------------- Runbook mods ----------------

export type RunbookModId = "rb-power" | "rb-cluster" | "rb-shield" | "rb-haste";

export interface RunbookStats {
  damage: number;
  radius: number;
  range: number;
  recharge: number;
  maxCharges: number;
  subBlasts: number;
  shieldPct: number;
  shieldRadius: number;
  farDamageMult: number;
}

export const RUNBOOK_MOD_IDS: RunbookModId[] = ["rb-power", "rb-cluster", "rb-shield", "rb-haste"];
export const RUNBOOK_MAX_LV = 3;

export function runbookStats(mods: Partial<Record<RunbookModId, number>>, roleId: RoleId, playerLevel: number): RunbookStats {
  const role = ROLE_MAP[roleId] ?? ROLE_MAP.firefighter;
  const power = mods["rb-power"] ?? 0;
  const cluster = mods["rb-cluster"] ?? 0;
  const shield = mods["rb-shield"] ?? 0;
  const haste = mods["rb-haste"] ?? 0;
  const radiusPenalty = role.runbookKind === "shrapnel" ? 0.92 : 1;
  return {
    damage: (105 + playerLevel * 6.5) * (1 + 0.3 * power) * (1 - 0.1 * cluster) * (haste > 0 ? 0.88 : 1),
    radius: (5.8 + 0.6 * power) * radiusPenalty,
    range: role.runbookKind === "chain" ? 26 : 23,
    recharge: 6.8 * role.runbookCdMult * (1 + 0.08 * power) * ([1, 0.88, 0.76, 0.66][haste] ?? 1),
    maxCharges: haste >= 1 ? 3 : 2,
    subBlasts: cluster,
    shieldPct: shield === 0 ? 0 : ([0, 10, 16, 22][shield] ?? 10),
    shieldRadius: 9.5,
    farDamageMult: shield > 0 ? 0.85 : 1,
  };
}

export function runbookModCard(id: RunbookModId, currentLv: number, roleId: RoleId, playerLevel: number): UpgradeCard {
  const next = Math.min(RUNBOOK_MAX_LV, currentLv + 1);
  const cur = runbookStats({ ...runbookModsBaseline(), [id]: currentLv }, roleId, playerLevel);
  const nxt = runbookStats({ ...runbookModsBaseline(), [id]: next }, roleId, playerLevel);
  if (id === "rb-power") {
    return {
      key: `rbm-${id}`, kind: "runbook", id, title: "Усилитель Runbook",
      subtitle: currentLv === 0 ? "Ветка РАНБУК · мощность" : `Runbook мощность ${currentLv} → ${next}`,
      description: "Перепрошивает ручной Runbook под высокий пик мощности: удар и площадь растут, но инженеру дольше перезагружать цепь.",
      deltas: [`Урон Runbook: ${Math.round(cur.damage)} → ${Math.round(nxt.damage)}`, `Радиус: ${cur.radius.toFixed(1)} → ${nxt.radius.toFixed(1)} м`, `Перезарядка заряда: ${cur.recharge.toFixed(2)}с → ${nxt.recharge.toFixed(2)}с`],
      impact: "Максимальный одиночный удар: один заряд сносит осадный узел или снимает чанк HP босса — но ценой реже каста.",
      tag: "РУЧНОЙ RUNBOOK", level: next, maxLevel: RUNBOOK_MAX_LV, accent: "#e85dff", icon: "zap",
    };
  }
  if (id === "rb-cluster") {
    return {
      key: `rbm-${id}`, kind: "runbook", id, title: "Кассетный Runbook",
      subtitle: currentLv === 0 ? "Ветка РАНБУК · кассета" : `Кассета ${currentLv} → ${next}`,
      description: "Runbook после основного попадания запускает дополнительные управляемые подрывы вокруг точки прицела.",
      deltas: [`Доп. подрывов по кругу: ${cur.subBlasts} → ${nxt.subBlasts}`, "Урон доп. подрыва: 62% основного", "Урон основного подрыва: −10% за уровень модуля"],
      impact: "Накрывает группу из 2–3 сифонов или плотное кольцо вокруг босса. Ставьте Runbook не в одну цель, а в центр группы.",
      tag: "РУЧНОЙ RUNBOOK", level: next, maxLevel: RUNBOOK_MAX_LV, accent: "#b98bff", icon: "atom",
    };
  }
  if (id === "rb-shield") {
    return {
      key: `rbm-${id}`, kind: "runbook", id, title: "SLA-щит деплоя",
      subtitle: currentLv === 0 ? "Ветка РАНБУК · защита ядра" : `Щит ядра ${currentLv} → ${next}`,
      description: "Если бросить Runbook близко к Prod Core, он разворачивает временный щит, поглощающий урон по SLA. Дальние цели теряют в уроне.",
      deltas: [`Щит Prod при броске у ядра: +${cur.shieldPct}% → +${nxt.shieldPct}% SLA`, `Радиус срабатывания щита: ${nxt.shieldRadius} м`, "Урон по дальним целям: −15%"],
      impact: "Решение в момент кризиса: кидаете Runbook в ядро перед ударом босса или волной 5xx, чтобы пережить залп без потери SLA.",
      tag: "РУЧНОЙ RUNBOOK", level: next, maxLevel: RUNBOOK_MAX_LV, accent: "#58f5b8", icon: "shield",
    };
  }
  return {
    key: `rbm-${id}`, kind: "runbook", id, title: "Горячий CI/CD",
    subtitle: currentLv === 0 ? "Ветка РАНБУК · скорость" : `Пайплайн ${currentLv} → ${next}`,
    description: "Ускоряет конвейер заряда Runbook: больше доступных зарядов и быстрее откат каждого, но удар слабее на 12%.",
    deltas: [`Макс. зарядов Runbook: ${cur.maxCharges} → ${nxt.maxCharges}`, `Перезарядка заряда: ${cur.recharge.toFixed(2)}с → ${nxt.recharge.toFixed(2)}с`, "Базовый урон Runbook: −12%"],
    impact: "Частые точечные решения: почти каждые 4.5 секунды вы можете снимать очередной сифон или сбивать каст босса.",
    tag: "РУЧНОЙ RUNBOOK", level: next, maxLevel: RUNBOOK_MAX_LV, accent: "#36e4ff", icon: "repeat",
  };
}

function runbookModsBaseline(): Partial<Record<RunbookModId, number>> {
  return { "rb-power": 0, "rb-cluster": 0, "rb-shield": 0, "rb-haste": 0 };
}

// ---------------- Field tactical fallbacks (distinct, never Overtime spam) ----------------

export type FieldTacticId = "tac-sla" | "tac-pipeline" | "tac-ssd" | "tac-overclock" | "tac-vacuum";

export function fieldTacticCard(id: FieldTacticId, state: { hasK8s: boolean; coreHp: number; coreMax: number; deadDisks: number }): UpgradeCard {
  switch (id) {
    case "tac-sla":
      return {
        key: "tac-sla", kind: "tactic", id, title: "Аварийный Hotfix SLA",
        subtitle: "Экстренная мера · без длительных плюсов",
        description: "Экстренная заливка горячего патча: сразу поднимает SLA и даёт небольшой щит, но реестр правил перезагружается — 14 секунд системы стреляют медленнее.",
        deltas: ["SLA ядра: +14% сразу", "Щит SLA: +6%", "Скорострельность всех систем: −20% на 14с"],
        impact: state.coreHp < 35 ? "У вас критический SLA — это выживание ценой короткого окна уязвимости." : "Берите, когда предстоит штурм, а SLA хочется подстраховать заранее.",
        tag: "ПОЛЕВОЕ РЕШЕНИЕ", level: 1, maxLevel: 1, accent: "#58f5b8", icon: "heart",
      };
    case "tac-pipeline":
      return {
        key: "tac-pipeline", kind: "tactic", id, title: "Полный CI/CD ребут",
        subtitle: "Разовый сброс кулдаунов",
        description: "Немедленно перезапускает конвейер ручных команд: восстанавливает ВСЕ заряды Runbook, сбрасывает откат рывка SSH и Hot-Swap Q и чинит фокус инженера.",
        deltas: ["Заряды Runbook: 100%", "Рывок Space и Q: кулдаун 0с", "Фокус инженера: +25"],
        impact: "Возвращает ручное управление в решающий момент: несколько Runbook подряд по сифонам или боссу.",
        tag: "ПОЛЕВОЕ РЕШЕНИЕ", level: 1, maxLevel: 1, accent: "#36e4ff", icon: "refresh",
      };
    case "tac-ssd":
      return state.hasK8s
        ? {
            key: "tac-ssd", kind: "tactic", id, title: "Замена кассет на горячую",
            subtitle: "Аппаратный ремонт K8s",
            description: "Инженер вручную переставляет запасные платы: оживляет по 2 мёртвых SSD-слота в каждом кластере и дозаряжает живые диски.",
            deltas: ["Мёртвых SSD оживлено: до 2 на кластер", "Живые SSD: +40% заряда", `Мёртвых слотов сейчас: ${state.deadDisks}`],
            impact: "Лечит ту часть экономики, которую не чинят кнопки Q и R.",
            tag: "ПОЛЕВОЕ РЕШЕНИЕ", level: 1, maxLevel: 1, accent: "#ffb547", icon: "harddrive",
          }
        : {
            key: "tac-ssd", kind: "tactic", id, title: "Резервный пакет телеметрии",
            subtitle: "Компенсация без K8s",
            description: "У вас нет кластеров K8s — вместо ремонта стоек склад присылает пакет аналитики: пачку опыта и 6 секунд OVERCLOCK.",
            deltas: ["Телеметрия (опыт): +45", "OVERCLOCK: +6с"],
            impact: "Даёт немедленный уровень выбора и окно мощного огня.",
            tag: "ПОЛЕВОЕ РЕШЕНИЕ", level: 1, maxLevel: 1, accent: "#ffb547", icon: "sparkles",
          };
    case "tac-overclock":
      return {
        key: "tac-overclock", kind: "tactic", id, title: "Ручной OVERCLOCK",
        subtitle: "Окно максимальной огневой мощи",
        description: "Принудительно разгоняет все системы на 10 секунд и подзаряжает аккумулятор Runbook сокращением текущего отката заряда.",
        deltas: ["OVERCLOCK ×1.3: 10 секунд", "Откат текущего заряда Runbook: −3с", "Кулдаун Q: −2с"],
        impact: "Используйте прямо перед финальным рывком уровня или осадой боссов, чтобы пережать пик силой.",
        tag: "ПОЛЕВОЕ РЕШЕНИЕ", level: 1, maxLevel: 1, accent: "#ff8c42", icon: "flame",
      };
    default:
      return {
        key: "tac-vacuum", kind: "tactic", id: "tac-vacuum", title: "Глобальный сбор телеметрии",
        subtitle: "Собирает все кристаллы на арене",
        description: "Открывает порт метрик: ВСЕ лежащие на арене кристаллы опыта мгновенно слетаются к инженеру, а движение ускоряется на 15 секунд.",
        deltas: ["Все кристаллы опыта на поле → к вам", "Скорость бега: +15% на 15с"],
        impact: "Окупает охоту в дальних секторах арены: больше не нужно возвращаться за старыми кристаллами.",
        tag: "ПОЛЕВОЕ РЕШЕНИЕ", level: 1, maxLevel: 1, accent: "#58f5b8", icon: "radar",
      };
  }
}

export const FIELD_TACTIC_IDS: FieldTacticId[] = ["tac-sla", "tac-pipeline", "tac-ssd", "tac-overclock", "tac-vacuum"];

// Protocol hint for a candidate weapon/passive upgrade card so normal picks show future payoffs.
export function protocolHintFor(kind: "weapon" | "passive", id: WeaponId | PassiveId, ownedAfter: number, weapons: Partial<Record<WeaponId, { level: number }>>, passives: Partial<Record<PassiveId, number>>, stage: number, ownedProtos: Set<string>): string | null {
  for (const p of PROTOCOL_LIST) {
    if (ownedProtos.has(p.id) || p.minStage > stage) continue;
    for (const r of p.reqs) {
      if (r.kind !== kind || r.id !== id) continue;
      const curBefore = ownedAfter - 1;
      if (curBefore >= r.level) continue;
      const othersMissing = p.reqs
        .filter((x) => !(x.kind === kind && x.id === id))
        .filter((x) => protocolOwnedLevel(x.kind, x.id, weapons, passives) < x.level);
      const selfDone = ownedAfter >= r.level;
      if (selfDone && othersMissing.length === 0) return `Откроет протокол «${p.title}» сразу после выбора!`;
      const parts: string[] = [];
      if (!selfDone) parts.push(protocolReqShort({ kind, id, level: r.level }));
      for (const m of othersMissing) parts.push(protocolReqShort(m));
      return `Шаг к протоколу «${p.title}»: нужно ${parts.join(" + ")}`;
    }
  }
  return null;
}

// Keep weapon unlock lookup referenced for consumers that want Tier-2 labels.
export { TIER2_UNLOCK_LEVEL };
