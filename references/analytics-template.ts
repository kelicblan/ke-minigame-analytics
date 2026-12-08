// analytics-template.ts — 多渠道小游戏统一埋点封装模板（已内置抖音 tt 完整适配，预留多渠道扩展口）
// 接入步骤：
// 1. 复制到项目核心目录（如 assets/scripts/core/Analytics.ts），按需调整 ChannelCompat 导入路径
// 2. 在启动入口第一行（紧跟 ChannelCompat.init()）调用 Analytics.init()
// 3. 在游戏主循环 update(dt) 调用 Analytics.update(dt)
// 4. 在业务初始化完成后调用 Analytics.bindStateProvider(...) 注入公共维度
// 5. 首页首帧可交互时调用 Analytics.reportBootStage("home_ready", "ok") + Analytics.reportScene(DOUYIN_SCENE_IDS.HOME_READY)

import { ChannelCompat } from "./ChannelCompat";

export type AnalyticsParamValue = string | number | boolean;
export type AnalyticsParams = Record<string, AnalyticsParamValue | null | undefined>;

export interface AnalyticsStateSnapshot {
    level: number;
    cash: number;
    playSec: number;
    totalActionCount?: number;
}

/** 抖音启动监控场景 ID（7001 为抖音官方固定「游戏可交互」系统场景；自定义阶段在后台创建后填入） */
export const DOUYIN_SCENE_IDS = {
    BOOT_START: 0,
    SUBPACKAGES_LOADED: 0,
    /** 抖音官方固定：游戏可交互（对应「性能分析 -> 启动性能 -> 游戏可交互」） */
    HOME_READY: 7001,
} as const;

const BOOT_START_MS = Date.now();
const FIRST_LAUNCH_KEY = "game_analytics_seen_v1";
const MILESTONE_KEY = "game_analytics_milestones_v1";
const MAX_EVENT_LEN = 110;
const MAX_STR_LEN = 120;

/** 渠道上报适配器接口（后续扩展微信/快手/B站/快游戏只需新增适配器实现） */
interface ChannelAnalyticsAdapter {
    reportEvent(eventId: string, cleanData: Record<string, string | number>): void;
    reportScene?(sceneId: number, costTimeMs: number): void;
}

function createDouyinAdapter(host: any, debugLog: boolean): ChannelAnalyticsAdapter {
    return {
        reportEvent(eventId, cleanData) {
            if (typeof host?.reportAnalytics !== "function") return;
            try {
                host.reportAnalytics(eventId, cleanData);
            } catch (e) {
                if (debugLog) console.warn("[Analytics][douyin] reportAnalytics error:", eventId, e);
            }
        },
        reportScene(sceneId, costTimeMs) {
            if (typeof host?.reportScene !== "function") return;
            try {
                host.reportScene({
                    sceneId,
                    costTime: costTimeMs,
                    fail: (err: any) => {
                        if (debugLog) console.warn("[Analytics][douyin] reportScene fail:", sceneId, err);
                    },
                });
            } catch (_e) { /* ignore */ }
        },
    };
}

class AnalyticsManager {
    private inited = false;
    private isNewUserFlag = false;
    private reportedScenes = new Set<number>();
    private reportedMilestones = new Set<string>();
    private throttles = new Map<string, number>();

    private currentView = "";
    private viewEnterMs = Date.now();
    private sessionStartMs = Date.now();
    private heartbeatAccum = 0;
    private readonly HEARTBEAT_INTERVAL_SEC = 60;
    private debugLog = true;

    private adapter: ChannelAnalyticsAdapter | null = null;
    private stateProvider: (() => AnalyticsStateSnapshot) | null = null;

    init(): void {
        if (this.inited) return;
        this.inited = true;

        this.adapter = this.resolveAdapter();
        this.loadLocalFlags();
        this.bindLifecycleAndErrors();

        this.track("GameBoot", {
            channel: ChannelCompat.channel,
            os: ChannelCompat.os,
            is_new_user: this.isNewUserFlag ? "true" : "false",
            q_level: ChannelCompat.renderProfile.qLevel,
        });
        this.reportBootStage("boot_start", "ok", "");
        this.reportScene(DOUYIN_SCENE_IDS.BOOT_START);
    }

