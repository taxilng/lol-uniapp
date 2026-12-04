/**
 * 纯 JS 密码学工具：P-256 ECDH / HKDF-SHA256 / AES-256-GCM / gzip 解压
 *
 * 背景：uni-app 打包成安卓 APK 后，页面跑在非安全上下文（file:// 本地 WebView）
 * 里，`window.crypto.subtle` 为 undefined，只有 `crypto.getRandomValues` 可用。
 * H5 依旧走原生 WebCrypto，APP 走这里的实现，两者输出逐字节一致。
 *
 * 仅依赖 ES2015 + BigInt（System WebView 67+/Android 8.0+）。
 */

/* ------------------------------------------------------------------ */
/* 编码工具（不依赖 TextEncoder / btoa，兼容老 WebView）                */
/* ------------------------------------------------------------------ */

export function utf8ToBytes(text) {
  const str = String(text ?? "");
  const out = [];
  for (let i = 0; i < str.length; i += 1) {
    let code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 63),
        0x80 | ((code >> 6) & 63),
        0x80 | (code & 63)
      );
    }
  }
  return new Uint8Array(out);
}

export function bytesToUtf8(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const out = [];
  let i = 0;
  while (i < arr.length) {
    const b = arr[i];
    let code;
    if (b < 0x80) {
      code = b;
      i += 1;
    } else if (b < 0xe0) {
      code = ((b & 31) << 6) | (arr[i + 1] & 63);
      i += 2;
    } else if (b < 0xf0) {
      code = ((b & 15) << 12) | ((arr[i + 1] & 63) << 6) | (arr[i + 2] & 63);
      i += 3;
    } else {
      code =
        ((b & 7) << 18) |
        ((arr[i + 1] & 63) << 12) |
        ((arr[i + 2] & 63) << 6) |
        (arr[i + 3] & 63);
      i += 4;
    }
    if (code >= 0x10000) {
      code -= 0x10000;
      out.push(String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 1023)));
    } else {
      out.push(String.fromCharCode(code));
    }
  }
  return out.join("");
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = {};
for (let i = 0; i < B64_CHARS.length; i += 1) B64_LOOKUP[B64_CHARS[i]] = i;

export function base64Encode(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64_CHARS[b0 >> 2];
    out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)] : "=";
    out += i + 2 < bytes.length ? B64_CHARS[b2 & 63] : "=";
  }
  return out;
}

export function base64Decode(value) {
  const clean = String(value ?? "")
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/[^A-Za-z0-9+/]/g, "");
  const bytes = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_LOOKUP[clean[i]] || 0;
    const c1 = B64_LOOKUP[clean[i + 1]] || 0;
    const c2 = B64_LOOKUP[clean[i + 2]] || 0;
    const c3 = B64_LOOKUP[clean[i + 3]] || 0;
    bytes[p++] = (c0 << 2) | (c1 >> 4);
    if (i + 2 < clean.length) bytes[p++] = ((c1 & 15) << 4) | (c2 >> 2);
    if (i + 3 < clean.length) bytes[p++] = ((c2 & 3) << 6) | c3;
  }
  return bytes.subarray(0, p);
}

export function concatBytes(...chunks) {
  let total = 0;
  chunks.forEach((chunk) => {
    total += chunk.length;
  });
  const out = new Uint8Array(total);
  let offset = 0;
  chunks.forEach((chunk) => {
    out.set(chunk, offset);
    offset += chunk.length;
  });
  return out;
}

/** 随机字节：优先 WebCrypto，其次 Math.random 兜底 */
export function randomBytes(length) {
  const bytes = new Uint8Array(length);
  try {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      crypto.getRandomValues(bytes);
      return bytes;
    }
  } catch (error) {
    /* ignore */
  }
  for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return bytes;
}

/* ------------------------------------------------------------------ */
/* SHA-256 / HMAC / HKDF                                              */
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

const SHA256_H0 = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];

