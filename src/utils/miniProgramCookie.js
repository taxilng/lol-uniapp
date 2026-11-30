const COOKIE_ATTRIBUTE_NAMES = new Set([
  "domain",
  "expires",
  "httponly",
  "max-age",
  "path",
  "priority",
  "samesite",
  "secure",
]);

function getResponseHeader(headers, headerName) {
  if (!headers) return "";
  const target = headerName.toLowerCase();
  const key = Object.keys(headers).find(name => name.toLowerCase() === target);
  return key ? headers[key] : "";
}

function extractCookiePair(setCookie) {
  const values = Array.isArray(setCookie) ? setCookie : [setCookie];
  const pairs = [];

  values.filter(Boolean).forEach(value => {
    // Response headers may join multiple Set-Cookie values with commas.
    String(value)
      .split(",")
      .forEach(part => {
        const pair = part.split(";")[0].trim();
        const separator = pair.indexOf("=");
        if (separator <= 0) return;
        const name = pair.slice(0, separator).trim();
        const cookieValue = pair.slice(separator + 1).trim();
        if (!name || COOKIE_ATTRIBUTE_NAMES.has(name.toLowerCase())) return;
        pairs.push(`${name}=${cookieValue}`);
      });
  });

  return [...new Set(pairs)].join("; ");
}

// 微信小程序不会自动维护 uni.request 的会话 Cookie，需要手动持久化并回传。
export function getMiniProgramSessionCookie(storageKey) {
  let cookie = "";
  // #ifdef MP-WEIXIN
  cookie = String(uni.getStorageSync(storageKey) || "").trim();
  // #endif
  return cookie;
}

export function saveMiniProgramSessionCookie(storageKey, headers, cookies) {
  // #ifdef MP-WEIXIN
  const setCookie = getResponseHeader(headers, "set-cookie");
  const cookie = extractCookiePair(
    []
      .concat(setCookie || [])
      .concat(Array.isArray(cookies) ? cookies : cookies ? [cookies] : [])
  );
  if (cookie) {
    uni.setStorageSync(storageKey, cookie);
  }
  // #endif
}

export function clearMiniProgramSessionCookie(storageKey) {
  // #ifdef MP-WEIXIN
  uni.removeStorageSync(storageKey);
  // #endif
}
