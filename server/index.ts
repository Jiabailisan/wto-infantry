/**
 * jiabailisan.infantry · server/index.ts —— 步兵活动的服务端部分（模组实现）
 *
 * 做什么（只对下面 EVENTS 里列出的步兵活动生效）：
 *  1. 数据集阶段：从 char 的 config/mislist.blk 分类 infdom/infctr 取出 5 张步兵图，
 *     并把科技树里的步兵单位（wpcost unitClass exp_human）做成开局 AI 步兵池；
 *  2. catalogues 阶段：把两个活动注入 GameModes 实例（本体没有注册 API，只能覆写实例方法，
 *     与 wto-ai-ground-mix 的写法一致），声明 missionRuleKeys 含 useHumanBots，
 *     客户端拉 digest/info 时就能看到它们：
 *       · 107 infantry_event           难度 arcade    —— 「步兵战役 (街机模式)」；
 *       · 108 infantry_event_realistic 难度 realistic —— 历史/现实（RB）步兵活动，AI 名单按
 *         economicRankHistorical 取窗口（econ 表里步兵三个难度的 mrank 目前完全相同）。
 *  3. 开局：只包 battleMatchmaker.enqueue，且只对这些活动 id 的 launch 追加 customBots.humans、
 *     把 maxPlayers/maxBots 抬到本模组自己的容量（24v24 = 48 槽）；其它模式原样返回
 *     （不装模组时本文件根本不运行）。
 *
 * 依赖的本体上游补丁（ea34016..wto-infantry-native，两个提交，补丁序列见 release/upstream/）：
 *  - fix(server) 8 文件：shop.blk 的 firearms 页映射成 Human（新建/升级存档不再抛 unknown
 *    branch），human 成为穷举表里的一个单位类别（battle-ranks 的 BR、EDIFF_BASE、
 *    fallbackBranch），battle-mission-settings 在 plan.customBots.humans 非空时才写
 *    customRules.customBots.allowedHumans（MissionSettings 由本体写，脚本塞不进 BlkBlock）；
 *  - feat(native) 7 文件：navmesh_human_fix 为步兵战构建 human 寻路网格（AI 才有路径）。
 * 不装本模组时这些补丁全是死代码：原版没有 firearms 页、没有 human 类、没有 humans 池，
 * 原生模块的门控（useHumanBots / 任务名 _infdom/_infctr）也打不开。
 *
 * 只用可擦除的 TS 语法（无 enum/namespace），Node 24+ 原生剥离类型后直接 import。
 */

// —— 只声明用到的结构，不 import @wto/*（外部模组目录没有 monorepo 的 node_modules）——
interface BlkValueLike { readonly type: string; readonly value: unknown }
interface BlkParamLike { readonly name: string; readonly value: BlkValueLike }

interface MissionHeaderLike {
  readonly name: string;
  readonly path: string;
  readonly playerSlots: { readonly teamA: number; readonly teamB: number };
  readonly missionParams?: readonly BlkParamLike[];
}
interface MissionsLike {
  readonly categories: readonly { readonly name: string; readonly missions: readonly string[] }[];
  readonly missions: Readonly<Record<string, MissionHeaderLike>>;
}
interface VehicleLike {
  readonly isLightTank?: boolean;
  readonly name: string;
  readonly country: string;
  readonly unitClass: string;
  readonly inTechTree: boolean;
  readonly onlyShownWhenOwned: boolean;
  readonly premiumPack: boolean;
  readonly event: boolean;
  readonly researchType?: string;
  readonly parts: readonly string[];
  /** Arcade battle rating as mrank (BR = mrank / 3 + 1). */
  readonly economicRankArcade: number;
  /** Historical (= realistic difficulty) battle rating as mrank; same scale. */
  readonly economicRankHistorical: number;
}
interface ModLoggerLike { info(message: string): void; warn(message: string): void }
interface ModCtxLike {
  readonly logger: ModLoggerLike;
  readonly hooks: {
    onDatasetsLoaded(handler: (datasets: { vehicles: readonly VehicleLike[]; multiplayerMissions: MissionsLike }) => void): void;
    onCataloguesReady(handler: (catalogues: { gameModes: unknown; battleMatchmaker: unknown }) => void): void;
    onServerClosing(handler: () => void): void;
  };
}

