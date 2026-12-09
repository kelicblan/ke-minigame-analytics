---
name: ke-minigame-analytics
description: >-
  多渠道小游戏与快游戏数据埋点设计、代码接入、联调验证与发行录入清单导出规范。
  当前已完整沉淀【抖音小游戏（douyin / tt）】全链路埋点实现（涵盖 tt.reportAnalytics 自定义分析、
  tt.reportScene(7001) 游戏可交互启动监控、前 3 分钟玩家全行为轨迹与留存诊断（EarlyAction / EarlyCheckpoint / TutorialStep）、
  IAA 激励视频全链路漏斗、核心玩法/成长卡点/运行异常埋点，
  以及 1:1 严格对齐抖音后台「新建埋点事件」表单顺序的 Excel 清单导出），并预留微信/快手/B站/支付宝/快游戏多渠道扩展架构。
  每当用户说「实现抖音埋点」「加抖音埋点」「游戏埋点」「小游戏数据分析」「导出抖音埋点清单」「启动埋点 / 广告埋点」时触发本 Skill。
---

# 多渠道游戏埋点 Skill（`ke-minigame-analytics`）

本 Skill 用于为小游戏/快游戏项目（Cocos Creator 3.x、Laya、Unity/Web 等）从零建立**可分析游戏核心问题**的全链路数据埋点体系，并输出**可直接交给发行在平台后台录入**的标准化 Excel 清单。

## 支持渠道状态

| 渠道标识 | 渠道名称 | 当前状态 | 专项文档 |
| :--- | :--- | :--- | :--- |
| **`douyin`** | **抖音小游戏（`tt`）** | **已完整支持（本 Skill 当前主力渠道）** | [references/douyin-analytics.md](./references/douyin-analytics.md) |
| `wechat` | 微信小游戏（`wx`） | 预留扩展口（`wx.reportEvent` / `wx.reportScene`） | 待补充 |
| `kuaishou` / `bilibili` / `alipay` / `qg` | 快手 / B站 / 支付宝 / 快游戏 | 预留扩展口（Adapter 模式） | 待补充 |

> 当用户仅说 **“实现抖音埋点”** 时，默认执行本 Skill 的完整 5 步流程（聚焦 `douyin` 渠道，按游戏实际代码定制足够详细的业务埋点，并导出发行可直接照抄的 Excel 清单）。

---

## 一、核心原则（必须遵守）

1. **三大红线埋点必接**：
   - **启动到达埋点**：抖音渠道必须对**所有正常入口启动的用户无条件上报**官方系统场景 **`tt.reportScene({ sceneId: 7001, costTime })`**（严禁仅绑定在直流直玩 `3041` 场景内，驱动后台「性能分析 → 启动性能 → 游戏可交互」及启动留存率），并配合自定义 `GameBoot` + `BootStage`（含 `cost_ms`、`stage_ms` 与 `first_screen_shown` 落地页标识）拆解“主包 / SDK / 分包 / 渲染器 / 首屏可交互”各环节耗时与流失，回答**“玩家有没有进到游戏界面”**。
   - **前 3 分钟玩家全行为与流失诊断埋点（每个游戏必接）**：开局前 3 分钟是小游戏买量与留存生死线，**必须完整回答“有没有进到游戏界面 / 进了游戏界面干了什么 / 为什么留不住玩家”**：
     - **`EarlyAction`（前 180 秒全行为轨迹）**：单局上限 80 条防刷屏，高频动作按首次里程碑去重，强制覆盖：`arrival`（首屏落地页）、`first_input`（首屏后首次真实触控/鼠标/按键，排查“进了界面没操作就流失”）、`tut_step`、`screen_enter`、`modal_open` / `modal_close`、`ui_click`、`combat_first`（首次核心操作/受伤/失败）、`level_start` / `level_result`、`upgrade_or_shop`、`ad_event`、`session_hide`（前 3 分钟内切后台瞬间定格 `sub_state`）。
     - **`EarlyCheckpoint`（前 3 分钟固定留存快照）**：基于 `Date.now()` 真实前台墙钟时间（**严禁只累加强制截断的 `clampedDt`**，防低帧机型检查点大幅延后）在第 **`10 / 20 / 30 / 60 / 90 / 120 / 180` 秒**上报存活状态：`view`、`sub_state`、`input_cnt`、`action_cnt`、`progress_cnt`、`last_action` 与实时 `fps`。
     - **`TutorialStep`（新手引导分步漏斗）**：记录教程每一步的触发、完成耗时与跳过节点，精准定位新手卡死点。
   - **广告埋点（IAA 全链路）**：必须在统一广告封装层拦截所有激励视频（及插屏）广告位，强制覆盖激励视频 6 状态（`click` → `show` → `complete` / `cancel` / `load_fail` / `show_fail` + 错误码）及 `InterstitialAdEvent`。若项目接入了发行维护的**只读 ADSDK 目录不可修改**，须在 `ChannelCompat` 无侵入拦截宿主 `createRewardedVideoAd` / `createInterstitialAd` / 快游戏 `createCustomAd`，同步实现广告音频中断联动与 6 状态观测。
