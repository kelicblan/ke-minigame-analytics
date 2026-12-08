# 通用游戏详细埋点事件设计范式

本清单用于指导各类小游戏（关卡制、放置/开罐/合成、休闲益智、Roguelike 等）设计“足够详细、能定位游戏真实问题”的事件体系。

---

## 一、全游戏通用必选事件（9 个）

| 事件标识 | 事件描述 | 核心字段（字段标识 / 类型） | 解决的分析问题 |
| :--- | :--- | :--- | :--- |
| `GameBoot` | 游戏启动初始化 | `channel`(字符串型), `os`(字符串型), `is_new_user`(字符串型), `q_level`(数值型) | 区分新老用户、机型画质分布、渠道占比 |
| `BootStage` | 启动加载阶段耗时 | `stage`(字符串型), `cost_ms`(数值型), `result`(字符串型), `err`(字符串型) | 定位启动流失卡在主包、分包下载还是首屏资源 |
| `SessionState` | 前后台切换与在线心跳 | `action`(字符串型), `scene`(字符串型), `duration_sec`(数值型), `level`(数值型), `cash`(数值型) | 单次在线时长、切后台流失页面、活跃深度 |
| `EnterView` | 进入页面 | `name`(字符串型), `from_view`(字符串型), `level`(数值型) | 页面 PV/UV、功能入口曝光与路径流转 |
| `LeaveView` | 离开页面与停留时长 | `name`(字符串型), `stay_sec`(数值型), `next_view`(字符串型) | 识别玩家停留过长/秒退的界面 |
| `VideoAdEvent` | 激励视频广告事件 | `desc`(字符串型), `state`(字符串型), `level`(数值型), `cash`(数值型), `err_code`(字符串型) | 每个广告位点击→展示→完播/取消/失败漏斗，定位填充率与吸引力 |
| `CurrencyMilestone` | 新手与成长里程碑 | `milestone`(字符串型), `play_sec`(数值型), `level`(数值型), `cash`(数值型) | 一次性去重新手漏斗（首次操作/第5/10/25/50次、首次升级、首关通关等） |
| `SettingOrSave` | 设置修改与存档管理 | `action`(字符串型), `key`(字符串型), `value`(字符串型) | 静音比例、音量/画质偏好、删档重开率 |
| `RuntimeIssue` | 运行期性能与异常告警 | `kind`(字符串型), `detail`(字符串型), `scene`(字符串型), `q_level`(数值型) | 内存警告、WebGL 丢失、分包失败、JS 报错定位 |

---

## 二、常见运营与成长系统事件（按需选用）

- **`HomeAction`**（首页按钮点击）：`btn`, `is_new_user`, `level` — 评估首页视觉重心与入口点击率。
- **`CheckinEvent`**（每日签到）：`action`(open/claim/close), `day`, `reward` — 评估 7 日签到打开率与连签留存。
- **`StarterPerkEvent`**（新手礼包）：`action`(click/claim_ok/cancel/already_claimed), `reward`。
- **`UpgradeAction`**（成长/升级与卡点）：`node_id`, `action`(open_modal/buy_ok/buy_free_ad/buy_deny_cash/buy_deny_level/buy_deny_parent), `next_lv`, `cost`, `currency` — **核心卡点分析**，直接看玩家卡在缺钱、缺等级还是缺前置。
- **`LevelUp`**（等级提升与功能解锁）：`level`, `feature`, `play_sec`, `total_opened`, `cash` — 绘制成长节奏曲线。
- **`AchievementUnlock`**（成就解锁）：`ach_id`, `unlocked_cnt`, `play_sec`。

---

## 三、按游戏品类的玩法循环事件扩展

- **关卡制 / 塔防 / 益智 / 动作**：
  - `LevelStart`（`level_id`, `attempt`, `power`）
  - `LevelEnd`（`level_id`, `result`: win/fail/quit, `duration_sec`, `revive_cnt`, `fail_reason`）
  - `UseProp`（`prop_id`, `level_id`, `source`: free/buy/ad）
- **开罐 / 盲盒 / 放置 / 模拟经营**（参考 Sardoinky）：
  - `BuyTin` / `OpenTin` / `FishReveal`（仅报首次发现或稀有及以上防刷屏） / `SellFish` / `UnlockCatalog` / `DoubleOfferEvent` / `GambleEvent` / `LockerOpen`。