export function sha256Bytes(input) {
  const bytes = typeof input === "string" ? utf8ToBytes(input) : input;
  const len = bytes.length;
  const total = ((len + 9 + 63) >> 6) << 6;
  const block = new Uint8Array(total);
  block.set(bytes);
  block[len] = 0x80;
  const dv = new DataView(block.buffer);
  dv.setUint32(total - 8, Math.floor((len * 8) / 0x100000000));
  dv.setUint32(total - 4, (len * 8) >>> 0);

  const w = new Uint32Array(64);
  const h = SHA256_H0.slice();
  for (let offset = 0; offset < total; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      const j = offset + i * 4;
      w[i] = (block[j] << 24) | (block[j + 1] << 16) | (block[j + 2] << 8) | block[j + 3];
    }
    for (let i = 16; i < 64; i += 1) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const s0 = ((w15 >>> 7) | (w15 << 25)) ^ ((w15 >>> 18) | (w15 << 14)) ^ (w15 >>> 3);
      const s1 = ((w2 >>> 17) | (w2 << 15)) ^ ((w2 >>> 19) | (w2 << 13)) ^ (w2 >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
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
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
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
  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  for (let i = 0; i < 8; i += 1) odv.setUint32(i * 4, h[i] >>> 0);
  return out;
}

export function hmacSha256(key, message) {
  let k = key instanceof Uint8Array ? key : utf8ToBytes(key);
  if (k.length > 64) k = sha256Bytes(k);
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  for (let i = 0; i < 64; i += 1) {
    const v = i < k.length ? k[i] : 0;
    ipad[i] = v ^ 0x36;
    opad[i] = v ^ 0x5c;
  }
  const inner = sha256Bytes(concatBytes(ipad, message));
  return sha256Bytes(concatBytes(opad, inner));
}

/** RFC 5869 HKDF-SHA256 */
export function hkdfSha256(ikm, salt, info, length = 32) {
  const realSalt = salt && salt.length ? salt : new Uint8Array(32);
  const prk = hmacSha256(realSalt, ikm);
  const chunks = [];
  let previous = new Uint8Array(0);
  let filled = 0;
  for (let counter = 1; filled < length; counter += 1) {
    previous = hmacSha256(
      prk,
      concatBytes(previous, info || new Uint8Array(0), new Uint8Array([counter]))
    );
    chunks.push(previous);
    filled += previous.length;
  }
  return concatBytes(...chunks).subarray(0, length);
}

/* ------------------------------------------------------------------ */
/* AES-256-GCM（支持 AAD）                                             */
/* ------------------------------------------------------------------ */

const SBOX = new Uint8Array(256);

function gfMul(a, b) {
  let result = 0;
  let x = a;
  let y = b;
  for (let i = 0; i < 8; i += 1) {
    if (y & 1) result ^= x;
    const carry = x & 0x80;
    x = ((x << 1) ^ (carry ? 0x1b : 0)) & 0xff;
    y >>= 1;
  }
  return result & 0xff;
}

(() => {
  const inverse = new Uint8Array(256);
  for (let i = 1; i < 256; i += 1) {
    for (let j = 1; j < 256; j += 1) {
      if (gfMul(i, j) === 1) {
        inverse[i] = j;
        break;
      }
    }
  }
  for (let i = 0; i < 256; i += 1) {
    const x = inverse[i];
    const s =
      x ^
      (((x << 1) | (x >> 7)) & 0xff) ^
      (((x << 2) | (x >> 6)) & 0xff) ^
      (((x << 3) | (x >> 5)) & 0xff) ^
      (((x << 4) | (x >> 4)) & 0xff);
    SBOX[i] = (99 ^ s) & 0xff;
  }
})();

const RCON = [0, 1, 2, 4, 8, 16, 32, 64, 128, 27, 54];

function expandKey(keyBytes) {
  const nk = keyBytes.length / 4;
  if (![16, 24, 32].includes(keyBytes.length)) throw new Error("AES 密钥长度非法");
  const nr = nk + 6;
  const w = new Array(4 * (nr + 1));
  for (let i = 0; i < nk; i += 1) {
    w[i] = [keyBytes[4 * i], keyBytes[4 * i + 1], keyBytes[4 * i + 2], keyBytes[4 * i + 3]];
  }
  for (let i = nk; i < w.length; i += 1) {
    let temp = w[i - 1].slice();
    if (i % nk === 0) {
      const t0 = temp[0];
      temp = [SBOX[temp[1]] ^ RCON[i / nk], SBOX[temp[2]], SBOX[temp[3]], SBOX[t0]];
    } else if (nk > 6 && i % nk === 4) {
      temp = temp.map((v) => SBOX[v]);
    }
    w[i] = w[i - nk].map((v, idx) => v ^ temp[idx]);
  }
  w.nr = nr;
  return w;
}

function encryptBlock(block, w) {
  const state = [[], [], [], []];
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) state[c][r] = block[4 * c + r];
  }
  const addRoundKey = (round) => {
    for (let c = 0; c < 4; c += 1) {
      for (let r = 0; r < 4; r += 1) state[c][r] ^= w[4 * round + c][r];
    }
  };
  addRoundKey(0);
  for (let round = 1; round <= w.nr - 1; round += 1) {
    for (let c = 0; c < 4; c += 1) {
      for (let r = 0; r < 4; r += 1) state[c][r] = SBOX[state[c][r]];
    }
    for (let r = 1; r < 4; r += 1) {
      const row = [state[0][r], state[1][r], state[2][r], state[3][r]];
      for (let c = 0; c < 4; c += 1) state[c][r] = row[(c + r) % 4];
    }
    for (let c = 0; c < 4; c += 1) {
      const [a0, a1, a2, a3] = state[c];
      state[c] = [
        gfMul(a0, 2) ^ gfMul(a1, 3) ^ a2 ^ a3,
        a0 ^ gfMul(a1, 2) ^ gfMul(a2, 3) ^ a3,
        a0 ^ a1 ^ gfMul(a2, 2) ^ gfMul(a3, 3),
        gfMul(a0, 3) ^ a1 ^ a2 ^ gfMul(a3, 2),
      ];
    }
    addRoundKey(round);
  }
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) state[c][r] = SBOX[state[c][r]];
  }
  for (let r = 1; r < 4; r += 1) {
    const row = [state[0][r], state[1][r], state[2][r], state[3][r]];
    for (let c = 0; c < 4; c += 1) state[c][r] = row[(c + r) % 4];
  }
  addRoundKey(w.nr);
  const out = new Uint8Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) out[4 * c + r] = state[c][r];
  }
  return out;
}

