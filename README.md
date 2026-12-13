# 步兵扩展（科技树与步兵对战）/ Infantry Expansion (Tech Tree & Battles)

版本 1.1.0 · 仓库：<https://github.com/Jiabailisan/wto-infantry> · 模组 ID：`jiabailisan.infantry` · 作者：Jiabailisan

把客户端自带的步兵单位（`unitClass = exp_human`）接进离线版（WT-Offline）的全链路：美/苏科技树的
`firearms` 页、研发与购买、改装、乘员、试驾，以及带 AI 步兵的步兵对战。

**1.0.0 是 0.1.0 试验版之后的第一个发布版**：诊断探针与已停用的实验脚本已移除，服务端脚本从
“试验开关”改为“发布开关”，并新增能力检测与依赖说明。仓库历史里被删掉的 `client/gui-patches`
（解锁 HUMAN 单位类型）与 `tools/generate.mjs`（补丁生成器）不再需要：本版改为提交现成的数据补丁。

---

## 0. 版本与依赖

| 项 | 值 |
| --- | --- |
| 模组 ID | `jiabailisan.infantry`（与 `jiabailisan.*` 其他模组一致；0.1.0 时代就是这个 id） |
| 作者 | Jiabailisan |
| 仓库 | <https://github.com/Jiabailisan/wto-infantry> |
| 模组版本 | `1.1.0` |
| 游戏版本 | `2.61.0.*`（实测 2.61.0.67） |
| `api_version` | `0.1-experimental`（模组清单 schema 要求固定此值） |
| WT-Offline | **必须包含步兵上游补丁**：`ea34016..wto-infantry-native` 的两个提交（见下） |
| 服务端脚本开关 | 默认启用；`WTO_INFANTRY_EVENT=0` 关闭（`=1` 仍然接受，向后兼容） |

只装客户端数据、用未打补丁的服务端：科技树页可以显示，但**新建/升级存档会失败**（服务端不认识
`firearms` 这个科技树分支），步兵活动也不会注册。见第 3 节。

---

## 1. 功能

### 1.1 科技树与研发（客户端数据）
- 美/苏各 6 列 `firearms` 页，共 **49 个步兵单位**（美国 24、苏联 25）：4 条可研发线 + 2 列高级载具。
- 研发前置按原版 `wpcost` 的 `reqAir`；两个 VII 级 Standard 单位（M16A2 / AKM）补上前置。
- 时代解锁门槛改为“该等级可研发区实际存在的单位数”：美 VI→2、VII→1；苏 VI→3、VII→1。
- 开启 `HumanEventAccess` 以显示枪械页，开启 `HumanOfllineMissions` 修复机库/试驾士兵刚生成即被移除。
- 补齐原版缺失的 2 个士兵伪装地点名与 3 个改装件名。
- 步兵试驾：小队全灭 3 秒后自动重开。

### 1.2 步兵对战（服务端脚本 `server/index.ts`）
- 两个活动：**107 步兵战役（街机模式）**、**108 步兵战役（历史模式）**，共用 `infdom`/`infctr` 的 5 张图
  （`granitograd_infdom`、`almassa_infdom`、`kivu_infdom`、`granitograd_infctr`、`almassa_infctr`）。
- **24v24（48 槽）**：1 名本地玩家 + 47 名 AI。步兵图本身是 64 槽/方，这里只开 48。
- **固定美苏对抗**：玩家在美方则苏军为敌，反之亦然；不再让本体为 human 复用的空战混编概率掷出同国对战。
- **AI 名单按分房**：以房间 BR 窗口在每国分别取单位，窗口内不足 6 个时按 BR 距离补齐，
  因此顶级房不会出现一战的栓动步枪，也不会因为某一国 BR 带不重合而整侧没有单位。
- 客户端拉 digest/info 即可看到活动；不改本体任何注册表，只在实例方法上做可撤销覆写。

### 1.3 对局内 AI 与体验（客户端脚本与 AI 数据）
- **占点导航兜底**：本客户端不构建寻路网格时，给算不出可通行点的占点补写中心点，AI 队长才有目标
  （实测：`navPos=1` 168/171 次采样，AI 小队 10 秒位移约 8 米）。
- **分兵进攻**：占点评分改为“人数饱和上限 10→3”“进攻敌点按已投入小队数打折”“同点 ≥3 队 ×0.35”
  “己方点守军 >8 人 ×0.25”“粘滞 1.85×→1.05×”，打破各守己点的僵局。
