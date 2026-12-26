import type { PassiveId, WeaponId } from "./types";

export const TIER2_UNLOCK_LEVEL: Record<WeaponId, number> = { lb: 1, fw: 1, rl: 1, k8s: 1, gw: 2, lambda: 3, chaos: 4 };
export const STAGE_NEW_TOOL: Record<number, WeaponId | undefined> = { 2: "gw", 3: "lambda", 4: "chaos" };
export const maxWeaponSlotsForStage = (stage: number): number => Math.min(7, 4 + Math.floor(stage / 2));

export interface LbStats { targets: number; damage: number; cooldown: number; chain: number; pierce: number; range: number }
export interface FwStats { damage: number; radius: number; cooldown: number; waves: number; burnDps: number; burnTime: number }
export interface RlStats { zones: number; radius: number; cooldown: number; blastDmg: number; slow: number; tokens: number }
export interface K8sStats { clusters: number; pods: number; podDamage: number; interval: number; wear: number }

export interface GwStats { damage: number; width: number; cooldown: number; beams: number; range: number }
export interface LambdaStats { strikes: number; damage: number; radius: number; cooldown: number; range: number }
export interface ChaosStats { bursts: number; damage: number; radius: number; cooldown: number; cascade: number }

export const GW_TABLE: GwStats[] = [
  { damage: 90, width: 2.6, cooldown: 2.4, beams: 1, range: 27 },
  { damage: 118, width: 2.9, cooldown: 2.25, beams: 1, range: 28 },
  { damage: 148, width: 3.2, cooldown: 2.1, beams: 2, range: 29 },
  { damage: 185, width: 3.5, cooldown: 1.95, beams: 2, range: 30 },
  { damage: 232, width: 3.9, cooldown: 1.8, beams: 3, range: 31 },
  { damage: 285, width: 4.3, cooldown: 1.65, beams: 3, range: 32 },
  { damage: 350, width: 4.7, cooldown: 1.52, beams: 3, range: 33 },
  { damage: 430, width: 5.2, cooldown: 1.4, beams: 4, range: 34 },
];

export const LAMBDA_TABLE: LambdaStats[] = [
  { strikes: 4, damage: 120, radius: 5.2, cooldown: 3.1, range: 32 },
  { strikes: 5, damage: 148, radius: 5.6, cooldown: 2.95, range: 33 },
  { strikes: 6, damage: 180, radius: 6.0, cooldown: 2.8, range: 34 },
  { strikes: 6, damage: 225, radius: 6.4, cooldown: 2.6, range: 34 },
  { strikes: 7, damage: 275, radius: 6.9, cooldown: 2.45, range: 35 },
  { strikes: 8, damage: 330, radius: 7.3, cooldown: 2.3, range: 36 },
  { strikes: 9, damage: 400, radius: 7.8, cooldown: 2.15, range: 37 },
  { strikes: 11, damage: 490, radius: 8.4, cooldown: 2.0, range: 38 },
];

export const CHAOS_TABLE: ChaosStats[] = [
  { bursts: 4, damage: 140, radius: 5.5, cooldown: 3.6, cascade: 0.3 },
  { bursts: 5, damage: 175, radius: 5.9, cooldown: 3.4, cascade: 0.32 },
  { bursts: 6, damage: 215, radius: 6.3, cooldown: 3.2, cascade: 0.34 },
  { bursts: 6, damage: 270, radius: 6.8, cooldown: 2.95, cascade: 0.36 },
  { bursts: 7, damage: 335, radius: 7.3, cooldown: 2.75, cascade: 0.38 },
  { bursts: 8, damage: 410, radius: 7.8, cooldown: 2.55, cascade: 0.4 },
  { bursts: 9, damage: 495, radius: 8.3, cooldown: 2.35, cascade: 0.42 },
  { bursts: 11, damage: 600, radius: 8.9, cooldown: 2.15, cascade: 0.45 },
];

export const LB_TABLE: LbStats[] = [
  { targets: 2, damage: 22, cooldown: 0.55, chain: 0, pierce: 0, range: 14 },
  { targets: 2, damage: 27, cooldown: 0.52, chain: 0, pierce: 1, range: 14.5 },
  { targets: 3, damage: 33, cooldown: 0.50, chain: 1, pierce: 1, range: 15 },
  { targets: 3, damage: 40, cooldown: 0.47, chain: 1, pierce: 1, range: 15.5 },
  { targets: 4, damage: 48, cooldown: 0.45, chain: 1, pierce: 2, range: 16 },
  { targets: 4, damage: 57, cooldown: 0.42, chain: 2, pierce: 2, range: 16.5 },
  { targets: 5, damage: 67, cooldown: 0.40, chain: 2, pierce: 2, range: 17 },
  { targets: 5, damage: 80, cooldown: 0.37, chain: 2, pierce: 2, range: 17.5 },
];

