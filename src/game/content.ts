import type { EnemyDef, EnemyKind, PassiveId, ScenarioConfig, ScenarioId, WeaponId } from "./types";

export const SCENARIOS: Record<ScenarioId, ScenarioConfig> = {
  viral: {
    id: "viral",
    code: "INC-01 / RPS SURGE",
    title: "Вирусный релиз",
    subtitle: "Пост, который набрал 2 млн репостов за час",
    description: "Растущий поток GET-запросов, 4K-стримов и скачиваний релиза. Классическое дежурство: учитесь балансировать трафик и вовремя менять диски.",
    accent: "#36e4ff",
    difficulty: "СРЕДНЯЯ НАГРУЗКА",
    duration: 240,
    rpsScale: 1,
    hpScale: 1,
    speedScale: 1,
    diskWearScale: 1,
    startWeapons: { lb: 1 },
    featuredEnemy: "video",
  },
  cyber: {
    id: "cyber",
    code: "INC-02 / ZERO-DAY",
    title: "Zero-Day штурм",
    subtitle: "Утечка CVE в пятницу вечером",
    description: "Ботнеты и SQL-инъекции идут не за контентом, а за Prod. Файрвол получает двойной урон по вредоносному трафику, Rate Limiter ловит распределённые атаки.",
    accent: "#ff4d6d",
    difficulty: "ВЫСОКАЯ УГРОЗА",
    duration: 240,
    rpsScale: 1.12,
    hpScale: 1.12,
    speedScale: 1.08,
    diskWearScale: 0.95,
    startWeapons: { fw: 1, lb: 1 },
    featuredEnemy: "sqli",
  },
  friday: {
    id: "friday",
    code: "INC-03 / BLACK FRIDAY",
    title: "Чёрная пятница",
    subtitle: "Распродажа, тяжёлые чекауты и гигабайты чеков",
    description: "Вы начинаете сразу с кластера K8s. Тяжёлые файлы и видео съедают SSD быстрее, зато запчасти падают чаще. Берегите диски между Rolling Restart.",
    accent: "#ffb547",
    difficulty: "ПИКОВЫЙ ТРАФИК",
    duration: 240,
    rpsScale: 1.18,
    hpScale: 1.06,
    speedScale: 0.97,
    diskWearScale: 1.1,
    startWeapons: { k8s: 1, lb: 1 },
    featuredEnemy: "download",
  },
};

export const SCENARIO_LIST = [SCENARIOS.viral, SCENARIOS.cyber, SCENARIOS.friday];

export const ENEMY_DEFS: Record<EnemyKind, EnemyDef> = {
  text: {
    kind: "text", name: "GET /feed", tag: "Текстовый запрос",
    color: 0x2f6dff, accent: 0xeaf2ff, hp: 20, speed: 4.5, radius: 0.68, xp: 2,
    payloadGb: 0.002, slaDamage: 1.15, contactDamage: 9, malicious: false, scale: 1.14,
  },
  video: {
    kind: "video", name: "4K STREAM", tag: "Видеопоток",
    color: 0xe85dff, accent: 0xffb6fb, hp: 62, speed: 3.1, radius: 0.92, xp: 5,
    payloadGb: 0.85, slaDamage: 2.7, contactDamage: 13, malicious: false, scale: 1.12,
  },
  download: {
    kind: "download", name: "1.4 GB ZIP", tag: "Скачивание файла",
    color: 0xffa62b, accent: 0xffe29c, hp: 118, speed: 2.4, radius: 1.15, xp: 8,
    payloadGb: 4.2, slaDamage: 4.0, contactDamage: 17, malicious: false, scale: 1.18,
  },
  bot: {
    kind: "bot", name: "BOTNET NODE", tag: "DDoS-бот",
    color: 0xff3d5a, accent: 0xffb0ba, hp: 34, speed: 5.6, radius: 0.72, xp: 3,
    payloadGb: 0.01, slaDamage: 1.9, contactDamage: 14, malicious: true, scale: 1,
  },
  sqli: {
    kind: "sqli", name: "SQLi ' OR 1=1", tag: "SQL-инъекция",
    color: 0x9d6bff, accent: 0xff5d8f, hp: 54, speed: 5.0, radius: 0.8, xp: 4,
    payloadGb: 0.004, slaDamage: 3.6, contactDamage: 16, malicious: true, scale: 1.08,
  },
  siege: {
    kind: "siege", name: "SLA SIPHON", tag: "Осадный узел-сифон",
    color: 0xd92662, accent: 0xffe066, hp: 130, speed: 4.1, radius: 1.08, xp: 14,
    payloadGb: 0.02, slaDamage: 0, contactDamage: 12, malicious: true, scale: 1.24,
  },
  boss: {
    kind: "boss", name: "MONOLITH 500", tag: "Инцидент P0",
    color: 0x2a3347, accent: 0xff3d5a, hp: 2700, speed: 1.7, radius: 2.8, xp: 60,
    payloadGb: 90, slaDamage: 14, contactDamage: 24, malicious: true, scale: 2.4,
  },
};

