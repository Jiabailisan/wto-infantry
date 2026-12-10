# WT-Offline 步兵单位（试验） / Infantry Units (Experimental)

- Mod ID: `jiabailisan.infantry`
- Version: `0.1.0`
- Author: `Jiabailisan`
- Target: `WT-Offline` (`format: 1`, `api_version: "0.1-experimental"`, `2.61.0.*`)

## 功能

客户端自带 49 个步兵单位（`wpcost.blk` 中 `unitClass = exp_human`，24 美国 / 25 苏联），但它们没有商店节点，所以科技树里看不到。本模组给美国、苏联各加一个 `firearms` 分支（`HUMAN` 单位类型的 `armyId`），按原等级列出这些单位。

## 安装

1. 把 `wto-infantry/` 放进模组目录，启动器勾选启用；
2. 首次或客户端更新后在模组目录生成补丁：

   ```powershell
   node tools\generate.mjs --game "<客户端目录>" --out .
   ```

3. 启动游戏，查看美国/苏联科技树。

## 已知限制

- 这是链路试验：步兵单位目前只能验证"是否出现在科技树、能否购买"，出生与战斗行为取决于客户端是否开放步兵模式；
- 单位名称使用客户端自带的 `lang/inf.csv`，无需额外翻译。