export const FW_TABLE: FwStats[] = [
  { damage: 28, radius: 6.2, cooldown: 2.3, waves: 1, burnDps: 10, burnTime: 2.6 },
  { damage: 37, radius: 6.7, cooldown: 2.25, waves: 1, burnDps: 13, burnTime: 2.9 },
  { damage: 48, radius: 7.2, cooldown: 2.2, waves: 2, burnDps: 17, burnTime: 3.2 },
  { damage: 60, radius: 7.8, cooldown: 2.1, waves: 2, burnDps: 21, burnTime: 3.4 },
  { damage: 74, radius: 8.4, cooldown: 2.0, waves: 2, burnDps: 26, burnTime: 3.6 },
  { damage: 90, radius: 9.0, cooldown: 1.9, waves: 3, burnDps: 31, burnTime: 3.8 },
  { damage: 108, radius: 9.6, cooldown: 1.8, waves: 3, burnDps: 37, burnTime: 4.0 },
  { damage: 128, radius: 10.2, cooldown: 1.7, waves: 3, burnDps: 43, burnTime: 4.2 },
];

export const RL_TABLE: RlStats[] = [
  { zones: 1, radius: 4.8, cooldown: 2.4, blastDmg: 34, slow: 0.44, tokens: 4 },
  { zones: 2, radius: 5.0, cooldown: 2.3, blastDmg: 42, slow: 0.46, tokens: 3 },
  { zones: 2, radius: 5.4, cooldown: 2.2, blastDmg: 52, slow: 0.48, tokens: 3 },
  { zones: 2, radius: 5.8, cooldown: 2.1, blastDmg: 64, slow: 0.50, tokens: 3 },
  { zones: 3, radius: 6.2, cooldown: 1.95, blastDmg: 78, slow: 0.52, tokens: 2 },
  { zones: 3, radius: 6.6, cooldown: 1.8, blastDmg: 94, slow: 0.54, tokens: 2 },
  { zones: 4, radius: 7.0, cooldown: 1.65, blastDmg: 112, slow: 0.56, tokens: 2 },
  { zones: 4, radius: 7.4, cooldown: 1.5, blastDmg: 132, slow: 0.58, tokens: 2 },
];

export const K8S_TABLE: K8sStats[] = [
  { clusters: 1, pods: 4, podDamage: 13, interval: 1.2, wear: 34 },
  { clusters: 1, pods: 5, podDamage: 16, interval: 1.15, wear: 34 },
  { clusters: 2, pods: 5, podDamage: 20, interval: 1.1, wear: 34 },
  { clusters: 2, pods: 6, podDamage: 25, interval: 1.05, wear: 34 },
  { clusters: 2, pods: 7, podDamage: 30, interval: 0.98, wear: 34 },
  { clusters: 3, pods: 7, podDamage: 36, interval: 0.92, wear: 34 },
  { clusters: 3, pods: 8, podDamage: 43, interval: 0.86, wear: 34 },
  { clusters: 3, pods: 8, podDamage: 51, interval: 0.8, wear: 34 },
];

const row = <T,>(table: T[], lv: number): T => table[Math.max(0, Math.min(table.length - 1, lv - 1))];
export const lbStats = (lv: number) => row(LB_TABLE, lv);
export const fwStats = (lv: number) => row(FW_TABLE, lv);
export const rlStats = (lv: number) => row(RL_TABLE, lv);
export const k8sStats = (lv: number) => row(K8S_TABLE, lv);
export const gwStats = (lv: number) => row(GW_TABLE, lv);
export const lambdaStats = (lv: number) => row(LAMBDA_TABLE, lv);
export const chaosStats = (lv: number) => row(CHAOS_TABLE, lv);

