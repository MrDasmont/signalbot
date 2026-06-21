import { calculateSignals, defaultSettings } from "./indicator.js";

const env = process.env;

const TELEGRAM_BOT_TOKEN = env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = env.TELEGRAM_CHAT_ID;
const SYMBOLS = (env.SYMBOLS || env.SYMBOL || "BTCUSDT,SOLUSDT,ADAUSDT,ETHUSDT,AAVEUSDT,LINKUSDT,XRPUSDT,TRUMPUSDT")
  .split(",")
  .map(s => s.trim().toUpperCase())
  .filter(Boolean);
const INTERVAL = (env.INTERVAL || "1h").trim();
const POLL_SECONDS = Number(env.POLL_SECONDS || env.CHECK_EVERY_SECONDS || 60);
const LIMIT = Math.min(Number(env.BINANCE_KLINES_LIMIT || 1000), 1500);
const SEND_STARTUP_MESSAGE = String(env.SEND_STARTUP_MESSAGE || "false").toLowerCase() === "true";
const DEBUG = String(env.DEBUG || "true").toLowerCase() === "true";
const NOTIFY_LOOKBACK_CANDLES = Math.max(1, Number(env.NOTIFY_LOOKBACK_CANDLES || 2));
const IGNORE_HISTORY_ON_START = String(env.IGNORE_HISTORY_ON_START || "true").toLowerCase() === "true";

if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
  console.error("Missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID env var.");
  process.exit(1);
}

const sentSignalKeys = new Set();
const initializedSymbols = new Set();

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

function settingsFromEnv() {
  const s = { ...defaultSettings };

  // Optional: pass exact Pine settings as JSON in Railway variable SETTINGS_JSON.
  // Example: {"trendMode":"Auto","minAdx":17,"useRejectionEntry":true}
  if (env.SETTINGS_JSON) {
    try { Object.assign(s, JSON.parse(env.SETTINGS_JSON)); }
    catch (e) { console.error(`Bad SETTINGS_JSON: ${e.message}`); }
  }

  // Common overrides without JSON.
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith("S_")) continue;
    const settingName = key.slice(2);
    if (!(settingName in s)) continue;
    if (value === "true" || value === "false") s[settingName] = value === "true";
    else if (!Number.isNaN(Number(value))) s[settingName] = Number(value);
    else s[settingName] = value;
  }
  return s;
}

const indicatorSettings = settingsFromEnv();

function fmtPrice(n) {
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumFractionDigits: 8 });
}

async function fetchBinanceKlines(symbol) {
  const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(INTERVAL)}&limit=${LIMIT}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Binance error for ${symbol}: ${res.status} ${await res.text()}`);
  const rows = await res.json();

  const now = Date.now();
  return rows
    .map(r => ({
      openTime: Number(r[0]),
      open: Number(r[1]),
      high: Number(r[2]),
      low: Number(r[3]),
      close: Number(r[4]),
      volume: Number(r[5]),
      closeTime: Number(r[6]),
    }))
    // Binance closeTime is endTime - 1ms. Keep only fully closed candles.
    .filter(c => c.closeTime < now);
}

async function sendTelegram(text) {
  const url = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: TELEGRAM_CHAT_ID,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    }),
  });
  if (!res.ok) throw new Error(`Telegram error: ${res.status} ${await res.text()}`);
}

function buildMessage(symbol, sig) {
  const side = sig.longCONT ? "🟢 LONG" : "🔴 SHORT";
  const candleTime = new Date(sig.closeTime).toISOString().replace("T", " ").replace(".000Z", " UTC");
  return `${side} SIGNAL\n\n<b>${symbol}</b>\nTimeframe: <b>${INTERVAL}</b>\nClosed candle: ${candleTime}\nClose price: <b>${fmtPrice(sig.close)}</b>`;
}

function getRecentSignals(candles) {
  const calculated = calculateSignals(candles, indicatorSettings);
  const recent = calculated.slice(-NOTIFY_LOOKBACK_CANDLES);
  return { calculated, recentSignals: recent.filter(x => x.longCONT || x.shortCONT) };
}

async function checkSymbol(symbol) {
  const candles = await fetchBinanceKlines(symbol);
  if (candles.length < 250) {
    console.log(`${symbol}: not enough candles (${candles.length})`);
    return;
  }

  const { calculated, recentSignals } = getRecentSignals(candles);
  const last = calculated[calculated.length - 1];

  if (DEBUG) {
    const side = last?.longCONT ? "LONG" : last?.shortCONT ? "SHORT" : "none";
    console.log(`${symbol} ${INTERVAL}: latest closed=${new Date(last.closeTime).toISOString()} close=${last.close} signal=${side} recentSignals=${recentSignals.length}`);
  }

  // Prevent old historical alerts on the first loop after deployment/restart.
  if (IGNORE_HISTORY_ON_START && !initializedSymbols.has(symbol)) {
    initializedSymbols.add(symbol);
    if (DEBUG && recentSignals.length) console.log(`${symbol}: ignored ${recentSignals.length} historical startup signal(s).`);
    return;
  }
  initializedSymbols.add(symbol);

  for (const sig of recentSignals) {
    const side = sig.longCONT ? "LONG" : "SHORT";
    const key = `${symbol}:${INTERVAL}:${sig.closeTime}:${side}`;
    if (sentSignalKeys.has(key)) continue;
    sentSignalKeys.add(key);
    await sendTelegram(buildMessage(symbol, sig));
    console.log(`Sent ${side} signal for ${symbol} ${INTERVAL} candle=${new Date(sig.closeTime).toISOString()}`);
  }
}

async function mainLoop() {
  console.log(`Bot started. Symbols=${SYMBOLS.join(", ")} interval=${INTERVAL} poll=${POLL_SECONDS}s limit=${LIMIT}`);
  console.log(`Settings: ${JSON.stringify(indicatorSettings)}`);

  if (SEND_STARTUP_MESSAGE) {
    await sendTelegram(`✅ AMD x FVG bot started\n\nSymbols: ${SYMBOLS.join(", ")}\nTimeframe: ${INTERVAL}\nLookback: ${NOTIFY_LOOKBACK_CANDLES} closed candles`);
  }

  while (true) {
    for (const symbol of SYMBOLS) {
      try { await checkSymbol(symbol); }
      catch (err) { console.error(`${symbol}: ${err.stack || err.message}`); }
      await sleep(700);
    }
    await sleep(POLL_SECONDS * 1000);
  }
}

mainLoop().catch(err => {
  console.error(err);
  process.exit(1);
});
