import pick from "lodash/pick";
import { md5 } from "@/utils/md5";
import {
  baseUrlList,
  lzyumiA,
  lzelo,
  lesoBase,
  czjBase,
  wuwanBase,
  jccBase,
  platform2areaId,
} from "@/utils/area.js";

function md5Sign(signMonth, signDay, signHours, signMinutes, signSeconds) {
  if (signMonth < 10) signMonth = "0" + signMonth;
  if (signDay < 10) signDay = "0" + signDay;
  if (signHours < 10) signHours = "0" + signHours;
  if (signMinutes < 10) signMinutes = "0" + signMinutes;
  if (signSeconds < 10) signSeconds = "0" + signSeconds;
  var singInfoStr =
    "dd" +
    signMonth +
    "o" +
    signDay +
    "u" +
    signHours +
    "d" +
    signMinutes +
    "o" +
    signSeconds +
    "dd";
  return md5(singInfoStr);
}

/**
 * 7 9 14 50 53 33666
 * 
 * lzyumiSign: ca32288c8c5f669622c71e542c59c313
signStr: 7914505333666


lzyumiSign: ca32288c8c5f669622c71e542c59c313
signStr: 7914505333666

lzyumiSign: 72d6af98ea6646b725f101ba01dd6a0e
signStr: 79 15 1 1 33633

lzyumiSign: f2721c70c51b53a91e7c9def4f9247e2
signStr: 79 15 1 2 33633
 * 
 */
export function getSign() {
  const currentDate = new Date(Date.now() - 5000);
  // const currentDate = new Date('2024-07-9 14:50:53')
  let signMonth = currentDate.getMonth() + 1 + "";
  let signDay = currentDate.getDate() + "";
  let signHours = currentDate.getHours() + "";
  let signMinutes = currentDate.getMinutes() + "";
  let signSeconds = currentDate.getSeconds() + "";
  const lzyumiSign = md5Sign(
    signMonth,
    signDay,
    signHours,
    signMinutes,
    signSeconds
  );
  const signStr =
    signMonth +
    signDay +
    signHours +
    signMinutes +
    signSeconds +
    signMonth.length * 3 +
    "" +
    signDay.length * 3 +
    "" +
    signHours.length * 3 +
    "" +
    signMinutes.length * 3 +
    "" +
    signSeconds.length * 3;

  return { lzyumiSign, signStr };
}

export function addUserList(userInfo) {
  const userList = uni.getStorageSync("userList");
  let list = [];
  try {
    list = userList ? JSON.parse(userList) : [];
    const flag = list.some(
      item => item.label === userInfo.label && item.areaId === userInfo.areaId
    );
    if (!flag) {
      list.push(userInfo);
      // 新召唤师默认加入可见名单（仅在名单已初始化时维护）
      const rawVisible = uni.getStorageSync("batchVisibleUserList");
      if (rawVisible) {
        try {
          const visibleList = JSON.parse(rawVisible);
          if (Array.isArray(visibleList) && !visibleList.includes(userInfo.value)) {
            visibleList.push(userInfo.value);
            uni.setStorageSync("batchVisibleUserList", JSON.stringify(visibleList));
          }
        } catch (error) {
          console.log("维护可见名单失败", error);
        }
      }
    }
  } catch (error) {
    list = [userInfo];
  }
  uni.setStorageSync("userList", JSON.stringify(list));
}

export function addSelectedUserList(userInfo) {
  const userList = uni.getStorageSync("selectedUserList");
  let list = [];
  try {
    list = userList ? JSON.parse(userList) : [];
    const flag = list.some(item => item === userInfo);
    if (!flag) {
      list.push(userInfo);
    }
  } catch (error) {
    list = [userInfo];
  }
  uni.setStorageSync("selectedUserList", JSON.stringify(list));
}

export function dataProcessing(data, dataRange, noFilter) {
  const nameInfoNew = data.battleInfo?.nameInfoNew;
  const mapOneInfoList = Array.isArray(data.battleInfo?.mapOneInfoList)
    ? data.battleInfo.mapOneInfoList
    : [];
  const allChaotic = mapOneInfoList.find(v => v.type === "大乱斗");
  const allMatching = mapOneInfoList.find(v => v.type === "经典对局");
  const Ranking = mapOneInfoList.filter(
    v => v.type !== "经典对局" && v.type !== "大乱斗"
  );
  let rankingTotal = 0;
  let rankingWins = 0;
  Ranking.forEach(rank => {
    rankingTotal += rank.total;
    rankingWins += rank.wins;
  });
  const rankingData = {
    wins: rankingWins,
    total: rankingTotal,
    losses: rankingTotal - rankingWins,
    netWin: rankingWins * 2 - rankingTotal,
    rate: rankingTotal ? ((rankingWins / rankingTotal) * 100).toFixed(2) : 0,
  };
  // nameInfoNew 可能不带「#数字」尾标（如只返回「大乱斗一坑四」），直接取 match 结果会抛错
  const pattern1 = /^(.*?)#(\d+)$/;
  const nameMatch = String(nameInfoNew ?? "").match(pattern1);
  const name = nameMatch ? nameMatch[1] : String(nameInfoNew ?? "");
  const tagLine = nameMatch ? nameMatch[2] : "";
  return {
    ...data,
    ...data.battleInfo,
    name,
    tagLine,
    allChaotic,
    allMatching,
    rankingData,
    ...handlerData(data.data, dataRange, data.battleInfo, noFilter),
  };
}