function gf128Mul(x, y) {
  const z = new Uint8Array(16);
  const v = y.slice();
  for (let i = 0; i < 128; i += 1) {
    if ((x[i >> 3] >> (7 - (i & 7))) & 1) {
      for (let b = 0; b < 16; b += 1) z[b] ^= v[b];
    }
    const lsb = v[15] & 1;
    for (let b = 15; b > 0; b -= 1) {
      v[b] = ((v[b] >> 1) | ((v[b - 1] & 1) << 7)) & 0xff;
    }
    v[0] >>= 1;
    if (lsb) v[0] ^= 0xe1;
  }
  return z;
}

function ghash(h, aadBytes, cipherBytes) {
  let y = new Uint8Array(16);
  const feed = (chunk) => {
    const block = new Uint8Array(16);
    block.set(chunk.subarray(0, Math.min(16, chunk.length)));
    for (let i = 0; i < 16; i += 1) y[i] ^= block[i];
    y = gf128Mul(y, h);
  };
  for (let i = 0; i < aadBytes.length; i += 16) feed(aadBytes.subarray(i));
  for (let i = 0; i < cipherBytes.length; i += 16) feed(cipherBytes.subarray(i));
  const lenBlock = new Uint8Array(16);
  const abits = aadBytes.length * 8;
  const cbits = cipherBytes.length * 8;
  lenBlock[4] = (abits >>> 24) & 255;
  lenBlock[5] = (abits >>> 16) & 255;
  lenBlock[6] = (abits >>> 8) & 255;
  lenBlock[7] = abits & 255;
  lenBlock[12] = (cbits >>> 24) & 255;
  lenBlock[13] = (cbits >>> 16) & 255;
  lenBlock[14] = (cbits >>> 8) & 255;
  lenBlock[15] = cbits & 255;
  feed(lenBlock);
  return y;
}