2. **足够详细以定位游戏问题**：
   - 不仅统计“成功行为”，更要统计**卡点与失败原因**（如升级被拒是因为金币不足、等级不足还是前置未解锁）、**页面停留时长**（`LeaveView`）、**一次性新手里程碑漏斗**（`CurrencyMilestone`）、**运行期性能/异常告警**（`RuntimeIssue`：内存警告、WebGL 上下文丢失、分包失败、JS 报错）。
3. **代码与清单单一事实来源**：
   - 代码中上报的每一个 `eventId`、字段名、字段值类型（`字符串型` / `数值型`），必须与导出的 Excel 清单 **100% 一字不差**。
   - 抖音开放平台必须先在后台录入事件和字段，上报的数据才会入库展示；因此**导出发行可直接录入的 `.xlsx` 清单是必选交付物**。
4. **防刷屏与宿主安全**：
   - 严格将上报参数清洗为 `string` / `number`（boolean 统一转 `"true"` / `"false"`，剔除 `null` / `undefined` / `NaN` / 对象数组，字符串截断至 ≤ 120 字符）。
   - 高频触发点（如音量滑块拖动、运行报错）必须加节流；高频普通产出按“首次发现或稀有及以上”过滤，避免触发宿主频控。
   - 渠道识别严禁先判断 `wx`（抖音环境可能存在 `wx` 垫片），优先复用项目的 `ChannelCompat` 或严格先判 `tt`。

---

## 二、标准执行流程（5 步法）

### Step 1：项目架构与玩法盘点
先扫描目标游戏项目，定位以下 6 类接入点：
1. **启动入口、分包加载与首屏落地页**：如 `Boot.ts`、`GameEntry.ts`、loading 进度、首屏可交互回调，以及首次进入是“新手教程”还是“主界面”。
2. **渠道兼容层**：检查是否已有 `ChannelCompat.ts`（如有直接复用其 `channel`、`os`、`host`、`storageGet/Set`、`onVisibility`、`onMemoryWarning`、`onHostAdEvent`）。
3. **场景/页面路由与弹窗**：查找统一的场景切换、UI 管理器、全局弹窗及前 3 分钟全部可点击入口与引导分步节点，用于托管 `EnterView` / `LeaveView`、`TutorialStep` 与 `EarlyAction`。
4. **广告封装层**：查找激励视频 / 插屏封装（如 `iaaAd.ts`、`AdManager.ts`、或不可修改的只读 `ADSDK`），盘点全部广告位 `placement` 与触发来源。
5. **核心玩法与经济循环**：盘点主循环操作（首次移动/点击/攻击/技能/开罐/合成/消除/失败原因）、货币消耗与产出、商店/抽卡、成长/升级树、成就/图鉴、签到/新手福利。
6. **设置、存档、用户输入与异常回调**：配置修改、存档管理、首次真实指针/按键输入、WebGL 上下文事件、全局 `onError` 与低帧监测。

