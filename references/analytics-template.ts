// analytics-template.ts — 多渠道小游戏统一埋点封装模板（内置抖音 tt 完整适配 + 前 3 分钟全行为诊断引擎，预留多渠道扩展口）
// 接入步骤：
// 1. 复制到项目核心目录（如 assets/scripts/core/Analytics.ts），按需调整 ChannelCompat 导入路径
// 2. 在启动入口第一行（紧跟 ChannelCompat.init()）调用 Analytics.init()
// 3. 在全局指针/按键输入入口调用 Analytics.recordUserInput("touch" | "mouse" | "key")
// 4. 在游戏主循环 update(dt) 调用 Analytics.update(dt)（基于真实前台时间驱动 60s 心跳与前 3 分钟 7 节点快照）
// 5. 在业务初始化完成后调用 Analytics.bindStateProvider(...) 注入公共维度，并通过 setSubState(...) 同步细分状态
// 6. 首屏可交互瞬间调用 Analytics.reportGameReady(landingView)（无条件触发 tt.reportScene(7001) + first_screen_shown + arrival）

import { ChannelCompat } from "./ChannelCompat";

export type AnalyticsParamValue = string | number | boolean;
export type AnalyticsParams = Record<string, AnalyticsParamValue | null | undefined>;

export interface AnalyticsStateSnapshot {
    level: number;
    cash: number;
    playSec: number;
    progressCount?: number;
    view?: string;
    subState?: string;
    fps?: number;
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
const MAX_ERR_LEN = 80;
const EARLY_WINDOW_SEC = 180;
const EARLY_ACTION_CAP = 80;
const EARLY_CHECKPOINTS = [10, 20, 30, 60, 90, 120, 180] as const;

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
    private gameReadyReported = false;
    private gameReadyMs = 0;
    private lastStageMs = BOOT_START_MS;
    private reportedScenes = new Set<number>();
    private reportedMilestones = new Set<string>();
    private throttles = new Map<string, number>();

    private currentView = "";
    private viewEnterMs = Date.now();
    private currentSubState = "boot";
    private lastAction = "boot";
    private sessionStartMs = Date.now();
    private heartbeatAccum = 0;
    private readonly HEARTBEAT_INTERVAL_SEC = 60;
    private debugLog = true;