// —— 配置 ——
type EventDifficulty = 'arcade' | 'realistic';
interface InfantryEvent {
  /** 原版未占用的 gameModeId（本体目录里最大的是 106；客户端按 id 记住模式，一旦定下就不要再改）。 */
  readonly id: number;
  readonly name: string;
  readonly economicName: string;
  readonly locName: string;
  readonly difficulty: EventDifficulty;
}
const EVENTS: readonly InfantryEvent[] = [
  {
    id: 107,
    name: 'infantry_event',
    economicName: 'infantry_event',
    // 本模组 lang 补丁（inf.csv.patch.csv）按原版 event/cbt_human_combined_ab/name 提供，去掉地区后缀：
    // 「步兵战役 (街机模式)」/ Infantry Battles (Arcade Battles)。战报标题也按 events/<name>/name 查这一条。
    // 旧值 loading_bg/login_layer_mobile_infantry（机动步兵）是登录背景图标题，不是模式名。
    locName: 'events/infantry_event/name',
    difficulty: 'arcade',
  },
  {
    id: 108,
    name: 'infantry_event_realistic',
    economicName: 'infantry_event_realistic',
    // 原版 lang 已有这一条（menu_events.csv）：菜单里显示成 Infantry Battles (Realistic Battles)。
    // 战报标题按 events/infantry_event_realistic/name 查，由本模组 lang 补丁提供同一文本。
    locName: 'event/cbt_human_combined_rb/name',
    difficulty: 'realistic',
  },
];
/** 活动在客户端事件窗口里所属的章节（与 107 相同，步兵页所在的章节）。 */
const CHAPTER = 'infantry_CBT';
/** 步兵图所在的 mislist 分类（客户端两类都带 isDebug，只有服务端列出来才会显示）。 */
const MISSION_CATEGORIES: readonly string[] = ['infdom', 'infctr'];
/** 步兵为主类；坦克与直升机留在允许列表里，AI 才有载具可出（本体按 allowedClasses 建池）。 */
const ALLOWED_CRAFTS: readonly string[] = ['human', 'tank', 'helicopter'];
const REQUIRED_CRAFT = 'human';
/**
 * 每方人数：步兵图本身是 64 槽/方（player_unit_template_64.blk），本模组按 24v24 = 48 槽开一局：
 * 1 名本地玩家 + 47 名 AI（maxBots 是全场 AI 总数，不是每队）。
 *
 * 为什么可以超过 tuning/battle.jsonc 的 32/31：这两个值只在本体 battle-matchmaker 的
 * #buildLaunchPlan 里被读一次（desiredPlayers -> maxPlayers、maxBots），随后只是写进
 * MissionSettings（battle-mission-settings）交给客户端 host 本局，服务端没有别处校验；
 * tuning reader 本身允许 maxPlayers 2..64、maxBots 1..63，客户端 MAX_PLAYERS_VERSUS = 64。
 * 因此本模组直接覆写 launch 的这两个字段，只影响步兵活动。
 */
const TEAM_SIZE = 24;
const MAX_PLAYERS = TEAM_SIZE * 2;

interface HumanCandidate { readonly name: string; readonly country: string; readonly weight: number; readonly mrankArcade: number; readonly mrankHistorical: number }
interface HumanPoolEntry { readonly name: string; readonly country: string; readonly weight: number }
/**
 * AI squads use the units whose BR is inside the battle's mrank window, so a top-BR room does not
 * get bottom-tier rifles. Gift / event-shop units stay in the pool: the infantry roster is small and
 * the high-BR end is mostly made of them. When the window holds fewer than MIN_POOL units, the
 * closest ones by BR fill it up.
 */
const MIN_POOL = 6;
/**
 * The pool window is built from the mode's own difficulty: arcade rooms compare economicRankArcade,
 * realistic rooms economicRankHistorical（本体 battle-ranks.ts vehicleMrank 对非坦克类也是这么取的；
 * wpcost 里 49 个步兵单位三个难度的 mrank 目前完全相同，两个难度得到同一份名单）。
 */
