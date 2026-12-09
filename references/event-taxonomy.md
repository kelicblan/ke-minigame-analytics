# 通用游戏详细埋点事件设计范式

本清单用于指导各类小游戏（关卡制、放置/开罐/合成、休闲益智、Roguelike 等）设计“足够详细、能定位游戏真实问题”的事件体系，并将**前 3 分钟玩家全行为与留存诊断**作为全品类必选基线。

---

## 一、前 3 分钟留存诊断三问对照表（必答）

| 核心诊断问题 | 对应核心事件 | 关键排查字段与结论 |
| :--- | :--- | :--- |
| **1. 玩家有没有进到游戏界面？** | `GameBoot`、`BootStage`、`tt.reportScene(7001)` | 拆解 `boot_start` → `sdk_init` → `subpackages_loaded` → `renderer_ready` → `dom_ready` → `game_ready` → `first_screen_shown` 各阶段转化率、`cost_ms` / `stage_ms` 与 `err` 落地页 |
| **2. 进了游戏界面干了什么？** | `EarlyAction`（前 180 秒）、`TutorialStep`、`EnterView`、`HomeAction` | 按 `seq` 与 `sec` 还原动线：`arrival` → `first_input`（首反应耗时） → `tut_step`（新手每步耗时/跳过） → `combat_first` → `screen_enter` / `modal_open` / `ui_click` → `level_start` |
| **3. 为什么留不住玩家？** | `EarlyCheckpoint`、`EarlyAction(session_hide)`、`LevelEnd(fail_reason)`、`UpgradeOrShop`、`RuntimeIssue` | 看 10/20/30/60/90/120/180s 检查点的 `input_cnt`（零操作率）、`sub_state`、`last_action`、`fps`，以及 `fail_reason`、资源不足卡点和低帧/报错率 |

---

## 二、全游戏通用必选事件（13 个）

| 事件标识 | 事件描述 | 核心字段（字段标识 / 类型） | 解决的分析问题 |
| :--- | :--- | :--- | :--- |
| `GameBoot` | 游戏启动初始化 | `channel`(字符串型), `os`(字符串型), `is_new_user`(字符串型), `q_level`(数值型) | 区分新老用户、机型画质分布、渠道占比 |
| `BootStage` | 启动加载阶段耗时 | `stage`(字符串型), `cost_ms`(数值型), `stage_ms`(数值型), `result`(字符串型), `err`(字符串型) | 定位启动流失卡在主包、SDK、分包下载、渲染器还是首屏资源 |
| `EarlyAction` | 前3分钟玩家全行为轨迹 | `seq`(数值型), `sec`(数值型), `kind`(字符串型), `target`(字符串型), `detail`(字符串型), `view`(字符串型), `is_new_user`(字符串型) | 还原首屏后前 180s 每一步真实行为（单局上限 80 条防刷屏） |
| `EarlyCheckpoint` | 前3分钟关键留存快照 | `checkpoint_sec`(数值型), `is_new_user`(字符串型), `view`(字符串型), `sub_state`(字符串型), `input_cnt`(数值型), `action_cnt`(数值型), `progress_cnt`(数值型), `last_action`(字符串型), `fps`(数值型) | 10/20/30/60/90/120/180s 前台存活率、零交互率、卡点状态与帧率 |
| `TutorialStep` | 新手引导分步漏斗 | `step_idx`(数值型), `step_name`(字符串型), `action`(字符串型), `step_sec`(数值型), `total_sec`(数值型), `input_mode`(字符串型) | 统计新手引导每步通过率、卡死耗时与跳过率（无独立教程可合并入首关引导） |
| `SessionState` | 前后台切换与在线心跳 | `action`(字符串型), `scene`(字符串型), `sub_state`(字符串型), `duration_sec`(数值型), `level`(数值型), `cash`(数值型) | 单次在线时长、切后台流失细分状态、60s 在线活跃深度 |
| `EnterView` | 进入页面 | `name`(字符串型), `from_view`(字符串型), `level`(数值型) | 页面 PV/UV、功能入口曝光与路径流转 |
| `LeaveView` | 离开页面与停留时长 | `name`(字符串型), `stay_sec`(数值型), `next_view`(字符串型) | 识别玩家停留过长/秒退的界面 |
| `VideoAdEvent` | 激励视频广告事件 | `placement`(字符串型), `state`(字符串型), `level`(数值型), `cash`(数值型), `err_code`(字符串型) | 每个广告位点击→展示→完播/取消/失败漏斗，定位填充率与吸引力 |
| `InterstitialAdEvent` | 插屏广告事件 | `source`(字符串型), `state`(字符串型), `view`(字符串型), `err_code`(字符串型) | 插屏请求/展示/关闭/失败监控，评估弹窗打扰对留存的影响 |
| `CurrencyMilestone` | 新手与成长里程碑 | `milestone`(字符串型), `play_sec`(数值型), `level`(数值型), `cash`(数值型) | 一次性去重新手漏斗（`first_screen`/`first_input`/`tut_done`/首次操作/首关通关等） |
| `SettingOrSave` | 设置修改与存档管理 | `action`(字符串型), `key`(字符串型), `value`(字符串型) | 静音比例、音量/画质偏好、删档重开率 |
| `RuntimeIssue` | 运行期性能与异常告警 | `kind`(字符串型), `detail`(字符串型), `scene`(字符串型), `q_level`(数值型) | 内存警告、WebGL 丢失、分包/渲染器失败、持续低帧(`low_fps`)、JS 报错定位 |

---

## 三、常见运营与成长系统事件（按需选用）

- **`HomeAction`**（首页按钮点击）：`btn`, `is_new_user`, `level` — 评估首页视觉重心与入口点击率。
- **`CheckinEvent`**（每日签到）：`action`(open/claim/close), `day`, `reward` — 评估 7 日签到打开率与连签留存。
- **`StarterPerkEvent`**（新手礼包）：`action`(click/claim_ok/cancel/already_claimed), `reward`。
- **`UpgradeAction` / `UpgradeOrShop`**（成长/升级/商店与卡点）：`category`/`node_id`, `action`(open_modal/buy_ok/buy_free_ad/buy_deny_cash/buy_deny_level/buy_deny_parent), `next_lv`, `cost`, `currency`/`cash_after` — **核心卡点分析**，直接看玩家卡在缺钱、缺等级还是缺前置。
- **`LevelUp`**（等级提升与功能解锁）：`level`, `feature`, `play_sec`, `total_opened`, `cash` — 绘制成长节奏曲线。
- **`AchievementUnlock`**（成就解锁）：`ach_id`, `unlocked_cnt`, `play_sec`。

---

## 四、按游戏品类的玩法循环事件扩展

- **关卡制 / 塔防 / 益智 / 动作**：
  - `LevelStart`（`mode`, `level_id`, `level_name`, `attempt`, `loadout`/`power`）
  - `LevelEnd`（`mode`, `level_id`, `result`: win/lose/quit, `duration_sec`, `wave_reached`, `revived`, `fail_reason`, `gems_earned`）
  - `UseProp`（`prop_id`, `level_id`, `source`: free/buy/ad）
- **开罐 / 盲盒 / 放置 / 模拟经营**（参考 Sardoinky）：
  - `BuyTin` / `OpenTin` / `FishReveal`（仅报首次发现或稀有及以上防刷屏） / `SellFish` / `UnlockCatalog` / `DoubleOfferEvent` / `GambleEvent` / `LockerOpen`。
