"""Synthetic market data with the same shape as yfinance output.
Used when --demo is passed or when Yahoo can't be reached, so the terminal always works."""
from __future__ import annotations

import math
import time

import numpy as np
import pandas as pd

BASE = {"NQ=F": 25126.5, "ES=F": 6910.0, "YM=F": 48147.0, "RTY=F": 2581.0, "^VIX": 35.9, "^VXN": 45.25,
        "^TNX": 4.05, "^IRX": 4.12, "DX-Y.NYB": 99.8, "GC=F": 3530.0, "CL=F": 71.4, "BTC-USD": 56300.0,
        "QQQ": 612.0, "SPY": 690.0, "NVDA": 148.0, "AAPL": 255.0}


def _seed(symbol: str) -> int:
    return abs(hash(symbol)) % 2**31


def daily(symbol: str, years: int = 10) -> pd.DataFrame:
    n = years * 252
    rng = np.random.default_rng(_seed(symbol))
    vol = 0.22 if "^" not in symbol else 0.6
    r = 0.0005 + vol / math.sqrt(252) * rng.standard_t(4, n) / math.sqrt(2)
    p = BASE.get(symbol, 100.0) * np.exp(np.cumsum(r) - np.cumsum(r)[-1])
    idx = pd.bdate_range(end=pd.Timestamp.today().normalize(), periods=n, tz="America/New_York")
    hi = p * (1 + np.abs(rng.normal(0, 0.006, n)))
    lo = p * (1 - np.abs(rng.normal(0, 0.006, n)))
    op = np.r_[p[0], p[:-1]]
    return pd.DataFrame({"Open": op, "High": np.maximum.reduce([hi, op, p]), "Low": np.minimum.reduce([lo, op, p]),
                         "Close": p, "Volume": rng.integers(2e5, 8e5, n)}, index=idx)


def intraday(symbol: str, days: int = 20, minutes: int = 5) -> pd.DataFrame:
    rng = np.random.default_rng(_seed(symbol) + minutes)
    frames = []
    end = pd.Timestamp.now(tz="America/New_York").normalize()
    price = BASE.get(symbol, 100.0)
    for d in pd.bdate_range(end=end, periods=days):
        start = d - pd.Timedelta(hours=6)       # 18:00 previous day (futures session)
        idx = pd.date_range(start, d + pd.Timedelta(hours=17), freq=f"{minutes}min", inclusive="left")
        mins = idx.hour * 60 + idx.minute
        rth = (mins >= 570) & (mins < 960)
        vol_mult = np.where(rth, 1 + 2 * ((mins - 765) / 195.0) ** 2, 0.25)
        sig = 0.0009 * math.sqrt(minutes / 5) * vol_mult
        r = rng.normal(0, 1, len(idx)) * sig
        c = price * np.exp(np.cumsum(r))
        o = np.r_[price, c[:-1]]
        h = np.maximum(o, c) * (1 + np.abs(rng.normal(0, sig / 2)))
        l = np.minimum(o, c) * (1 - np.abs(rng.normal(0, sig / 2)))
        v = (rng.integers(200, 900, len(idx)) * vol_mult * 10).astype(int)
        frames.append(pd.DataFrame({"Open": o, "High": h, "Low": l, "Close": c, "Volume": v}, index=idx))
        price = c[-1]
    out = pd.concat(frames)
    scale = BASE.get(symbol, 100.0) / out["Close"].iloc[-1]
    out[["Open", "High", "Low", "Close"]] *= scale
    return out


def quote(symbol: str) -> dict:
    d = daily(symbol, 1)
    jitter = 1 + 0.0004 * math.sin(time.time() / 7 + _seed(symbol))
    last = float(d["Close"].iloc[-1] * jitter)
    prev = float(d["Close"].iloc[-2])
    tick = 0.25 if symbol.endswith("=F") else 0.01
    return {"symbol": symbol, "last": last, "prev_close": prev, "change": last - prev, "change_pct": last / prev - 1,
            "high": float(d["High"].iloc[-1]), "low": float(d["Low"].iloc[-1]), "volume": int(d["Volume"].iloc[-1]),
            "bid": last - tick, "ask": last + tick, "bid_size": 12, "ask_size": 9, "demo": True}