function poolForWindow(all: readonly HumanCandidate[], minMrank: number, maxMrank: number, difficulty: EventDifficulty): HumanPoolEntry[] {
  const mrankOf = (unit: HumanCandidate): number => (difficulty === 'arcade' ? unit.mrankArcade : unit.mrankHistorical);
  const ranked = all.map((unit) => ({ unit, mrank: mrankOf(unit) }));
  const inWindow = ranked.filter((entry) => entry.mrank >= minMrank && entry.mrank <= maxMrank);
  const center = (minMrank + maxMrank) / 2;
  const chosen = inWindow.length >= MIN_POOL ? inWindow : [...ranked]
    .sort((a, b) => Math.abs(a.mrank - center) - Math.abs(b.mrank - center) || a.unit.name.localeCompare(b.unit.name))
    .slice(0, MIN_POOL);
  return chosen.map(({ unit }) => ({ name: unit.name, country: unit.country, weight: unit.weight }));
}
/**
 * Pool of a fixed pair of sides: the window is applied per country, so a side never ends up with no
 * units at all even when the room window only covers one country's BR band (the infantry roster is
 * split into two countries with different BR bands).
 */
function poolForSides(all: readonly HumanCandidate[], minMrank: number, maxMrank: number, difficulty: EventDifficulty,
  sides: readonly (readonly string[])[]): HumanPoolEntry[] {
  const countries = [...new Set(sides.flat())];
  return countries.flatMap((country) => poolForWindow(
    all.filter((unit) => unit.country === country), minMrank, maxMrank, difficulty,
  ));
}

// Optional host extension. Never replace the normal bot pools: older hosts ignore this field.
function historicalPair(vehicles: readonly VehicleLike[], sides: readonly string[], min: number, max: number) {
  const center = (min + max) / 2;
  const pair = sides.map((country) => {
    const candidates = vehicles.filter((v) => stripCountry(v.country) === country
      && v.economicRankHistorical >= min && v.economicRankHistorical <= max);
    candidates.sort((a, b) => Number(!!b.isLightTank) - Number(!!a.isLightTank)
      || Math.abs(a.economicRankHistorical - center) - Math.abs(b.economicRankHistorical - center)
      || a.name.localeCompare(b.name));
    return candidates[0]?.name;
  });
  return pair[0] && pair[1] && pair[0] !== pair[1] ? pair : undefined;
}

interface OfferedModeLike {
  declaration: Record<string, unknown>;
  missions: readonly MissionHeaderLike[];
  definition: Record<string, unknown>;
}
/**
 * 发布开关（0.12.x 之前是试验开关）：默认启用，环境变量 WTO_INFANTRY_EVENT=0 关闭；
 * =1 仍然接受，方便沿用旧脚本。
 *
 * 为什么发布版可以默认打开：本模组的数据部分（firearms 页 + exp_human 单位）本身就已经要求
 * 打过上游补丁的服务端——未打补丁的服务端在新建存档/升级存档时就会在 vehicle-types 抛
 * unknown tech-tree branch，活动开不开都一样。因此“不装补丁就默认关闭”并不能保护谁，
 * 只会让打过补丁的用户多一步操作；真正需要的是能力检测（见下）与未打补丁时的干净失败。
 */
const ENV = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const EVENT_ENABLED = ENV?.WTO_INFANTRY_EVENT !== '0';
/** 一条明确的依赖提示：能力检测判定失败、或入队路径出现未打补丁的迹象时打印它。 */
const PATCH_REQUIRED = 'this mod needs a WT-Offline server with the infantry core patch'
  + ' (ea34016..wto-infantry-native: human unit class + customBots.allowedHumans);'
  + ' 需要 WT-Offline 包含步兵补丁';