function handlerData(source, dataRange, battleInfo, noFilter) {
  // 第一局的时间
  const titleTime = source[source.length - 1].titleTime;
  const startTime = titleTime.startsWith("20")
    ? titleTime.slice(0, 10)
    : titleTime.slice(0, 5);
  // 列表展示口径：人机、重开局、时长 <180 秒的对局都展示（与地址4~9 一致），
  // 这里只排除无标题的无效数据
  let effectiveCompetition =
    noFilter === "unfilteredRestart"
      ? source.filter(v => v.gameId)
      : source.filter(v => v.title);

  // console.log("有效局", effectiveCompetition);
  if (dataRange?.before) {
    effectiveCompetition = effectiveCompetition.filter(v => {
      const year = new Date().getFullYear();
      const reg = /^\d{2}-\d{2}/;
      const fullDate = reg.test(v.titleTime)
        ? `${year}-${v.titleTime.slice(0, 5)}`
        : v.titleTime.slice(0, 10);
      const CompetitionTime = new Date(fullDate).getTime();
      return (
        CompetitionTime >= new Date(dataRange.before).getTime() &&
        CompetitionTime < new Date(dataRange.after).getTime() + 1000 * 3600 * 24
      );
    });
  }
  // 统计口径：人机 + 重开局 + 时长 <180 秒的对局只展示、不参与统计（与地址4~9 一致）。
  // 旧链路对局没有 gameDuration，时长从 title 的「用时X分Y秒」解析，解析不到视为有效局
  const isRemakeGame = v => String(v?.title ?? "").includes("重开局");
  const isBotGame = v => String(v?.title ?? "").includes("人机");
  const gameDurationOf = v => {
    const match = String(v?.title ?? "").match(/用时(?:(\d+)分)?(\d+)秒/);
    return match ? Number(match[1] || 0) * 60 + Number(match[2]) : NaN;
  };
  const countedCompetition = effectiveCompetition.filter(v => {
    if (!v?.title || isRemakeGame(v) || isBotGame(v)) return false;
    const duration = gameDurationOf(v);
    return !Number.isFinite(duration) || duration > 180;
  });
  // 跳详情页需要的 openId/areaId 对全部对局（含人机、重开局、短局）都要补上
  effectiveCompetition.forEach(v => {
    v.openId = battleInfo.openId;
    v.areaId = battleInfo.areaId;
    v.praise = battleInfo.praise;
  });
  const totalGames = countedCompetition.length;
  let wins = 0;
  let losses = 0;
  let mvp = 0;
  let svp = 0;
  let matchNum = 0;
  let aramNum = 0;
  let rankNum = 0;
  let teamNum = 0;
  let blackoutTimes = 0;
  let twoBlack = 0;
  let threeBlack = 0;
  let fourBlack = 0;
  let fiveBlack = 0;
  let blackoutWins = 0;
  let twoBlackWins = 0;
  let threeBlackWins = 0;
  let fourBlackWins = 0;
  let fiveBlackWins = 0;
  let rate = 0;
  let mvpRate = 0;
  let svpRate = 0;
  let blackMvp = 0;
  let blackSvp = 0;
  let kills = 0;
  let deaths = 0;
  let assists = 0;
  let game_score = 0;
  let avgkills = 0;
  let avgDeaths = 0;
  let avgAssists = 0;
  let avgGame_score = 0;

  const pattern = /\d+\((\d+-\d+-\d+)\)/;
  const pattern1 = /<br>(.+)(?=\()/;
  countedCompetition.forEach(v => {
    const match = v.title?.match(pattern);
    if (match?.length) {
      const k_d_a = match[1];
      const kdaList = k_d_a.split("-");
      kills += Number(kdaList[0]);
      deaths += Number(kdaList[1]);
      assists += Number(kdaList[2]);
    }
    const match1 = v.title?.match(pattern1);
    if (match1?.length) {
      game_score += Number(match1[1]);
    }
    if (v.isWin === 1) {
      wins += 1;
    } else {
      losses += 1;
    }
    if (v.wasMvp) {
      mvp += 1;
    }
    if (v.wasSvp) {
      svp += 1;
    }
    const winSlogan = ["双剑合璧", "桃园三杰", "四大天王", "五子登科"];
    const lossSlogan = ["自行车", "三蹦子", "面包车", "满载SUV"];
    const allSlogan = [...winSlogan, ...lossSlogan];
    if (allSlogan.some(x => v.title.includes(x))) {
      blackoutTimes += 1;
      if (v.isWin === 1) {
        blackoutWins += 1;
      }
      if (v.wasMvp) {
        blackMvp += 1;
      }
      if (v.wasSvp) {
        blackSvp += 1;
      }
      if (v.title.includes("双剑合璧")) {
        twoBlack += 1;
        twoBlackWins += 1;
      }
      if (v.title.includes("自行车")) {
        twoBlack += 1;
      }
      if (v.title.includes("桃园三杰")) {
        threeBlack += 1;
        threeBlackWins += 1;
      }
      if (v.title.includes("三蹦子")) {
        threeBlack += 1;
      }
      if (v.title.includes("四大天王")) {
        fourBlack += 1;
        fourBlackWins += 1;
      }
      if (v.title.includes("面包车")) {
        fourBlack += 1;
      }
      if (v.title.includes("五子登科")) {
        fiveBlack += 1;
        fiveBlackWins += 1;
      }
      if (v.title.includes("满载SUV")) {
        fiveBlack += 1;
      }
    }
  });
  if (totalGames) {
    rate = ((wins / totalGames) * 100).toFixed(2);
    mvpRate = ((mvp / totalGames) * 100).toFixed(2);
    svpRate = ((svp / totalGames) * 100).toFixed(2);
    avgkills = +(kills / totalGames).toFixed(0);
    avgDeaths = +(deaths / totalGames).toFixed(0);
    avgAssists = +(assists / totalGames).toFixed(0);
    avgGame_score = +(game_score / totalGames).toFixed(1);
  }
  const recordData = {
    effectiveCompetition,
    startTime,
    totalGames,
    rate,
    mvpRate,
    svpRate,
    wins,
    losses,
    mvp,
    svp,
    matchNum,
    aramNum,
    rankNum,
    teamNum,
    blackoutTimes,
    twoBlack,
    threeBlack,
    fourBlack,
    fiveBlack,
    blackoutWins,
    twoBlackWins,
    threeBlackWins,
    fourBlackWins,
    fiveBlackWins,
    blackMvp,
    blackSvp,
    avgkills,
    avgDeaths,
    avgAssists,
    avgGame_score,
  };
  return recordData;
}

export function handlerso1Data(source) {
  // console.log("来源", source);
  const passthrough = {
    lolId: source?.lolId ?? source?.baseInfo?.lolId,
    haitunAreaId: source?.haitunAreaId ?? source?.baseInfo?.haitunAreaId,
  };
  // 仅部分链路带 MVP/SVP 标记；无此数据的链路不下发 mvp/svp，避免展示成 0
  const hasMvpData = (source.list ?? []).some(v =>
    (v.participants ?? []).some(p => p?.wasMvp !== undefined)
  );
  let baseInfo = {
    // 翻页时会拿已渲染的 recordData 当 baseInfo 再跑一次（它只有 iconId，
    // 没有 profileIconId），这里必须逐级回退，否则翻页后头像会丢
    iconId:
      source?.baseInfo?.profileIconId ??
      source?.baseInfo?.iconId ??
      source.icon_id,
    name: source.label,
    level: source?.baseInfo?.level,
    mlolgender: source?.baseInfo?.mlolgender,
    mlollatestLocation: source?.baseInfo?.mlollatestLocation,
    career: source?.baseInfo?.career,
    puuid: source?.baseInfo?.puuid,
    privacy: source?.baseInfo?.privacy,
    // 地址4~7 的 serverId 存在 baseInfo.serverId，详情页调接口需用
    serverId: source?.baseInfo?.serverId,
    // 大区名（如「联盟三区」）：地址6 的 preview/profile 会返回；
    // 地址4 的 report.profile.serverName 作为回退，用于卡片顶部大区标签展示
    regionName: source?.baseInfo?.regionName ?? source?.baseInfo?.serverName,
    // 全部段位队列（含未定级/0 场）：地址6/地址4 卡片「排位」区块展示
    rankedQueues: source?.baseInfo?.rankedQueues,
    // 地址4 report.ranked 汇总（历史最高/上赛季段位）
    rankedSummary: source?.baseInfo?.rankedSummary,
    // 地址4 report.analytics 派生的近期英雄/近期队友
    recentChampions: source?.baseInfo?.recentChampions,
    recentTeammates: source?.baseInfo?.recentTeammates,
    lastGameDate: source?.baseInfo?.lastGameDate,
    // 地址4 report 透传的额外数据
    backgroundSkin: source?.baseInfo?.backgroundSkin,
    rating: source?.baseInfo?.rating,
    analytics: source?.baseInfo?.analytics,
    wins: 0,
    losses: 0,
    mvp: hasMvpData ? 0 : undefined,
    svp: hasMvpData ? 0 : undefined,
    healMax: hasMvpData ? 0 : undefined,
    godLike: hasMvpData ? 0 : undefined,
    tripleKills: hasMvpData ? 0 : undefined,
    quadraKills: hasMvpData ? 0 : undefined,
    netVictoryField: 0,
    kills: 0,
    deaths: 0,
    assists: 0,
    totalGames: 0,
    damageMax: 0,
    defenseMax: 0,
    killsMax: 0,
    assistsMax: 0,
    pentaKills: 0,
    nameInfoNew: `${source?.label}#${source.tagLine}`,
    assets: source?.assets,
  };

  // 搜联盟 statistics.summary 派生指标（仅地址4链路提供）
  // 注意：summary 中的统计值是服务端按全量对局算出的，
  // 当存在日期过滤时不能直接使用，需在过滤后的对局上重新计算
  const summary = source?.statistics?.summary;
  const hasDateFilter = Boolean(source.dataRange?.before);
  // summary 已直接给出 MVP/SVP 聚合值时，后续遍历 list 不再重复累加，避免数量翻倍
  let mvpFromSummary = false;
  if (summary) {
    // 有日期过滤时不使用 summary 的全量统计，留给后续遍历过滤后 list 累加/重算
    if (!hasDateFilter) {
      baseInfo.avgDamageShareOfTeam =
        summary.averageDamageDealtToChampionShareOfTeam;
      baseInfo.avgDamageTakenShareOfTeam =
        summary.averageDamageTakenShareOfTeam;
      // analytics 聚合的 MVP/SVP 次数（比遍历 list 更准确）
      if (summary.mvpCount != null) {
        baseInfo.mvp = summary.mvpCount;
        baseInfo.svp = summary.svpCount;
        mvpFromSummary = true;
      }
      // 场均参团率
      if (summary.avgKillParticipation != null) {
        baseInfo.avgKillParticipation = summary.avgKillParticipation;
      }
      // 连胜/连败
      if (summary.currentStreak) {
        baseInfo.currentStreak = summary.currentStreak;
      }
      // 状态趋势
      if (summary.formMomentum) {
        baseInfo.formMomentum = summary.formMomentum;
      }
      // 雷达图
      if (summary.radar) {
        baseInfo.radar = summary.radar;
      }
    } else {
      // 有日期过滤：仅保留 summary 中不受对局范围影响的字段（如有需要可在此补充）
      // mvp/svp/avgKillParticipation/currentStreak/formMomentum/radar/
      // avgDamageShareOfTeam/avgDamageTakenShareOfTeam 全部留给后续重算
    }
  }

  // 战绩是否隐藏
  const publicInfo = source.baseInfo?.privacy === "PUBLIC" ? "公开" : "隐藏";
  // 最后的游戏时间
  const onlineInfo = parseTime(source.baseInfo?.lastGameDate);
  // 最新一局比赛
  const firstGame = source.list[0];
  if (firstGame) {
    const firstYours = firstGame?.participants.find(
      x => x.puuid === source.baseInfo?.puuid
    );
    // 仅当 participant 返回了有效名称时才覆盖，否则保留 source.label
    // （WeGame 摘要模式早期未传入 name，riotIdGameName 为空字符串会导致头像/昵称消失）
    if (firstYours?.riotIdGameName) {
      baseInfo.name = firstYours.riotIdGameName;
    }
    if (firstYours?.riotIdTagline) {
      baseInfo.tagLine = firstYours.riotIdTagline;
    }
    if (firstYours?.riotIdGameName || firstYours?.riotIdTagline) {
      baseInfo.nameInfoNew = `${firstYours?.riotIdGameName || baseInfo.name}#${firstYours?.riotIdTagline || baseInfo.tagLine || ""}`;
    }
    // 第一局的时间
    const gameStartTimestamp =
      source.list[source.list.length - 1].gameStartTimestamp;
    const startTime = parseTime(gameStartTimestamp);
    // 重开局/过短对局：列表照常展示，只是不计入胜负/胜率/组队/表现等统计
    const isRemakeMode = v => String(v?.gameMode || "").trim() === "重开局模式";
    // 列表展示口径：全部对局都展示（含重开局、<180 秒的对局）
    let effectiveCompetition = [...source.list];
    // 按照日期过滤数据
    if (source.dataRange?.before) {
      effectiveCompetition = effectiveCompetition.filter(v => {
        const CompetitionTime = v.gameStartTimestamp;
        return (
          CompetitionTime >=
            new Date(
              `${(source.dataRange?.before || "").split("-").join("/")} 00:00:00`
            ).getTime() &&
          CompetitionTime <
            new Date(
              `${(source.dataRange?.after || "").split("-").join("/")} 00:00:00`
            ).getTime() +
              1000 * 3600 * 24
        );
      });
    }

    // 按照比赛类型过滤数据
    if (source.competitionType === "6") {
      effectiveCompetition = effectiveCompetition.filter(
        v =>
          ![
            31, 32, 33, 34, 35, 36, 52, 800, 801, 810, 820, 1830, 840, 850, 870,
            880, 890,
          ].includes(v.queueId)
      );
    }
    // 统计口径：重开局 + 时长 <180 秒的对局只展示、不参与统计
    const countedCompetition = effectiveCompetition.filter(
      v => !isRemakeMode(v) && (v.gameDuration > 180 || !v.gameDuration)
    );
    // 组队（几黑）统计：同模式同队共同出现 ≥2 场的队友视为组队
    const premadeCoCount = {};
    countedCompetition.forEach(v => {
      const yourIdx = v.participants.findIndex(
        x => x.puuid === source.baseInfo?.puuid
      );
      if (yourIdx === -1) return;
      v.participants.forEach((x, i) => {
        const isYourTeam = (yourIdx < 5 && i < 5) || (yourIdx >= 5 && i >= 5);
        if (x.puuid && x.puuid !== source.baseInfo?.puuid && isYourTeam) {
          const key = `${v.queueId}_${x.puuid}`;
          premadeCoCount[key] = (premadeCoCount[key] || 0) + 1;
        }
      });
    });
    // 你的所有队友和对手
    const yourMatchPlayersList = [];
    const list = effectiveCompetition.map(v => {
      baseInfo.platformId = v.platformId;
      baseInfo.areaId = platform2areaId[v.platformId];
      // 重开局 + 时长 <180 秒（3分钟以下）的对局只展示，不参与任何统计累计
      const counted = !isRemakeMode(v) && (v.gameDuration > 180 || !v.gameDuration);
      const yours = v.participants.find(
        x => x.puuid === source.baseInfo?.puuid
      );
      const yourIndex = v.participants.findIndex(
        x => x.puuid === source.baseInfo?.puuid
      );
      // 只要对局带完整 10 人名单（含 puuid）就能动态推算开黑人数；
      // 地址4 新版 report 的 players[] 有 10 人但只有自己有 KDA/伤害数据
      // 其余 9 人全为 0，荣誉标记（伤害/人头/助攻最高）无意义，才需要另判 hasFullLineup。
      const hasLineup =
        v.participants.length > 1 &&
        v.participants.filter(p => p?.puuid).length >= 2;
      const hasFullLineup =
        hasLineup &&
        v.participants.filter(p => {
          const dmg =
            (Number(p.physicalDamageDealtToChampions) || 0) +
            (Number(p.magicDamageDealtToChampions) || 0) +
            (Number(p.trueDamageDealtToChampions) || 0);
          return dmg > 0;
        }).length >= 2;
      // 本场开黑队友 puuid（口径与列表「N黑」一致：同模式同队共同出现≥2场）
      const premadeTeammatePuuids = hasLineup
        ? v.participants
            .filter((x, i) => {
              const isYourTeam =
                (yourIndex < 5 && i < 5) || (yourIndex >= 5 && i >= 5);
              return (
                x.puuid &&
                x.puuid !== source.baseInfo?.puuid &&
                isYourTeam &&
                (premadeCoCount[`${v.queueId}_${x.puuid}`] || 0) >= 2
              );
            })
            .map(x => x.puuid)
        : [];
      // 本场组队人数（几黑）：自己 + 开黑队友
      const premadeSize = hasLineup ? 1 + premadeTeammatePuuids.length : 0;
      // console.log("你的index", yourIndex);
      const yourMatchPlayers = v.participants
        .map((v, i) => {
          const isYourTeam =
            (yourIndex < 5 && i < 5) || (yourIndex >= 5 && i >= 5);
          return {
            ...v,
            isYourTeam,
            totalGames: 1,
            teamSession: isYourTeam ? 1 : 0,
            teamWins: isYourTeam ? (v.win ? 1 : 0) : 0,
            opponentSession: isYourTeam ? 0 : 1,
            opponentWins: isYourTeam ? 0 : v.win ? 0 : 1,
            totalWins: (isYourTeam && v.win) || (!isYourTeam && !v.win) ? 1 : 0,
          };
        })
        .filter(x => x.puuid !== source.baseInfo?.puuid);
      if (counted) {
        if (yourMatchPlayersList.length) {
          yourMatchPlayers.forEach(v => {
            const has = yourMatchPlayersList.findIndex(x => x.puuid === v.puuid);
            if (has === -1) {
              yourMatchPlayersList.push(v);
            } else {
              yourMatchPlayersList[has].totalGames += 1;
              yourMatchPlayersList[has].totalWins +=
                (v.isYourTeam && v.win) || (!v.isYourTeam && !v.win) ? 1 : 0;
              if (v.isYourTeam) {
                yourMatchPlayersList[has].teamSession += 1;
                yourMatchPlayersList[has].teamWins = v.win
                  ? yourMatchPlayersList[has].teamWins + 1
                  : yourMatchPlayersList[has].teamWins;
              } else {
                yourMatchPlayersList[has].opponentSession += 1;
                yourMatchPlayersList[has].opponentWins = v.win
                  ? yourMatchPlayersList[has].opponentWins
                  : yourMatchPlayersList[has].opponentWins + 1;
              }
            }
          });
        } else {
          yourMatchPlayersList.push(...yourMatchPlayers);
        }
      }
      // console.log(
      //   "你的队友",
      //   yourMatchPlayersList.filter(v => v.totalGames > 1)
      // );

      if (counted) {
        baseInfo = {
          ...baseInfo,
          wins: yours.win ? baseInfo.wins + 1 : baseInfo.wins,
          losses: yours.win ? baseInfo.losses : baseInfo.losses + 1,
          netVictoryField: yours.win
            ? baseInfo.netVictoryField + 1
            : baseInfo.netVictoryField - 1,
          kills: baseInfo.kills + yours.kills,
          deaths: baseInfo.deaths + yours.deaths,
          assists: baseInfo.assists + yours.assists,
          mvp:
            !mvpFromSummary && baseInfo.mvp !== undefined && yours.wasMvp
              ? baseInfo.mvp + 1
              : baseInfo.mvp,
          svp:
            !mvpFromSummary && baseInfo.svp !== undefined && yours.wasSvp
              ? baseInfo.svp + 1
              : baseInfo.svp,
          healMax:
            baseInfo.healMax !== undefined && yours.healMax
              ? baseInfo.healMax + 1
              : baseInfo.healMax,
          godLike:
            baseInfo.godLike !== undefined && yours.godLike
              ? baseInfo.godLike + 1
              : baseInfo.godLike,
          tripleKills:
            baseInfo.tripleKills !== undefined
              ? baseInfo.tripleKills + (Number(yours.tripleKills) || 0)
              : baseInfo.tripleKills,
          quadraKills:
            baseInfo.quadraKills !== undefined
              ? baseInfo.quadraKills + (Number(yours.quadraKills) || 0)
              : baseInfo.quadraKills,
        };
      }
      // 伤害最高index
      let damageMaxIndex = 0;
      // 承伤最高index
      let defenseMaxIndex = 0;
      // 控制得分最高index
      let controlMaxIndex = 0;
      // 人头最多index
      let killsMaxIndex = 0;
      // 助攻最多index
      let assistsMaxIndex = 0;
      const participants = v.participants?.map((x, i) => {
        const perks1 = x.perks?.styles?.[0]?.selections?.[0]?.perk;
        const perks2 = x.perks?.styles?.[1]?.style;
        const damageAll =
          x.physicalDamageDealtToChampions +
          x.magicDamageDealtToChampions +
          x.trueDamageDealtToChampions;
        const bearingInjuries =
          x.physicalDamageTaken + x.magicDamageTaken + x.trueDamageTaken;
        x.damageAll = damageAll;
        if (damageAll > v.participants[damageMaxIndex].damageAll) {
          damageMaxIndex = i;
        }

        x.bearingInjuries = bearingInjuries;
        if (bearingInjuries > v.participants[defenseMaxIndex].bearingInjuries) {
          defenseMaxIndex = i;
        }
        if (
          (Number(x.timeCCingOthers) || 0) >
          (Number(v.participants[controlMaxIndex].timeCCingOthers) || 0)
        ) {
          controlMaxIndex = i;
        }
        if (x.kills > v.participants[killsMaxIndex].kills) {
          killsMaxIndex = i;
        }
        if (x.assists > v.participants[assistsMaxIndex].assists) {
          assistsMaxIndex = i;
        }

        return {
          ...pick(x, [
            "win",
            // 地址7详情页按 puuid 逐玩家查概要补全海克斯（areaId 用于跨区玩家查询）
            "puuid",
            "areaId",
            "teamId",
            "championId",
            "spell1Id",
            "spell2Id",
            "item0",
            "item1",
            "item2",
            "item3",
            "item4",
            "item5",
            "item6",
            "riotIdGameName",
            "riotIdTagline",
            "kills",
            "deaths",
            "assists",
            "pentaKills",
            "timeCCingOthers",
            // 详情页 MVP/SVP 徽章、评分展示
            "wasMvp",
            "wasSvp",
            "score",
            // 详情页补充展示：等级/金币/治疗/参团率
            "champLevel",
            "goldEarned",
            "heal",
            "joinGroupPercent",
            // 概要链路自带的表现标记，直接透传
            "damageMax",
            "defenseMax",
            "killsMax",
            "assistsMax",
            "healMax",
            "godLike",
            "tripleKills",
            "quadraKills",
            "playerAugment1",
            "playerAugment2",
            "playerAugment3",
            "playerAugment4",
            "playerAugment5",
            "playerAugment6",
          ]),
          riotIdGameName: x.riotIdGameName || x.summonerName,
          perks1,
          perks2,
          damageAll,
          bearingInjuries,
        };
      });
      // 只有一名参与者时（概要链路）没有比较意义，不设徽标
      if (hasFullLineup) {
        participants[damageMaxIndex].damageMax = true;
        participants[defenseMaxIndex].defenseMax = true;
        if (
          (Number(v.participants[controlMaxIndex].timeCCingOthers) || 0) > 0
        ) {
          participants[controlMaxIndex].controlMax = true;
        }
        participants[killsMaxIndex].killsMax = true;
        participants[assistsMaxIndex].assistsMax = true;
      }
      const yoursIndex = v.participants.findIndex(
        x => x.puuid === source.baseInfo?.puuid
      );
      const mys = participants[yoursIndex];
      // 所在队伍 5 人的伤害 / 承伤总和（participants 按队伍顺序排列，5 人一组）
      const teamParticipants = participants.slice(
        yoursIndex >= 5 ? 5 : 0,
        yoursIndex >= 5 ? 10 : 5
      );
      const totalDamageAll = teamParticipants.reduce(
        (acc, x) => acc + (Number(x.damageAll) || 0),
        0
      );
      const totalBearingInjuries = teamParticipants.reduce(
        (acc, x) => acc + (Number(x.bearingInjuries) || 0),
        0
      );
      // 地址4 report 只返回自己的输出占比（self.damage.share），
      // 无队友伤害明细；直接透传该百分比，列表「攻」即可显示
      const selfDamageShare = Number(v.self?.damage?.share);
      // 缺队伍伤害数据时（概要链路）置空，列表隐藏「攻/承」
      const damageAllPer =
        hasFullLineup && totalDamageAll
          ? `${(((Number(mys?.damageAll) || 0) / totalDamageAll) * 100).toFixed(
              0
            )}%`
          : Number.isFinite(selfDamageShare) && selfDamageShare > 0
          ? `${selfDamageShare.toFixed(0)}%`
          : "";
      const bearingInjuriesPer =
        hasFullLineup && totalBearingInjuries
          ? `${(
              ((Number(mys?.bearingInjuries) || 0) / totalBearingInjuries) *
              100
            ).toFixed(0)}%`
          : "";
      // 计算总的助攻次数，火盾次数
      if (counted) {
        baseInfo = {
          ...baseInfo,
          damageMax: mys?.damageMax ? baseInfo.damageMax + 1 : baseInfo.damageMax,
          defenseMax: mys?.defenseMax
            ? baseInfo.defenseMax + 1
            : baseInfo.defenseMax,
          killsMax: mys?.killsMax ? baseInfo.killsMax + 1 : baseInfo.killsMax,
          assistsMax: mys?.assistsMax
            ? baseInfo.assistsMax + 1
            : baseInfo.assistsMax,
          pentaKills: mys?.pentaKills + baseInfo.pentaKills,
        };
      }
      return {
        ...pick(v, [
          "gameStartTimestamp",
          "queueId",
          "queueName",
          "gameDuration",
          "platformId",
          // 战绩小助手对局评分（历史列表 KDA 后展示）
          "score",
          // 概要链路详情页按需补查 /api/detail 需要
          "gameId",
          "gameCreation",
          "gameModeId",
          // 部分接口直接返回游戏模式文案（如「重开局模式」），列表直接展示
          "gameMode",
          "championBattleUrl",
          "summaryOnly",
          // 概要来源：public=概要(gameInfo)、official=完整(/api/detail)
          "summarySource",
          // WeGame 提前投降（3分钟重开），列表页用黄色背景区分
          "wasEarlySurrender",
        ]),
        haitunAreaId: v.haitunAreaId ?? source?.haitunAreaId,
        premadeSize,
        // 详情页给开黑队友染色用，与列表「N黑」同一份推算结果
        premadeTeammatePuuids,
        ...pick(yours, [
          "championId",
          "win",
          "kills",
          "deaths",
          "assists",
          "profileIcon",
          "riotIdGameName",
          "riotIdTagline",
          "pentaKills",
          "wasMvp",
          "wasSvp",
          "score",
        ]),
        riotIdGameName: yours.riotIdGameName || yours.summonerName,
        damageMax: mys?.damageMax,
        defenseMax: mys?.defenseMax,
        killsMax: mys?.killsMax,
        assistsMax: mys?.assistsMax,
        healMax: mys?.healMax,
        godLike: mys?.godLike,
        tripleKills: mys?.tripleKills,
        quadraKills: mys?.quadraKills,
        damageAll: mys?.damageAll,
        bearingInjuries: mys?.bearingInjuries,
        damageAllPer,
        bearingInjuriesPer,
        // 地址4 report 透传的标签（三杀/首塔/大乱斗战神/躺赢/妙手回春等）
        tags: v.self?.tags || [],
        // 地址4 report 透传的补刀/视野/金币/参团率
        cs: v.self?.cs || null,
        vision: v.self?.vision || null,
        gold: v.self?.gold || null,
        killParticipation: v.self?.killParticipation != null
          ? Number(v.self.killParticipation)
          : null,
        // 地址4 report 透传的评分详情
        ratingScore: v.self?.rating?.score != null
          ? Number(v.self.rating.score)
          : null,
        augmentIds: [
          yours.playerAugment1,
          yours.playerAugment2,
          yours.playerAugment3,
          yours.playerAugment4,
          yours.playerAugment5,
          yours.playerAugment6,
        ].filter(id => Number(id) > 0),
        participants,
      };
    });
    // 总场次/胜率等统计只算计入的对局（重开局不计）
    baseInfo.totalGames = countedCompetition.length;
    if (baseInfo.totalGames) {
      baseInfo.rate = ((baseInfo.wins / baseInfo.totalGames) * 100).toFixed(2);
      baseInfo.avgkills = +(baseInfo.kills / baseInfo.totalGames).toFixed(0);
      baseInfo.avgDeaths = +(baseInfo.deaths / baseInfo.totalGames).toFixed(0);
      baseInfo.avgAssists = +(baseInfo.assists / baseInfo.totalGames).toFixed(
        0
      );
    }
    // 输出/承伤占比：从 list 中每条记录的 damageAllPer / bearingInjuriesPer
    // 重新计算（排除重开局 + 时长 ≤180 秒的对局），覆盖后端返回的值，
    // 确保口径与列表展示的 damageAllPer 一致
    const _isRemakeForStats = v =>
      String(v?.gameMode || "").trim() === "重开局模式";
    const _countedForStats = list.filter(
      v => !_isRemakeForStats(v) && (v.gameDuration > 180 || !v.gameDuration)
    );
    const _dmgPerValues = _countedForStats
      .map(v => {
        const num = parseFloat(v?.damageAllPer);
        return Number.isFinite(num) ? num : null;
      })
      .filter(v => v !== null);
    const _bearPerValues = _countedForStats
      .map(v => {
        const num = parseFloat(v?.bearingInjuriesPer);
        return Number.isFinite(num) ? num : null;
      })
      .filter(v => v !== null);
    // 有日期过滤时 summary 的全量占比不可信，从过滤后 list 重新计算；
    // 无日期过滤时优先用 summary 的精确值，列表取整值仅在 summary 缺失时兜底
    if (_dmgPerValues.length && (hasDateFilter || !summary?.averageDamageDealtToChampionShareOfTeam)) {
      baseInfo.avgDamageShareOfTeam = +(
        _dmgPerValues.reduce((a, b) => a + b, 0) / _dmgPerValues.length / 100
      ).toFixed(4);
    }
    if (_bearPerValues.length && (hasDateFilter || !summary?.averageDamageTakenShareOfTeam)) {
      baseInfo.avgDamageTakenShareOfTeam = +(
        _bearPerValues.reduce((a, b) => a + b, 0) / _bearPerValues.length / 100
      ).toFixed(4);
    }
    // 有日期过滤时从过滤后 list 重新计算场均参团率
    if (hasDateFilter) {
      const _kpValues = _countedForStats
        .map(v => Number(v?.killParticipation))
        .filter(v => Number.isFinite(v) && v > 0);
      if (_kpValues.length) {
        baseInfo.avgKillParticipation = +(
          _kpValues.reduce((a, b) => a + b, 0) / _kpValues.length
        ).toFixed(2);
      }
    }
    // console.log("新列表", list, baseInfo);
    const match2PlayersList = yourMatchPlayersList
      .filter(v => v.totalGames > 2)
      .sort(
        (a, b) =>
          b.totalWins * 2 - b.totalGames - (a.totalWins * 2 - a.totalGames)
      );
    return {
      ...baseInfo,
      ...passthrough,
      list,
      startTime,
      publicInfo,
      onlineInfo,
      yourMatchPlayersList: match2PlayersList,
    };
  } else {
    return {
      ...baseInfo,
      ...passthrough,
      list: [],
      publicInfo,
      onlineInfo,
    };
  }
}

// 「lol」本地缓存瘦身：只保留列表页（RecordCard/RecordItem）、历史页、详情页实际用到的字段。
// 接口原始报文里的 battleInfo（宣传图/段位历史）、10 局卡片皮肤文案、赛季大段 HTML 等占单条记录约 80% 体积，缓存时丢弃。
const PARTICIPANT_CACHE_FIELDS = [
  "win",
  "puuid",
  "areaId",
  "teamId",
  "championId",
  "spell1Id",
  "spell2Id",
  "item0",
  "item1",
  "item2",
  "item3",
  "item4",
  "item5",
  "item6",
  "riotIdGameName",
  "riotIdTagline",
  "kills",
  "deaths",
  "assists",
  "pentaKills",
  "timeCCingOthers",
  "perks1",
  "perks2",
  // MVP/SVP 徽章、评分
  "wasMvp",
  "wasSvp",
  "score",
  // 详情页补充展示：等级/金币/治疗/参团率
  "champLevel",
  "goldEarned",
  "heal",
  "joinGroupPercent",
  // 海克斯强化（details.vue 详情页按 playerAugment1-6 渲染图标）
  "playerAugment1",
  "playerAugment2",
  "playerAugment3",
  "playerAugment4",
  "playerAugment5",
  "playerAugment6",
  "damageMax",
  "defenseMax",
  "controlMax",
  "killsMax",
  "assistsMax",
  "damageAll",
  "bearingInjuries",
  // 地址4 report 透传的对局标签/补刀/视野/金币/参团率/评分
  "tags",
  "cs",
  "vision",
  "gold",
  "killParticipation",
  "ratingScore",
];

// 旧链路（地址1/2/3，lzyumi 系）单局条目：历史页渲染 + 详情页按 gameId/openId/areaId 重新拉详情
const GAME_CACHE_FIELDS = [
  "gameId",
  "openId",
  "areaId",
  "praise",
  "isWin",
  "wasMvp",
  "wasSvp",
  "championId",
  "titleTime",
  "title",
  "battleTypeStr",
  // 合并行里每局所属账号（详情页顶部昵称/头像展示用）
  "ownerName",
  "ownerIcon",
];

const RECORD_CACHE_FIELDS = [
  // 列表卡片展示（RecordCard/RecordItem）
  "name",
  "nameInfoNew",
  "tagLine",
  "iconId",
  "level",
  // 大区名（地址6 的 preview/profile 返回，历史页头部展示）
  "regionName",
  // 全部段位队列（地址6/地址4，卡片排位区块展示，含未定级）
  "rankedQueues",
  "rankedSummary",
  "recentChampions",
  "recentTeammates",
  "message",
  "messageDetail",
  "publicInfo",
  "onlineInfo",
  "mlolgender",
  "mlollatestLocation",
  "career",
  "totalGames",
  "wins",
  "losses",
  "rate",
  "netVictoryField",
  "kills",
  "deaths",
  "assists",
  "avgkills",
  "avgDeaths",
  "avgAssists",
  "avgGame_score",
  "mvp",
  "svp",
  "healMax",
  "godLike",
  "tripleKills",
  "quadraKills",
  "blackoutTimes",
  "blackoutWins",
  "blackMvp",
  "blackSvp",
  "twoBlack",
  "twoBlackWins",
  "threeBlack",
  "threeBlackWins",
  "fourBlack",
  "fourBlackWins",
  "fiveBlack",
  "fiveBlackWins",
  "allChaotic",
  "allMatching",
  "rankingData",
  "startTime",
  "lastGameDate",
  "damageMax",
  "defenseMax",
  "killsMax",
  "assistsMax",
  "pentaKills",
  "avgDamageShareOfTeam",
  "avgDamageTakenShareOfTeam",
  "avgKillParticipation",
  "currentStreak",
  "formMomentum",
  "radar",
  "backgroundSkin",
  "rating",
  "analytics",
  "assets",
  "yourMatchPlayersList",
  // 排序、合并、重新查询需要
  "label",
  "value",
  "openId",
  "areaId",
  "praise",
  "haitunAreaId",
  "lolId",
  "puuid",
  "serverId",
  // 跳历史页/详情页的链路数据
  "currentGame",
  "curryMap",
  // 地址4/5（搜联盟/峡谷查个分）链路的对局列表只在 record.list 里，历史页/详情页都靠它
  "list",
  // 旧链路历史列表：effectiveCompetition 是 data 去掉无效局的子集，渲染只用它，data 不再入缓存
  "battleInfo",
  "effectiveCompetition",
];

export function trimLolRecordCache(record) {
  if (!record || typeof record !== "object") return record;
  const trimmed = pick(record, RECORD_CACHE_FIELDS);
  if (trimmed.assets) {
    // 资产列表较大，本地缓存只保留数量；打开预览时再按需拉取。
    trimmed.assets = pick(trimmed.assets, [
      "heroes",
      "skins",
      "chromas",
      "source",
    ]);
  }
  if (trimmed.battleInfo) {
    // battleInfo 只留隐藏分查询（openId/areaId）和卡片展示的赛季汇总
    trimmed.battleInfo = {
      openId: trimmed.battleInfo.openId,
      areaId: trimmed.battleInfo.areaId,
      praise: trimmed.battleInfo.praise,
      seasonInfoMap: pick(trimmed.battleInfo.seasonInfoMap || {}, [
        "maxTier",
        "maxQueue",
        "totalGames",
        "totalRate",
      ]),
    };
  }
  if (trimmed.effectiveCompetition) {
    trimmed.effectiveCompetition = trimmed.effectiveCompetition.map(game =>
      pick(game, GAME_CACHE_FIELDS)
    );
  }
  if (trimmed.yourMatchPlayersList) {
    // 队友榜（RecordItem 渲染 + handlerMerge 排序）只用到这几个字段，生成时的参与者整包字段不入缓存
    trimmed.yourMatchPlayersList = trimmed.yourMatchPlayersList.map(player =>
      pick(player, [
        "puuid",
        "riotIdGameName",
        "riotIdTagline",
        "totalGames",
        "totalWins",
        "teamSession",
        "teamWins",
        "opponentSession",
        "opponentWins",
      ])
    );
  }
  if (trimmed.list) {
    trimmed.list = trimmed.list.map(game => ({
      ...game,
      participants: game.participants?.map(p =>
        pick(p, PARTICIPANT_CACHE_FIELDS)
      ),
    }));
  }
  return trimmed;
}

// URL 里的名字可能被多次 encode（历史里出现过 %2523 这种双重编码），这里循环解到底
export function safeDecodeName(value) {
  let name = String(value ?? "");
  for (let i = 0; i < 3 && /%[0-9a-fA-F]{2}/.test(name); i++) {
    try {
      name = decodeURIComponent(name);
    } catch (error) {
      break;
    }
  }
  return name;
}

// 按 nameInfoNew 从「lol」本地缓存恢复战绩记录（H5 刷新后 pinia 数据丢失时的兜底）
export function restoreLolRecord(nameInfoNew) {
  if (!nameInfoNew) return null;
  const target = safeDecodeName(nameInfoNew).trim().toLowerCase();
  if (!target) return null;
  try {
    const raw = uni.getStorageSync("lol");
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return null;
    return (
      list.find(
        v =>
          safeDecodeName(v?.nameInfoNew).trim().toLowerCase() === target
      ) || null
    );
  } catch (error) {
    console.log("恢复战绩缓存失败", error);
    return null;
  }
}

// 查询耗时格式化：毫秒 → "x秒"（不足10秒保留一位小数，超过10秒取整）
export function formatQueryElapsed(ms) {
  const seconds = ms / 1000;
  if (seconds >= 10) return `${Math.round(seconds)}秒`;
  return `${parseFloat(seconds.toFixed(1))}秒`;
}

// 合并后给每条对局标记「这局实际是哪个账号打的」（昵称 + 头像），
// 详情页顶部的昵称/头像按它展示，避免合并行里 source 账号的对局显示成 target 的信息
function markGameOwner(list, owner) {
  if (!Array.isArray(list)) return list;
  const ownerName = owner?.nameInfoNew;
  if (!ownerName) return list;
  const ownerIcon = owner?.profileIcon ?? owner?.iconId;
  return list.map(game =>
    game?.ownerName
      ? game
      : { ...game, ownerName, ownerIcon: game?.ownerIcon ?? ownerIcon }
  );
}

export function handlerMerge(source) {
  const mergeListStr = uni.getStorageSync("mergeList");
  let mergeList = [];
  try {
    if (mergeListStr && Array.isArray(JSON.parse(mergeListStr))) {
      mergeList = JSON.parse(mergeListStr);
    }
  } catch (error) {
    console.log("合并数据有问题", error);
  }
  // 关闭开关的合并行不参与合并（旧数据无 enabled 字段视为开启）
  mergeList = mergeList.filter(x => x.enabled !== false);
  if (!mergeList.length) {
    return source;
  }
  console.log("即将合并", source);

  const newList = source
    .map(v => {
      let newTarget = v;
      const mergeSingleArr = mergeList.filter(x => x.target === v.value);
      if (mergeSingleArr?.length) {
        mergeSingleArr.forEach(mergeSingle => {
          const sourceOne = source.find(y => y.value === mergeSingle.source);
          if (sourceOne) {
            newTarget = {
              ...newTarget,
              onlineInfo:
                newTarget.onlineInfo > sourceOne.onlineInfo
                  ? newTarget.onlineInfo
                  : sourceOne.onlineInfo,
              lastGameDate:
                newTarget.lastGameDate > sourceOne.lastGameDate
                  ? newTarget.lastGameDate
                  : sourceOne.lastGameDate,
              currentGame: newTarget.currentGame?.gameName
                ? newTarget.currentGame
                : sourceOne.currentGame,
              wins: newTarget.wins + sourceOne.wins,
              losses: newTarget.losses + sourceOne.losses,
              netVictoryField:
                newTarget.netVictoryField + sourceOne.netVictoryField,
              kills: newTarget.kills + sourceOne.kills,
              deaths: newTarget.deaths + sourceOne.deaths,
              assists: newTarget.assists + sourceOne.assists,
              // 部分链路（无 MVP/SVP 数据）字段为 undefined，两边都无数据时保持 undefined 以隐藏展示
              mvp:
                newTarget.mvp === undefined && sourceOne.mvp === undefined
                  ? undefined
                  : (Number(newTarget.mvp) || 0) +
                    (Number(sourceOne.mvp) || 0),
              svp:
                newTarget.svp === undefined && sourceOne.svp === undefined
                  ? undefined
                  : (Number(newTarget.svp) || 0) +
                    (Number(sourceOne.svp) || 0),
              totalGames: newTarget.totalGames + sourceOne.totalGames,
              startTime:
                newTarget.startTime > sourceOne.startTime
                  ? newTarget.startTime
                  : sourceOne.startTime,
              damageMax: newTarget.damageMax + sourceOne.damageMax,
              defenseMax: newTarget.defenseMax + sourceOne.defenseMax,
              killsMax: newTarget.killsMax + sourceOne.killsMax,
              assistsMax: newTarget.assistsMax + sourceOne.assistsMax,
              pentaKills: newTarget.pentaKills + sourceOne.pentaKills,
              yourMatchPlayersList: [
                ...(newTarget.yourMatchPlayersList ?? []),
                ...(sourceOne.yourMatchPlayersList ?? []),
              ].sort(
                (a, b) =>
                  b.totalWins * 2 -
                  b.totalGames -
                  (a.totalWins * 2 - a.totalGames)
              ),
              list: [
                ...markGameOwner(newTarget.list, newTarget),
                ...markGameOwner(sourceOne.list, sourceOne),
              ],
            };
          }
        });
        newTarget = {
          ...newTarget,
          rate: ((newTarget.wins / newTarget.totalGames) * 100).toFixed(2),
          avgkills: +(newTarget.kills / newTarget.totalGames).toFixed(0),
          avgDeaths: +(newTarget.deaths / newTarget.totalGames).toFixed(0),
          avgAssists: +(newTarget.assists / newTarget.totalGames).toFixed(0),
        };
        // 合并后重新计算输出/承伤占比：从 list 中每条记录的 damageAllPer / bearingInjuriesPer
        // 提取百分比值，按所有有效局数求和再取平均（与 handlerso1Data 的 counted 口径一致：
        // 排除重开局 + 时长 ≤180 秒的对局）
        const isRemakeForMerge = v =>
          String(v?.gameMode || "").trim() === "重开局模式";
        const countedForMerge = newTarget.list.filter(
          v => !isRemakeForMerge(v) && (v.gameDuration > 180 || !v.gameDuration)
        );
        const perValues = countedForMerge
          .map(v => {
            const num = parseFloat(v?.damageAllPer);
            return Number.isFinite(num) ? num : null;
          })
          .filter(v => v !== null);
        const bearValues = countedForMerge
          .map(v => {
            const num = parseFloat(v?.bearingInjuriesPer);
            return Number.isFinite(num) ? num : null;
          })
          .filter(v => v !== null);
        if (perValues.length) {
          newTarget.avgDamageShareOfTeam = +(
            perValues.reduce((a, b) => a + b, 0) / perValues.length / 100
          ).toFixed(4);
        }
        if (bearValues.length) {
          newTarget.avgDamageTakenShareOfTeam = +(
            bearValues.reduce((a, b) => a + b, 0) / bearValues.length / 100
          ).toFixed(4);
        }
        const list = newTarget.list.sort(
          (a, b) => b.gameStartTimestamp - a.gameStartTimestamp
        );
        newTarget.list = list;
      }
      return newTarget;
    })
    .filter(v => !mergeList.map(x => x.source).includes(v.value));
  return newList;
}

export function handlerMergeOld(source) {
  const mergeListStr = uni.getStorageSync("mergeList");
  let mergeList = [];
  try {
    if (mergeListStr && Array.isArray(JSON.parse(mergeListStr))) {
      mergeList = JSON.parse(mergeListStr);
    }
  } catch (error) {
    console.log("合并数据有问题", error);
  }
  // 关闭开关的合并行不参与合并（旧数据无 enabled 字段视为开启）
  mergeList = mergeList.filter(x => x.enabled !== false);
  if (!mergeList.length) {
    return source;
  }
  console.log("即将合并", source);

  const newList = source
    .map(v => {
      let newTarget = v;
      const mergeSingleArr = mergeList.filter(x => x.target === v.value);
      if (mergeSingleArr?.length) {
        mergeSingleArr.forEach(mergeSingle => {
          const sourceOne = source.find(y => y.value === mergeSingle.source);
          if (sourceOne) {
            newTarget = {
              ...newTarget,
              onlineInfo:
                newTarget.onlineInfo > sourceOne.onlineInfo
                  ? newTarget.onlineInfo
                  : sourceOne.onlineInfo,
              curryMap: newTarget.curryMap ?? sourceOne.curryMap,
              wins: newTarget.wins + sourceOne.wins,
              losses: newTarget.losses + sourceOne.losses,
              blackoutWins: newTarget.blackoutWins + sourceOne.blackoutWins,
              blackoutTimes: newTarget.blackoutTimes + sourceOne.blackoutTimes,
              blackMvp: newTarget.blackMvp + sourceOne.blackMvp,
              blackSvp: newTarget.blackSvp + sourceOne.blackSvp,
              totalGames: newTarget.totalGames + sourceOne.totalGames,
              // 新链路（地址4-6）行没有 mvp/svp 字段，|| 0 避免 NaN
              mvp: (newTarget.mvp || 0) + (sourceOne.mvp || 0),
              svp: (newTarget.svp || 0) + (sourceOne.svp || 0),
              twoBlackWins: newTarget.twoBlackWins + sourceOne.twoBlackWins,
              twoBlack: newTarget.twoBlack + sourceOne.twoBlack,
              threeBlackWins:
                newTarget.threeBlackWins + sourceOne.threeBlackWins,
              threeBlack: newTarget.threeBlack + sourceOne.threeBlack,
              fourBlackWins: newTarget.fourBlackWins + sourceOne.fourBlackWins,
              fourBlack: newTarget.fourBlack + sourceOne.fourBlack,
              fiveBlackWins: newTarget.fiveBlackWins + sourceOne.fiveBlackWins,
              fiveBlack: newTarget.fiveBlack + sourceOne.fiveBlack,
              startTime:
                newTarget.startTime > sourceOne.startTime
                  ? newTarget.startTime
                  : sourceOne.startTime,
              data: [
                ...markGameOwner(newTarget.data, newTarget),
                ...markGameOwner(sourceOne.data, sourceOne),
              ],
              effectiveCompetition: [
                ...markGameOwner(
                  newTarget.effectiveCompetition,
                  newTarget
                ),
                ...markGameOwner(sourceOne.effectiveCompetition, sourceOne),
              ],
            };
          }
        });
        newTarget = {
          ...newTarget,
          rate: ((newTarget.wins / newTarget.totalGames) * 100).toFixed(2),
        };
        const effectiveCompetition = newTarget.effectiveCompetition.sort(
          (a, b) => {
            if (b.titleTime > a.titleTime) {
              return 1;
            } else {
              return -1;
            }
          }
        );
        newTarget.effectiveCompetition = effectiveCompetition;
      }
      return newTarget;
    })
    .filter(v => !mergeList.map(x => x.source).includes(v.value));
  return newList;
}

export function getBaseUrl() {
  const idx = getVisibleBaseUrlIndex();
  const baseUrl = baseUrlList?.[idx]?.value ?? lzyumiA;
  // 地址4/地址5 分别是搜联盟、峡谷查个分地址，不提供 lzyumi 接口，回退用地址1
  // 地址6（吾玩战绩 cha.lolcha.cn）走 /api/summoner/*，同样不提供 lzyumi 接口，回退用地址1
  // 地址7（绩查查）走 /api/league/*，同样不提供 lzyumi 接口
  return (
    baseUrl === lesoBase ||
    baseUrl === czjBase ||
    baseUrl === wuwanBase ||
    baseUrl === jccBase
  )
    ? lzyumiA
    : baseUrl;
}

/**
 * 当前环境实际生效的接口地址下标。
 *
 * 设置页「接口地址」下拉里，部分地址按平台/环境隐藏了（见 utils/area.js 的 hidden 标记）：
 * - 地址6：微信小程序端不可见
 * - 地址5：正式打包的 H5 不可见
 *
 * 但存储里可能还留着旧下标（例如之前选过被删除的地址），
 * 这里统一回退到默认地址1并顺手修正 storage，
 * 避免线上继续悄悄走被隐藏的线路。
 */
// 默认接口地址下标：回退到 0（地址1）
const DEFAULT_BASE_INDEX = 0;

export function getVisibleBaseUrlIndex() {
  const raw = uni.getStorageSync("baseUrl");
  // storage 为空（用户从未选过地址）→ 使用默认地址1
  if (raw === "" || raw === undefined || raw === null) {
    return DEFAULT_BASE_INDEX;
  }
  const idx = Number(raw);
  const item = baseUrlList?.[idx];
  if (!item) return DEFAULT_BASE_INDEX;
  if (!item.hidden) return idx;
  // 当前地址在环境里被隐藏，回退到默认地址并修正 storage
  try {
    uni.setStorageSync("baseUrl", String(DEFAULT_BASE_INDEX));
  } catch (error) {
    /* ignore */
  }
  return DEFAULT_BASE_INDEX;
}

/** 新链路地址（4~7）统一走各自的 Full 适配器，不走老 lzyumi 接口 */
export function isNewChainBase(name) {
  return (
    name === "地址4" ||
    name === "地址5" ||
    name === "地址6" ||
    name === "地址7"
  );
}

// 接口地址名称（统一取设置页 baseUrl 下标，默认「地址1」）
export function getBatchBaseUrlName() {
  return baseUrlList?.[getVisibleBaseUrlIndex()]?.name ?? "地址1";
}

// 一次性迁移：2026-12-06 接口地址重排（原地址5→地址3、原地址3→地址4、原地址4→地址5），
// 存储的 baseUrl 是下标字符串，重排后不迁移会指向错误地址。旧下标 → 新下标：
// 0→0（地址1）、1→1（地址2）、2→3（搜联盟）、3→4（峡谷查个分）、4→2（2025）
export function migrateBaseUrlIndex() {
  const MIGRATED_KEY = "baseUrlMigratedV2";
  if (uni.getStorageSync(MIGRATED_KEY)) return;
  const raw = uni.getStorageSync("baseUrl");
  // 没存过（默认地址1）或已是新编号的直接打标记
  if (raw !== "" && raw !== undefined && raw !== null) {
    const map = { 0: "0", 1: "1", 2: "3", 3: "4", 4: "2" };
    const next = map[Number(raw)];
    if (next !== undefined) {
      uni.setStorageSync("baseUrl", next);
    }
  }
  uni.setStorageSync(MIGRATED_KEY, "1");
}

// 日期格式化
export function parseTime(time, pattern) {
  if (arguments.length === 0 || !time) {
    return null;
  }
  const format = pattern || "{y}-{m}-{d} {h}:{i}:{s}";
  let date;
  if (typeof time === "object") {
    date = time;
  } else {
    if (typeof time === "string" && /^[0-9]+$/.test(time)) {
      time = parseInt(time);
    } else if (typeof time === "string") {
      time = time
        .replace(new RegExp(/-/gm), "/")
        .replace("T", " ")
        .replace(new RegExp(/\.[\d]{3}/gm), "");
    }
    if (typeof time === "number" && time.toString().length === 10) {
      time = time * 1000;
    }
    date = new Date(time);
  }
  const formatObj = {
    y: date.getFullYear(),
    m: date.getMonth() + 1,
    d: date.getDate(),
    h: date.getHours(),
    i: date.getMinutes(),
    s: date.getSeconds(),
    a: date.getDay(),
  };
  const time_str = format.replace(/{(y|m|d|h|i|s|a)+}/g, (result, key) => {
    let value = formatObj[key];
    // Note: getDay() returns 0 on Sunday
    if (key === "a") {
      return ["日", "一", "二", "三", "四", "五", "六"][value];
    }
    if (result.length > 0 && value < 10) {
      value = "0" + value;
    }
    return value || 0;
  });
  return time_str;
}

export function secondsToHms(seconds) {
  if (seconds === 0) return "0s";

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;

  const parts = [];
  if (hours > 0) parts.push(hours + "时");
  if (minutes > 0) parts.push(minutes + "分");
  if (secs > 0) parts.push(secs + "秒");

  return parts.join("");
}

export function timePassed(timer) {
  const timestamp = Date.now() - timer;
  const minutes = timestamp / (1000 * 60);
  // 取整
  const roundedMinutes = Math.floor(minutes);
  return roundedMinutes;
}

export function getGuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
    var r = (Math.random() * 16) | 0,
      v = c == "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function navigateToWithLimit(options) {
  // 获取当前页面栈
  const pages = getCurrentPages();

  // 判断页面栈长度是否超过10
  if (pages.length >= 9) {
    // 关闭最旧的页面
    uni.navigateBack({
      delta: pages.length - 1, // 返回的层级数，返回到最旧的页面
      success() {
        // 跳转到新页面
        uni.navigateTo({
          ...options,
          success() {
            // console.log("跳转成功");
          },
          fail(err) {
            console.error("跳转失败", err);
          },
        });
      },
      fail(err) {
        console.error("返回失败", err);
      },
    });
  } else {
    // 页面栈长度未超过10，直接跳转到新页面
    uni.navigateTo({
      ...options,
      success() {
        // console.log("跳转成功");
      },
      fail(err) {
        console.error("跳转失败", err);
      },
    });
  }
}

