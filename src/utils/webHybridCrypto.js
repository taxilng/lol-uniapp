/**
 * 吾玩战绩网页端（cha.lolcha.cn）Web 混合加密协议 v2
 *
 * 逆向官方前端得到，已用 Node 与浏览器抓包逐字节验证：
 *   1. POST /api/crypto/handshake（明文）→ session_id / server_public_key / hkdf_salt / hkdf_info
 *   2. ECDH-P256 → HKDF-SHA256(salt, shared, info) → 32 字节 AES 密钥
 *   3. 明文结构：{ timestamp(ms), request_id, method, path, data, params }
 *   4. AES-256-GCM 加密；AAD = `5v5-web-hybrid-v2|request|<session>|<rid>|<METHOD>|<path>`
 *   5. 信封放 x-web-hybrid-envelope（base64 JSON）；响应同理解密
 *   6. x-sign = md5(timestamp秒 + "5v5Lol2026AESKEY")
 *
 * 用于 H5 / APP / 小程序：H5 走原生 WebCrypto；安卓 APK 的页面跑在非安全上下文
 * （file:// 本地 WebView）里，`crypto.subtle` 为 undefined，自动降级到
 * pureJsCrypto（纯 JS 的 P-256 ECDH / HKDF-SHA256 / AES-256-GCM / inflate）。
 * 小程序 JSCore 同样没有 WebCrypto，走同一条纯 JS 降级路径。
 */

import {
  aesGcmOpen,
  aesGcmSeal,
  base64Decode as pureBase64Decode,
  base64Encode as pureBase64Encode,
  bytesToUtf8,
  concatBytes,
  ecdhP256Generate,
  ecdhP256Shared,
  gunzipBytes,
  hkdfSha256,
  isGzip,
  randomBytes as pureRandomBytes,
  utf8ToBytes,
} from "@/utils/pureJsCrypto";

export const PROTOCOL = "hybrid-v2";
export const ALG = "ECDH-P256+HKDF-SHA256+A256GCM";
export const CONTENT_TYPE = "application/vnd.5v5.hybrid+json";
export const FINGERPRINT =
  "b9ca1fe1737c56aeb4532924c9670085b98c68f47ab5cefaea6b726da6012b48";

const SIGN_SECRET = "5v5Lol2026AESKEY";

/* ------------------------------------------------------------------ */
/* base64 工具                                                         */
/* ------------------------------------------------------------------ */

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try {
    if (typeof btoa === "function") {
      let binary = "";
      for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
      return btoa(binary);
    }
  } catch (error) {
    /* ignore */
  }
  return pureBase64Encode(arr);
}

export function base64ToBytes(value) {
  try {
    if (typeof atob === "function") {
      const binary = atob(String(value || ""));
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
      return out;
    }
  } catch (error) {
    /* ignore */
  }
  return pureBase64Decode(value);
}

function utf8Encode(text) {
  return utf8ToBytes(text);
}

/** 原生 WebCrypto 是否可用：安卓 APK（非安全上下文）下为 undefined */
export function getSubtle() {
  try {
    if (typeof crypto !== "undefined" && crypto && crypto.subtle) return crypto.subtle;
  } catch (error) {
    /* ignore */
  }
  return null;
}

export function hasWebCrypto() {
  return Boolean(getSubtle());
}

/* ------------------------------------------------------------------ */
/* MD5（x-sign）                                                       */
/* ------------------------------------------------------------------ */

const MD5_S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const MD5_K = new Uint32Array(
  Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000))
);