export default {
  setup(ctx: ModCtxLike) {
    if (!EVENT_ENABLED) {
      ctx.logger.info('infantry event: disabled by WTO_INFANTRY_EVENT=0 (the published default is on)');
      return;
    }
    let missions: readonly MissionHeaderLike[] = [];
    let humans: readonly HumanCandidate[] = [];
    let vehicles: readonly VehicleLike[] = [];
    /** 能力检测的失败原因；非 undefined 时 catalogues 阶段不注册任何活动。 */
    let unavailable: string | undefined;
    let undo: (() => void) | undefined;

    // 1. 数据集阶段：取步兵图 + 组装人形池（此时 vehicles 已是启动器合入模组补丁后的 wpcost/shop）
    ctx.hooks.onDatasetsLoaded((datasets) => {
      const index = datasets.multiplayerMissions;
      // 只有声明了 useHumanBots:b = true 的任务才是步兵战：原生 navmesh 模块的门控、
      // 本脚本的 missionRuleKeys 抄写、客户端的 infantryMission HUD 都靠它。
      missions = MISSION_CATEGORIES
        .flatMap((category) => index.categories.find((entry) => entry.name === category)?.missions ?? [])
        .flatMap((name) => {
          const mission = index.missions[name];
          return mission ? [mission] : [];
        })
        .filter((mission) => missionBool(mission, 'useHumanBots') === true);
      if (ENV?.WTO_INFANTRY_B1 !== '0') {
        vehicles = datasets.vehicles.filter((v) => v.unitClass === 'exp_tank' && v.inTechTree
          && !v.onlyShownWhenOwned && !v.premiumPack && !v.event && !v.researchType
          && v.parts.length === 0 && /^[a-zA-Z0-9_-]{1,96}$/.test(v.name));
      }
      humans = datasets.vehicles
        .filter((vehicle) => vehicle.inTechTree
          && !vehicle.onlyShownWhenOwned
          && !vehicle.premiumPack
          && !vehicle.event
          && vehicle.researchType === undefined
          && vehicle.parts.length === 0
          && vehicle.unitClass === 'exp_human')
        .map((vehicle) => ({
          name: vehicle.name,
          country: stripCountry(vehicle.country),
          weight: 1,
          mrankArcade: vehicle.economicRankArcade,
          mrankHistorical: vehicle.economicRankHistorical,
        }));
      unavailable = capabilityProblem(missions, humans);
      if (unavailable !== undefined) {
        ctx.logger.warn(`infantry event: disabled: ${unavailable}. ${PATCH_REQUIRED}`);
        return;
      }
      ctx.logger.info(`infantry event: ${missions.length} infantry missions, ${humans.length} human pool entries`
        + '; server side of the patch cannot be introspected from a mod, see README "依赖"');
    });

    // 2. catalogues 阶段：把活动塞进 GameModes 实例（本体只暴露实例，没有注册 API）
    ctx.hooks.onCataloguesReady((view) => {
      const gameModes = view.gameModes as Record<string, any>;
      const matchmaker = view.battleMatchmaker as Record<string, any>;
      if (typeof gameModes?.byId !== 'function' || typeof gameModes?.definitions !== 'function'
        || typeof matchmaker?.enqueue !== 'function') {
        ctx.logger.warn('infantry event: the server does not expose gameModes/battleMatchmaker, event disabled');
        return;
      }
      if (unavailable !== undefined) return;
      if (missions.length === 0) {
        ctx.logger.warn(`infantry event: no infdom/infctr mission in the game files, event disabled. ${PATCH_REQUIRED}`);
        return;
      }
      const clashes = EVENTS.filter((event) =>
        gameModes.byId(event.id) !== undefined
        || (typeof gameModes.byName === 'function' && gameModes.byName(event.name) !== undefined));
      if (clashes.length > 0) {
        ctx.logger.warn(`infantry event: gameModeId ${clashes.map((event) => event.id).join(',')} already offered, event disabled`);
        return;
      }

      const offered = new Map<number, OfferedModeLike>(EVENTS.map((event) => [event.id, buildOfferedMode(gameModes, missions, humans, event)]));
      const byId = (id: number): OfferedModeLike | undefined => offered.get(id);
      const byName = (name: string): OfferedModeLike | undefined =>
        EVENTS.flatMap((event) => (event.name === name || event.economicName === name ? [offered.get(event.id)!] : []))[0];

      const undoList: (() => void)[] = [];
      // 客户端两个请求分别走 ids()（digest）与 definitions()（info）；入队解析走
      // byId/byName/byEconomicName（matching/game-modes-requests.ts、battle-queue-requests.ts）。
      undoList.push(override(gameModes, 'ids', (original: any) => () => [...original.call(gameModes), ...EVENTS.map((event) => event.id)]));
      undoList.push(override(gameModes, 'byId', (original: any) => (id: number) => byId(id) ?? original.call(gameModes, id)));
      undoList.push(override(gameModes, 'byName', (original: any) => (name: string) => byName(name) ?? original.call(gameModes, name)));
      undoList.push(override(gameModes, 'byEconomicName', (original: any) => (name: string) => {
        const match = byName(name);
        return match ? [match] : original.call(gameModes, name);
      }));
      undoList.push(override(gameModes, 'definitions', (original: any) => (ids: readonly number[]) => [
        ...original.call(gameModes, ids),
        ...(Array.isArray(ids) ? ids.flatMap((id) => byId(id)?.definition ?? []) : []),
      ]));

      // 3. 开局：只改本模组两个活动的 launch（同 wto-ai-ground-mix 的 wrapEnqueue 写法）
      undoList.push(override(matchmaker, 'enqueue', (original: any) => (input: any) => {
        const isInfantryRequest = requestsInfantryMode(input);
        let outcome: any;
        try {
          outcome = original.call(matchmaker, input);
        } catch (error) {
          if (!isInfantryRequest) throw error;
          ctx.logger.warn(`infantry event: enqueue raised (${String(error)}), launch refused. ${PATCH_REQUIRED}`);
          return { ok: false, error: 'BAD_PARAMS' };
        }
        if (!outcome || outcome.ok !== true || !outcome.launch) return outcome;
        const launch = outcome.launch;
        const event = EVENTS.find((entry) => entry.id === launch.modeId && entry.name === launch.modeName);
        if (!event) return outcome;

        const playerCountry = stripCountry(launch.country);
        const enemyCountry = playerCountry === 'usa' ? 'ussr' : playerCountry === 'ussr' ? 'usa' : '';
        const overrideCoalitions = enemyCountry !== '';
        const playerSide: readonly string[] = [playerCountry];
        const enemySide: readonly string[] = [enemyCountry];
        const countriesAllies: readonly string[] = overrideCoalitions
          ? (launch.playerTeam === 1 ? playerSide : enemySide)
          : (Array.isArray(launch.countriesAllies) ? launch.countriesAllies : [launch.countryAllies].filter(Boolean));
        const countriesAxis: readonly string[] = overrideCoalitions
          ? (launch.playerTeam === 2 ? playerSide : enemySide)
          : (Array.isArray(launch.countriesAxis) ? launch.countriesAxis : [launch.countryAxis].filter(Boolean));
        const maxPlayers = Math.min(MAX_PLAYERS, missionSlotCap(launch.mission));
        const maxBots = Math.max(1, maxPlayers - 1);
        const pool = poolForSides(humans, launch.minMrank, launch.maxMrank, event.difficulty, [countriesAllies, countriesAxis]);
        const sides = [countriesAllies[0]!, countriesAxis[0]!];
        const pair = overrideCoalitions && event.id === 108 && maxPlayers === 48 && !launch.isPve
          && (launch.playerTeam === 1 || launch.playerTeam === 2)
          && sides.every((country) => pool.some((unit) => unit.country === country))
          ? historicalPair(vehicles, sides, launch.minMrank, launch.maxMrank) : undefined;
        const allowedSet = new Set([...countriesAllies, ...countriesAxis]);
        const nextCustomBots = filterCustomBotsForCountries(launch.customBots, allowedSet, overrideCoalitions);
        ctx.logger.info(`infantry event launch: mode=${launch.modeId}(${event.difficulty}) mission=${launch.missionName}`
          + ` teamA=${countriesAllies.join('+')} teamB=${countriesAxis.join('+')} playerTeam=${launch.playerTeam}`
          + ` maxPlayers=${maxPlayers} maxBots=${maxBots} humans=${pool.length}`);
        const lineupMrank = expectedLineupMrank(input, humans, event.difficulty);
        if (lineupMrank !== undefined && Number.isFinite(launch.maxMrank) && launch.maxMrank < lineupMrank) {
          ctx.logger.warn(`infantry event: room window ${launch.minMrank}..${launch.maxMrank} is below the lineup mrank ${lineupMrank};`
            + ` the server does not know the human unit class. ${PATCH_REQUIRED}`);
        }
        return {
          ...outcome,
          launch: {
            ...launch,
            ...(pair ? { infantryB1Pair: pair } : {}),
            ...(overrideCoalitions ? {
              countryAllies: countriesAllies[0],
              countryAxis: countriesAxis[0],
              countriesAllies,
              countriesAxis,
              symmetricTeams: false,
            } : {}),
            customBots: { ...nextCustomBots, humans: pool },
            maxPlayers,
            maxBots,
          },
        };
      }));

      undo = () => { for (const fn of undoList.reverse()) fn(); };
      ctx.logger.info(`infantry events ready: ${EVENTS.map((event) => `${event.id}:${event.difficulty}`).join(', ')}`
        + `; ${missions.length} missions; ${TEAM_SIZE}v${TEAM_SIZE} (${MAX_PLAYERS} slots); ${humans.length} human pool entries`);
    });

    ctx.hooks.onServerClosing(() => { undo?.(); });
  },
};