export function yundingDataProcessing(source) {
  const nameInfoNew = source.battleInfo.nameInfoNew;
  const mapOneInfoList = source.battleInfo.mapOneInfoList;
  // 部分云顶接口（如地址3 部分账号）不返回 mapOneInfoList，只给头像/等级等基础信息，
  // 直接遍历会抛 TypeError，这里兜底为空数组，并让排位统计在无该字段时整体隐藏
  const Ranking = Array.isArray(mapOneInfoList) ? mapOneInfoList : [];
  let rankingTotal = 0;
  let rankingWins = 0;
  Ranking.forEach(rank => {
    rankingTotal += rank.total;
    rankingWins += rank.wins;
  });
  const rankingData = {
    wins: rankingWins,
    total: rankingTotal,
    losses: rankingTotal - rankingWins,
    netWin: rankingWins * 2 - rankingTotal,
    rate: Array.isArray(mapOneInfoList)
      ? rankingTotal
        ? ((rankingWins / rankingTotal) * 100).toFixed(2)
        : 0
      : undefined,
  };
  // nameInfoNew 可能不带「#数字」尾标，直接取 match 结果会抛错
  const pattern1 = /^(.*?)#(\d+)$/;
  const nameMatch = String(nameInfoNew ?? "").match(pattern1);
  const name = nameMatch ? nameMatch[1] : String(nameInfoNew ?? "");
  const tagLine = nameMatch ? nameMatch[2] : "";
  let data = source.data;
  let totalGames = data?.length;
  // 第一局的时间
  const titleTime = data[data.length - 1].end_time;
  let startTime = parseTime(`${titleTime}000`, "{m}-{d} {h}:{i}");
  // 最后一局的时间
  const titleLastTime = data[0].end_time;
  let endTime = parseTime(`${titleLastTime}000`, "{m}-{d} {h}:{i}");
  if (data?.[0]?.titleTime) {
    totalGames = undefined;
    startTime = undefined;
    endTime = undefined;
    data = [];
  }
  return {
    ...source,
    ...source.battleInfo,
    name,
    tagLine,
    totalGames,
    startTime,
    endTime,
    data,
  };
}