function md5(bytes) {
  const len = bytes.length;
  const padLen = ((len + 9 + 63) >> 6) << 6;
  const msg = new Uint8Array(padLen);
  msg.set(bytes);
  msg[len] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(padLen - 8, (len * 8) >>> 0, true);
  dv.setUint32(padLen - 4, Math.floor((len * 8) / 0x100000000), true);
  let [a0, b0, c0, d0] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  const m = new Uint32Array(16);
  for (let i = 0; i < padLen; i += 64) {
    for (let j = 0; j < 16; j += 1) m[j] = dv.getUint32(i + j * 4, true);
    let [a, b, c, d] = [a0, b0, c0, d0];
    for (let j = 0; j < 64; j += 1) {
      let f, g;
      if (j < 16) { f = (b & c) | (~b & d); g = j; }
      else if (j < 32) { f = (d & b) | (~d & c); g = (5 * j + 1) % 16; }
      else if (j < 48) { f = b ^ c ^ d; g = (3 * j + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * j) % 16; }
      const tmp = d;
      d = c; c = b;
      const sum = (a + f + MD5_K[j] + m[g]) >>> 0;
      b = (b + (((sum << MD5_S[j]) | (sum >>> (32 - MD5_S[j]))) >>> 0)) >>> 0;
      a = tmp;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  const out = new Uint8Array(16);
  const odv = new DataView(out.buffer);
  odv.setUint32(0, a0, true); odv.setUint32(4, b0, true);
  odv.setUint32(8, c0, true); odv.setUint32(12, d0, true);
  return out;
}

export function makeSign(seconds) {
  return Array.from(md5(utf8Encode(String(seconds) + SIGN_SECRET)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/* ------------------------------------------------------------------ */
/* 会话（ECDH + HKDF，全部走浏览器 WebCrypto）                          */
/* ------------------------------------------------------------------ */

const SPKI_PREFIX = new Uint8Array([
  0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
  0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
]);

/**
 * 建立加密会话。
 * @param {function} handshake 函数，发送明文握手请求，返回 {session_id, server_public_key, hkdf_salt, hkdf_info}
 * @param {string} fingerprint 与请求头 x-web-hybrid-fingerprint 保持一致的设备指纹
 */
export async function createSession(handshake, fingerprint = FINGERPRINT) {
  const subtle = getSubtle();
  if (!subtle) return createSessionPureJs(handshake, fingerprint);

  const keyPair = await subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const rawPub = new Uint8Array(await subtle.exportKey("raw", keyPair.publicKey));
  const info = await handshake({ client_public_key: bytesToBase64(rawPub), fingerprint });

  const serverRaw = base64ToBytes(info.server_public_key);
  const serverKey = await subtle.importKey(
    "raw", serverRaw, { name: "ECDH", namedCurve: "P-256" }, true, []
  );
  const shared = await subtle.deriveBits(
    { name: "ECDH", public: serverKey }, keyPair.privateKey, 256
  );
  const hkdfKey = await subtle.importKey(
    "raw", shared, { name: "HKDF" }, false, ["deriveBits"]
  );
  const aesBits = await subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: base64ToBytes(info.hkdf_salt),
      info: base64ToBytes(info.hkdf_info),
    },
    hkdfKey,
    256
  );
  const aesKey = await subtle.importKey(
    "raw", aesBits, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]
  );
  return { sessionId: info.session_id, aesKey, native: true };
}

/** 无 WebCrypto（安卓 APK）时的握手：整套 ECDH/HKDF 走纯 JS */
async function createSessionPureJs(handshake, fingerprint) {
  const keyPair = ecdhP256Generate();
  const info = await handshake({
    client_public_key: bytesToBase64(keyPair.publicKey),
    fingerprint,
  });
  const shared = ecdhP256Shared(keyPair.privateKey, base64ToBytes(info.server_public_key));
  const aesKey = hkdfSha256(
    shared,
    base64ToBytes(info.hkdf_salt),
    base64ToBytes(info.hkdf_info),
    32
  );
  return { sessionId: info.session_id, aesKey, native: false };
}

async function aesGcmEncryptWithSession(session, iv, plainBytes, aadBytes) {
  const subtle = session.native ? getSubtle() : null;
  if (!subtle) return aesGcmSeal(session.aesKey, iv, plainBytes, aadBytes);
  const encrypted = await subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aadBytes, tagLength: 128 },
    session.aesKey,
    plainBytes
  );
  return new Uint8Array(encrypted);
}

async function aesGcmDecryptWithSession(session, iv, sealed, aadBytes) {
  const subtle = session.native ? getSubtle() : null;
  if (!subtle) return aesGcmOpen(session.aesKey, iv, sealed, aadBytes);
  const decrypted = await subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: aadBytes, tagLength: 128 },
    session.aesKey,
    sealed
  );
  return new Uint8Array(decrypted);
}

