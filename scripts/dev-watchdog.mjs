// 本地开发服务看门狗：每 15 秒检查 5173 / 3100，掉线自动拉起（稳定模式）
// 由 Windows 计划任务 "lol-dev-watchdog" 常驻运行，与 start-dev.sh 手动启停互不冲突：
//   - start-dev.sh 启动的服务在跑 → 看门狗只监视不动手
//   - 服务被外部杀掉 → 15 秒内自动复活（稳定模式，HMR 关闭）
// 手动停止一切：sh scripts/start-dev.sh --stop 之后立刻
//   Stop-ScheduledTask lol-dev-watchdog （或停用：Disable-ScheduledTask lol-dev-watchdog）
import net from "node:net";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NODE = process.execPath;
const TMP = process.env.TEMP || "C:/Windows/Temp";
const WD_LOG = path.join(TMP, "lol-dev-watchdog.log");

const log = msg => {
  try { fs.appendFileSync(WD_LOG, `${new Date().toLocaleTimeString()} ${msg}\n`); } catch {}
};
const logFile = name => fs.openSync(path.join(TMP, `lol-dev-${name}.log`), "a");

function isUp(port) {
  return new Promise(resolve => {
    const s = net.connect({ port, host: "127.0.0.1", timeout: 1500 });
    s.once("connect", () => { s.destroy(); resolve(true); });
    s.once("error", () => resolve(false));
    s.once("timeout", () => { s.destroy(); resolve(false); });
  });
}

function readEnvFile(file) {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (m) out[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  } catch {}
  return out;
}

function spawnDetached(args, { cwd, env, logName }) {
  const child = spawn(NODE, args, {
    cwd,
    env,
    detached: true,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const tag = `[${logName}] pid ${child.pid}`;
  child.stdout.on("data", d => log(`${tag} out: ${String(d).slice(0, 160).replace(/\s+/g, " ")}`));
  child.stderr.on("data", d => log(`${tag} err: ${String(d).slice(0, 300).replace(/\s+/g, " ")}`));
  child.on("exit", (code, signal) => log(`${tag} 退出 code=${code} signal=${signal}`));
  child.on("error", e => log(`${tag} error: ${e.message}`));
  return child.pid;
}

function startVite() {
  const pid = spawnDetached(
    [path.join(ROOT, "node_modules/@dcloudio/vite-plugin-uni/bin/uni.js"), "--mode", "h5"],
    {
      cwd: ROOT,
      env: { ...process.env, VITE_HMR_OFF: "1" },
      logName: "5173",
    }
  );
  log(`5173 已拉起 (pid ${pid}, 稳定模式)`);
}

function startApi() {
  const env = readEnvFile(path.join(ROOT, ".env.haitun.local"));
  const pid = spawnDetached([path.join(ROOT, "deploy-h5/server.js")], {
    cwd: ROOT,
    env: { ...process.env, ...env, PORT: "3100" },
    logName: "3100",
  });
  log(`3100 已拉起 (pid ${pid})`);
}

async function tick() {
  try {
    const [vite, api] = await Promise.all([isUp(5173), isUp(3100)]);
    if (!vite) startVite();
    if (!api) startApi();
  } catch (e) {
    log(`tick 异常: ${e.message}`);
  }
}

log("watchdog 启动（每 15 秒巡检）");
tick();
setInterval(tick, 15000);