/**
 * 覆写对象上的一个方法，返回撤销函数：原本是自有属性就还原描述符，否则 delete，
 * 不在实例上留下多余的 own property（同 wto-ai-ground-mix 的 undo 写法）。
 */
function override(target: Record<string, any>, name: string, wrap: (original: any) => any): () => void {
  const descriptor = Object.getOwnPropertyDescriptor(target, name);
  const original = target[name];
  const patched = wrap(original);
  target[name] = patched;
  return () => {
    if (target[name] !== patched) return;
    if (descriptor) Object.defineProperty(target, name, descriptor);
    else delete target[name];
  };
}

/** mission_settings.mission 的布尔参数（数据集把标量原样保留，类型也在）。 */
function missionBool(mission: MissionHeaderLike, name: string): boolean | undefined {
  const param = mission.missionParams?.find((entry) => entry.name === name);
  const value = param?.value.value;
  return typeof value === 'boolean' ? value : undefined;
}

/**
 * 能力检测（fail-closed）。只判定“从数据里看得见”的两件事：
 *  - 步兵图（infdom/infctr）必须存在，且声明 useHumanBots:b = true；
 *  - 合入本模组数据补丁后的科技树里必须有 exp_human 单位。
 * 任何一项不成立就不注册活动，只留一条日志——此时未打补丁/未装数据模组的本体行为完全不变。
 *
 * 为什么不检测服务端补丁本身：它没有给模组 API 留下任何可读标志。human 分支映射
 * （vehicle-types）、allowedHumans 下发（battle-mission-settings）、EDIFF_BASE 与
 * fallbackBranch 的 human 条目全在 apps/server 内部，ctx 只暴露 datasets 与 catalogues；
 * 想用一次合成的 battleMatchmaker.enqueue 去“试探”会在成功路径上真实写一条 BattleSession
 * （没有删除 API），代价大于收益。因此服务端那一半改成：启动时一条明确提示 + 入队路径
 * 整体 try/catch（异常即干净拒绝）+ 房间 BR 窗口异常时的一条警告。
 */