    private resolveAdapter(): ChannelAnalyticsAdapter | null {
        const host = ChannelCompat.host;
        if (ChannelCompat.channel === "douyin" && host) {
            return createDouyinAdapter(host, this.debugLog);
        }
        // 后续渠道扩展位：
        // if (ChannelCompat.channel === "wechat" && host) return createWechatAdapter(host, this.debugLog);
        // if (ChannelCompat.channel === "kuaishou" && host) return createKuaishouAdapter(host, this.debugLog);
        return null;
    }

    bindStateProvider(fn: () => AnalyticsStateSnapshot): void {
        this.stateProvider = fn;
    }

    get isNewUser(): boolean {
        return this.isNewUserFlag;
    }

    getElapsedBootMs(): number {
        return Math.max(0, Date.now() - BOOT_START_MS);
    }

    getSessionDurationSec(): number {
        return Math.max(0, Math.floor((Date.now() - this.sessionStartMs) / 1000));
    }

    private snapshotState(): AnalyticsStateSnapshot {
        if (this.stateProvider) {
            try {
                return this.stateProvider();
            } catch (_e) { /* ignore */ }
        }
        return { level: 0, cash: 0, playSec: 0, totalActionCount: 0 };
    }

    /** 上报自定义分析事件（自动清洗为 string / number，严格匹配后台「字符串型 / 数值型」） */
    track(eventId: string, params: AnalyticsParams = {}): void {
        if (!eventId || typeof eventId !== "string") return;
        const safeEvent = eventId.slice(0, MAX_EVENT_LEN);
        const clean: Record<string, string | number> = {};

        for (const key of Object.keys(params)) {
            const raw = params[key];
            if (raw === undefined || raw === null) continue;
            if (typeof raw === "boolean") {
                clean[key] = raw ? "true" : "false";
            } else if (typeof raw === "number") {
                clean[key] = Number.isFinite(raw) ? Math.round(raw * 100) / 100 : 0;
            } else if (typeof raw === "string") {
                clean[key] = raw.length > MAX_STR_LEN ? raw.slice(0, MAX_STR_LEN) : raw;
            } else {
                clean[key] = String(raw).slice(0, MAX_STR_LEN);
            }
        }

        if (this.adapter) {
            this.adapter.reportEvent(safeEvent, clean);
        } else if (this.debugLog) {
            try { console.log(`[Analytics] ${safeEvent}`, clean); } catch (_e) { /* ignore */ }
        }
    }

    /** 节流上报（用于滑块拖动、报错等高频事件） */
    trackThrottled(throttleKey: string, minIntervalMs: number, eventId: string, params: AnalyticsParams = {}): void {
        const now = Date.now();
        const prev = this.throttles.get(throttleKey) || 0;
        if (now - prev < minIntervalMs) return;
        this.throttles.set(throttleKey, now);
        this.track(eventId, params);
    }

    /** 上报启动场景（单次启动每个 sceneId 只上报一次） */
    reportScene(sceneId: number, costTimeMs?: number): void {
        if (!sceneId || sceneId <= 0 || this.reportedScenes.has(sceneId)) return;
        this.reportedScenes.add(sceneId);
        const cost = typeof costTimeMs === "number" && Number.isFinite(costTimeMs)
            ? Math.max(0, Math.round(costTimeMs))
            : this.getElapsedBootMs();

        if (this.adapter?.reportScene) {
            this.adapter.reportScene(sceneId, cost);
        } else if (this.debugLog) {
            try { console.log(`[Analytics] reportScene sceneId=${sceneId} costTime=${cost}ms`); } catch (_e) { /* ignore */ }
        }
    }

    /** 启动阶段耗时上报 */
    reportBootStage(stage: string, result: "ok" | "fail" = "ok", err = ""): void {
        this.track("BootStage", {
            stage,
            cost_ms: this.getElapsedBootMs(),
            result,
            err: err ? String(err).slice(0, MAX_STR_LEN) : "",
        });
    }

    /** 页面切换统一上报（LeaveView + EnterView） */
    trackViewSwitch(nextView: string): void {
        if (!nextView) return;
        const now = Date.now();
        const prevView = this.currentView;
        const st = this.snapshotState();

        if (prevView && prevView !== nextView) {
            this.track("LeaveView", {
                name: prevView,
                stay_sec: Math.max(0, Math.round((now - this.viewEnterMs) / 1000)),
                next_view: nextView,
            });
        }
        this.currentView = nextView;
        this.viewEnterMs = now;
        this.track("EnterView", {
            name: nextView,
            from_view: prevView || "boot",
            level: st.level,
        });
    }