export const magnetRadius = (autoscaleLv: number) => +(3.8 + autoscaleLv * 0.95).toFixed(2);
export const diskWearMult = (nvmeLv: number) => Math.pow(0.88, nvmeLv);
export const provisionMult = (nvmeLv: number) => Math.pow(0.92, nvmeLv);
export const dashCdFor = (autoscaleLv: number) => +(3.2 * Math.pow(0.88, autoscaleLv)).toFixed(2);
export const rebuildCdFor = (bluegreenLv: number) => +(15 * Math.pow(0.9, bluegreenLv)).toFixed(2);
export const volleysPerDisk = (wear: number) => Math.max(1, Math.ceil(100 / wear - 1e-6));
export const rebuildDmgFor = (level: number, bluegreenLv: number) => 42 + level * 9 + bluegreenLv * 22;

export function weaponCardNumbers(id: WeaponId, level: number): { desc: string; deltas: string[]; impact: string } {
  const next = level + 1;
  if (id === "lb") {
    const a = lbStats(Math.max(1, level)), b = lbStats(next);
    if (level === 0) return {
      desc: `Стреляет из рук инженера по целям в круге ${b.range} м. Пакеты летят сразу по нескольким запросам.`,
      deltas: [`Урон ${b.damage} · целей ${b.targets}`, `Очередь ${b.cooldown.toFixed(2)}с · дальность ${b.range}м`],
      impact: "Ваша позиция = точка огня. Держитесь там, где гуще поток.",
    };
    const deltas: string[] = [];
    if (b.targets !== a.targets) deltas.push(`Целей в залпе: ${a.targets} → ${b.targets}`);
    deltas.push(`Урон: ${a.damage} → ${b.damage}`);
    if (deltas.length < 3 && b.chain !== a.chain) deltas.push(`Цепная молния: ${a.chain} → ${b.chain} ц.`);
    if (deltas.length < 3 && b.pierce !== a.pierce) deltas.push(`Пробитие: ${a.pierce} → ${b.pierce}`);
    if (deltas.length < 3) deltas.push(`Перезарядка: ${a.cooldown.toFixed(2)}с → ${b.cooldown.toFixed(2)}с`);
    return {
      desc: b.chain > a.chain ? "Маршрутизация пакетов теперь перескакивает на соседние запросы цепной молнией." : "Пакеты обработки летят точнее, быстрее и бьют сильнее в вашем радиусе.",
      deltas,
      impact: b.targets > a.targets ? "Главный буст против плотного потока: больше целей за один залп." : "Быстрее убиваете запросы до того, как они дойдут до ядра.",
    };
  }
  if (id === "fw") {
    const a = fwStats(Math.max(1, level)), b = fwStats(next);
    if (level === 0) return {
      desc: "Огненное кольцо WAF вокруг вас. Бьёт боты и SQLi в 2.3 раза сильнее и поджигает их.",
      deltas: [`Урон ${b.damage} (по ботам ${Math.round(b.damage * 2.3)})`, `Радиус ${b.radius}м · ожог ${b.burnDps}/с`],
      impact: "Ваш личный пузырь защиты: строгает вредоносы, которые гонятся за вами.",
    };
    const deltas: string[] = [`Урон: ${a.damage} → ${b.damage}`];
    if (b.waves !== a.waves) deltas.push(`Волн за залп: ${a.waves} → ${b.waves}`);
    if (b.radius !== a.radius) deltas.push(`Радиус: ${a.radius} → ${b.radius} м`);
    deltas.push(`Ожог: ${a.burnDps} → ${b.burnDps}/с`);
    return {
      desc: b.waves > a.waves ? "WAF выпускает двойную (или тройную) волну правил подряд — вторая добивает выживших." : "Расширяется кольцо защиты, растёт урон и длительность поджога.",
      deltas: deltas.slice(0, 3),
      impact: "Ставьте Firewall для безопасного движения сквозь толпу и ботов.",
    };
  }
  if (id === "rl") {
    const a = rlStats(Math.max(1, level)), b = rlStats(next);
    if (level === 0) return {
      desc: "Ставит зоны токен-бакета в гущу трафика. Запросы тормозятся и срываются взрывом ошибки 429.",
      deltas: [`Взрыв 429: ${b.blastDmg} урона`, `Замедление ${Math.round(b.slow * 100)}% · зон ${b.zones}`],
      impact: "Связывает врагов в кучу и уничтожает её областью — держите врагов в зонах.",
    };
    const deltas: string[] = [`Взрыв 429: ${a.blastDmg} → ${b.blastDmg}`];
    if (b.zones !== a.zones) deltas.push(`Зон за раз: ${a.zones} → ${b.zones}`);
    if (b.tokens !== a.tokens) deltas.push(`Порог срабатывания: ${a.tokens} → ${b.tokens} ток.`);
    if (deltas.length < 3) deltas.push(`Радиус: ${a.radius} → ${b.radius} м`);
    return {
      desc: b.tokens < a.tokens ? "Лимит падает раньше: запросам нужно меньше времени в зоне до взрыва 429." : "Зоны покрывают больше площади, замедляют сильнее и чаще взрываются 429.",
      deltas,
      impact: "Отлично работает в паре с LB: замедленные цели получают от него +30% урона.",
    };
  }
  if (id === "gw") {
    const a = gwStats(Math.max(1, level)), b = gwStats(next);
    const dps = (k: GwStats) => Math.round((k.damage * k.beams) / k.cooldown);
    if (level === 0) return {
      desc: "Прямой канал API Gateway: широкий энергетический луч прошивает толпу насквозь, отбрасывает запросы и открывает коридор.",
      deltas: [`Урон луча: ${b.damage} (DPS ${dps(b)})`, `Лучей: ${b.beams} · ширина ${b.width}м · дальность ${b.range}м`],
      impact: "Мощный инструмент Уровня 2. Вставайте на линию между врагами и ядром — один луч сносит весь поток.",
    };
    const deltas: string[] = [`Урон луча: ${a.damage} → ${b.damage}`, `Суммарный DPS: ${dps(a)} → ${dps(b)}`];
    if (b.beams !== a.beams) deltas.push(`Лучей за цикл: ${a.beams} → ${b.beams}`);
    else deltas.push(`Ширина канала: ${a.width} → ${b.width} м`);
    return {
      desc: b.beams > a.beams ? "Шлюз маршрутизирует параллельные лучи сразу в несколько направлений прорыва." : "Расширяется полоса пропускания луча и растёт его пробивающая мощь.",
      deltas, impact: "Отлично пробивает толстые очереди перед ядром и направленные потоки из шлюзов.",
    };
  }
  if (id === "lambda") {
    const a = lambdaStats(Math.max(1, level)), b = lambdaStats(next);
    if (level === 0) return {
      desc: "Бессерверные функции бьют столбами энергии сверху по самым плотным группам запросов в радиусе до 32 м — даже у дальнего прода.",
      deltas: [`Ударов за вызов: ${b.strikes} (по ${b.damage} урона)`, `Радиус взрыва ${b.radius}м · охват ${b.range}м`],
      impact: "Мощный инструмент Уровня 3. Защищает второй и третий прод, пока вы сами заняты в другом месте.",
    };
    return {
      desc: "Масштабируется пул serverless-функций: больше одновременных ударов, шире площадь взрыва и выше урон.",
      deltas: [`Урон удара: ${a.damage} → ${b.damage}`, `Ударов за вызов: ${a.strikes} → ${b.strikes}`, `Радиус: ${a.radius} → ${b.radius} м`],
      impact: "Глобальная поддержка всех ядер PROD и быстрая зачистка скоплений ботов.",
    };
  }
  if (id === "chaos") {
    const a = chaosStats(Math.max(1, level)), b = chaosStats(next);
    if (level === 0) return {
      desc: "Хаос-инженерия в проде: серия мощных управляемых взрывов вокруг вас. Убитые взрывом цели с шансом детонируют снова.",
      deltas: [`Взрывов за цикл: ${b.bursts} (урон ${b.damage})`, `Радиус ${b.radius}м · каскад ${Math.round(b.cascade * 100)}%`],
      impact: "Мощный инструмент Уровня 4. Взрывы гасят вражеские пули и сносят плотные волны вокруг вас.",
    };
    return {
      desc: "Эксперименты с хаосом расширяются: больше эпицентров взрыва, выше шанс цепной детонации и урон.",
      deltas: [`Урон взрыва: ${a.damage} → ${b.damage}`, `Взрывов за цикл: ${a.bursts} → ${b.bursts}`, `Шанс каскада: ${Math.round(a.cascade * 100)}% → ${Math.round(b.cascade * 100)}%`],
      impact: "Каскадные детонации эффективнее всего против густых потоков текстовых запросов и ботов.",
    };
  }
  const a = k8sStats(Math.max(1, level)), b = k8sStats(next);
  const dps = (k: K8sStats) => Math.round((k.pods * k.podDamage / k.interval) * k.clusters);
  if (level === 0) return {
    desc: "Ставит турель K8s с магазином из 8 SSD. Каждый диск сгорает за 3 залпа и вылетает из стойки. Кластер переносится за вами.",
    deltas: [`Суммарно DPS: ${dps(b)} (${b.clusters} класт., ${b.pods} подов)`, `Износ SSD: ${b.wear}% за залп → ${volleysPerDisk(b.wear)} залпа на диск`],
    impact: "Диски кончаются за ~20с боя. Жмите Q для замены и подбирайте NVMe на поле — иначе DISK PRESSURE.",
  };
  const deltas: string[] = [`Суммарный DPS: ${dps(a)} → ${dps(b)}`];
  if (b.clusters !== a.clusters) deltas.push(`Кластеров: ${a.clusters} → ${b.clusters}`);
  if (b.pods !== a.pods) deltas.push(`Подов в залпе: ${a.pods} → ${b.pods}`);
  if (deltas.length < 3 && b.interval !== a.interval) deltas.push(`Залп каждые ${a.interval}с → ${b.interval}с`);
  return {
    desc: b.clusters > a.clusters ? `В сети ещё один кластер K8s: теперь их ${b.clusters}, и суммарная очередь растёт мгновенно.` : "Больше подов в залпе и быстрее цикл стрельбы — но диски тоже тратятся интенсивнее.",
    deltas: deltas.slice(0, 3),
    impact: b.clusters > a.clusters ? "Новая независимая стойка из 8 SSD рядом с вами." : "Выше пиковый урон, но чаще нужен Hot-Swap (Q).",
  };
}