function capabilityProblem(missions: readonly MissionHeaderLike[], humans: readonly HumanCandidate[]): string | undefined {
  if (missions.length === 0) return 'no infdom/infctr mission declares useHumanBots';
  if (humans.length === 0) return 'no exp_human unit in the merged tech tree (is the mod data installed?)';
  return undefined;
}

/**
 * 玩家阵容里步兵单位的最高 mrank（按活动难度取 arcade / historical 那张表），用来提示本体
 * 是否真的把步兵当成一个单位类别。undefined = 阵容里没有本模组的步兵单位，无法判断。
 * 本体的 maxModeMrank 会 Math.trunc，这里同样取整后再比较。
 */
function expectedLineupMrank(input: { readonly slotVehicles?: readonly string[] }, humans: readonly HumanCandidate[],
  difficulty: EventDifficulty): number | undefined {
  const names = Array.isArray(input?.slotVehicles) ? input.slotVehicles : [];
  const known = new Map(humans.map((unit) => [unit.name, unit]));
  const ranks = names.flatMap((name) => {
    const unit = known.get(name);
    if (!unit) return [];
    return [difficulty === 'arcade' ? unit.mrankArcade : unit.mrankHistorical];
  });
  return ranks.length > 0 ? Math.max(0, Math.trunc(Math.max(...ranks))) : undefined;
}

/** Total match player capacity from per-side mission slots (teamA/teamB are per-side). */
function missionSlotCap(mission: MissionHeaderLike | undefined): number {
  const sides = (mission ? [mission.playerSlots.teamA, mission.playerSlots.teamB] : []).filter((count) => count > 0);
  return sides.length > 0 ? Math.max(2, Math.min(...sides) * 2) : MAX_PLAYERS;
}