    /** IAA 激励视频全链路 6 状态上报 */
    trackVideoAd(
        desc: string,
        state: "click" | "show" | "complete" | "cancel" | "load_fail" | "show_fail",
        errCode = "",
    ): void {
        const st = this.snapshotState();
        this.track("VideoAdEvent", {
            desc,
            state,
            level: st.level,
            cash: Math.floor(st.cash),
            err_code: errCode,
        });
    }

    /** 一次性里程碑漏斗（本地持久化去重） */
    trackMilestoneOnce(milestone: string): void {
        if (!milestone || this.reportedMilestones.has(milestone)) return;
        this.reportedMilestones.add(milestone);
        this.saveMilestones();
        const st = this.snapshotState();
        this.track("CurrencyMilestone", {
            milestone,
            play_sec: Math.floor(st.playSec),
            level: st.level,
            cash: Math.floor(st.cash),
        });
    }

    /** 运行期性能/异常告警 */
    trackRuntimeIssue(
        kind: "memory_warning" | "webgl_lost" | "webgl_restored" | "bundle_fail" | "js_error",
        detail = "",
    ): void {
        this.trackThrottled(`issue_${kind}`, 3000, "RuntimeIssue", {
            kind,
            detail: detail ? String(detail).slice(0, 80) : "",
            scene: this.currentView || "boot",
            q_level: ChannelCompat.renderProfile.qLevel,
        });
    }

    /** 驱动在线心跳（每 60s 一次） */
    update(dt: number): void {
        if (!this.inited || ChannelCompat.isHidden) return;
        this.heartbeatAccum += Math.max(0, Math.min(dt || 0, 1));
        if (this.heartbeatAccum >= this.HEARTBEAT_INTERVAL_SEC) {
            this.heartbeatAccum = 0;
            const st = this.snapshotState();
            this.track("SessionState", {
                action: "heartbeat",
                scene: this.currentView || "boot",
                duration_sec: this.getSessionDurationSec(),
                level: st.level,
                cash: Math.floor(st.cash),
            });
        }
    }

    private loadLocalFlags(): void {
        try {
            const seen = ChannelCompat.storageGet(FIRST_LAUNCH_KEY);
            if (!seen) {
                this.isNewUserFlag = true;
                ChannelCompat.storageSet(FIRST_LAUNCH_KEY, String(Date.now()));
            }
            const rawMs = ChannelCompat.storageGet(MILESTONE_KEY);
            if (rawMs) {
                for (const item of rawMs.split(",")) {
                    if (item) this.reportedMilestones.add(item);
                }
            }
        } catch (_e) { /* ignore */ }
    }

    private saveMilestones(): void {
        try {
            ChannelCompat.storageSet(MILESTONE_KEY, Array.from(this.reportedMilestones).slice(-60).join(","));
        } catch (_e) { /* ignore */ }
    }

    private bindLifecycleAndErrors(): void {
        ChannelCompat.onVisibility((hidden) => {
            const st = this.snapshotState();
            this.track("SessionState", {
                action: hidden ? "hide" : "show",
                scene: this.currentView || "boot",
                duration_sec: this.getSessionDurationSec(),
                level: st.level,
                cash: Math.floor(st.cash),
            });
        });

        ChannelCompat.onMemoryWarning((qLevel) => {
            this.trackRuntimeIssue("memory_warning", `qLevel=${qLevel}`);
        });

        const host = ChannelCompat.host;
        if (host && typeof host.onError === "function") {
            try {
                host.onError((res: any) => {
                    const msg = typeof res === "string" ? res : (res?.message || res?.errMsg || "host_error");
                    this.trackRuntimeIssue("js_error", msg);
                });
            } catch (_e) { /* ignore */ }
        }
        const g = globalThis as any;
        if (typeof g.addEventListener === "function") {
            try {
                g.addEventListener("error", (ev: any) => {
                    this.trackRuntimeIssue("js_error", ev?.message || "window_error");
                });
            } catch (_e) { /* ignore */ }
        }
    }
}

export const Analytics = new AnalyticsManager();
export default Analytics;
