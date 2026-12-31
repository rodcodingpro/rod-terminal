"""Market data layer: yfinance (real data) with caching, RSS news, optional IBKR depth,
and automatic fallback to synthetic demo data when Yahoo can't be reached.

Note: Yahoo futures quotes (NQ=F, ES=F...) are usually DELAYED (~10 min). For true
real-time quotes and full order-book depth, connect Interactive Brokers (see ibkr.py).
"""
from __future__ import annotations

import datetime as dt
import re
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

import numpy as np
import pandas as pd

from . import demo

try:
    import yfinance as yf
except Exception:  # yfinance not installed -> demo only
    yf = None

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) QuantTerminal/1.0"}
WATCHLIST = ["NQ=F", "ES=F", "YM=F", "RTY=F", "^VIX", "^VXN", "^TNX", "DX-Y.NYB", "GC=F", "CL=F", "BTC-USD",
             "QQQ", "SPY", "NVDA"]
POPULAR = [{"symbol": s, "name": n, "exch": e, "type": t} for s, n, e, t in [
    ("NQ=F", "Nasdaq 100 E-mini futures", "CME", "FUTURE"), ("MNQ=F", "Micro Nasdaq 100 futures", "CME", "FUTURE"),
    ("ES=F", "S&P 500 E-mini futures", "CME", "FUTURE"), ("MES=F", "Micro S&P 500 futures", "CME", "FUTURE"),
    ("YM=F", "Dow E-mini futures", "CBOT", "FUTURE"), ("RTY=F", "Russell 2000 E-mini futures", "CME", "FUTURE"),
    ("GC=F", "Gold futures", "COMEX", "FUTURE"), ("SI=F", "Silver futures", "COMEX", "FUTURE"), ("CL=F", "Crude oil WTI futures", "NYMEX", "FUTURE"),
    ("NG=F", "Natural gas futures", "NYMEX", "FUTURE"), ("HG=F", "Copper futures", "COMEX", "FUTURE"), ("ZN=F", "10-year T-note futures", "CBOT", "FUTURE"),
    ("^GSPC", "S&P 500 index", "SNP", "INDEX"), ("^NDX", "Nasdaq 100 index", "NASDAQ", "INDEX"), ("^DJI", "Dow Jones index", "DJI", "INDEX"),
    ("^RUT", "Russell 2000 index", "RUSSELL", "INDEX"), ("^VIX", "CBOE volatility index", "CBOE", "INDEX"), ("^VXN", "Nasdaq 100 volatility index", "CBOE", "INDEX"),
    ("^TNX", "US 10-year yield", "CBOE", "INDEX"), ("DX-Y.NYB", "US dollar index", "ICE", "INDEX"),
    ("SPY", "SPDR S&P 500 ETF", "NYSE", "ETF"), ("QQQ", "Invesco QQQ (Nasdaq 100) ETF", "NASDAQ", "ETF"), ("IWM", "iShares Russell 2000 ETF", "NYSE", "ETF"),
    ("DIA", "SPDR Dow Jones ETF", "NYSE", "ETF"), ("TLT", "iShares 20+ year Treasury ETF", "NASDAQ", "ETF"), ("GLD", "SPDR Gold ETF", "NYSE", "ETF"),
    ("SMH", "VanEck semiconductor ETF", "NASDAQ", "ETF"), ("TQQQ", "ProShares UltraPro QQQ", "NASDAQ", "ETF"), ("SQQQ", "ProShares UltraPro Short QQQ", "NASDAQ", "ETF"),
    ("NVDA", "NVIDIA Corporation", "NASDAQ", "EQUITY"), ("AAPL", "Apple Inc.", "NASDAQ", "EQUITY"), ("MSFT", "Microsoft Corporation", "NASDAQ", "EQUITY"),
    ("AMZN", "Amazon.com Inc.", "NASDAQ", "EQUITY"), ("META", "Meta Platforms Inc.", "NASDAQ", "EQUITY"), ("GOOGL", "Alphabet Inc. Class A", "NASDAQ", "EQUITY"),
    ("TSLA", "Tesla Inc.", "NASDAQ", "EQUITY"), ("AMD", "Advanced Micro Devices", "NASDAQ", "EQUITY"), ("AVGO", "Broadcom Inc.", "NASDAQ", "EQUITY"),
    ("NFLX", "Netflix Inc.", "NASDAQ", "EQUITY"), ("PLTR", "Palantir Technologies", "NASDAQ", "EQUITY"), ("INTC", "Intel Corporation", "NASDAQ", "EQUITY"),
    ("TSM", "Taiwan Semiconductor", "NYSE", "EQUITY"), ("ASML", "ASML Holding", "NASDAQ", "EQUITY"), ("MU", "Micron Technology", "NASDAQ", "EQUITY"),
    ("SMCI", "Super Micro Computer", "NASDAQ", "EQUITY"), ("COIN", "Coinbase Global", "NASDAQ", "EQUITY"), ("MSTR", "Strategy (MicroStrategy)", "NASDAQ", "EQUITY"),
    ("JPM", "JPMorgan Chase", "NYSE", "EQUITY"), ("GS", "Goldman Sachs", "NYSE", "EQUITY"), ("BAC", "Bank of America", "NYSE", "EQUITY"),
    ("XOM", "Exxon Mobil", "NYSE", "EQUITY"), ("JNJ", "Johnson & Johnson", "NYSE", "EQUITY"), ("KO", "Coca-Cola", "NYSE", "EQUITY"),
    ("WMT", "Walmart", "NYSE", "EQUITY"), ("BRK-B", "Berkshire Hathaway B", "NYSE", "EQUITY"), ("V", "Visa Inc.", "NYSE", "EQUITY"),
    ("BTC-USD", "Bitcoin USD", "CCC", "CRYPTO"), ("ETH-USD", "Ethereum USD", "CCC", "CRYPTO"), ("SOL-USD", "Solana USD", "CCC", "CRYPTO"),
    ("XRP-USD", "XRP USD", "CCC", "CRYPTO"), ("DOGE-USD", "Dogecoin USD", "CCC", "CRYPTO"), ("BNB-USD", "BNB USD", "CCC", "CRYPTO"),
    ("EURUSD=X", "EUR/USD", "CCY", "CURRENCY"), ("GBPUSD=X", "GBP/USD", "CCY", "CURRENCY"), ("USDJPY=X", "USD/JPY", "CCY", "CURRENCY"),
    ("USDCHF=X", "USD/CHF", "CCY", "CURRENCY"), ("AUDUSD=X", "AUD/USD", "CCY", "CURRENCY"), ("EURGBP=X", "EUR/GBP", "CCY", "CURRENCY"),
    ("GALP.LS", "Galp Energia", "Lisbon", "EQUITY"), ("EDP.LS", "EDP", "Lisbon", "EQUITY"), ("BCP.LS", "Banco Comercial Português", "Lisbon", "EQUITY"),
]]
NEWS_FEEDS = {
    "CNBC Markets": "https://www.cnbc.com/id/20910258/device/rss/rss.html",
    "CNBC Top News": "https://www.cnbc.com/id/100003114/device/rss/rss.html",
    "MarketWatch": "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    "MarketWatch Markets": "https://feeds.content.dowjones.io/public/rss/mw_marketpulse",
}