function gcmCrypt(keyBytes, ivBytes, input, decrypt, aadBytes) {
  if (![16, 24, 32].includes(keyBytes.length)) throw new Error("AES 密钥长度非法");
  if (ivBytes.length !== 12) throw new Error("AES-GCM IV 必须为 12 字节");
  const w = expandKey(keyBytes);
  const counter = new Uint8Array(16);
  counter.set(ivBytes);
  counter[15] = 2;
  const out = new Uint8Array(input.length);
  for (let offset = 0; offset < input.length; offset += 16) {
    const keystream = encryptBlock(counter, w);
    const end = Math.min(offset + 16, input.length);
    for (let i = offset; i < end; i += 1) out[i] = input[i] ^ keystream[i - offset];
    for (let i = 15; i >= 12; i -= 1) {
      counter[i] = (counter[i] + 1) & 255;
      if (counter[i]) break;
    }
  }
  const h = encryptBlock(new Uint8Array(16), w);
  const s = ghash(h, aadBytes || new Uint8Array(0), decrypt ? input : out);
  const j0 = new Uint8Array(16);
  j0.set(ivBytes);
  j0[15] = 1;
  const mask = encryptBlock(j0, w);
  const tag = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) tag[i] = mask[i] ^ s[i];
  return { out, tag };
}

/** AES-256-GCM 加密，返回 ciphertext || tag（与 WebCrypto 输出一致） */
export function aesGcmSeal(keyBytes, ivBytes, plainBytes, aadBytes) {
  const { out, tag } = gcmCrypt(keyBytes, ivBytes, plainBytes, false, aadBytes);
  return concatBytes(out, tag);
}

/** AES-256-GCM 解密，入参为 ciphertext || tag */
export function aesGcmOpen(keyBytes, ivBytes, sealed, aadBytes) {
  if (sealed.length < 16) throw new Error("密文长度非法");
  const cipher = sealed.subarray(0, sealed.length - 16);
  const tag = sealed.subarray(sealed.length - 16);
  const { out, tag: expected } = gcmCrypt(keyBytes, ivBytes, cipher, true, aadBytes);
  let diff = 0;
  for (let i = 0; i < 16; i += 1) diff |= expected[i] ^ tag[i];
  if (diff !== 0) throw new Error("AES-GCM 认证失败");
  return out;
}

/* ------------------------------------------------------------------ */
/* P-256 ECDH（BigInt + Jacobian 坐标）                               */
/* ------------------------------------------------------------------ */

/*
 * 曲线常量延迟初始化：
 *  1. BigInt 字面量（1n / 0xffn）会让 mp-weixin 的 es2015 构建直接失败，
 *     所以统一用 BigInt("0x..") 调用形式；
 *  2. 初始化放过到首次使用，缺少 BigInt 的老设备才会走到友好报错，
 *     而不是模块加载时就抛错。
 */
let P = null;
let P256_A = null;
let P256_B = null;
let P256_GX = null;
let P256_GY = null;
let P256_N = null;
let G_POINT = null;

function ensureCurve() {
  if (P) return;
  if (typeof BigInt !== "function") {
    throw new Error(
      "当前设备不支持 BigInt（P-256 ECDH 需要），请升级 Android System WebView 或系统版本后重试"
    );
  }
  P = BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff");
  P256_A = BigInt("0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc");
  P256_B = BigInt("0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b");
  P256_GX = BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296");
  P256_GY = BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5");
  P256_N = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
  G_POINT = { X: P256_GX, Y: P256_GY, Z: BigInt(1) };
}