export interface WeaponMeta {
  id: WeaponId;
  name: string;
  short: string;
  role: string;
  accent: string;
  icon: string;
  desc: string;
  synergy: string;
  levelText: string[];
}

export const WEAPON_META: Record<WeaponId, WeaponMeta> = {
  lb: {
    id: "lb", name: "Load Balancer", short: "LB", role: "Мульти-таргет / цепочки",
    accent: "#36e4ff", icon: "network",
    desc: "Маршрутизирует пакеты обработки в ближайшие запросы. На высоких уровнях цепляется по соседним целям.",
    synergy: "+30% урона по запросам под Rate Limiter.",
    levelText: [
      "Два канала маршрутизации и +25% урона пакетов.",
      "+1 цель за залп и цепочка на соседний запрос.",
      "Быстрее маршрутизация, выше скорость пакетов.",
      "Цепочка увеличена, пробитие пакетов +1.",
      "Тройной приоритет балансировки, +35% урона.",
      "Четыре независимых канала и молниеносная пересылка.",
      "Актив-актив кластер: максимум целей и двойная цепочка.",
    ],
  },
  fw: {
    id: "fw", name: "Firewall / WAF", short: "WAF", role: "Огненное кольцо по периметру",
    accent: "#ff6b35", icon: "shield",
    desc: "Периодически выпускает расширяющуюся волну WAF вокруг инженера и поджигает вредоносные запросы.",
    synergy: "×2.3 урона по ботам DDoS и SQL-инъекциям.",
    levelText: [
      "Радиус кольца +20%, базовый урон +30%.",
      "Волна поджигает цели дольше, урон горения ×1.6.",
      "Двойной импульс: повторная волна через 0.35 сек.",
      "Быстрее правила обновляются: кулдаун -20%.",
      "Широкий периметр и мощный DoT-ожог.",
      "Тройная волна правил и критические сигнатуры.",
      "WAF Enterprise: максимальный радиус и урон.",
    ],
  },
  rl: {
    id: "rl", name: "Rate Limiter", short: "429", role: "Замедление и отказ 429",
    accent: "#ffb547", icon: "gauge",
    desc: "Ставит зоны токен-бакета там, где гуще очередь. Запросы тормозятся, накапливают лимит и срываются в ошибку 429.",
    synergy: "3 токена лимита = взрыв 429. Отлично держит тяжёлые файлы.",
    levelText: [
      "Радиус зоны +20% и лимит срабатывает на один токен раньше.",
      "Дополнительная зона за срабатывание, дольше действует.",
      "Урон отказа 429 +45%, сильнее замедление.",
      "Четыре зоны и ускоренное накопление токенов.",
      "Больше зон, быстрее перезарядка, урон 429 +40%.",
      "Adaptive rate limit: взрыв 429 цепляет соседей шире.",
      "Глобальный лимитер: максимум зон и частоты.",
    ],
  },
  k8s: {
    id: "k8s", name: "K8s Cluster", short: "K8S", role: "Турель с магазином SSD",
    accent: "#58f5b8", icon: "server",
    desc: "Устанавливает вычислительный кластер рядом с инженером. Залпы подов изнашивают диски: плашки NVMe гаснут и вылетают одна за другой.",
    synergy: "Q — Hot-Swap: свежий SSD в активный слот. R — Restart: −5с простоя и +30% живым SSD. Сгоревшие диски возвращают только NVMe-пикапы и перезапуск стойки.",
    levelText: [
      "Второй кластер K8s: 2 стойки по 8 SSD, 6 подов в залпе.",
      "Подов 6 → 8 в каждом залпе, урон пода 23 → 28.",
      "Подов 8 → 9, урон пода 28 → 34, цикл залпа быстрее.",
      "Третий кластер K8s: уже 3 стойки по 8 SSD, подов 11.",
      "Подов 11 → 12, урон пода 40 → 48, цикл 0.78с.",
      "Подов 12 → 14, урон пода 48 → 56, цикл 0.72с.",
      "Federated K8s: подов 16, урон пода 66, цикл 0.65с.",
    ],
  },
  gw: {
    id: "gw", name: "API Gateway", short: "GW", role: "Tier-2 · Сквозной луч",
    accent: "#36e4ff", icon: "route",
    desc: "Мощный инструмент Уровня 2+. Выпускает тяжёлый энергетический луч, прошивающий всех запросов на линии и отбрасывающий их назад.",
    synergy: "Вставайте так, чтобы луч ложился вдоль потока между шлюзом и ядром PROD.",
    levelText: [
      "Ширина канала 2.9 м, урон 118.",
      "Два луча за цикл — по двум направлениям сразу.",
      "Урон 185, канал шире и дальше.",
      "Три параллельных луча по очагам трафика.",
      "Урон 285, цикл быстрее.",
      "Ширина 4.7 м, урон 350.",
      "Четыре луча и максимальный пропуск канала.",
    ],
  },
  lambda: {
    id: "lambda", name: "Lambda Storm", short: "LMD", role: "Tier-2 · Serverless удары",
    accent: "#b98bff", icon: "cloudzap",
    desc: "Мощный инструмент Уровня 3+. Столбы света бьют с неба по плотным скоплениям в огромном радиусе, в том числе вокруг других ядер PROD.",
    synergy: "Лучшее оружие для защиты второго и третьего прода, когда вы не можете стоять рядом с каждым.",
    levelText: [
      "Ударов 5, радиус взрыва 5.6 м.",
      "Ударов 6, урон 180 за столб.",
      "Урон 225, перезарядка 2.6 с.",
      "Ударов 7, радиус 6.9 м.",
      "Ударов 8, урон 330.",
      "Ударов 9, охват 37 м.",
      "Одиннадцать ударов по всей инфраструктуре.",
    ],
  },
  chaos: {
    id: "chaos", name: "Chaos Monkey", short: "CHA", role: "Tier-2 · Каскадные взрывы",
    accent: "#ff8c42", icon: "atom",
    desc: "Мощный инструмент Уровня 4+. Вызванные в проде сбои взрываются по области, сносят вражеские пули и запускают цепную детонацию.",
    synergy: "Против тесных очередей и окружения у ядра — каждый убитый запрос может взорвать соседей.",
    levelText: [
      "Взрывов 5, радиус 5.9 м.",
      "Взрывов 6, урон 215.",
      "Урон 270, каскад 36%.",
      "Взрывов 7, радиус 7.3 м.",
      "Взрывов 8, урон 410.",
      "Взрывов 9, каскад 42%.",
      "Одиннадцать взрывов и каскад 45%.",
    ],
  },
};