    // 前 3 分钟玩家行为与留存诊断状态
    private earlySeq = 0;
    private earlyCheckpointIdx = 0;
    private earlyActiveSec = 0;
    private lastForegroundTickMs = 0;
    private inputCount = 0;
    private firstInputRecorded = false;
    private earlyOnceKeys = new Set<string>();
    private lowFpsAccum = 0;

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
            q_level: this.getQLevel(),
        });
        this.reportBootStage("boot_start", "ok", "");
        this.reportScene(DOUYIN_SCENE_IDS.BOOT_START);
    }

    private getQLevel(): number {
        const rp: any = ChannelCompat.renderProfile;
        return typeof rp?.currentQLevel === "number" ? rp.currentQLevel : (rp?.qLevel ?? 0);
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

    isInEarlyWindow(): boolean {
        if (this.gameReadyMs <= 0) return false;
        return (Date.now() - this.gameReadyMs) / 1000 <= EARLY_WINDOW_SEC;
    }

    setSubState(subState: string): void {
        if (!subState) return;
        this.currentSubState = String(subState).slice(0, MAX_STR_LEN);
    }

    private snapshotState(): AnalyticsStateSnapshot {
        if (this.stateProvider) {
            try {
                return this.stateProvider();
            } catch (_e) { /* ignore */ }
        }
        return {
            level: 0,
            cash: 0,
            playSec: this.getSessionDurationSec(),
            progressCount: 0,
            view: this.currentView || "boot",
            subState: this.currentSubState || "boot",
        };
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
                const limit = key === "err" || key === "err_code" || key === "detail" ? MAX_ERR_LEN : MAX_STR_LEN;
                clean[key] = raw.length > limit ? raw.slice(0, limit) : raw;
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

    /** 节流上报（用于滑块拖动、报错、低帧告警等高频事件） */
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
        if (!this.inited) this.init();
        const now = Date.now();
        const stageMs = Math.max(0, now - this.lastStageMs);
        this.lastStageMs = now;
        this.track("BootStage", {
            stage,
            cost_ms: this.getElapsedBootMs(),
            stage_ms: stageMs,
            result,
            err: err ? String(err).slice(0, MAX_ERR_LEN) : "",
        });
    }

    /** 首屏可交互达成：无条件触发 7001 场景上报 + 首屏落点 + 前 3 分钟统计起点 */
    reportGameReady(landingView: string = "home"): void {
        if (!this.inited) this.init();
        if (this.gameReadyReported) return;
        this.gameReadyReported = true;
        this.gameReadyMs = Date.now();
        this.lastForegroundTickMs = this.gameReadyMs;

        this.reportScene(DOUYIN_SCENE_IDS.HOME_READY);
        this.reportBootStage("game_ready", "ok", landingView);
        this.reportBootStage("first_screen_shown", "ok", landingView);
        this.setSubState(landingView);
        this.trackEarlyAction("arrival", landingView, "entered_game");
        this.trackMilestoneOnce("first_screen");
    }

    /** 记录真实用户交互输入，捕获首屏后首次触控/点击反应耗时 */
    recordUserInput(inputKind: "touch" | "mouse" | "key"): void {
        if (!this.inited) return;
        this.inputCount++;
        if (!this.firstInputRecorded && this.gameReadyMs > 0) {
            this.firstInputRecorded = true;
            this.trackEarlyAction("first_input", inputKind, this.currentView || "boot");
            this.trackMilestoneOnce("first_input");
        }
    }

    /** 前 3 分钟玩家行为轨迹记录（单局上限 80 条，高频动作可传 onceKey 去重） */
    trackEarlyAction(kind: string, target: string, detail = "", onceKey?: string): void {
        if (!this.inited || this.gameReadyMs <= 0) return;
        const sec = Math.max(0, Math.round(((Date.now() - this.gameReadyMs) / 1000) * 10) / 10);
        if (sec > EARLY_WINDOW_SEC || this.earlySeq >= EARLY_ACTION_CAP) return;
        if (onceKey) {
            if (this.earlyOnceKeys.has(onceKey)) return;
            this.earlyOnceKeys.add(onceKey);
        }
        this.earlySeq++;
        this.lastAction = `${kind}:${target}`.slice(0, MAX_STR_LEN);
        this.track("EarlyAction", {
            seq: this.earlySeq,
            sec,
            kind,
            target,
            detail,
            view: this.currentView || "boot",
            is_new_user: this.isNewUserFlag ? "true" : "false",
        });
    }

    /** 新手引导分步漏斗 */
    trackTutorialStep(
        stepIdx: number,
        stepName: string,
        action: "start" | "step_done" | "complete" | "skip",
        stepSec: number,
        totalSec: number,
        inputMode: "touch" | "desktop" = "touch",
    ): void {
        if (!this.inited) this.init();
        this.track("TutorialStep", {
            step_idx: stepIdx,
            step_name: stepName,
            action,
            step_sec: Math.max(0, Math.round(stepSec * 10) / 10),
            total_sec: Math.max(0, Math.round(totalSec * 10) / 10),
            input_mode: inputMode,
        });
        if (action === "start") this.setSubState("tut_step_0");
        else if (action === "step_done") this.setSubState(`tut_step_${stepIdx + 1}`);
        else if (action === "complete") { this.setSubState("tut_complete"); this.trackMilestoneOnce("tut_done"); }
        else if (action === "skip") { this.setSubState(`tut_skip_${stepIdx}`); this.trackMilestoneOnce("tut_skip"); }
        this.trackEarlyAction("tut_step", `${stepIdx}_${stepName}`, `${action}:${Math.round(stepSec)}s`);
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
        if (prevView !== nextView) {
            this.trackEarlyAction("screen_enter", nextView, prevView || "boot");
        }
    }

    /** IAA 激励视频全链路 6 状态上报 */
    trackVideoAd(
        placement: string,
        state: "click" | "show" | "complete" | "cancel" | "load_fail" | "show_fail",
        errCode = "",
    ): void {
        const st = this.snapshotState();
        this.track("VideoAdEvent", {
            placement: placement || "unknown",
            state,
            level: st.level,
            cash: Math.floor(st.cash),
            err_code: errCode,
        });
        this.trackEarlyAction("ad_event", `reward:${placement || "unknown"}`, state + (errCode ? `:${errCode}` : ""));
    }

    /** 插屏广告请求/展示/关闭/失败事件 */
    trackInterstitialAd(
        source: string,
        state: "request" | "show" | "close" | "fail",
        errCode = "",
    ): void {
        this.track("InterstitialAdEvent", {
            source: source || "auto_or_other",
            state,
            view: this.currentView || "boot",
            err_code: errCode,
        });
        if (state === "show" || state === "fail") {
            this.trackEarlyAction("ad_event", `interstitial:${source || "auto"}`, state + (errCode ? `:${errCode}` : ""));
        }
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
        kind: "memory_warning" | "webgl_lost" | "webgl_restored" | "bundle_fail" | "renderer_fail" | "js_error" | "low_fps",
        detail = "",
    ): void {
        const throttleMs = kind === "low_fps" ? 60000 : 3000;
        this.trackThrottled(`issue_${kind}`, throttleMs, "RuntimeIssue", {
            kind,
            detail: detail ? String(detail).slice(0, MAX_ERR_LEN) : "",
            scene: this.currentView || "boot",
            q_level: this.getQLevel(),
        });
    }

    /** 驱动在线心跳（每 60s）+ 前 3 分钟 7 节点检查点 + 持续低帧告警（严格按真实前台墙钟累加） */
    update(dt: number): void {
        if (!this.inited || ChannelCompat.isHidden) return;
        const now = Date.now();
        const realDt = this.lastForegroundTickMs > 0
            ? Math.max(0, Math.min((now - this.lastForegroundTickMs) / 1000, 2))
            : Math.max(0, Math.min(dt || 0, 1));
        this.lastForegroundTickMs = now;

        this.heartbeatAccum += realDt;
        if (this.heartbeatAccum >= this.HEARTBEAT_INTERVAL_SEC) {
            this.heartbeatAccum = 0;
            const st = this.snapshotState();
            this.track("SessionState", {
                action: "heartbeat",
                scene: this.currentView || "boot",
                sub_state: st.subState || this.currentSubState,
                duration_sec: this.getSessionDurationSec(),
                level: st.level,
                cash: Math.floor(st.cash),
            });
        }

        if (this.gameReadyMs > 0 && this.earlyCheckpointIdx < EARLY_CHECKPOINTS.length) {
            this.earlyActiveSec += realDt;
            while (
                this.earlyCheckpointIdx < EARLY_CHECKPOINTS.length
                && this.earlyActiveSec >= EARLY_CHECKPOINTS[this.earlyCheckpointIdx]
            ) {
                const cp = EARLY_CHECKPOINTS[this.earlyCheckpointIdx];
                this.earlyCheckpointIdx++;
                const st = this.snapshotState();
                const fps = st.fps ?? (ChannelCompat as any).getPerfSnapshot?.()?.fps ?? 60;
                this.track("EarlyCheckpoint", {
                    checkpoint_sec: cp,
                    is_new_user: this.isNewUserFlag ? "true" : "false",
                    view: st.view || this.currentView || "boot",
                    sub_state: st.subState || this.currentSubState || "boot",
                    input_cnt: this.inputCount,
                    action_cnt: this.earlySeq,
                    progress_cnt: st.progressCount ?? 0,
                    last_action: this.lastAction,
                    fps: Math.round(fps * 10) / 10,
                });
            }
        }

        if (this.gameReadyMs > 0) {
            const fps = (ChannelCompat as any).getPerfSnapshot?.()?.fps ?? 0;
            if (fps > 0 && fps < 22) {
                this.lowFpsAccum += realDt;
                if (this.lowFpsAccum >= 5) {
                    this.lowFpsAccum = 0;
                    this.trackRuntimeIssue("low_fps", `fps=${Math.round(fps * 10) / 10}`);
                }
            } else {
                this.lowFpsAccum = Math.max(0, this.lowFpsAccum - realDt * 0.5);
            }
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
            if (!hidden) this.lastForegroundTickMs = Date.now();
            const st = this.snapshotState();
            const sub = st.subState || this.currentSubState || "boot";
            this.track("SessionState", {
                action: hidden ? "hide" : "show",
                scene: this.currentView || "boot",
                sub_state: sub,
                duration_sec: this.getSessionDurationSec(),
                level: st.level,
                cash: Math.floor(st.cash),
            });
            if (hidden && this.isInEarlyWindow()) {
                this.trackEarlyAction("session_hide", sub, `stay=${this.getSessionDurationSec()}s`);
            }
        });

        ChannelCompat.onMemoryWarning((qLevel) => {
            this.trackRuntimeIssue("memory_warning", `qLevel=${qLevel ?? this.getQLevel()}`);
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
                g.addEventListener("unhandledrejection", (ev: any) => {
                    const reason = ev?.reason;
                    const msg = typeof reason === "string" ? reason : (reason?.message || "unhandled_rejection");
                    this.trackRuntimeIssue("js_error", msg);
                });
            } catch (_e) { /* ignore */ }
        }
    }
}

export const Analytics = new AnalyticsManager();
export default Analytics;
