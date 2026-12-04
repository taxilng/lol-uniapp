/**
 * H5 端交互信号采集（供吾玩战绩验证码风控使用）
 *
 * 服务端会对登录前的交互行为打分：停留时长、指针轨迹、事件可信度等。
 * 这里只做轻量记录，不干扰业务逻辑；在小程序 / APP 端不编译。
 */

const state = {
  startedAt: 0,
  lastAt: 0,
  track: [],
  pointerMoves: 0,
  keyEvents: 0,
  touchEvents: 0,
  clickEvents: 0,
  focusChanges: 0,
  trustedCount: 0,
  untrustedCount: 0,
  intervals: [],
  inited: false,
};

const MAX_TRACK = 32;

function now() {
  return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
}

function mark(evt) {
  if (!evt) return;
  if (evt.isTrusted) state.trustedCount += 1;
  else state.untrustedCount += 1;
}

function pushPoint(evt) {
  const t = Math.round(now() - state.startedAt);
  if (state.lastAt && t > state.lastAt) state.intervals.push(t - state.lastAt);
  state.lastAt = t;
  const x = Math.round(evt.clientX ?? evt.pageX ?? 0);
  const y = Math.round(evt.clientY ?? evt.pageY ?? 0);
  state.track.push({ x, y, t });
  if (state.track.length > MAX_TRACK) state.track.shift();
}

function ensureStarted() {
  if (!state.startedAt) state.startedAt = now();
}

/** 初始化监听（H5 只调用一次） */
export function initInteractionTracker() {
  if (state.inited || typeof document === "undefined") return;
  state.inited = true;
  ensureStarted();

  document.addEventListener(
    "pointermove",
    (evt) => {
      mark(evt);
      state.pointerMoves += 1;
      pushPoint(evt);
    },
    { passive: true, capture: true }
  );

  document.addEventListener(
    "pointerdown",
    (evt) => {
      mark(evt);
      state.clickEvents += 1;
      pushPoint(evt);
    },
    { passive: true, capture: true }
  );

  document.addEventListener(
    "keydown",
    (evt) => {
      mark(evt);
      state.keyEvents += 1;
    },
    { passive: true, capture: true }
  );

  document.addEventListener(
    "touchstart",
    (evt) => {
      mark(evt);
      state.touchEvents += 1;
    },
    { passive: true, capture: true }
  );

  document.addEventListener(
    "focusin",
    (evt) => {
      mark(evt);
      state.focusChanges += 1;
    },
    { passive: true, capture: true }
  );
}

/* ------------------------------------------------------------------ */
/* 非 H5（APP WebView）上报接口                                        */
/* APP 的 JS 运行在独立 app-service 里，拿不到页面 WebView 的 document   */
/* 事件，所以由页面把真实触摸事件转报过来，数据依旧是用户真实操作。        */
/* ------------------------------------------------------------------ */

/** 标记开始计时（应用启动 / 页面加载时调用，用于计算停留时长） */
export function markInteractionStart() {
  ensureStarted();
}

/** 记录一次真实触摸点：kind = start | move | end */
export function recordTouchPoint(x, y, kind = "move") {
  ensureStarted();
  const t = Math.round(now() - state.startedAt);
  if (state.lastAt && t > state.lastAt) {
    state.intervals.push(t - state.lastAt);
    if (state.intervals.length > 64) state.intervals.shift();
  }
  state.lastAt = t;
  state.trustedCount += 1;
  if (kind === "start") {
    state.touchEvents += 1;
    state.clickEvents += 1;
  } else if (kind === "move") {
    state.touchEvents += 1;
    state.pointerMoves += 1;
  } else {
    state.touchEvents += 1;
  }
  state.track.push({ x: Math.round(Number(x) || 0), y: Math.round(Number(y) || 0), t });
  if (state.track.length > MAX_TRACK) state.track.shift();
}

/** 记录键盘输入 */
export function recordKeyInput() {
  ensureStarted();
  state.trustedCount += 1;
  state.keyEvents += 1;
}

/** 记录聚焦切换 */
export function recordFocusChange() {
  ensureStarted();
  state.trustedCount += 1;
  state.focusChanges += 1;
}

/** 行为轨迹：提交给验证码被动校验 */
export function getInteractionSignals() {
  ensureStarted();
  const dwellMs = Math.max(1, Math.round(now() - state.startedAt));
  return {
    dwellMs,
    pointerMoves: state.pointerMoves,
    keyEvents: state.keyEvents,
    touchEvents: state.touchEvents,
    clickEvents: state.clickEvents,
    focusChanges: state.focusChanges,
    track: state.track.map((p) => ({ x: p.x, y: p.y, t: p.t })),
  };
}

/** 事件可信度：服务端据此决定是否升级为滑块 */
export function getInteractionEvidence() {
  const total = state.trustedCount + state.untrustedCount;
  const intervals = state.intervals.slice(-16);
  let entropy = 0;
  if (intervals.length > 1) {
    const buckets = new Map();
    intervals.forEach((gap) => {
      const key = Math.min(20, Math.floor(gap / 50));
      buckets.set(key, (buckets.get(key) || 0) + 1);
    });
    const sum = intervals.length;
    buckets.forEach((count) => {
      const p = count / sum;
      entropy -= p * Math.log2(p);
    });
    entropy = Math.min(1, entropy / Math.log2(Math.max(2, buckets.size)));
  }
  let monotonic = true;
  for (let i = 1; i < state.track.length; i += 1) {
    if (state.track[i].t < state.track[i - 1].t) monotonic = false;
  }
  return {
    trustedRatio: total ? Number((state.trustedCount / total).toFixed(3)) : 0,
    hasRealEvents: state.trustedCount > 0,
    monotonic,
    intervalEntropy: Number(entropy.toFixed(3)),
    trustedCount: state.trustedCount,
    untrustedCount: state.untrustedCount,
  };
}