/** 生成 UUID v4：服务端强校验 request_id 必须是标准 UUID，非安全上下文没有 crypto.randomUUID */
function uuidV4() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch (error) {
    /* ignore */
  }
  const b = pureRandomBytes(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * 构造请求信封。返回 { envelope(base64), requestId, aad(bytes) }
 */
export async function buildEnvelope(session, { method, path, data = null, params = null }) {
  const requestId = uuidV4();
  const timestamp = Date.now();
  const plain = JSON.stringify({ timestamp, request_id: requestId, method, path, data, params });
  const iv = pureRandomBytes(12);
  const aad = utf8Encode(
    `5v5-web-hybrid-v2|request|${session.sessionId}|${requestId}|${method}|${path}`
  );
  const bytes = await aesGcmEncryptWithSession(session, iv, utf8Encode(plain), aad);
  const envelope = {
    __web_crypto: PROTOCOL,
    alg: ALG,
    session_id: session.sessionId,
    request_id: requestId,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(bytes.subarray(0, bytes.length - 16)),
    auth_tag: bytesToBase64(bytes.subarray(bytes.length - 16)),
  };
  return { envelope: bytesToBase64(utf8Encode(JSON.stringify(envelope))), requestId, method, path };
}

/**
 * 解密响应信封。
 */
export async function decryptEnvelope(session, envelopeInput, meta) {
  const envelope =
    typeof envelopeInput === "string" && envelopeInput.trim().startsWith("{")
      ? JSON.parse(envelopeInput)
      : typeof envelopeInput === "string"
        ? JSON.parse(bytesToUtf8(base64ToBytes(envelopeInput)))
        : envelopeInput;
  const aad = utf8Encode(
    `5v5-web-hybrid-v2|response|${session.sessionId}|${envelope.request_id}|${meta.method}|${meta.path}`
  );
  const combined = concatBytes(
    base64ToBytes(envelope.ciphertext),
    base64ToBytes(envelope.auth_tag)
  );
  const decrypted = await aesGcmDecryptWithSession(
    session,
    base64ToBytes(envelope.iv),
    combined,
    aad
  );
  // 部分接口（如 /api/captcha/challenge）解密后是 gzip 数据，需要先解压
  const bytes = await maybeGunzip(new Uint8Array(decrypted));
  return JSON.parse(bytesToUtf8(bytes));
}

/** gzip 解压：优先原生 DecompressionStream，缺失时用纯 JS inflate */
async function maybeGunzip(bytes) {
  if (!isGzip(bytes)) return bytes;
  try {
    if (typeof DecompressionStream !== "undefined" && typeof Blob !== "undefined") {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
  } catch (error) {
    /* 落到纯 JS inflate */
  }
  return gunzipBytes(bytes);
}

export function responseHeaders(seconds, fingerprint = FINGERPRINT) {
  return {
    "x-web-hybrid-version": PROTOCOL,
    "x-web-hybrid-fingerprint": fingerprint,
    "x-client-type": "web",
    "x-timestamp": String(seconds),
    "x-sign": makeSign(seconds),
    accept: CONTENT_TYPE,
    origin: "https://cha.lolcha.cn",
    referer: "https://cha.lolcha.cn/",
  };
}

/* ------------------------------------------------------------------ */
/* 浏览器指纹（用于验证码风控评分）                                     */
/* ------------------------------------------------------------------ */

function canvasHash() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 120;
    canvas.height = 30;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    ctx.textBaseline = "top";
    ctx.font = "14px Arial";
    ctx.fillStyle = "#f60";
    ctx.fillRect(0, 0, 120, 30);
    ctx.fillStyle = "#069";
    ctx.fillText("5v5.lol", 2, 2);
    const data = canvas.toDataURL().slice(-96);
    let hash = 0x811c9dc5;
    for (let i = 0; i < data.length; i += 1) {
      hash ^= data.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, "0");
  } catch (error) {
    return "";
  }
}

function webglInfo() {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl") || canvas.getContext("experimental-webgl");
    if (!gl) return { vendor: "", renderer: "" };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    };
  } catch (error) {
    return { vendor: "", renderer: "" };
  }
}

/**
 * 采集浏览器环境指纹。服务端据此判定验证码形态：
 * 指纹齐全走 nocaptcha（无感），缺失或异常会升级为滑块。
 */
/** 运行环境信息（仅小程序 / APP 有值；H5 里没有 uni 也无所谓） */
function runtimeInfo() {
  try {
    if (typeof uni !== "undefined" && uni.getSystemInfoSync) {
      return uni.getSystemInfoSync() || {};
    }
  } catch (error) {
    /* ignore */
  }
  return {};
}

export function collectFingerprint() {
  const nav = typeof navigator !== "undefined" ? navigator : {};
  const scr = typeof screen !== "undefined" ? screen : {};
  const gl = webglInfo();
  const languages = Array.isArray(nav.languages) ? nav.languages : [];
  // 小程序 / APP 的 app-service 里没有 navigator、screen，用运行环境信息补一份，
  // 否则指纹全空会被风控直接判成高风险。
  const sys = runtimeInfo();
  const screenText =
    scr.width || scr.height
      ? `${scr.width || 0}x${scr.height || 0}`
      : `${sys.screenWidth || 0}x${sys.screenHeight || 0}`;
  return {
    userAgent: nav.userAgent || "",
    platform: nav.platform || sys.platform || "",
    language: nav.language || String(sys.language || "").replace("_", "-"),
    languages: languages.join(",") || String(sys.language || ""),
    timezone: (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      } catch (error) {
        return "";
      }
    })(),
    screen: screenText,
    colorDepth: scr.colorDepth || 0,
    hardwareConcurrency: nav.hardwareConcurrency || 0,
    deviceMemory: nav.deviceMemory || 0,
    webdriver: !!nav.webdriver,
    canvasHash: canvasHash(),
    webglVendor: gl.vendor || "",
    webglRenderer: gl.renderer || "",
    fonts: "Arial,Microsoft YaHei,SimSun,Helvetica",
  };
}