function mod(value) {
  const r = value % P;
  return r < BigInt(0) ? r + P : r;
}

function modPow(base, exponent, modulus) {
  let result = BigInt(1);
  let b = base % modulus;
  let e = exponent;
  while (e > BigInt(0)) {
    if (e & BigInt(1)) result = (result * b) % modulus;
    b = (b * b) % modulus;
    e >>= BigInt(1);
  }
  return result;
}

function modInv(value) {
  return modPow(mod(value), P - BigInt(2), P);
}

function pointDouble(pt) {
  const { X, Y, Z } = pt;
  if (Z === BigInt(0) || Y === BigInt(0)) return { X: BigInt(0), Y: BigInt(1), Z: BigInt(0) };
  const delta = mod(Z * Z);
  const gamma = mod(Y * Y);
  const beta = mod(X * gamma);
  const alpha = mod(BigInt(3) * mod(X - delta) * mod(X + delta));
  const X3 = mod(alpha * alpha - BigInt(8) * beta);
  const Z3 = mod(mod(Y + Z) * mod(Y + Z) - gamma - delta);
  const Y3 = mod(alpha * mod(BigInt(4) * beta - X3) - BigInt(8) * gamma * gamma);
  return { X: X3, Y: Y3, Z: Z3 };
}

function pointAdd(p1, p2) {
  if (p1.Z === BigInt(0)) return p2;
  if (p2.Z === BigInt(0)) return p1;
  const z1z1 = mod(p1.Z * p1.Z);
  const z2z2 = mod(p2.Z * p2.Z);
  const u1 = mod(p1.X * z2z2);
  const u2 = mod(p2.X * z1z1);
  const s1 = mod(p1.Y * p2.Z * z2z2);
  const s2 = mod(p2.Y * p1.Z * z1z1);
  const h = mod(u2 - u1);
  if (h === BigInt(0)) {
    if (mod(s2 - s1) === BigInt(0)) return pointDouble(p1);
    return { X: BigInt(0), Y: BigInt(1), Z: BigInt(0) };
  }
  const i = mod(BigInt(4) * h * h);
  const j = mod(h * i);
  const r = mod(BigInt(2) * mod(s2 - s1));
  const v = mod(u1 * i);
  const x3 = mod(r * r - j - BigInt(2) * v);
  const y3 = mod(r * mod(v - x3) - BigInt(2) * s1 * j);
  const z3 = mod(mod(mod(p1.Z + p2.Z) * mod(p1.Z + p2.Z) - z1z1 - z2z2) * h);
  return { X: x3, Y: y3, Z: z3 };
}

function scalarMult(k, point) {
  let result = { X: BigInt(0), Y: BigInt(1), Z: BigInt(0) };
  let addend = point;
  let scalar = k;
  while (scalar > BigInt(0)) {
    if (scalar & BigInt(1)) result = pointAdd(result, addend);
    addend = pointDouble(addend);
    scalar >>= BigInt(1);
  }
  return result;
}

function toAffine(pt) {
  if (pt.Z === BigInt(0)) throw new Error("ECDH 计算得到无穷远点");
  const zInv = modInv(pt.Z);
  const zInv2 = mod(zInv * zInv);
  return { x: mod(pt.X * zInv2), y: mod(pt.Y * zInv2 * zInv) };
}