- **中立单位不再当威胁**：任务里的中立（team 0）悍马等不再被 AI 压制射击。
- **AI 反装甲**：射击间隔 10–20 s→3–6 s，火箭射程窗口约 9–275 m，远射名额 2→6，速度上限 20→60 km/h。
- **AI 对空**：打开 `targetAirplanePilots`；防空导弹只打有乘员、时速 ≤400 的飞行器，射程 30–1500 m，
  锁定超时 3/5 s；排除延迟生成或位于地图原点的占位飞机（每局约 146 个）。
- **AI 手雷**：小队 1–4 号队员 4 号槽补破片手雷，并给 M67/F1 补 `item__grenadeType = fougasse`，
  原版投雷逻辑（11–21 m）才能选中。
- **AI 小队反载具武器**：21 个第一预设补丁只改 slot 2，让 1 号队员带该兵种原本可选的火箭筒，
  9 个现代兵种的 2 号队员另带毒刺/针式。
- **控制权兜底**（`wto_inf_restore_control.das`）：拥有的步兵存活但无可控单位（操控无人机时士兵阵亡、
  无人机坠毁）持续 **5 秒** 后交回控制权；受控单位已死但尚未释放时不介入（避免与引擎镜头切换撞车）；
  每个失控过程只尝试 **1 次**；死而未释放的告警从 30 秒缩短到 **10 秒**；恢复计数只统计本脚本真正
  执行过的交回（原生自己恢复的不再计入）。

---

## 2. 安装

**历史混编为可选功能。** 普通安装沿用原有步兵模式；只有配套主机支持时才会替换双方各一个 AI。
[可选混编与步兵地图导航说明](optional/README.md) 包含依赖、禁用开关、生成步骤及回退方法。

