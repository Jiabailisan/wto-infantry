# 可选组件：历史混编与地面导航

这些文件不是自动执行的模组脚本。仅装模组不会改写 WT-Offline、游戏目录或地图缓存。
普通步兵模式仍需主 README 第 3 节的基础步兵支持。以下两项可以独立使用。

## 1. 历史混编

- 模组按开局计划的两队顺序，从合并后的科技树筛选本场历史等级范围内的常规地面单位，优先轻型，再按距窗口中心的距离排序。两边都有步兵和合适候选才附加 `infantryB1Pair`。
- 仅历史 108、48 人、非 PvE。保留上游 `customBots` 载具池、步兵名单和原有玩家名额。未装桥接的主机会忽略扩展字段；街机 107 不写此字段。
- 用 `WTO_INFANTRY_B1=0` 启动服务端可关闭混编，不影响步兵活动。恢复默认只需移除此环境变量并重启服务端。
- 现有模组 API 不能直接写入主机任务块或锁定原生 AI 玩家。`mixed-host.patch` 仅用于有源码的 WT-Offline 构建，不是游戏可执行文件补丁。它在服务端传递两个字段，在已有 LocalMP 回调内为每队锁定一个非本机 AI 的槽位、所属对象和身份。异步、未绑定或身份改变时保留原请求。不会额外生成任务实体。

在独立的、已有基础步兵支持的 WT-Offline 源码目录操作。验证基线 `2a4b2872265928fb6fa25ce6bd0f615d98a03b3d`。先确认工作树干净；检查失败不要强行套用。

```powershell
git apply --check <mod>/optional/mixed-host.patch
git apply <mod>/optional/mixed-host.patch
powershell -NoProfile -File native/wto-net/build.ps1 -Out build/native
```

将 `<mod>` 替换为本仓库路径。按 WT-Offline 自身流程使用同一版本的服务端和原生组件；只重编 DLL 不会启用混编。
不需要修改匹配器、导航加载器或游戏安装包。停止服务后切回原构建即可回退；在未做其他改动的源码副本可用 `git apply -R` 撤回对应补丁。

模组仓库根目录执行 `node --test tests/mixed.mjs`（Node 24+）。当前精简版通过编译和离线开局验证，仍需实机复核槽位、重生和移动。

## 2. 离线生成导航包

只在单独的工具源码副本上操作；这两份补丁不进入运行时。不要改 Cargo 缓存或覆盖普通地图生成器。

1. 在 WT-Offline `16dc40b` 的副本应用 `mission-bounds.patch`。它把任务筛选切换到 `infdom` 和 `infctr`，使用载具出生区并识别 Kivu 的 A–E 区域。
2. 在 [wt-unpack](https://github.com/patodois/wt-unpack) `01d5b7603ae35e261a676d9b7b644c521dd303a0` 的副本应用 `wt-unpack.patch`。它补充步兵资源索引，并按格子的预期总长度区分窄矩阵和高精度矩阵，保留长度校验。
3. 将 `tools/navgen/extract/Cargo.toml` 中 `wt-unpack` 依赖替换成 `{ path = "本地已打补丁的副本路径" }`，准备上游工作区依赖。下面为 Windows 示例，命令在 WT-Offline 副本根目录运行。

```powershell
cargo build --release --manifest-path tools/navgen/extract/Cargo.toml
powershell -NoProfile -File tools/navgen/bake/build.ps1
node tools/navgen/bake-maps.mts --game "<游戏目录>" --out "<空输出目录>" --levels hvg_al_massa,hvg_granitograd,hvg_africa_large
```

先检查生成日志中各层的 `Connectivity` 和碰撞数据。生成成功不保证终点可达。用本机 2.61.0.71 数据验证时，切换到运行时的扩大终点搜索后，Almassa 的路径都需要投影到附近区域，Kivu 部分需要，Granitograd 无需扩大搜索。建议先测 Granitograd。
退出游戏后，仅将生成的 `maps` 中所需 `.wtonav` 放入当前 `wto_ws.cfg` 的 `nav.dir` 目录，不再嵌套 `maps`。遇同名文件先备份，不覆盖启动器清单。查看 `WTO_NAV|LOADED` 和 `fingerprint=match`；若回退，检查地图版本和启动器更新后的目录。移走新增文件可撤回。
生成的地图和中间数据仅供本机测试，不要提交到本仓库。