function bigintToBytes32(value) {
  const hex = value.toString(16).padStart(64, "0");
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToBigint(bytes) {
  let value = BigInt(0);
  for (let i = 0; i < bytes.length; i += 1) value = (value << BigInt(8)) | BigInt(bytes[i]);
  return value;
}

/** 生成 P-256 密钥对：返回 65 字节未压缩公钥 + 32 字节私钥 */
export function ecdhP256Generate() {
  ensureCurve();
  const d = (bytesToBigint(randomBytes(32)) % (P256_N - BigInt(1))) + BigInt(1);
  const pub = toAffine(scalarMult(d, G_POINT));
  const raw = new Uint8Array(65);
  raw[0] = 4;
  raw.set(bigintToBytes32(pub.x), 1);
  raw.set(bigintToBytes32(pub.y), 33);
  return { publicKey: raw, privateKey: bigintToBytes32(d) };
}

function parseServerPoint(raw) {
  ensureCurve();
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.length === 65 && bytes[0] === 4) {
    return {
      X: mod(bytesToBigint(bytes.subarray(1, 33))),
      Y: mod(bytesToBigint(bytes.subarray(33, 65))),
      Z: BigInt(1),
    };
  }
  if (bytes.length === 33 && (bytes[0] === 2 || bytes[0] === 3)) {
    const x = mod(bytesToBigint(bytes.subarray(1)));
    const rhs = mod(x * x * x + P256_A * x + P256_B);
    let y = modPow(rhs, (P + BigInt(1)) / BigInt(4), P);
    if ((y & BigInt(1)) !== BigInt(bytes[0] & 1)) y = mod(-y);
    return { X: x, Y: y, Z: BigInt(1) };
  }
  if (bytes.length === 64) {
    return {
      X: mod(bytesToBigint(bytes.subarray(0, 32))),
      Y: mod(bytesToBigint(bytes.subarray(32, 64))),
      Z: BigInt(1),
    };
  }
  throw new Error("服务端公钥格式无法识别");
}

/** ECDH：返回共享密钥的 X 坐标（32 字节） */
export function ecdhP256Shared(privateKey, serverPublicKey) {
  const d = bytesToBigint(privateKey instanceof Uint8Array ? privateKey : new Uint8Array(privateKey));
  const shared = toAffine(scalarMult(d, parseServerPoint(serverPublicKey)));
  return bigintToBytes32(shared.x);
}

/* ------------------------------------------------------------------ */
/* gzip 解压（DecompressionStream 不可用时的纯 JS inflate）             */
/* ------------------------------------------------------------------ */

const LENGTH_BASES = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASES = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

class BitReader {
  constructor(bytes) {
    this.data = bytes;
    this.pos = 0;
    this.bitPos = 0;
  }

  bit() {
    if (this.pos >= this.data.length) throw new Error("inflate 数据不完整");
    const value = (this.data[this.pos] >> this.bitPos) & 1;
    this.bitPos += 1;
    if (this.bitPos === 8) {
      this.bitPos = 0;
      this.pos += 1;
    }
    return value;
  }

  bits(count) {
    let value = 0;
    for (let i = 0; i < count; i += 1) value |= this.bit() << i;
    return value;
  }

  alignByte() {
    if (this.bitPos !== 0) {
      this.bitPos = 0;
      this.pos += 1;
    }
  }
}

function buildHuffman(lengths) {
  let maxBits = 0;
  lengths.forEach((len) => {
    if (len > maxBits) maxBits = len;
  });
  const counts = new Array(maxBits + 1).fill(0);
  lengths.forEach((len) => {
    if (len > 0) counts[len] += 1;
  });
  const nextCode = new Array(maxBits + 1).fill(0);
  let code = 0;
  for (let bits = 1; bits <= maxBits; bits += 1) {
    code = (code + counts[bits - 1]) << 1;
    nextCode[bits] = code;
  }
  const table = new Map();
  for (let symbol = 0; symbol < lengths.length; symbol += 1) {
    const len = lengths[symbol];
    if (!len) continue;
    table.set(len + ":" + nextCode[len], symbol);
    nextCode[len] += 1;
  }
  return {
    maxBits,
    decode(reader) {
      let acc = 0;
      for (let len = 1; len <= maxBits; len += 1) {
        acc = (acc << 1) | reader.bit();
        const symbol = table.get(len + ":" + acc);
        if (symbol !== undefined) return symbol;
      }
      throw new Error("inflate 霍夫曼码非法");
    },
  };
}

let fixedLit = null;
let fixedDist = null;