**推荐**：从 [Releases](https://github.com/Jiabailisan/wto-infantry/releases) 下载 `wto-infantry.zip`，解压后把其中的
`wto-infantry/` 文件夹放进启动器模组目录（得到 `mods/wto-infantry/mod.jsonc`）。

也可以直接克隆仓库：仓库根目录就是模组根目录（`mod.jsonc` 在根上）：

```bash
cd "Documents/My Games/WTOffline/mods"
git clone https://github.com/Jiabailisan/wto-infantry.git wto-infantry
```

1. 目录名建议用 `wto-infantry`（与仓库同名）；启动器按 `mod.jsonc` 里的 id `jiabailisan.infantry`
   识别模组，目录名不参与识别。
2. **新克隆/新 id 在启动器里默认是“未启用”**（`mods-config.json` 里没有这个 id 时 `enabled` 记为 false），
   需要到启动器的模组列表里勾选一次。
3. 确认服务端（WT-Offline）包含第 3 节的补丁。启动器自带的**原版**服务端不包含，需要替换为打过补丁的版本。
4. 用启动器启动一次游戏，让它重建客户端副本（模组的 `client/packs/**` 会被合入 vromfs）。
5. 启动服务端。默认即启用步兵活动；要临时关闭（例如排查其他模组冲突）用
   `WTO_INFANTRY_EVENT=0` 启动服务端。
6. 若同时使用 `jiabailisan.vehicle-editor`，请使用 1.6.6 或更新版本（已内置对步兵 AI 名单的兼容处理）。

### 2.1 从 0.1.0 / 旧 id 迁移

- 0.1.0 试验版的 id 也是 `jiabailisan.infantry`，**直接覆盖**即可；本版不再需要
  `tools/generate.mjs`（补丁已随仓库提交）。
- 如果之前装的是开发期的 `local.wto-infantry-techtree`（0.12.1 及更早的会话产物）：
  **先删掉那个目录**。它的 `mod.jsonc` 把 `jiabailisan.infantry` 写进了 `conflicts`，两份同时存在会
  各自往 `firearms` 页加一套单位（重复块），而不是报错退出。
- 启动器的 `mods-config.json` 里会残留旧 id `local.wto-infantry-techtree` 的条目；启动器会忽略它
  （不在已发现模组列表里的 id 会被丢弃），无需手工清理。
- 服务端以 `--mod <id>` 选模组时，参数要从 `local.wto-infantry-techtree` 改成 `jiabailisan.infantry`。

---

## 3. 依赖：WT-Offline 上游补丁

### 3.1 需要哪两个提交

`ea34016..wto-infantry-native`（已提交至 WT-Offline 上游；合并并随启动器发布前，需要使用包含这两个提交的服务端）：

| 提交 | 内容 | 为什么必须 |
| --- | --- | --- |
| `fix(server)`（8 文件） | 未知科技树分支宽容（`firearms` → `Human`）；`human` 作为单位类别进入 `battle-ranks` 的 BR 计算、`EDIFF_BASE`、`fallbackBranch`；`battle-mission-settings` 仅在 `plan.customBots.humans` 非空时下发 `customRules.customBots.allowedHumans` | 没有它：新建/升级存档抛 `unknown tech-tree branch`；房间 BR 算不出；AI 池下发不下去 |
| `feat(native)`（7 文件） | `navmesh_human_fix`：步兵战里为 `Lnv3` 的 `human` 块补上“要构建的类别列表”，把网格建到 slot 0 | 没有它：`pathfinder_is_loaded` 整局 false，AI 步兵没有路径，只能原地不动 |

两个补丁都是**门控**的：不装本模组时原版没有 `firearms` 页、没有 `human` 类、没有 humans 池，
原生模块的门控（`useHumanBots` 或任务名 `_infdom`/`_infctr`）也打不开，因此**不装模组时零影响**。

### 3.2 能力检测（本版新增）

服务端脚本在数据集阶段做一次 fail-closed 的能力检测：

1. `infdom`/`infctr` 分类里必须存在声明 `useHumanBots:b = true` 的任务（本版会先把不是步兵战的任务滤掉）；
2. 合入模组数据补丁后的科技树里必须有 `exp_human` 单位。

任一项不成立 → **不注册任何活动**，只打印一条日志：

```
infantry event: disabled: <原因>. this mod needs a WT-Offline server with the infantry core patch
(ea34016..wto-infantry-native: human unit class + customBots.allowedHumans); 需要 WT-Offline 包含步兵补丁
```

此时未打补丁 / 未装数据模组的本体行为完全不变（活动不出现、入队路径不被覆写）。

**为什么不检测服务端补丁本身**：它没有给模组 API 留下任何可读标志——`human` 分支映射
（`vehicle-types`）、`allowedHumans` 下发（`battle-mission-settings`）、`EDIFF_BASE` 与
`fallbackBranch` 的 `human` 条目全在 `apps/server` 内部，`ctx` 只暴露 `datasets` 与
`catalogues`；想用一次合成的 `battleMatchmaker.enqueue` 去“试探”会在成功路径上真实写一条
`BattleSession`（没有删除 API），代价大于收益。因此服务端那一半改成三道保险：

- 启动时一条明确提示（日志里带 `需要 WT-Offline 包含步兵补丁`）；
- 入队路径整体 `try/catch`：任何异常都变成一次干净拒绝（`{ok:false, error:'BAD_PARAMS'}`），
  客户端回到机库，不会在请求处理器里留下未捕获异常；
- 房间 BR 窗口明显低于玩家阵容的步兵 BR 时打一条警告（这是“本体不认识 human 类别”的特征），
  只记日志、不改变结果，避免误伤已经打过补丁的服务器。

**未打补丁时的实际表现**（推断，基于源码审阅，未实机验证）：活动会出现在菜单里，AI 只会出坦克、
连杀奖励的 `ediff` 会失效；不会崩溃或卡死。真正的硬依赖仍然是第 3.1 节的“新建存档”那一项。

### 3.3 怎么确认补丁在（5 秒）

在服务端源码根目录：

```bash
grep -n "firearms" apps/server/src/research/vehicle-types.ts
grep -n "allowedHumans" apps/server/src/battle/battle-mission-settings.ts
ls native/wto-net/src/navmesh_human_fix.c patches/native/navmesh_human_fix.jsonc
```

三条都有输出即包含补丁。

---

## 4. 科技树布局

### country_usa（24）
- range[0] 步枪：us_m1_carbine(R4) → us_m1_garand(R4) → us_m16_ar(R5) → us_m16a2_ar(R6) → us_m16a4_standard(R7)
- range[1] 冲锋枪：us_m3a1_smg(R4) → us_m1a1_thompson(R4) → us_m1921_28_thompson(R5) → us_xm177e1(R5)
- range[2] 精确射手：us_m1903a4_springfield(R4) → us_m21_dmr(R5) → us_m24_dmr(R6)
- range[3] 机枪：us_m1918a2_browning_lmg(R4) → us_m1919a6_browning_mg(R5)
- range[4] 高级载具：m249_para(R6) / m4a1(R6) / m16a4(R7) / mac_11(R7) / us_m240b(R7)
- range[5] 高级载具：colt_9_mm_smg(R6) / m24(R6) / fn_scar(R7) / m110a1_sdmr(R7) / sig_xm5(R8)

### country_ussr（25）
- range[0] 步枪：ussr_sks(R4) → ussr_svt_40(R4) → ussr_as_44(R5) → ussr_ak_47(R5) → ussr_akm(R6) → ussr_ak_74m_standard(R7)
- range[1] 冲锋枪：ussr_pps_43(R4) → ussr_ppd_40(R4) → ussr_ppsh_41(R5)
- range[2] 精确射手：ussr_mosin_m91(R4) → ussr_avs_36_sniper(R5) → ussr_sv_98(R6)
- range[3] 机枪：ussr_rd_44(R4) → ussr_rpk(R6)
- range[4] 高级载具：aksu_74(R6) / sv_98(R6) / rpk_74m(R7) / svd_m(R7) / ak_12(R8) / kord_6p67(R8)
- range[5] 高级载具：pp_19_bizon(R6) / asm_val(R7) / ak_74m(R7) / ak_15(R7) / ussr_pkp_pecheneg(R8)

未改动 `unittags` 与单位译名：客户端已自带。

---

## 5. 文件清单

| 文件 | 作用 |
| --- | --- |
| `mod.jsonc` | 清单（id `jiabailisan.infantry`、author Jiabailisan、version 1.1.0、`server.entry`） |
| `LICENSE` | AGPL-3.0（仓库原样保留） |
| `.gitignore` | `*.zip`（仓库原样保留） |
| `char.vromfs.bin/config/shop.blk.patch.jsonc` | 美/苏各 6 列 firearms 页，49 个单位的 upsert |
| `char.vromfs.bin/config/rank.blk.patch.jsonc` | 时代解锁门槛（按可研发区实际单位数） |
| `char.vromfs.bin/config/wpcost.blk.patch.jsonc` | 两个 VII 级 Standard 的 `reqAir` |
| `char.vromfs.bin/config/game_settings.blk.patch.jsonc` | `HumanEventAccess` + `HumanOfllineMissions` |
| `lang.vromfs.bin/lang/inf.csv.patch.csv` | 2 个地点名 + 3 个改装件名 + 2 个活动名（菜单与战报标题） |
| `mis.vromfs.bin/.../testflight_human_training_ground_mission.blk.patch.blk` | 试驾全灭 3 秒自动重开 |
| `game.vromfs.bin/game/infantry/es/wto_inf_fix_capzone_nav.das` | 占点导航点兜底（无寻路网格时补中心点） |
| `game.vromfs.bin/game/infantry/es/wto_inf_restore_control.das` | 控制权兜底（5 秒 / 1 次 / WARN 10 秒） |
| `game.vromfs.bin/game/infantry/es/ai_danger_update.das` | 覆盖原版：中立（team 0）单位不算威胁 |
| `game.vromfs.bin/game/infantry/ai/ai_walker_nodes.das` | 覆盖原版：占点评分（分兵进攻），改动处标 `WTO infantry mod:` |
| `game.vromfs.bin/game/infantry/ai/ai_combat_nodes.das` | 覆盖原版：对空目标筛选（排除延迟生成/原点占位飞机） |
| `aces.vromfs.bin/templates/inf/{ai,entities,teams,weapons,modern_items}.blk.patch.blk` | 对空/反装甲/手雷/远射名额等 AI 数据 |
| `aces.vromfs.bin/gamedata/ai/inf/{ai_common_action,ai_common_move,ai_commons_antitank}.blk.patch.blk` | 反装甲节奏、点内落点分散 |
| `aces.vromfs.bin/gamedata/units/humans/weaponpresets/**`（21 个） | 第一预设 slot 2：火箭筒 / 防空导弹 |
| `server/index.ts` | 活动 107/108、24v24、固定美苏对抗、AI 名单、能力检测 |

1.0.0 移除：`wto_inf_ai_probe.das`、`wto_air_probe.das`、`wto_inf_drive_short.das`
（有了原生寻路网格后不再需要；探针还曾每局刷约 460 行日志）。

仓库根目录 = 模组根目录：`mod.jsonc`、`README.md`、`LICENSE`、`.gitignore` 在根上，
`client/packs/...` 与 `server/` 保持 WT-Offline 的模组目录布局。

---

## 6. 已知限制

- **AI 不会自主使用无人机**：原版只有玩家输入触发无人机。
- **烟雾弹仍只响应玩家命令**，AI 不会自己放烟。
- **三处整文件覆盖的原版脚本**（`ai_walker_nodes.das`、`ai_combat_nodes.das`、`ai_danger_update.das`）
  在游戏更新后必须重新核对：原版一改，覆盖就会把改动丢掉。数据补丁（`.patch.blk`）不受影响。
- **玩家同兵种默认小队也会多带武器**：火箭筒/防空导弹/手雷是按第一预设加的，玩家用同兵种时默认小队同样受益；
  未解锁 AT4/毒刺/针式的玩家，该小队的特殊装备可能整体不配发（AI 不受影响）。狙击兵种与两个 Standard
  单位没有可用的火箭筒槽，未覆盖（39/49）。
- **占点兜底是“补一个可通行点”**，不是真正的寻路：极端地形下 AI 仍可能贴墙或聚在中心。
- 客户端每局会为两个带 `options no_aot` 的脚本各记 1 条 `has disabled AOT` 错误日志（不影响运行）。
  1.0.0 之前是 4 条（探针与短跳脚本各 1 条），现在只有 2 条。
- **`jiabailisan.vehicle-editor` 请使用 1.6.6 或更新版本**：更早的版本在开局重建 AI 名单时会丢掉
  `customBots` 的未知字段（包括步兵名单）。
- 计分/连杀：步兵沿用坦克的 `ediff`（游戏数据没有给步兵单独编号），奖励数值可能与真实步兵活动不同。

---

## 7. 冲突

- **旧开发版 `local.wto-infantry-techtree`**（0.12.1 及更早的会话产物）：它的清单把
  `jiabailisan.infantry` 写进了 `conflicts`，而本模组现在的 id 就是 `jiabailisan.infantry`。
  两份同时启用会各加一套 `firearms` 单位（重复块），**装本版前请删掉旧目录**（见 2.1）。
- `jiabailisan.vehicle-editor`：可共存，需要 1.6.6 或更新版本。
- `jiabailisan.united-action`：可共存；1.1.1 起其面板不再把步兵归入任何分支槽位。

---

## 8. 日志关键字

| 关键字 | 来源 | 含义 |
| --- | --- | --- |
| `infantry event:` | 服务端脚本 | 能力检测结果、活动注册、每次开局的队伍/容量/AI 名单 |
| `[WTO_INF_FIX]` | `wto_inf_fix_capzone_nav.das` | 给哪个占点补了导航点 |
| `[WTO_INF]` | `wto_inf_restore_control.das` | 失控、交回、恢复计数、`WARN` |
| `has disabled AOT` | 客户端 | 每局 2 条，正常 |

---

## 9. 变更记录

### 1.1.0
- 历史 108 可选每队一名原生 AI 驾驶载具，街机 107 不变。保留原有机器人名单，不改匹配器。
- 附带独立的 WT-Offline 主机桥接和离线导航生成器适配；不内置二进制或游戏地图数据。

### 1.0.2
- 活动 107 改用原版步兵活动名「步兵战役 (街机模式)」/ Infantry Battles (Arcade Battles)；此前使用的「机动步兵」是登录背景图标题，不是模式名。
- 战报标题不再显示内部名 `infantry_event` / `infantry_event_realistic`：语言补丁补上 `events/infantry_event/name` 与 `events/infantry_event_realistic/name`，各语言文本取自原版同名活动（去掉地区后缀）。

### 1.0.1
- 模组名称改为「步兵扩展（科技树与步兵对战）/ Infantry Expansion (Tech Tree & Battles)」，启动器中的描述精简为一句话；功能与数据未改动。

### 1.0.0
- 仓库身份：id 回到 `jiabailisan.infantry`、author `Jiabailisan`、版本 1.0.0（接在仓库原 0.1.0 之后），
  去掉对 `jiabailisan.infantry` 的自我冲突声明；仓库根目录即模组根目录。
- 服务端脚本：试验开关 → 发布开关（默认启用，`WTO_INFANTRY_EVENT=0` 关闭）；新增能力检测与依赖提示；
  入队路径加 `try/catch` 与 BR 窗口提示。
- 移除 3 个诊断/实验脚本（探针 2 个、短跳 1 个），AOT 错误日志 4 条 → 2 条。
- 修 `wto_inf_restore_control.das`：恢复计数只在真正执行交回时 +1；`DEAD_WARN` 30 s → 10 s。
- 文档重写为本发布说明（单位数按实测：美 24 / 苏 25）。

### 0.12.1
- 对空修正：去掉“只打有乘员飞行器”（本客户端飞行器没有乘员组件，真直升机也被排除），改为排除
  延迟生成/原点占位飞机；防空速度上限 500 km/h。

### 0.12.0 / 0.11.0
- 手雷、对空、反装甲节奏；`ai_combat_nodes.das` 覆盖。

### 0.10.0
- `ai_walker_nodes.das` 占点评分调优（分兵进攻）；中立单位不再算威胁；点内落点分散。

### 0.9.0
- 服务端脚本（107）、AI 小队反载具武器预设、`ai_danger_update.das`。

### 0.7.0–0.8.1
- 占点导航兜底（`wto_inf_fix_capzone_nav.das`）、控制权兜底 v1/v2、科技树 49 单位成型。
