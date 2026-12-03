/**
 * 吾玩战绩小程序的请求信封加解密（mini-aes-v2）
 *
 * 小程序端用 AES-128-GCM 把请求体包成：
 *   { __d: "mini-aes-v2", v: 2, c: 1, p: base64(ciphertext + tag) }
 * 响应也可能是同样格式的信封，需要按同一密钥解开。
 *
 * 微信小程序 JSCore 没有 WebCrypto，所以这里用纯 JS 实现 AES-GCM，
 * 与官方小程序包里的实现保持一致（密钥/IV/计数器/GHASH 完全相同）。
 */

export const MINI_ENVELOPE = "mini-aes-v2";
export const MINI_ENVELOPE_V3 = "mini-aes-v3";

// 小程序内置密钥（登录成功后服务端会下发 v3 动态密钥，这里先用内置 v2）
export const BUILTIN_MINI_KEY = {
  encryptKey: "22W/MZv7c3VP9SI0Wuo3GA==",
  iv: "9viwFHE/7KQMzCfe",
  version: 2,
};

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const B64_LOOKUP = {};
for (let i = 0; i < B64_CHARS.length; i += 1) B64_LOOKUP[B64_CHARS[i]] = i;

function bytesToBase64(bytes) {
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

function base64ToBytes(str) {
  const clean = String(str || "")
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

function utf8ToBytes(str) {
  const text = String(str || "");
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text);
  const out = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = ((code - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (code < 0x80) out.push(code);
    else if (code < 0x800) out.push(0xc0 | (code >> 6), 0x80 | (code & 63));
    else if (code < 0x10000) {
      out.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 63),
        0x80 | (code & 63)
      );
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

function bytesToUtf8(bytes) {
  if (typeof TextDecoder !== "undefined") return new TextDecoder().decode(bytes);
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    let code;
    if (b < 0x80) {
      code = b;
      i += 1;
    } else if (b < 0xe0) {
      code = ((b & 31) << 6) | (bytes[i + 1] & 63);
      i += 2;
    } else if (b < 0xf0) {
      code = ((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63);
      i += 3;
    } else {
      code =
        ((b & 7) << 18) |
        ((bytes[i + 1] & 63) << 12) |
        ((bytes[i + 2] & 63) << 6) |
        (bytes[i + 3] & 63);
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

const RCON = [0, 1, 2, 4, 8, 16, 32, 64, 128, 27, 54];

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

const SBOX = new Uint8Array(256);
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
      temp = temp.map(v => SBOX[v]);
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
  const addRoundKey = round => {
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
  const feed = chunk => {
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

function gcmCrypt(keyBytes, ivBytes, input, decrypt) {
  const w = expandKey(keyBytes);
  const counter = new Uint8Array(16);
  counter.set(ivBytes);
  counter[12] = 0;
  counter[13] = 0;
  counter[14] = 0;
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
  const s = ghash(h, new Uint8Array(0), decrypt ? input : out);
  const j0 = new Uint8Array(16);
  j0.set(ivBytes);
  j0[12] = 0;
  j0[13] = 0;
  j0[14] = 0;
  j0[15] = 1;
  const tag = encryptBlock(j0, w).map((v, i) => v ^ s[i]);
  return { out, tag };
}

export function aesGcmEncrypt(payload, keyInfo = BUILTIN_MINI_KEY) {
  const keyBytes = base64ToBytes(keyInfo.encryptKey);
  const ivBytes = base64ToBytes(keyInfo.iv);
  if (![16, 24, 32].includes(keyBytes.length) || ivBytes.length !== 12) {
    throw new Error("加密密钥格式非法");
  }
  const { out, tag } = gcmCrypt(
    keyBytes,
    ivBytes,
    utf8ToBytes(JSON.stringify(payload ?? {})),
    false
  );
  const packed = new Uint8Array(out.length + tag.length);
  packed.set(out, 0);
  packed.set(tag, out.length);
  return bytesToBase64(packed);
}

export function aesGcmDecrypt(packedBase64, keyInfo = BUILTIN_MINI_KEY) {
  const keyBytes = base64ToBytes(keyInfo.encryptKey);
  const ivBytes = base64ToBytes(keyInfo.iv);
  const packed = base64ToBytes(packedBase64);
  if (![16, 24, 32].includes(keyBytes.length) || ivBytes.length !== 12 || packed.length < 16) {
    throw new Error("响应密文格式非法");
  }
  const cipherBytes = packed.subarray(0, packed.length - 16);
  const tagBytes = packed.subarray(packed.length - 16);
  const { out, tag } = gcmCrypt(keyBytes, ivBytes, cipherBytes, true);
  let diff = 0;
  for (let i = 0; i < 16; i += 1) diff |= tag[i] ^ tagBytes[i];
  if (diff !== 0) throw new Error("GCM 认证失败");
  return JSON.parse(bytesToUtf8(out));
}

export function createMiniEnvelope(data, keyInfo = BUILTIN_MINI_KEY) {
  return {
    __d: keyInfo.version === 3 ? MINI_ENVELOPE_V3 : MINI_ENVELOPE,
    v: keyInfo.version,
    c: 1,
    p: aesGcmEncrypt(data, keyInfo),
  };
}

export function parseMiniEnvelope(payload, keyInfo = BUILTIN_MINI_KEY) {
  if (!payload || ![MINI_ENVELOPE, MINI_ENVELOPE_V3].includes(payload.__d)) {
    return { plain: true, data: payload };
  }
  if (Number(payload.v) !== Number(keyInfo.version)) {
    return { plain: false, mismatch: true, data: null };
  }
  return { plain: false, data: aesGcmDecrypt(payload.p, keyInfo) };
}