/** 稳定的设备指纹哈希，替代硬编码常量 */
export function computeFingerprint() {
  try {
    const nav = typeof navigator !== "undefined" ? navigator : {};
    const languages = Array.isArray(nav.languages) ? nav.languages.join(",") : "";
    // 小程序没有 navigator，退化成设备信息，避免所有用户共用同一枚指纹
    const sys = runtimeInfo();
    const device = sys.model || sys.deviceBrand
      ? `${sys.model || ""}/${sys.system || ""}/${sys.platform || ""}`
      : "";
    const text = `${nav.userAgent || ""}|${nav.language || ""}|${languages}|${device}`;
    return Array.from(md5(utf8Encode(text)))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch (error) {
    return FINGERPRINT;
  }
}

/* ------------------------------------------------------------------ */
/* 验证码：PoW + 会话密钥加密                                           */
/* ------------------------------------------------------------------ */

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/* ------------------------------------------------------------------ */
/* SHA-256（纯 JS，用于 PoW 高频计算）                                  */
/* ------------------------------------------------------------------ */

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const SHA256_H0 = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

const sha256W = new Uint32Array(64);
const sha256Buf = new Uint8Array(64);

/**
 * 计算 sha256 并返回十六进制字符串。
 * @param {Uint8Array|string} input
 */
export function sha256Hex(input) {
  const bytes = typeof input === "string" ? utf8Encode(input) : input;
  const len = bytes.length;
  const total = ((len + 9 + 63) >> 6) << 6;
  const h = SHA256_H0.slice();

  for (let offset = 0; offset < total; offset += 64) {
    if (offset + 64 <= len) {
      sha256Buf.set(bytes.subarray(offset, offset + 64));
    } else {
      sha256Buf.fill(0);
      const rest = bytes.subarray(offset);
      sha256Buf.set(rest);
      if (offset <= len) sha256Buf[rest.length] = 0x80;
      const bitLen = len * 8;
      if (offset + 64 >= total) {
        const dv = new DataView(sha256Buf.buffer);
        dv.setUint32(56, Math.floor(bitLen / 0x100000000));
        dv.setUint32(60, bitLen >>> 0);
      }
    }
    for (let i = 0; i < 16; i += 1) {
      const j = i * 4;
      sha256W[i] =
        (sha256Buf[j] << 24) | (sha256Buf[j + 1] << 16) | (sha256Buf[j + 2] << 8) | sha256Buf[j + 3];
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = sha256W[i - 15];
      const w2 = sha256W[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      sha256W[i] = (sha256W[i - 16] + s0 + sha256W[i - 7] + s1) | 0;
    }
    let a = h[0];
    let b = h[1];
    let c = h[2];
    let d = h[3];
    let e = h[4];
    let f = h[5];
    let g = h[6];
    let hh = h[7];
    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + SHA256_K[i] + sha256W[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    h[0] = (h[0] + a) | 0;
    h[1] = (h[1] + b) | 0;
    h[2] = (h[2] + c) | 0;
    h[3] = (h[3] + d) | 0;
    h[4] = (h[4] + e) | 0;
    h[5] = (h[5] + f) | 0;
    h[6] = (h[6] + g) | 0;
    h[7] = (h[7] + hh) | 0;
  }

  let out = "";
  for (let i = 0; i < 8; i += 1) out += (h[i] >>> 0).toString(16).padStart(8, "0");
  return out;
}

/**
 * 工作量证明：寻找最小的 counter 使
 * sha256(`${nonce}:${challengeId}:${counter}`) 的十六进制结果以 difficulty*2 个 0 开头。
 * 官方用 WebCrypto 逐个算，数量级可达数万次，这里用纯 JS 实现以便同步快速计算。
 */
export async function solvePow(challengeId, nonce, difficulty = 2) {
  const prefix = `${nonce}:${challengeId}:`;
  const zeros = "0".repeat(Math.max(1, Number(difficulty) || 1) * 2);
  const limit = 2000000;
  for (let counter = 0; counter < limit; counter += 1) {
    if (sha256Hex(prefix + counter).startsWith(zeros)) return counter;
  }
  return limit - 1;
}

/**
 * 用 challenge 返回的 sessionKey 加密数据。
 * 输出 base64(iv[12] || ciphertext || tag[16])，AES-256-GCM，无 AAD。
 */
export async function encryptWithSessionKey(sessionKey, value) {
  const raw = base64ToBytes(sessionKey);
  const iv = pureRandomBytes(12);
  const plain = utf8Encode(JSON.stringify(value));
  const subtle = getSubtle();
  let sealed;
  if (subtle) {
    const key = await subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt"]);
    sealed = new Uint8Array(
      await subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, plain)
    );
  } else {
    sealed = aesGcmSeal(raw, iv, plain, new Uint8Array(0));
  }
  return bytesToBase64(concatBytes(iv, sealed));
}
