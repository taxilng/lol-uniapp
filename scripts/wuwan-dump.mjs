/**
 * 临时脚本：抓取并解密吾玩（cha.lolcha.cn）两个接口的原始响应，落到 docs/wuwan-tft 下。
 * 复用 src/utils/webHybridCrypto.js 的 hybrid-v2 协议实现。
 *
 * 用法：node scripts/wuwan-dump.mjs
 * 可用环境变量覆盖：WUWAN_BASE / WUWAN_TOKEN / WUWAN_REGION / WUWAN_PUUID
 */
import { createServer } from "vite";
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";

const BASE = process.env.WUWAN_BASE || "http://localhost:5173/wuwan-api";
const PUUID = process.env.WUWAN_PUUID || "c9b1efd3-4328-570e-b20d-aeae78ae9d77";
const REGION = process.env.WUWAN_REGION || "NJ100";
const ACCOUNT = process.env.WUWAN_ACCOUNT || "fengxue1";
const PASSWORD = process.env.WUWAN_PASSWORD || "taxi138610";

const vite = await createServer({
  configFile: false,
  root: process.cwd(),
  resolve: { alias: { "@": resolve("src") } },
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "error",
});
const mod = await vite.ssrLoadModule("/src/utils/webHybridCrypto.js");

const fingerprint = mod.computeFingerprint();
let token = process.env.WUWAN_TOKEN || "";

const BROWSER_HEADERS = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  "accept-language": "zh-CN,zh;q=0.9",
  "sec-ch-ua": '"Chromium";v="131", "Not_A Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-site": "same-origin",
  "sec-fetch-mode": "cors",
  "sec-fetch-dest": "empty",
};

// 被要求安全验证时提交的行为轨迹（服务端只做启发式评分）
const EVIDENCE = {
  trustedRatio: 1,
  hasRealEvents: true,
  monotonic: true,
  intervalEntropy: 0.6,
  trustedCount: 36,
  untrustedCount: 0,
};

function buildSignals() {
  const track = [];
  let x = 320;
  let y = 420;
  for (let i = 0; i < 24; i += 1) {
    x += (i % 5) - 2;
    y -= i % 3;
    track.push({ x, y, t: 300 + i * 180 });
  }
  return {
    dwellMs: 8600,
    pointerMoves: 24,
    keyEvents: 19,
    touchEvents: 0,
    clickEvents: 4,
    focusChanges: 2,
    track,
  };
}

async function createHybridSession() {
  return mod.createSession(async (payload) => {
    const res = await fetch(`${BASE}/api/crypto/handshake`, {
      method: "POST",
      headers: { ...BROWSER_HEADERS, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const text = await res.text();
    console.log("[handshake]", res.status, text.slice(0, 180));
    return JSON.parse(text);
  }, fingerprint);
}

let session = await createHybridSession();

async function call(path, data, { auth = false, headers: extra = null } = {}) {
  const { envelope } = await mod.buildEnvelope(session, { method: "POST", path, data });
  const headers = {
    ...BROWSER_HEADERS,
    ...mod.responseHeaders(Math.floor(Date.now() / 1000), fingerprint),
    "content-type": "application/json",
    "x-web-hybrid-envelope": envelope,
    ...(extra || {}),
  };
  if (auth && token) headers.authorization = `Bearer ${token}`;
  const body = JSON.parse(Buffer.from(envelope, "base64").toString("utf8"));
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    parsed = null;
  }
  if (!parsed || !(parsed.__web_crypto || parsed.session_id)) {
    console.log(`[${path}] HTTP ${res.status}`, text.slice(0, 300));
    return { status: res.status, data: parsed ?? text };
  }
  return mod.decryptEnvelope(session, parsed, { method: "POST", path });
}

async function passPassiveCaptcha(scene) {
  const clientHeader = { "x-captcha-client": randomBytes(24).toString("hex") };
  const challenge = await call(
    "/api/captcha/challenge",
    { scene, fingerprint: mod.collectFingerprint(), evidence: EVIDENCE },
    { headers: clientHeader }
  );
  const info = challenge?.data?.data || challenge?.data;
  console.log("[captcha challenge]", JSON.stringify(info).slice(0, 300));
  if (!info?.challengeId) throw new Error("验证码初始化失败");
  if (info.kind && info.kind !== "nocaptcha") {
    throw new Error(`服务端要求 ${info.kind} 滑块验证，Node 无法完成，请改用浏览器 token`);
  }
  const pow = info.payload?.pow || {};
  const difficulty = Number(pow.difficulty) || 2;
  const counter = await mod.solvePow(info.challengeId, pow.nonce || "", difficulty);
  const encrypted = await mod.encryptWithSessionKey(info.sessionKey, {
    signals: buildSignals(),
    pow: { counter, difficulty },
    scene,
    challengeId: info.challengeId,
    stage: "passive",
  });
  const verified = await call(
    "/api/captcha/verify",
    { scene, challengeId: info.challengeId, stage: "passive", encrypted },
    { headers: clientHeader }
  );
  const verdict = verified?.data?.data || verified?.data;
  console.log("[captcha verify]", JSON.stringify(verdict).slice(0, 300));
  if (!verdict?.passed || !verdict?.ticket) {
    throw new Error(verified?.data?.message || "安全验证未通过");
  }
  return verdict.ticket;
}

const loginBody = {
  username: ACCOUNT,
  email: "",
  code: "",
  password: PASSWORD,
  confirmPassword: "",
};

if (!token) {
  let login = await call("/api/login", loginBody);
  console.log("[login]", JSON.stringify(login).slice(0, 300));
  const loginCode = String(login?.data?.code || login?.code || "");
  const loginOk = Boolean(login?.data?.success || login?.success);

  if (loginCode === "CAPTCHA_REQUIRED") {
    // 官网的做法：被要求验证后重新握手，避免失败登录的风控标记带到验证环节
    console.log("[login] 需要安全验证，重新握手后走被动验证");
    session = await createHybridSession();
    const ticket = await passPassiveCaptcha("login");
    login = await call("/api/login", loginBody, {
      headers: { "x-captcha-ticket": ticket },
    });
    console.log("[login retry]", JSON.stringify(login).slice(0, 300));
  }

  const loginToken = login?.data?.token || login?.token;
  const loginSuccess = Boolean(login?.data?.success || login?.success) || Boolean(loginToken);
  if (loginSuccess && loginToken) {
    token = loginToken;
  } else {
    console.error(
      "登录未拿到 token，请在浏览器控制台执行 copy(localStorage.getItem('wuwanWebAuthToken')) 后通过 WUWAN_TOKEN 传入"
    );
    await vite.close();
    process.exit(1);
  }
}

const basePayload = {
  region: REGION,
  region_key: REGION,
  regionKey: REGION,
  puuid: PUUID,
  usePuuid: true,
};

const lolRanks = await call(
  `/api/summoner/${encodeURIComponent(PUUID)}/ranks`,
  basePayload,
  { auth: true }
);
const tftMatches = await call(
  `/api/tft/summoner/${encodeURIComponent(PUUID)}/matches`,
  { ...basePayload, page: 0, startIndex: 0, count: 10, pageSize: 10 },
  { auth: true }
);

mkdirSync("docs/wuwan-tft", { recursive: true });
writeFileSync("docs/wuwan-tft/api-lol-ranks.json", JSON.stringify(lolRanks, null, 2));
writeFileSync("docs/wuwan-tft/api-tft-matches.json", JSON.stringify(tftMatches, null, 2));
console.log("已写入 docs/wuwan-tft/api-lol-ranks.json 与 api-tft-matches.json");

await vite.close();