export interface PassiveMeta {
  id: PassiveId;
  name: string;
  accent: string;
  icon: string;
  desc: string;
}

export const PASSIVE_META: Record<PassiveId, PassiveMeta> = {
  nvme: {
    id: "nvme", name: "NVMe RAID", accent: "#58f5b8", icon: "harddrive",
    desc: "Износ SSD в кластерах −12% за уровень, пересоздание кластера быстрее.",
  },
  cdn: {
    id: "cdn", name: "CDN Edge Cache", accent: "#36e4ff", icon: "layers",
    desc: "+15% урона всем системам по видео и архивам, плюс орбитальные cache-шарды вокруг инженера.",
  },
  autoscale: {
    id: "autoscale", name: "Auto-scaling", accent: "#ffb547", icon: "wind",
    desc: "+9% скорости движения, короче перезарядка SSH-туннеля и больше радиус сбора телеметрии.",
  },
  observability: {
    id: "observability", name: "Observability", accent: "#e85dff", icon: "radar",
    desc: "+10% шанса критической обработки запроса (×2.1 урона) и бонус к ценности опыта.",
  },
  bluegreen: {
    id: "bluegreen", name: "Blue-Green Deploy", accent: "#7ef0ff", icon: "gitbranch",
    desc: "Мгновенно чинит +8% SLA прода и −10% кулдаун Rolling Restart; усиливает его ударную волну.",
  },
};

