# AMD x FVG Telegram Bot v3

Railway-ready Node.js bot that monitors Binance 1h candles and sends Telegram messages when the JavaScript port of the Pine `longCONT` / `shortCONT` logic triggers.

## Railway variables

```env
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_CHAT_ID=your_chat_id_here
SYMBOLS=BTCUSDT,SOLUSDT,ADAUSDT,ETHUSDT,AAVEUSDT,LINKUSDT,XRPUSDT,TRUMPUSDT
INTERVAL=1h
POLL_SECONDS=60
BINANCE_KLINES_LIMIT=1000
SEND_STARTUP_MESSAGE=true
DEBUG=true
NOTIFY_LOOKBACK_CANDLES=2
IGNORE_HISTORY_ON_START=true
```

## Important

This bot does **not** receive TradingView alerts. It recalculates the indicator from Binance candle data. For the closest match, your TradingView chart must use the same exchange feed, e.g. Binance `BTCUSDT`, same timeframe `1h`, and the same indicator inputs.

If your Pine inputs are different from defaults, add them to Railway as `SETTINGS_JSON`, for example:

```json
{"trendMode":"Auto","minAdx":17,"useRejectionEntry":true,"minBarsBetweenSignals":6}
```

You can also override individual settings with variables prefixed by `S_`, for example:

```env
S_minAdx=20
S_useRejectionEntry=true
```

## Debugging mismatches

Railway logs print the latest closed candle and whether the JS logic detected a signal. If TradingView gives a signal but Telegram does not, compare:

1. Symbol: TradingView must match Binance symbol, e.g. `BINANCE:BTCUSDT`.
2. Timeframe: both must be `1h`.
3. Indicator inputs: all Pine settings must match this bot's settings.
4. Candle time: use the closed candle time shown in Railway logs.
