// 探测地址7（haitun）gameLists 概要里的时间戳单位
const crypto = require("crypto");

const APPKEY = "888666";
const SECRET = "4e88520557f25a576452459f0738fe89";
const BASE = "https://lol.haitun.run";

function sign(params) {
  const keys = Object.keys(params)
    .filter(k => k !== "sign")
    .sort();
  const SECRET = "4e88520557f25a576452459f0738fe89";
  const raw =
    SECRET + keys.map(key => key + params[key]).join("") + SECRET;
  return crypto.createHash("md5").update(raw, "utf8").digest("hex").toUpperCase();
}

async function post(path, params, token) {
  const payload = { ...params, appkey: APPKEY, sign: sign(params) };
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "lang": "zh-Hans",
      ...(token ? { token } : {}),
    },
    body: JSON.stringify(payload),
  });
  return res.json();
}

(async () => {
  // 1. 登录公共账号
  const login = await post("/rest/loginByName", {
    mobile: "19954233437",
    password: "G12345678",
    phoneRegionIndex: "0",
  });
  const token = login?.data?.token || login?.token;
  console.log("登录:", login?.code, token ? "token ok" : JSON.stringify(login).slice(0, 200));

  // 2. 查一个玩家的战绩列表概要
  const lists = await post(
    "/rest/gameLists",
    { name: "疗", puuid: "", region: "cn", mode: "all", page: "1", areaId: "1", lolId: "" },
    token
  );
  const list = lists?.data;
  if (!Array.isArray(list)) {
    console.log("gameLists 返回:", JSON.stringify(lists).slice(0, 500));
    return;
  }
  console.log("共", list.length, "场概要");
  list.slice(0, 5).forEach(s => {
    console.log({
      gameId: s.gameId,
      gameCreation: s.gameCreation,
      gameCreationDate: s.gameCreation ? new Date(Number(s.gameCreation)).toISOString() : null,
      gameStartTimestamp: s.gameStartTimestamp,
      gameDuration: s.gameDuration,
      queueId: s.queueId,
      updateTime: s.updateTime,
    });
  });
})();