def news(symbol: str) -> list[dict]:
    now = int(time.time())
    heads = ["DEMO: Futures slide as tech sell-off deepens", "DEMO: Volatility index jumps above 35",
             "DEMO: Fed officials signal possible rate hike", "DEMO: Chip stocks extend weekly losses",
             "DEMO: Treasury yields fall as investors seek safety"]
    return [{"title": h, "publisher": "Demo feed", "link": "https://finance.yahoo.com", "time": now - i * 900,
             "summary": "Synthetic headline shown in demo mode."} for i, h in enumerate(heads)]


def _demo_oi(seed, kind, m, T):
    """Synthetic open interest: heavy puts below spot, heavy calls above, most near the money and in short expiries."""
    rng = np.random.default_rng(seed * (3 if kind == "put" else 7))
    centre = -0.04 if kind == "put" else 0.035
    prof = np.exp(-((m - centre) / 0.07) ** 2) * (1.25 if kind == "put" else 1.0)
    return (rng.uniform(0.4, 1.6, len(m)) * prof * 9000 / (1 + 6 * T)).astype(int) + 10


def option_chain(symbol: str, S: float, r: float = 0.04):
    """A skewed synthetic chain built from a parametric smile (for demo/testing)."""
    from .analytics import bs_price
    out = []
    for days in (7, 14, 30, 60, 90, 180):
        T = days / 365
        strikes = np.round(np.arange(S * 0.7, S * 1.3, S * 0.0125), 2)
        m = np.log(strikes / S)
        iv = 0.22 + 0.10 * np.sqrt(0.08 / max(T, 0.02)) * np.maximum(-m, 0) * 4 + 0.04 * m**2 * 20 + 0.03 / math.sqrt(T * 12)
        frames = {}
        for kind in ("call", "put"):
            px = bs_price(S, strikes, T, r, iv, kind)
            frames[kind] = pd.DataFrame({"strike": strikes, "bid": px * 0.98, "ask": px * 1.02, "lastPrice": px,
                                         "openInterest": _demo_oi(days, kind, m, T),
                                         "volume": (_demo_oi(days + 1, kind, m, T) * 0.12).astype(int)})
        exp = (pd.Timestamp.today() + pd.Timedelta(days=days)).strftime("%Y-%m-%d")
        out.append({"expiry": exp, "T": T, "calls": frames["call"], "puts": frames["put"]})
    return out


def closes(tickers, years: int = 3) -> pd.DataFrame:
    """Correlated synthetic prices from a 3-factor model (market, tech, rates)."""
    n = years * 252
    rng = np.random.default_rng(11)
    f = rng.standard_normal((n, 3)) * np.array([0.011, 0.007, 0.005])
    regime = (np.sin(np.arange(n) / 90) > 0.6)                  # stress spells: higher market vol
    f[:, 0] *= np.where(regime, 2.2, 1.0)
    out = {}
    for i, t in enumerate(tickers):
        r2 = np.random.default_rng(i + 100)
        beta = np.array([0.8 + 0.6 * r2.random(), (1.2 if t in ("NVDA", "AMD", "MSFT", "AAPL", "QQQ", "META", "GOOGL", "AVGO") else -0.3) * r2.random(), r2.normal(0, 0.8)])
        r = f @ beta + r2.standard_normal(n) * 0.01 + 0.0003
        out[t] = BASE.get(t, 100.0) * np.exp(np.cumsum(r) - np.cumsum(r)[-1])
    idx = pd.bdate_range(end=pd.Timestamp.today().normalize(), periods=n)
    return pd.DataFrame(out, index=idx)