export interface ConceptEntry {
  id: string;
  title: string;
  status: string;
  premise: string;
  horde: string[];
  arsenal: string[];
  hook: string;
  bosses: string;
}

export const CONCEPTS: ConceptEntry[] = [
  {
    id: "oncall",
    title: "ON-CALL: OVERLOAD",
    status: "ИГРАЕТСЯ СЕЙЧАС",
    premise: "Bullet Heaven внутри живого дата-центра. Инженер защищает ядро Prod и самого себя от бесконечно растущего RPS. Патроны здесь — не абстрактное число, а ресурс конкретных SSD в развёрнутых кластерах.",
    horde: ["GET /feed — мелкий рой текстовых запросов", "4K STREAM — жирные видеопакеты с высоким HP", "1.4 GB ZIP — медленные бронированные архивы", "BOTNET и SQLi — вредоносный трафик с особыми уязвимостями"],
    arsenal: ["Load Balancer — цепочки и мульти-таргет", "Firewall/WAF — кольца огня против хакеров", "Rate Limiter — токен-бакеты и взрывы 429", "K8s Cluster — автотурели с 8 физическими NVMe"],
    hook: "Диск умирает буквально на глазах: плашка краснеет, искрит и улетает из стойки. Пока весь массив не ушёл в пересоздание, можно пережить волну на остатках RAID.",
    bosses: "MONOLITH 500, ROOT CAUSE и бесконечный режим после релиза.",
  },
  {
    id: "kernel",
    title: "KERNEL PANIC: ZERO-DAY",
    status: "СПИНОФФ-ВАРИАНТ #1",
    premise: "Поле боя — гигантская материнская плата в 3D, а вы — системный антивирус-агент с мешком разрешений root. Враги не пытаются ломать SLA, а шифруют соседние серверные блоки прямо во время боя.",
    horde: ["Шифровальщики — превращают безопасные плитки пола в ловушки", "Rootkit-черви — прячутся под текстурами и бьют из-под земли", "Credential stuffing — рои крошечных ключей-взломщиков", "Zero-day боссы с меняющейся сигнатурой уязвимости"],
    arsenal: ["Sandbox — карманное измерение, перемалывающее врагов", "SIGKILL — ручной снайперский приказ завершения процесса", "TLS Tunnel — вращающиеся стены зашифрованного трафика", "Patch Tuesday — кассета патчей, которая заканчивается и требует перезагрузки"],
    hook: "Магазин — это доступные привилегии (Capabilities). Слишком частый SIGKILL вызывает Kernel Panic и перезагружает ваши системы.",
    bosses: "CVE-2026-1337, Ransomware CISO и заводской руткит.",
  },
  {
    id: "pipeline",
    title: "SHIP IT: PIPELINE HELL",
    status: "СПИНОФФ-ВАРИАНТ #2",
    premise: "Релизный поезд мчится по конвейеру CI/CD к дедлайну. Вы — релиз-инженер, который бежит вдоль вагонов и отбивает лавину Merge Request, падающих тестов и сомнительных зависимостей.",
    horde: ["Merge Conflicts — сливаются в двойных врагов, если бить не той стихией", "Flaky Tests — телепортируются и врут о своём HP", "Dependency Hell — старые пакеты оставляют липкие npm-лужи", "Hotfix на проде — опасные бонусы с высоким риском"],
    arsenal: ["Feature Flag — световой меч-переключатель", "Canary Release — процентная канарейка, бьющая часть толпы", "CI Runner — кассетная пушка с кэшем слоёв вместо патронов", "Rollback — откатывает всё поле на 3 секунды назад"],
    hook: "Каждая волна — стадия пайплайна: lint → unit → integration → staging → prod. Пропущенные враги не умирают, а становятся техдолгом на финальном боссе.",
    bosses: "BREAKING CHANGE, FRIDAY 18:00 и главный архитектор Легаси.",
  },
];