function requestsInfantryMode(input: any): boolean {
  if (!input || typeof input !== 'object') return false;
  const ids = new Set(EVENTS.map((e) => e.id));
  const names = new Set(EVENTS.flatMap((e) => [e.name, e.economicName]));
  if (typeof input.modeId === 'number' && ids.has(input.modeId)) return true;
  if (typeof input.mode === 'number' && ids.has(input.mode)) return true;
  if (typeof input.mode === 'string' && names.has(input.mode)) return true;
  if (typeof input.modeName === 'string' && names.has(input.modeName)) return true;
  if (Array.isArray(input.modes)) {
    return input.modes.some((m: unknown) => (typeof m === 'number' && ids.has(m)) || (typeof m === 'string' && names.has(m)));
  }
  return false;
}

function filterCustomBotsForCountries(
  customBots: Record<string, any> | undefined,
  allowedCountries: ReadonlySet<string>,
  overrideCoalitions: boolean,
): Record<string, any> {
  if (!customBots || typeof customBots !== 'object' || !overrideCoalitions || allowedCountries.size === 0) {
    return customBots ?? {};
  }
  const next: Record<string, any> = { ...customBots };
  for (const key of ['tanks', 'aircrafts', 'ships']) {
    if (!Array.isArray(next[key])) continue;
    const filtered = next[key].filter((entry: any) => {
      const c = typeof entry?.country === 'string' ? stripCountry(entry.country) : '';
      return c === '' || allowedCountries.has(c);
    });
    if (filtered.length > 0) next[key] = filtered;
  }
  return next;
}

/**
 * 模式定义：字段与本体 game-modes/mode-definition.ts 的 buildModeDefinition 同形
 *（模组不能 import @wto/server，只能按字段名照写；teamSizeOverride 用 TEAM_SIZE）。
 */
function buildOfferedMode(
  gameModes: Record<string, any>,
  missions: readonly MissionHeaderLike[],
  humans: readonly HumanCandidate[],
  event: InfantryEvent,
): OfferedModeLike {
  const allCountries: readonly string[] = typeof gameModes.countries === 'function' ? gameModes.countries() : [];
  const humanCountries = new Set(humans.map((h) => `country_${h.country}`));
  const countries = allCountries.filter((c) => humanCountries.has(c));
  const team = {
    countries: countries.length > 0 ? countries : [...allCountries],
    allowedCrafts: ALLOWED_CRAFTS.map((unitClass) => ({ class: unitClass })),
    requiredCrafts: [{ class: REQUIRED_CRAFT }],
    minTeamSize: 1,
    maxTeamSize: TEAM_SIZE,
  };
  const definition: Record<string, unknown> = {
    gameModeId: event.id,
    name: event.name,
    tag: '',
    economicName: event.economicName,
    loc_name: event.locName,
    difficulty: event.difficulty,
    rankCalcMode: 'maximum',
    displayType: 'regular',
    multiSlot: true,
    minTeamSize: 1,
    chapter: CHAPTER,
    visible: true,
    disabled: false,
    teamA: team,
    teamB: structuredClone(team),
    mission_decl: {
      difficulty: event.difficulty,
      missions_list: Object.fromEntries(missions.map((mission) => [mission.name, {}])),
    },
  };
  const declaration: Record<string, unknown> = {
    gameModeId: event.id,
    name: event.name,
    economicName: event.economicName,
    locName: event.locName,
    difficulty: event.difficulty,
    displayType: 'regular',
    chapter: CHAPTER,
    requiredClass: REQUIRED_CRAFT,
    allowedClasses: [...ALLOWED_CRAFTS],
    // 让本体的 battle-mission-settings 把任务文件里的 useHumanBots:b = true 抄进 MissionSettings
    missionRuleKeys: ['useHumanBots'],
    teamSizeOverride: { min: 1, max: TEAM_SIZE },
    missions: { categories: [...MISSION_CATEGORIES], requireAllowed: [] },
  };
  return { declaration, missions, definition };
}

/** BotSystem 用裸国家名（usa、ussr），wpcost 里的国家名带 country_ 前缀。 */
function stripCountry(country: string): string {
  return country.startsWith('country_') ? country.slice('country_'.length) : country;
}