### Step 2：设计本游戏的详细埋点方案
以 [references/event-taxonomy.md](./references/event-taxonomy.md) 为基线，结合 Step 1 盘点结果裁剪与扩展：
- **通用必选事件**（所有游戏通用）：`GameBoot`、`BootStage`、`EarlyAction`、`EarlyCheckpoint`、`TutorialStep`、`SessionState`、`EnterView`、`LeaveView`、`VideoAdEvent`、`InterstitialAdEvent`、`CurrencyMilestone`、`SettingOrSave`、`RuntimeIssue`。
- **运营与成长事件**（按项目实际情况启用）：`HomeAction`、`CheckinEvent`、`StarterPerkEvent`、`LevelUp`、`AchievementUnlock`、`UpgradeAction`（或 `UpgradeOrShop`）。
- **玩法专属事件**（按游戏类型定制）：如关卡制的 `LevelStart` / `LevelEnd`（含 `fail_reason`） / `UseProp`，开罐/放置类的 `BuyTin` / `OpenTin` / `FishReveal` / `SellFish` 等。

### Step 3：落地统一埋点模块（`Analytics.ts`）
在项目核心目录（如 `assets/scripts/core/Analytics.ts`）基于 [references/analytics-template.ts](./references/analytics-template.ts) 创建统一封装：
- 在启动首行（紧跟 `ChannelCompat.init()`）调用 `Analytics.init()`；
- 在首屏可交互渲染完成瞬间调用 `Analytics.reportGameReady(landingView)`（幂等触发 `tt.reportScene(7001)` + `first_screen_shown` + `EarlyAction('arrival')`）；
- 在全局指针/按键输入入口调用 `Analytics.recordUserInput(kind)`，及时捕获首屏后首次真实操作；
- 在游戏主循环 `update(dt)` 驱动 `Analytics.update(dt)`（以 `Date.now()` 真实前台时长驱动 60s 心跳、前 3 分钟 7 节点 `EarlyCheckpoint` 与持续低帧告警）；
- 注入状态提供器 `Analytics.bindStateProvider(...)`，并在关键状态切换时同步 `Analytics.setSubState(...)`；
- 按 Step 2 清单逐个接入业务钩子。

### Step 4：导出发行可直接录入的抖音埋点 Excel 清单
- 抖音开放平台「自定义分析 → 事件管理 → 新建埋点事件」表单的**精确列顺序**为 6 列（**严禁改动列名和顺序**）：
  `事件标识` | `事件描述` | `字段标识` | `字段中文简称` | `字段值类型` | `字段备注`
- 其中 `字段值类型` 必须严格填写 **`字符串型`** 或 **`数值型`**（与后台下拉框完全一致）。
- 按字段逐行展开、不合并单元格、同一事件使用交替底色分组，方便发行从左到右直接复制粘贴。
- 可直接调用 [scripts/export_douyin_xlsx.py](./scripts/export_douyin_xlsx.py) 生成 `<项目名>_抖音埋点清单.xlsx`。

### Step 5：编译构建验证与交付说明
- 若目标项目有构建规范（如 Cocos Creator 重新构建 `web-mobile` debug 测试包），必须执行构建并确认无脚本报错；
- 交付时向用户明确列出：
  1. **启动埋点**（含 `tt.reportScene(7001)` 触发点与 `BootStage` 阶段）；
  2. **前 3 分钟玩家行为与留存诊断体系**（`EarlyAction` 轨迹、`EarlyCheckpoint` 7 个时间点快照与 `TutorialStep` 分步漏斗）；
  3. **广告埋点**（覆盖的全部广告位与 6 种状态，含插屏埋点）；
  4. **其余业务与异常埋点汇总**；
  5. **导出的 Excel 清单路径**与抖音后台录入/真机「埋点验证」注意事项（见 [references/douyin-analytics.md](./references/douyin-analytics.md)）。
