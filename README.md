# ke-minigame-analytics

多渠道小游戏与快游戏数据埋点 Agent Skill：覆盖埋点体系设计、代码统一封装接入、联调验证规范，以及**直接面向发行的平台后台录入清单导出**。

当前已完整沉淀 **抖音小游戏（`douyin` / `tt`）** 全链路埋点方案，并采用 Adapter 架构预留微信（`wx`）、快手（`ks`）、B站（`bl`）、支付宝（`my`）、手机厂商快游戏（`qg`）等后续渠道扩展口。

---

## 核心能力

- **抖音必接红线埋点开箱即用**：
  - **启动到达埋点**：对所有正常入口启动玩家无条件上报抖音官方系统场景 `tt.reportScene({ sceneId: 7001, costTime })`（驱动后台「性能分析 → 启动性能 → 游戏可交互」与启动留存率），配合 `GameBoot` + `BootStage` 拆解主包/SDK/分包/渲染器/首屏各阶段耗时。
  - **前 3 分钟全行为与留存诊断（每个游戏必接）**：通过 `EarlyAction`（前 180 秒离散行为轨迹，含落地页到达、首次输入、新手分步、弹窗与 UI 点击、首次战斗操作、切后台流失定格）、`EarlyCheckpoint`（10s/20s/30s/60s/90s/120s/180s 前台留存快照）与 `TutorialStep`（新手引导分步耗时/跳过漏斗），精确回答“有没有进到游戏界面 / 进了界面干了什么 / 为什么留不住玩家”。
  - **广告埋点（IAA 全链路）**：统一收口所有激励视频与插屏点位，强制覆盖激励视频 `click → show → complete / cancel / load_fail / show_fail` 6 种状态及错误码（支持只读 ADSDK 无侵入宿主拦截）。
- **精细化游戏问题定位**：
  - 覆盖页面流转与停留时长（`EnterView` / `LeaveView`）、60s 在线心跳与前后台（`SessionState`）、核心玩法循环、成长卡点细分（金币不足 / 等级不足 / 前置未解锁）、一次性新手里程碑漏斗（`CurrencyMilestone`）以及运行期异常告警（`RuntimeIssue`：内存告警 / WebGL 上下文丢失 / 分包失败 / 低帧 / JS 报错）。
- **发行零门槛录入清单导出**：
  - 内置 `scripts/export_douyin_xlsx.py`，1:1 严格对齐抖音开放平台「新建埋点事件」表单顺序（`事件标识` | `事件描述` | `字段标识` | `字段中文简称` | `字段值类型`[`字符串型`/`数值型`] | `字段备注`），按字段逐行展开、不合并单元格，发行可直接逐格复制粘贴。

---

## 目录结构

```text
ke-minigame-analytics/
├── SKILL.md                           # Skill 主入口与 5 步标准执行流程
├── README.md                          # 项目说明文档
├── references/
│   ├── douyin-analytics.md            # 抖音埋点专项规范（7001 启动监控、清洗规则、联调避坑）
│   ├── analytics-template.ts          # 多渠道统一 Analytics.ts 封装模板（含抖音 Adapter）
│   └── event-taxonomy.md              # 通用游戏详细埋点事件设计范式（含卡点与品类扩展）
└── scripts/
    └── export_douyin_xlsx.py          # 一键导出抖音后台 1:1 录入格式 Excel 清单脚本
```

---

## 支持渠道规划

| 渠道标识 | 渠道名称 | 当前状态 |
| :--- | :--- | :--- |
| `douyin` | 抖音小游戏（`tt`） | **已完整支持** |
| `wechat` | 微信小游戏（`wx`） | 预留 Adapter 扩展口 |
| `kuaishou` / `bilibili` / `alipay` / `qg` | 快手 / B站 / 支付宝 / 快游戏 | 预留 Adapter 扩展口 |

---

## 安装到开发工具

### Antigravity（全局生效，所有游戏项目可用）

将本仓库克隆或复制到全局技能目录：

```powershell
git clone https://github.com/kelicblan/ke-minigame-analytics.git "$env:USERPROFILE\.gemini\config\skills\ke-minigame-analytics"
```

### 项目级安装（随项目提交共享给团队）

克隆或复制到目标项目的 `.agents/skills/ke-minigame-analytics` 目录即可。

---

## 使用方式

在任意游戏项目中直接对 AI 助手说：

> **实现抖音埋点**

Agent 将自动触发 `ke-minigame-analytics` Skill，完成：
1. 扫描游戏项目的启动入口、首屏落地页、场景路由、广告封装与核心玩法循环；
2. 设计针对当前游戏的全链路详细埋点方案（含前 3 分钟全行为诊断与留存检查点）；
3. 落地统一封装模块 `Analytics.ts` 并接入业务埋点（含 `tt.reportScene(7001)`、前 3 分钟漏斗与 6 状态广告漏斗）；
4. 导出可直接发给发行录入的 `<项目名>_抖音埋点清单.xlsx`；
5. 执行编译/测试包构建验证并输出联调指引。

---

## 独立使用 Excel 导出脚本

需 Python 3.9+ 及 `openpyxl`（`pip install openpyxl`）：

```bash
python scripts/export_douyin_xlsx.py --input events.json --output 游戏名_抖音埋点清单.xlsx
```

输入 JSON 格式示例：

```json
[
  {
    "event_id": "EnterView",
    "event_desc": "进入页面",
    "fields": [
      {
        "key": "name",
        "cn": "进入页面名",
        "type": "字符串型",
        "note": "menu / game / upgrades"
      }
    ]
  }
]
```