function fixedTables() {
  if (!fixedLit) {
    const lit = new Array(288);
    for (let i = 0; i < 144; i += 1) lit[i] = 8;
    for (let i = 144; i < 256; i += 1) lit[i] = 9;
    for (let i = 256; i < 280; i += 1) lit[i] = 7;
    for (let i = 280; i < 288; i += 1) lit[i] = 8;
    fixedLit = buildHuffman(lit);
    fixedDist = buildHuffman(new Array(30).fill(5));
  }
  return { lit: fixedLit, dist: fixedDist };
}

function inflateRawSource(bytes) {
  const reader = new BitReader(bytes);
  const output = [];
  const pushByte = (value) => output.push(value & 0xff);

  for (;;) {
    const last = reader.bit();
    const type = reader.bits(2);
    if (type === 0) {
      reader.alignByte();
      const len = reader.data[reader.pos] | (reader.data[reader.pos + 1] << 8);
      reader.pos += 4;
      for (let i = 0; i < len; i += 1) pushByte(reader.data[reader.pos + i]);
      reader.pos += len;
    } else if (type === 1 || type === 2) {
      let litTree;
      let distTree;
      if (type === 1) {
        const tables = fixedTables();
        litTree = tables.lit;
        distTree = tables.dist;
      } else {
        const hlit = reader.bits(5) + 257;
        const hdist = reader.bits(5) + 1;
        const hclen = reader.bits(4) + 4;
        const clenLengths = new Array(19).fill(0);
        for (let i = 0; i < hclen; i += 1) clenLengths[CLEN_ORDER[i]] = reader.bits(3);
        const clenTree = buildHuffman(clenLengths);
        const lengths = [];
        while (lengths.length < hlit + hdist) {
          const symbol = clenTree.decode(reader);
          if (symbol < 16) lengths.push(symbol);
          else if (symbol === 16) {
            const prev = lengths[lengths.length - 1] || 0;
            const repeat = 3 + reader.bits(2);
            for (let i = 0; i < repeat; i += 1) lengths.push(prev);
          } else if (symbol === 17) {
            const repeat = 3 + reader.bits(3);
            for (let i = 0; i < repeat; i += 1) lengths.push(0);
          } else {
            const repeat = 11 + reader.bits(7);
            for (let i = 0; i < repeat; i += 1) lengths.push(0);
          }
        }
        litTree = buildHuffman(lengths.slice(0, hlit));
        distTree = buildHuffman(lengths.slice(hlit, hlit + hdist));
      }
      for (;;) {
        const symbol = litTree.decode(reader);
        if (symbol === 256) break;
        if (symbol < 256) {
          pushByte(symbol);
        } else {
          const li = symbol - 257;
          if (li >= LENGTH_BASES.length) throw new Error("inflate 长度码非法");
          const length = LENGTH_BASES[li] + reader.bits(LENGTH_EXTRA[li]);
          const dSymbol = distTree.decode(reader);
          const distance = DIST_BASES[dSymbol] + reader.bits(DIST_EXTRA[dSymbol]);
          const start = output.length - distance;
          if (start < 0) throw new Error("inflate 距离越界");
          for (let i = 0; i < length; i += 1) pushByte(output[start + i]);
        }
      }
    } else {
      throw new Error("inflate 块类型非法");
    }
    if (last) break;
  }
  return new Uint8Array(output);
}

export function isGzip(bytes) {
  return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** 解压 gzip（纯 JS，不依赖 DecompressionStream） */
export function gunzipBytes(bytes) {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isGzip(input)) return input;
  const flags = input[3];
  let pos = 10;
  if (flags & 4) {
    const xlen = input[pos] | (input[pos + 1] << 8);
    pos += 2 + xlen;
  }
  if (flags & 8) {
    while (pos < input.length && input[pos] !== 0) pos += 1;
    pos += 1;
  }
  if (flags & 16) {
    while (pos < input.length && input[pos] !== 0) pos += 1;
    pos += 1;
  }
  if (flags & 2) pos += 2;
  return inflateRawSource(input.subarray(pos, input.length - 8));
}