export function getScore(score) {
  if (score == 1) {
    return "SSS";
  } else if (score == 2) {
    return "SS";
  } else if (score == 3) {
    return "S";
  } else if (score == 4) {
    return "A";
  } else if (score == 5) {
    return "B";
  } else if (score == 6) {
    return "C";
  } else if (score == 7) {
    return "D";
  } else {
    return "S";
  }
}

export function getRanking(ranking) {
  if (ranking == 1) {
    return "一";
  } else if (ranking == 2) {
    return "二";
  } else if (ranking == 3) {
    return "三";
  } else if (ranking == 4) {
    return "四";
  } else if (ranking == 5) {
    return "五";
  } else if (ranking == 6) {
    return "六";
  } else if (ranking == 7) {
    return "七";
  } else if (ranking == 8) {
    return "八";
  } else {
    return "零";
  }
}

// 翻译几黑
export function replaceStrings(str) {
  // 定义替换规则数组，按长度从长到短排序避免部分匹配问题
  const replacements = [
    { search: "满载SUV", replace: "五黑" },
    { search: "五子登科", replace: "五黑" },
    { search: "四大天王", replace: "四黑" },
    { search: "面包车", replace: "四黑" },
    { search: "三蹦子", replace: "三黑" },
    { search: "桃园三杰", replace: "三黑" },
    { search: "自行车", replace: "二黑" },
    { search: "双剑合璧", replace: "二黑" },
    { search: "独轮车", replace: "单排" },
    { search: "独闯天涯", replace: "单排" },
    { search: "满堂彩", replace: "五黑之上" },
    { search: "全军出击", replace: "五黑之上" },
  ];

  let result = str;
  // 遍历替换规则进行替换
  replacements.forEach(item => {
    result = result.replace(item.search, item.replace);
  });
  // 清理 <spsmark> 等非标准 HTML 标签，保留 <br> 换行标签，
  // 避免安卓 app rich-text / v-html 渲染报错
  result = result.replace(/<(?!\/?br\b)[^>]+>/gi, "");
  return result;
}

// 接口详情包含 div/img/自定义标签，App 端直接 v-html 容易不显示。
// 仅保留文字、换行和 br，避免 Android WebView 解析不完整。
export function normalizeRecordHtml(value) {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value)
    .replace(/\r\n?/g, "\n")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, "")
    .replace(/<input\b[^>]*\/?>/gi, "")
    .replace(/<today\b[^>]*>[\s\S]*?<\/today\s*>/gi, "")
    .replace(/<img\b[^>]*\/?>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<div\b[^>]*>/gi, "\n")
    .replace(/<\/div\s*>/gi, "\n")
    .replace(/<\/(?:p|section|article|header|footer|li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;|&#160;|&#xa0;/gi, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .replace(/\n/g, "<br>");
}

/**
 * 简单地把所有 <xxx> 格式的标签替换为空字符串。
 * 用于清理接口返回文本中的 <spsmark>、<br> 等标签，
 * 避免在安卓 app 的 rich-text / text 组件中渲染报错。
 */
export function stripAllTags(str) {
  if (str === null || str === undefined) return "";
  return String(str).replace(/<[^>]+>/g, "");
}