class Cache:
    """TTL cache. Same key requested twice at once -> only one fetch runs, the other waits for it."""
    def __init__(self):
        self._d, self._lock, self._kl = {}, threading.Lock(), {}

    def get(self, key, ttl, fn):
        now = time.time()
        with self._lock:
            hit = self._d.get(key)
            if hit and now - hit[0] < ttl:
                return hit[1]
            kl = self._kl.setdefault(key, threading.Lock())
        with kl:
            with self._lock:
                hit = self._d.get(key)
                if hit and time.time() - hit[0] < ttl:
                    return hit[1]
            try:
                val = fn()
            except Exception:
                with self._lock:
                    old = self._d.get(key)
                if old and time.time() - old[0] < 6 * 3600:   # keep showing the last real data instead of failing or inventing numbers
                    self._d[key] = (time.time() - max(0, ttl - 5), old[1])   # try again in ~5 s
                    return old[1]
                raise
            with self._lock:
                self._d[key] = (time.time(), val)
            return val


class MarketData:
    def __init__(self, demo_mode: bool = False):
        self._wday = {}                                  # newest daily bar seen per symbol
        self._chain_ok, self.chain_missing = {}, {}      # last good option prices per expiry, and the expiries Yahoo did not send
        self.demo = demo_mode or yf is None
        self.cache = Cache()
        self.errors: list[str] = []
        self._lastq: dict = {}
        self._lv, self._active, self._live_lock = {}, {}, threading.Lock()   # live prices shared by all charts
        self._ydown_until, self._yreason = 0.0, ""          # set while Yahoo is failing (only used for the notice)
        self._last_src, self._src_since = "yahoo", time.time()

    # -------------------------------------------------------------- helpers
    _pool = None
    _down_until = 0.0

    _fast_pool = None
    _cn_pool = None

    # Yahoo blocks an app that asks too much ("Too many requests"). Then every request stops for a moment, so the block ends sooner.
    _rl_until, _rl_wait = 0.0, 0

    @staticmethod
    def _guard(fn):
        def run():
            cls = MarketData
            if time.time() < cls._rl_until:
                raise ConnectionError("Yahoo is limiting requests (short pause)")
            try:
                r = fn()
            except Exception as e:
                if type(e).__name__ == "YFRateLimitError" and time.time() >= cls._rl_until:
                    cls._rl_wait = min(60, cls._rl_wait * 2 or 8)
                    cls._rl_until = time.time() + cls._rl_wait
                raise
            cls._rl_wait = 0
            return r
        return run

    def _yfast(self, fn, timeout=15):
        """Candles and live prices have their own workers, so slow option downloads never make a chart wait."""
        from concurrent.futures import ThreadPoolExecutor, TimeoutError as FT
        cls = MarketData
        if cls._fast_pool is None:
            cls._fast_pool = ThreadPoolExecutor(max_workers=6)
        if cls._fast_pool._work_queue.qsize() > 24:
            raise TimeoutError("Yahoo too slow (queue full)")
        try:
            return cls._fast_pool.submit(self._guard(fn)).result(timeout=timeout)
        except FT:
            raise TimeoutError(f"Yahoo took more than {timeout}s")

    def _y(self, fn, timeout=15):
        """Run a Yahoo call with a time limit. Few workers + fast fail, so a slow or blocked
        Yahoo can never pile up threads and freeze the app."""
        from concurrent.futures import ThreadPoolExecutor, TimeoutError as FT
        cls = MarketData
        if cls._pool is None:
            cls._pool = ThreadPoolExecutor(max_workers=8)
        if time.time() < cls._down_until:
            raise TimeoutError("Yahoo not answering (short pause)")
        if cls._pool._work_queue.qsize() > 24:
            cls._down_until = time.time() + 6
            raise TimeoutError("Yahoo too slow (queue full)")
        try:
            r = cls._pool.submit(self._guard(fn)).result(timeout=timeout)
            cls._fails = 0
            return r
        except FT:
            # one slow call is normal; only pause when several fail in a row
            cls._fails = getattr(cls, "_fails", 0) + 1
            if cls._fails >= 4:
                cls._down_until = time.time() + 8
                cls._fails = 0
            raise TimeoutError(f"Yahoo took more than {timeout}s")

    # -------------------------------------------------------------- CNBC and Yahoo together: the newest price always wins
    # CNBC's one-minute candles are one or two minutes late for every market; Yahoo's free futures are ten minutes late or more and can
    # freeze. When Yahoo is already fresh (crypto, currencies) CNBC is not even asked. Same contracts and prices, checked minute by minute.
    FAST = {"NQ=F": "@ND.1", "MNQ=F": "@ND.1", "ES=F": "@SP.1", "MES=F": "@SP.1", "YM=F": "@DJ.1", "MYM=F": "@DJ.1", "RTY=F": "@TFS.1", "M2K=F": "@TFS.1",
            "GC=F": "@GC.1", "MGC=F": "@GC.1", "SI=F": "@SI.1", "CL=F": "@CL.1", "MCL=F": "@CL.1", "HG=F": "@HG.1", "ZN=F": "@TY.1", "ZB=F": "@US.1",
            "^VIX": ".VIX", "^VXN": ".VXN", "^VVIX": ".VVIX", "^NDX": ".NDX", "^GSPC": ".SPX", "^DJI": ".DJI", "^RUT": ".RUT", "^TNX": "US10Y",
            "DX-Y.NYB": ".DXY", "BTC-USD": "BTC.CM=", "ETH-USD": "ETH.CM=", "EURUSD=X": "EUR=", "USDJPY=X": "JPY="}
    FRESH = 75                                             # seconds: a Yahoo price this new is as good as CNBC's

    @classmethod
    def _fast_code(cls, symbol):
        """CNBC's name for this market, or None. US stocks and funds have the same name (BRK-B is BRK.B)."""
        s = str(symbol or "")
        return cls.FAST.get(s) or (s.replace("-", ".") if re.fullmatch(r"[A-Z]{1,5}(-[A-Z])?", s) else None)

    @staticmethod
    def _us_hours(symbol, pre=False):
        """Stocks and US indices: CNBC is used only while they trade. Everything else trades around the clock."""
        s = str(symbol)
        if s.endswith(("=F", "=X", "-USD", ".NYB")):
            return True
        from zoneinfo import ZoneInfo
        n = dt.datetime.now(ZoneInfo("America/New_York"))
        m = n.hour * 60 + n.minute
        return n.weekday() < 5 and ((240 <= m < 1204) if pre and s[0] != "^" else (570 <= m < 985))

    @staticmethod
    def _same_market(b, when, price):
        """False when CNBC's price at that minute is not Yahoo's: another contract month or another company with the same letters."""
        if not when or not price:
            return True
        x = b[(b.index >= pd.Timestamp(when - 180, unit="s", tz="UTC")) & (b.index <= pd.Timestamp(when + 60, unit="s", tz="UTC"))]
        return not len(x) or float(x["Low"].min()) * 0.997 <= price <= float(x["High"].max()) * 1.003

    def _fast_bars(self, symbol, days=1):
        """One-minute candles from CNBC, or None. After the first answer only the newest minutes are asked for."""
        code, now = self._fast_code(symbol), time.time()
        store, locks = self.__dict__.setdefault("_fb", {}), self.__dict__.setdefault("_fb_locks", {})
        with locks.setdefault((code, days), threading.Lock()):
            hit = store.get((code, days))
            if hit and now < hit[0]:
                return hit[1]
            old = hit[1] if hit else None
            df, wait = None, 60
            try:
                import requests
                from zoneinfo import ZoneInfo
                ny = dt.datetime.now(ZoneInfo("America/New_York"))
                a, b = ny - dt.timedelta(days=days), ny + dt.timedelta(hours=1)
                part = old is not None and now - old.index[-1].timestamp() < 3600
                if part:
                    a = old.index[-1].to_pydatetime() - dt.timedelta(minutes=5)
                r = requests.get(f"https://ts-api.cnbc.com/harmony/app/bars/{code}/1M/{a:%Y%m%d%H%M%S}/{b:%Y%m%d%H%M%S}/adjusted/EST5EDT.json",
                                 headers={"User-Agent": "Mozilla/5.0"}, timeout=5)
                r.raise_for_status()
                rows = (r.json().get("barData") or {}).get("priceBars") or []
                if rows:
                    x = pd.DataFrame(rows)
                    idx = pd.to_datetime(x["tradeTimeinMills"].astype("int64"), unit="ms", utc=True).dt.tz_convert("America/New_York")
                    df = pd.DataFrame({c.title(): pd.to_numeric(x[c], errors="coerce").values for c in ("open", "high", "low", "close", "volume")},
                                      index=pd.DatetimeIndex(idx))
                    df = df[~df.index.duplicated(keep="last")].sort_index().dropna(subset=["Open", "High", "Low", "Close"])
                    df = df[(df[["Open", "High", "Low", "Close"]] > 0).all(axis=1)]
                    if part and len(df):
                        df = pd.concat([old[old.index < df.index[0]], df])
                        df = df[df.index >= df.index[-1] - pd.Timedelta(days=days)]
                    if df.empty:
                        df = None
                    elif now - df.index[-1].timestamp() < 600:
                        wait = min(66, max(6, df.index[-1].timestamp() + 124 - now))      # the next candle is ready about 4 s after its minute ends
            except Exception as e:
                self._fallback(f"CNBC {symbol}", e)
                wait = 20
            if df is None and old is not None and now - old.index[-1].timestamp() < 3600:
                df = old                                   # one failed answer: keep the candles we have, Yahoo wins as soon as it is newer
            store[(code, days)] = (time.time() + wait, df)
            return df

    @staticmethod
    def _bar_time(b):
        return min(time.time(), b.index[-1].timestamp() + 59)

    def _used(self, symbol, t):
        if time.time() - t < 900:                          # not on weekends, when the last CNBC price is old too
            self.__dict__.setdefault("_fb_used", {})[symbol] = time.time()

    def _fresh(self, q):
        """The newest of the two prices."""
        s, yt = q.get("symbol"), float(q.get("time") or 0)
        if self.demo or not self._fast_code(s) or time.time() - yt < self.FRESH or not self._us_hours(s):
            return q
        b = self._fast_bars(s)
        if b is None or not self._same_market(b, yt, q.get("last")):
            return q
        t = self._bar_time(b)
        if t <= yt or (not yt and q.get("last") and time.time() - t > 600):
            return q
        self._used(s, t)
        last, prev = float(b["Close"].iloc[-1]), q.get("prev_close") or 0
        out = {k: v for k, v in q.items() if k not in ("error", "stale")}
        new = b[b.index >= pd.Timestamp(yt, unit="s", tz="UTC").floor("min")] if yt else b.tail(1)
        hi, lo = float(new["High"].max()), float(new["Low"].min())
        out.update(last=last, change=last - prev if prev else 0.0, change_pct=last / prev - 1 if prev else 0.0, time=t, src="CNBC",
                   high=max(q.get("high") or hi, hi), low=min(q.get("low") or lo, lo), bid=None, ask=None, bid_size=None, ask_size=None)
        return out

    def _fresh_bars(self, symbol, interval, df):
        """Yahoo's candles (the long history) with the newest part from CNBC. df may be None when Yahoo sent nothing."""
        if interval not in ("1m", "2m", "5m", "15m", "30m", "60m"):
            return df
        yt, mins = df.index[-1].timestamp() if df is not None and len(df) else 0, int(interval[:-1])
        seen = float((self._lastq.get(symbol) or {}).get("time") or 0)               # a candle carries the time it started: the last price tells how fresh Yahoo is
        if yt and (time.time() - max(yt, seen) < self.FRESH or not self._us_hours(symbol, True)):
            return df
        b = self._fast_bars(symbol, 1 if yt and time.time() - yt < 72000 else 8)
        if b is not None and not symbol.endswith(("=F", "=X", "-USD", ".NYB")):       # the same hours as Yahoo: 4:00 to 20:00, indices 9:30 to 16:15
            m = b.index.hour * 60 + b.index.minute
            b = b[((m >= 570) & (m < 976)) if symbol[0] == "^" else ((m >= 240) & (m < 1200))]
        if b is None or b.empty or self._bar_time(b) <= yt or not self._same_market(b, yt, float(df["Close"].iloc[-1]) if yt else 0):
            return df
        t = self._bar_time(b)
        if yt:
            df = df.tz_convert(b.index.tz)
            whole = df.index[(df.index.second == 0) & (df.index <= df.index[-1])]
            cut = whole[-1] if len(whole) else df.index[-1].floor("min")      # the last candle with a clean start: it may be half finished, so CNBC redraws it
            if b.index[0] > cut:
                return df
            b = b[b.index >= cut]
        if mins > 1:
            b = b.resample(f"{mins}min", origin=cut if yt else "start_day", label="left").agg(
                {"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"}).dropna(subset=["Close"])
        if b.empty:
            return df
        if yt:
            b = pd.concat([df[df.index < cut], b])
        self._used(symbol, t)
        return b

    def fast_on(self, symbol):
        return "CNBC" if time.time() - self.__dict__.get("_fb_used", {}).get(symbol, 0) < 60 else ""

    def _fallback(self, what: str, exc: Exception):
        msg = f"{dt.datetime.now():%H:%M:%S} {what}: {type(exc).__name__}: {exc}"
        self.errors = (self.errors + [msg])[-20:]

    # -------------------------------------------------------------- quotes
    # -------------------------------------------------------------- Yahoo health: the app only tells the user what happened
    def _live(self, symbols, ttl):
        """Live prices of many symbols with ONE Yahoo request. Every chart, the watchlist and paper trading share the answer."""
        with self._live_lock:
            now = time.time()
            if self.demo or not any(now - self._lv.get(s, (0,))[0] > ttl for s in symbols):
                return
            also = [s for s, t in self._active.items() if now - t < 15 and s not in symbols]   # the other charts on the screen: same request
            ask = list(dict.fromkeys(list(symbols) + also))[:80]
            from yfinance.data import YfData
            j = self._yfast(lambda: YfData().get_raw_json("https://query1.finance.yahoo.com/v7/finance/quote",
                            params={"symbols": ",".join(ask), "formatted": "false"}, timeout=10), 12)
            rows = {r.get("symbol"): r for r in ((j or {}).get("quoteResponse") or {}).get("result") or []}
            if not rows:
                raise ValueError("no quotes in the answer")
            now = time.time()
            for s in ask:
                r = rows.get(s) or {}
                last, old, pt = r.get("regularMarketPrice"), self._lastq.get(s), float(r.get("regularMarketTime") or 0)
                if not last:
                    self._lv[s] = (now, None)          # Yahoo does not know this symbol here
                    continue
                if old and pt and pt < old.get("time", 0):
                    self._lv[s] = (now, old)           # an older answer: never go back in time
                    continue
                last, prev = float(last), float(r.get("regularMarketPreviousClose") or last)
                q = {"symbol": s, "last": last, "prev_close": prev, "change": last - prev, "change_pct": last / prev - 1 if prev else 0.0,
                     "high": float(r.get("regularMarketDayHigh") or 0), "low": float(r.get("regularMarketDayLow") or 0),
                     "volume": int(r.get("regularMarketVolume") or 0), "demo": False, "time": pt,
                     "bid": r.get("bid") or None, "ask": r.get("ask") or None, "bid_size": r.get("bidSize") or None, "ask_size": r.get("askSize") or None}
                self._lv[s], self._lastq[s] = (now, q), q

    def _quote_any(self, symbol):
        self._active[symbol] = time.time()
        try:
            self._live([symbol], 1.2)
            q = self._lv[symbol][1]
        except Exception as e:
            q = None
            if time.time() < MarketData._rl_until:     # blocked for a moment: the last real price, marked as old
                self._fallback(f"quote {symbol}", e)
                old = self._lastq.get(symbol) or {"symbol": symbol, "last": 0.0, "prev_close": 0.0, "change": 0.0, "change_pct": 0.0, "high": 0.0, "low": 0.0, "volume": 0, "demo": False}
                q = {**old, "error": str(e), "stale": True}
        if q is None:
            q = self.cache.get(("q1", symbol), 5, lambda: self._quote(symbol))
        if q.get("error"):
            self._ydown_until, self._yreason = time.time() + 30, "Yahoo Finance is not responding"
        else:
            self._ydown_until = 0.0
        return self._fresh(q)

    def feed_state(self):
        """'down' while Yahoo Finance is failing, otherwise 'yahoo' (used for the one-time notice in the app)."""
        now = time.time()
        src = "down" if now < self._ydown_until else "yahoo"
        if src != self._last_src:
            self._src_since = now
            if src == "down":
                self.errors = (self.errors + [f"{dt.datetime.now():%H:%M:%S} {self._yreason}"])[-20:]
            self._last_src = src
        return {"src": src, "reason": self._yreason if src == "down" else "", "since": self._src_since}

    def quote(self, symbol: str, book: bool = True) -> dict:
        """Selected symbol: refreshed every 4 s with top of book. Watchlist: every 15 s, no book
        (keeps the number of Yahoo requests low so you don't get rate-limited)."""
        if self.demo:
            return demo.quote(symbol)
        q = self.cache.get(("q", symbol), 0.4 if book else 2, lambda: self._quote_any(symbol))
        return {**q, **self._book(symbol)} if book and not q.get("error") and "bid" not in q else q

    def _quote(self, symbol):
        try:
            def pull():
                t = yf.Ticker(symbol)
                f = t.fast_info
                out = {}
                for k in ("last_price", "regular_market_previous_close", "previous_close", "day_high", "day_low", "last_volume"):
                    try:
                        out[k] = f[k]
                    except Exception:
                        out[k] = None
                # "last_price" is only the newest DAILY bar: when Yahoo leaves today's bar out it is yesterday's close.
                # The real live price and its time come with the same answer.
                try:
                    md = t.get_history_metadata() or {}
                    mt = md.get("regularMarketTime")
                    out["px"], out["pt"] = md.get("regularMarketPrice"), (mt.timestamp() if hasattr(mt, "timestamp") else mt)
                except Exception:
                    pass
                return out
            fi = self._yfast(pull, 12)
            def g(key):
                try:
                    v = fi[key]
                    return None if v is None or v != v else float(v)
                except Exception:
                    return None
            old = self._lastq.get(symbol)
            last, prev, pt = g("px"), g("regular_market_previous_close") or g("previous_close"), g("pt") or 0
            if not last and not old:
                last = g("last_price")
            if last and old and pt and pt < old.get("time", 0):
                return old                      # an older answer than the one we already have: never go back in time
            if not last:
                raise ValueError("no last price")
            prev = prev or last
            out = {"symbol": symbol, "last": last, "prev_close": prev, "change": last - prev,
                   "change_pct": last / prev - 1 if prev else 0.0, "high": g("day_high") or 0.0,
                   "low": g("day_low") or 0.0, "volume": int(g("last_volume") or 0), "demo": False, "time": pt}
            self._lastq[symbol] = out
            return out
        except Exception as e:
            self._fallback(f"quote {symbol}", e)
            last = self._lastq.get(symbol)
            if last:   # last real quote, flagged so the app does not show it as live
                return {**last, "error": str(e), "stale": True}
            return {"symbol": symbol, "last": 0.0, "prev_close": 0.0, "change": 0.0, "change_pct": 0.0, "high": 0.0, "low": 0.0, "volume": 0, "demo": False, "error": str(e)}

    def _book(self, symbol):
        """Top of book from Yahoo's info (slow call -> cached 15 s). May be missing for futures."""
        def fetch():
            try:
                info = self._y(lambda: yf.Ticker(symbol).info, 12)
                return {k2: info.get(k1) for k1, k2 in (("bid", "bid"), ("ask", "ask"),
                        ("bidSize", "bid_size"), ("askSize", "ask_size"))}
            except Exception as e:
                self._fallback(f"book {symbol}", e)
                return {}
        return self.cache.get(("book", symbol), 15, fetch)

    def _batch_quotes(self, chunk):
        """ONE Yahoo request for many symbols (daily bars: last close = live price, previous bar = prev close)."""
        df = self._y(lambda: yf.download(chunk, period="5d", interval="1d", group_by="ticker", auto_adjust=False,
                                         progress=False, threads=True, timeout=25), 40)
        out = {}
        multi = isinstance(df.columns, pd.MultiIndex)
        for s in chunk:
            try:
                sub = df[s] if multi and s in df.columns.get_level_values(0) else (df if not multi else None)
                if sub is None:
                    continue
                sub = sub.dropna(subset=["Close"])
                if sub.empty:
                    continue
                day, seen = sub.index[-1], self._wday.get(s)
                if seen is not None and day < seen:
                    continue                    # Yahoo left today's bar out: this would be yesterday's close
                last = float(sub["Close"].iloc[-1])
                known = self._lastq.get(s)
                if known and known.get("time") and last == known["prev_close"] and abs(last / known["last"] - 1) > 0.001:
                    continue
                self._wday[s] = day
                prev = float(sub["Close"].iloc[-2]) if len(sub) > 1 else last
                row = sub.iloc[-1]
                q = {"symbol": s, "last": last, "prev_close": prev, "change": last - prev,
                     "change_pct": last / prev - 1 if prev else 0.0,
                     "high": float(row.get("High", 0) or 0), "low": float(row.get("Low", 0) or 0),
                     "volume": int(row.get("Volume", 0) or 0), "demo": False}
                out[s] = q
            except Exception as e:
                self._fallback(f"batch {s}", e)
        return out

    def quotes(self, symbols=None) -> list[dict]:
        syms = list(dict.fromkeys(x for x in (symbols or WATCHLIST) if x))
        if self.demo:
            return [demo.quote(x) for x in syms]
        wq = self.__dict__.setdefault("_wq", {})
        now = time.time()
        need = [x for x in syms if x not in wq or now - wq[x][0] > 4]
        for i in range(0, len(need), 60):
            chunk = need[i:i + 60]
            try:
                self._live(chunk, 4)
                for s in chunk:
                    if self._lv.get(s, (0, None))[1]:
                        wq[s] = (time.time(), self._lv[s][1])
                continue
            except Exception as e:
                self._fallback("watchlist", e)
                if now < MarketData._rl_until or now - getattr(self, "_slowt", 0) < 20:
                    continue
                self._slowt = now                      # the old, heavier way: at most every 20 s
            try:
                for s, q in self._batch_quotes(chunk).items():
                    wq[s] = (now, q)
                    self._lastq.setdefault(s, q)
            except Exception as e:
                self._fallback("watchlist batch", e)
        res = []
        for x in syms:
            hit = wq.get(x)
            if hit and now - hit[0] < 120:
                q = hit[1]
                res.append(q)
            elif self._lastq.get(x):
                res.append({**self._lastq[x], "error": "stale", "stale": True})
            else:
                res.append({"symbol": x, "last": 0.0, "prev_close": 0.0, "change": 0.0, "change_pct": 0.0, "high": 0.0, "low": 0.0, "volume": 0, "demo": False, "error": "no data yet"})
        late = [i for i, q in enumerate(res) if self._fast_code(q.get("symbol")) and time.time() - float(q.get("time") or 0) >= self.FRESH and self._us_hours(q["symbol"])]
        if late:                                           # several at the same time, so one slow answer does not hold the list
            from concurrent.futures import ThreadPoolExecutor
            if MarketData._cn_pool is None:
                MarketData._cn_pool = ThreadPoolExecutor(max_workers=8)
            jobs, end = {i: MarketData._cn_pool.submit(self._fresh, res[i]) for i in late}, time.time() + 4
            for i, j in jobs.items():
                try:
                    res[i] = j.result(timeout=max(0.05, end - time.time()))
                except Exception:
                    pass                                   # not ready yet: Yahoo's price now, CNBC's on the next refresh
        return res

    # -------------------------------------------------------------- bars
    # Yahoo only serves these intervals; anything else (3m, 10m, 2h, 4h, 2d, 2wk, 6mo...) is built by resampling
    NATIVE = {"1m", "2m", "5m", "15m", "30m", "60m", "90m", "1d", "1wk", "1mo", "3mo"}

    @staticmethod
    def parse_interval(iv: str):
        m = re.fullmatch(r"(\d+)\s*(m|min|h|d|wk|w|mo|M)", iv.strip())
        if not m:
            raise ValueError(f"bad interval {iv!r}: use e.g. 3m, 10m, 2h, 4h, 2d, 1wk, 3mo")
        n, u = int(m.group(1)), m.group(2)
        u = {"min": "m", "w": "wk", "M": "mo"}.get(u, u)
        if n < 1:
            raise ValueError("interval must be >= 1")
        return n, u

    def bars(self, symbol: str, interval: str = "5m", period: str = "5d") -> pd.DataFrame:
        n, u = self.parse_interval(interval)
        iv = f"{n}{u}" if u != "h" else f"{n * 60}m"
        if iv in self.NATIVE:
            return self._bars(symbol, iv, period)
        if u == "m" or u == "h":
            mins = n if u == "m" else n * 60
            base = next(b for b in (60, 30, 15, 5, 2, 1) if mins % b == 0)
            df = self._bars(symbol, f"{base}m", period)
            out = df.resample(f"{mins}min", origin="start_day", label="left").agg(
                {"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"})
        else:
            base = {"d": "1d", "wk": "1wk", "mo": "1mo"}[u]
            df = self._bars(symbol, base, period)
            g = np.arange(len(df)) // n
            out = df.groupby(g).agg({"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"})
            out.index = df.index[::n][:len(out)]
        return out.dropna(subset=["Close"])

    def _bars(self, symbol: str, interval: str = "5m", period: str = "5d") -> pd.DataFrame:
        if self.demo:
            return self._demo_bars(symbol, interval, period)
        ttl = (6 if interval in ("1m", "2m", "5m") else 15) if interval.endswith("m") else 300
        def fetch():
            try:
                df = None
                # Weekends / holidays: a short window (1d) comes back empty. Widen it step by step so the app
                # still shows the last real session instead of failing.
                chain = [period] + [x for x in (("5d", "7d") if interval == "1m" else ("5d", "1mo")) if x != period]
                if interval.endswith("m") and period in ("1d", "5d"):
                    pass
                else:
                    chain = [period]
                    if symbol.endswith("=F") and self._fast_code(symbol) and period not in ("7d", "8d") and (symbol, interval, period) not in self.__dict__.get("_yhist", {}):
                        chain = [period] * 3               # the long history only exists at Yahoo: ask again when the answer is empty
                for n_try, per in enumerate(chain):
                    if n_try and per != chain[0] and self.fast_on(symbol):
                        break                              # CNBC has these candles: do not ask Yahoo again and again
                    d0 = self._yfast(lambda per=per: yf.Ticker(symbol).history(period=per, interval=interval, prepost=True, auto_adjust=False, timeout=12), 15)
                    if d0 is None or d0.empty or "Close" not in d0.columns:
                        continue
                    d0 = d0[["Open", "High", "Low", "Close", "Volume"]].dropna(subset=["Close"])
                    if not d0.empty:
                        df = d0
                        break
                if self._fast_code(symbol):
                    if df is not None and df.index.tz is None:
                        df.index = df.index.tz_localize("America/New_York")
                    keep = self.__dict__.setdefault("_yhist", {})
                    if df is not None:
                        keep[(symbol, interval, period)] = df
                    else:                                  # Yahoo sent nothing this time: its last good history, so a long chart does not shrink
                        df = keep.get((symbol, interval, period))
                    df = self._fresh_bars(symbol, interval, df)
                if df is None or df.empty:
                    raise ValueError("no data returned")
                if df.index.tz is None:
                    df.index = df.index.tz_localize("America/New_York")
                return self._clean(df, interval, symbol.endswith("=F"))
            except Exception as e:
                self._fallback(f"bars {symbol} {interval}", e)
                raise ValueError(f"No real data for {symbol} ({interval}) from Yahoo right now. The app does not invent prices: it will try again on the next refresh.")
        return self.cache.get(("b", symbol, interval, period), ttl, fetch)

    @staticmethod
    def _clean(df: pd.DataFrame, interval: str, futures: bool = False) -> pd.DataFrame:
        """Remove bad prints from Yahoo (zero/NaN prices, one-off spike wicks, one-bar price jumps that
        reverse at once) so a glitch never draws a giant candle. Real moves are kept."""
        try:
            if not interval.endswith("m") or len(df) < 5:
                return df
            df = df.copy()
            for c in ("Open", "High", "Low", "Close"):
                df.loc[df[c] <= 0, c] = np.nan
            df = df.dropna(subset=["Open", "High", "Low", "Close"])
            if len(df) < 5:
                return df
            med = df["Close"].rolling(13, center=True, min_periods=3).median()
            nr0 = df["Close"].pct_change().abs().rolling(60, min_periods=15).median().bfill().fillna(0.0003)
            lim = (nr0 * 15).clip(lower=0.03, upper=0.15)   # 3%, more for markets that really move that much
            for col in ("Open", "High", "Low"):   # any price that far from its neighbours is a bad print: use the close
                df.loc[(df[col] / med - 1).abs() > lim, col] = df["Close"]
            # far from the neighbours AND not connected to the candle before or after it (a real move is connected)
            loose = ((df["Open"] / df["Close"].shift(1) - 1).abs() > lim / 2) | ((df["Open"].shift(-1) / df["Close"] - 1).abs() > lim / 2)
            df = df[~((((df["Close"] / med) - 1).abs() > lim) & loose)]
            if len(df) < 5:
                return df
            c = df["Close"]
            # 1) one-bar jump that comes straight back (close far from both neighbours, neighbours close to each other)
            prev, nxt = c.shift(1), c.shift(-1)
            # the limit follows how much this market normally moves from one bar to the next (about 12 times that, never under 0.15%)
            nr = c.pct_change().abs().rolling(60, min_periods=15).median().bfill().fillna(0.0003)
            thr = (nr * 12).clip(lower=0.0015, upper=0.004)
            jump = ((c / prev - 1).abs() > thr) & ((c / nxt - 1).abs() > thr) & ((prev / nxt - 1).abs() < thr / 2)
            # A real fast candle opens where the last one closed and the next one opens where it closed: keep it.
            gap_in, gap_out = (df["Open"] / prev - 1).abs() > thr, (df["Open"].shift(-1) / c - 1).abs() > thr
            df = df[~(jump & gap_in & gap_out).fillna(False)]
            # 2) wicks: limit High/Low to the body plus a tolerance based on the normal bar range
            rng = ((df["High"] - df["Low"]) / df["Close"]).rolling(60, min_periods=10).median().bfill()
            tol = (rng * 5).clip(lower=0.006 if futures else 0.002, upper=0.02)   # futures wicks are real trades: cut only absurd ones
            bh, bl = df[["Open", "Close"]].max(axis=1), df[["Open", "Close"]].min(axis=1)
            df["High"] = np.minimum(df["High"], bh * (1 + tol))
            df["Low"] = np.maximum(df["Low"], bl * (1 - tol))
            df["High"] = np.maximum(df["High"], bh)
            df["Low"] = np.minimum(df["Low"], bl)
            return df
        except Exception:
            return df

    @staticmethod
    def _demo_bars(symbol, interval, period):
        if interval in ("1d", "1wk"):
            df = demo.daily(symbol, 10)
            n = {"1mo": 21, "3mo": 63, "6mo": 126, "1y": 252, "2y": 504, "5y": 1260, "10y": 2520}.get(period)
            if interval == "1wk":
                df = df.resample("W-FRI").agg({"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"}).dropna()
            return df.iloc[-n:] if n else df
        if interval in ("1mo", "3mo"):
            df = demo.daily(symbol, 10).resample("ME" if interval == "1mo" else "QE").agg({"Open": "first", "High": "max", "Low": "min", "Close": "last", "Volume": "sum"}).dropna()
            return df
        m = {"1m": 1, "2m": 2, "5m": 5, "15m": 15, "30m": 30, "60m": 60, "90m": 90, "1h": 60}.get(interval, 5)
        days = {"1d": 1, "5d": 5, "7d": 7, "1mo": 21, "60d": 60, "3mo": 63, "6mo": 126, "1y": 250, "2y": 250, "730d": 250}.get(period, 5)
        return demo.intraday(symbol, days=min(days, 60 if m < 60 else 250), minutes=m)

    # -------------------------------------------------------------- news
    def news(self, symbol: str | None = None) -> list[dict]:
        if self.demo:
            return demo.news(symbol or "")
        return self.cache.get(("n", symbol), 45, lambda: self._news(symbol))

    def _news(self, symbol):
        items = []
        if symbol:
            try:
                for n in self._y(lambda: yf.Ticker(symbol).news, 12) or []:
                    c = n.get("content", n)
                    title = c.get("title")
                    if not title:
                        continue
                    link = (c.get("canonicalUrl") or {}).get("url") or c.get("link") or ""
                    pub = c.get("pubDate") or c.get("providerPublishTime")
                    ts = pd.Timestamp(pub).timestamp() if isinstance(pub, str) else (pub or time.time())
                    prov = (c.get("provider") or {}).get("displayName") or c.get("publisher") or "Yahoo"
                    items.append({"title": title, "publisher": prov, "link": link, "time": int(ts),
                                  "summary": c.get("summary", "")[:280]})
            except Exception as e:
                self._fallback(f"news {symbol}", e)
        for name, url in NEWS_FEEDS.items():
            try:
                items += self._rss(name, url)
            except Exception as e:
                self._fallback(f"rss {name}", e)
        seen, out = set(), []
        for it in sorted(items, key=lambda x: -x["time"]):
            k = it["title"].strip().lower()
            if k not in seen:
                seen.add(k); out.append(it)
        return out[:80] or demo.news(symbol or "")

    @staticmethod
    def _rss(name, url, limit=25):
        req = urllib.request.Request(url, headers=UA)
        with urllib.request.urlopen(req, timeout=6) as r:
            root = ET.fromstring(r.read())
        out = []
        for it in root.iter("item"):
            title = (it.findtext("title") or "").strip()
            if not title:
                continue
            pub = it.findtext("pubDate")
            try:
                ts = parsedate_to_datetime(pub).timestamp() if pub else time.time()
            except Exception:
                ts = time.time()
            desc = (it.findtext("description") or "")
            out.append({"title": title, "publisher": name, "link": it.findtext("link") or "", "time": int(ts),
                        "summary": re.sub(r"<[^>]+>", "", desc).strip()[:280]})
            if len(out) >= limit:
                break
        return out

    # -------------------------------------------------------------- symbol search
    def search(self, q: str, limit: int = 12) -> list[dict]:
        q = q.strip()
        if not q:
            return []
        local = [x for x in POPULAR if q.lower() in x["symbol"].lower() or q.lower() in x["name"].lower()]
        if self.demo:
            return local[:limit]
        def fetch():
            res = []
            try:
                if hasattr(yf, "Search"):
                    quotes = self._y(lambda: yf.Search(q, max_results=limit, news_count=0).quotes, 10)
                else:
                    import requests
                    r = requests.get("https://query2.finance.yahoo.com/v1/finance/search", params={"q": q, "quotesCount": limit, "newsCount": 0},
                                     headers=UA, timeout=6)
                    quotes = r.json().get("quotes", [])
                for x in quotes:
                    if x.get("symbol"):
                        res.append({"symbol": x["symbol"], "name": x.get("shortname") or x.get("longname") or "",
                                    "exch": x.get("exchDisp") or x.get("exchange") or "", "type": x.get("quoteType", "")})
            except Exception as e:
                self._fallback(f"search {q}", e)
            seen = {x["symbol"] for x in res}
            return (res + [x for x in local if x["symbol"] not in seen])[:limit]
        return self.cache.get(("s", q.lower()), 3600, fetch)

    # -------------------------------------------------------------- options
    def _one_chain(self, t, symbol: str, e: str, last_try: float):
        """Calls and puts of one expiry. Yahoo sometimes answers with nothing: ask once more, then use the last
        good answer for this expiry (up to 1 hour old). None = really missing."""
        good = lambda df: df is not None and len(df) and "strike" in df
        for n in range(2):
            if n and time.time() > last_try:
                break
            try:
                ch = t.option_chain(e)
                if good(ch.calls) and good(ch.puts):
                    self._chain_ok[(symbol, e)] = (time.time(), ch.calls, ch.puts)
                    return ch.calls, ch.puts
            except Exception:
                pass
            time.sleep(0.4)
        old = self._chain_ok.get((symbol, e))
        return (old[1], old[2]) if old and time.time() - old[0] < 3600 else None

    def option_chains(self, symbol: str, max_exp: int = 8):
        """Real chains for optionable tickers (QQQ, SPY, NVDA...). Yahoo has no NQ futures options,
        so use QQQ as the Nasdaq-100 proxy for the volatility surface."""
        if self.demo:
            return demo.option_chain(symbol, self.quote(symbol)["last"])
        def fetch():
            try:
                def pull():
                    t = yf.Ticker(symbol)
                    exps = list(t.options)[:max_exp]
                    if not exps:                       # Yahoo sometimes sends an empty list of dates: ask once more
                        time.sleep(0.8)
                        t = yf.Ticker(symbol)
                        exps = list(t.options)[:max_exp]
                    today = pd.Timestamp.today().normalize()
                    res, miss, t0 = [], [], time.time()
                    for e in exps:
                        ch = self._one_chain(t, symbol, e, t0 + 12) if time.time() - t0 < 20 else None
                        if ch is None:
                            miss.append(e)
                            continue
                        T = max((pd.Timestamp(e) - today).days, 0.5) / 365 + 16 / 24 / 365
                        res.append({"expiry": e, "T": T, "calls": ch[0], "puts": ch[1]})
                    self.chain_missing[symbol] = miss
                    return res
                out = self._y(pull, 25)
                if not out:
                    raise ValueError("no option expiries")
                return out
            except Exception as e:
                self._fallback(f"options {symbol}", e)
                raise ValueError(f"No real option chain for {symbol} from Yahoo right now.")
        return self.cache.get(("o", symbol, max_exp), 120, fetch)

    def option_dates(self, symbol: str) -> list[str]:
        """Every expiry date Yahoo lists (weeklies, monthlies, years out). One small request, no prices."""
        if self.demo:
            return [c["expiry"] for c in self.option_chains(symbol, max_exp=12)]
        def fetch():
            def pull():
                for n in range(2):                     # Yahoo sometimes sends an empty list of dates: ask once more
                    if n:
                        time.sleep(0.8)
                    exps = list(yf.Ticker(symbol).options)
                    if exps:
                        return exps
                raise ValueError("no option expiries")
            try:
                return self._y(pull, 20)
            except Exception as e:
                self._fallback(f"option dates {symbol}", e)
                raise ValueError(f"No real option chain for {symbol} from Yahoo right now.")
        return self.cache.get(("od", symbol), 1800, fetch)

    def option_chain_one(self, symbol: str, expiry: str) -> dict:
        """Prices of one expiry only, so far dates cost one request instead of loading all of them."""
        if self.demo:
            return next(c for c in self.option_chains(symbol, max_exp=12) if c["expiry"] == expiry)
        def fetch():
            try:
                ch = self._y(lambda: self._one_chain(yf.Ticker(symbol), symbol, expiry, time.time() + 12), 25)
            except Exception as e:
                self._fallback(f"options {symbol} {expiry}", e)
                ch = None
            if ch is None:
                raise ValueError(f"No option prices for {symbol} {expiry} from Yahoo right now. Try another date.")
            days = (pd.Timestamp(expiry) - pd.Timestamp.today().normalize()).days
            return {"expiry": expiry, "T": max(days, 0.5) / 365 + 16 / 24 / 365, "calls": ch[0], "puts": ch[1]}
        return self.cache.get(("o1", symbol, expiry), 120, fetch)

    def closes(self, tickers: list[str], period: str = "3y") -> pd.DataFrame:
        """Daily adjusted closes for several tickers in one Yahoo request."""
        tickers = [t.strip().upper() for t in tickers if t.strip()]
        if self.demo:
            return demo.closes(tickers, int(period.rstrip("y") or 3) if period.endswith("y") else 3)
        def fetch():
            try:
                df = self._y(lambda: yf.download(tickers, period=period, interval="1d", auto_adjust=True, progress=False,
                                                 group_by="column", threads=False, timeout=30)["Close"], 40)
                if isinstance(df, pd.Series):
                    df = df.to_frame(tickers[0])
                df = df[[t for t in tickers if t in df.columns]].dropna(how="all").ffill().dropna()
                if df.shape[0] < 60 or df.shape[1] == 0:
                    raise ValueError("not enough data")
                return df
            except Exception as e:
                self._fallback(f"closes {tickers}", e)
                raise ValueError(f"No real price history for {', '.join(tickers)} from Yahoo right now. Try again in a moment.")
        return self.cache.get(("c", tuple(tickers), period), 600, fetch)

    def french_factors(self):
        """Kenneth French daily 3 factors (downloaded once a day; needs normal internet access)."""
        from . import research as RS
        import urllib.request
        def fetch():
            req = urllib.request.Request(RS.FRENCH_URL, headers=UA)
            with urllib.request.urlopen(req, timeout=12) as r:
                return RS.parse_french(r.read())
        return self.cache.get(("french",), 86400, fetch)

    def risk_free(self) -> float:
        try:
            return self.quote("^IRX", book=False)["last"] / 100
        except Exception:
            return 0.04