export function passiveCardNumbers(id: PassiveId, level: number): { desc: string; deltas: string[]; impact: string } {
  const next = level + 1;
  switch (id) {
    case "nvme":
      return {
        desc: "Платы RAID бережнее пишут на SSD: меньше износ за залп (больше залпов из одного диска) и короче DISK PRESSURE.",
        deltas: [`Износ SSD за залп: ${(34 * diskWearMult(level)).toFixed(0)}% → ${(34 * diskWearMult(next)).toFixed(0)}%`, `Залпов из SSD: ${volleysPerDisk(34 * diskWearMult(level))} → ${volleysPerDisk(34 * diskWearMult(next))} (без износа: 3)`],
        impact: `Простой DISK PRESSURE также короче на ${Math.round((1 - provisionMult(next)) * 100)}%. Окупается, если у вас есть K8s.`,
      };
    case "cdn":
      return {
        desc: "Кэш ближе к пользователю: орбитальные шарды режут трафик вокруг вас и усиливают урон по тяжёлым файлам.",
        deltas: [`Бонус по видео/архивам: +${level * 15}% → +${next * 15}%`, `Cache-шарды вокруг вас: ${1 + level} → ${1 + next}`],
        impact: "Шарды бьют всё, к чему подходите вплотную, и наказывают жёлтые архивы.",
      };
    case "autoscale":
      return {
        desc: "Инженер мобильнее: быстрее бегает между потоками, чаще рывком уходит из-под удара и шире собирает телеметрию.",
        deltas: [`Скорость бега: +${level * 9}% → +${next * 9}%`, `Радиус сбора: ${magnetRadius(level)}м → ${magnetRadius(next)}м`, `Кулдаун рывка: ${dashCdFor(level)}с → ${dashCdFor(next)}с`],
        impact: "Прямо ускоряет сбор опыта и позволяет перехватывать потоки у дальних шлюзов.",
      };
    case "observability":
      return {
        desc: "Дашборды находят узкие места: больше критических попаданий (×2.1 урона) и больше опыта с каждого запроса.",
        deltas: [`Шанс крита: ${4 + level * 10}% → ${4 + next * 10}%`, `Ценность опыта: +${level * 12}% → +${next * 12}%`],
        impact: "Растёт средний урон всех систем сразу и скорость получения уровней.",
      };
    default:
      return {
        desc: "Мгновенно чинит +8% SLA прода и сокращает перезарядку Rolling Restart с усилением его ударной волны.",
        deltas: [`Кулдаун Restart: ${rebuildCdFor(level)}с → ${rebuildCdFor(next)}с`, `Волна Restart: +${next * 22} урона`],
        impact: "Даёт право на ошибку: чаще перезапускаете кластеры и лечите SLA.",
      };
  }
}
