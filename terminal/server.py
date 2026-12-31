"""Tiny threaded HTTP server: serves the web UI and a JSON API. Standard library only."""
from __future__ import annotations

import json
import sys
import threading
import time
import math
import mimetypes
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from http.cookies import SimpleCookie

import numpy as np
import pandas as pd

from . import analytics as A
from . import gamma as G
from . import signals as SG
from . import world as W
from . import board as BD
from . import surfaces as SF
from . import rithmic as RT
from . import range_model as RG
from . import meanrev as MR
from . import voldesk as VD
from . import research as RS
from .data import WATCHLIST, MarketData

WEB = (Path(getattr(sys, "_MEIPASS", "")) / "web") if getattr(sys, "frozen", False) else Path(__file__).resolve().parent.parent / "web"
from . import updater
WEB = updater.pick_web(WEB)
FUTURES_PV = {"NQ=F": 20, "MNQ=F": 2, "ES=F": 50, "MES=F": 5, "YM=F": 5, "RTY=F": 50}


def clean(o):
    """Make anything JSON-safe (numpy, pandas, NaN)."""
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.floating, float)):
        f = float(o)
        return f if math.isfinite(f) else None
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, (pd.Series, np.ndarray)):
        return clean(list(o))
    if isinstance(o, pd.Timestamp):
        return o.isoformat()
    return o


class API:
    def __init__(self, md: MarketData, ibkr=None):
        self.md, self.ibkr = md, ibkr
        self._ol, self._olk, self._od = threading.Lock(), {}, {}

    # ---------------------------------------------------------------- endpoints
    def update_status(self, q):
        from . import updater
        return updater.STATE

    def status(self, q):
        return {"demo": self.md.demo, "errors": self.md.errors[-8:], "feed": None if self.md.demo else self.md.feed_state(), "watchlist": WATCHLIST,
                "ibkr": None if self.ibkr is None else (self.ibkr.error or "connected")}

    def watchlist(self, q):
        syms = q.get("s", [",".join(WATCHLIST)])[0].split(",")
        return self.md.quotes(syms)

    def quote(self, q):
        return self.md.quote(q["s"][0], book=q.get("book", ["1"])[0] != "0")

    def search(self, q):
        return self.md.search(q.get("q", [""])[0])

    def bars(self, q):
        s, iv, per = q["s"][0], q.get("interval", ["5m"])[0], q.get("period", ["5d"])[0]
        df = self.md.bars(s, iv, per)
        intraday = self.md.parse_interval(iv)[1] in ("m", "h")
        out = {"symbol": s, "interval": iv, "t": [int(t.timestamp()) for t in df.index],
               "o": df["Open"], "h": df["High"], "l": df["Low"], "c": df["Close"], "v": df["Volume"]}
        if intraday:
            out["src"] = self.md.backup_on(s) if len(df) and time.time() - df.index[-1].timestamp() < 7200 else ""
            v = A.session_vwap(df, futures=s.endswith("=F"))
            out.update({k: v[k] for k in ("vwap", "up1", "dn1", "up2", "dn2")})
            out["sess"] = pd.factorize(A.session_keys(df.index, s.endswith("=F")))[0].tolist()
        else:
            for w in (20, 50, 200):
                out[f"sma{w}"] = df["Close"].rolling(w).mean()
        return out

    def dom(self, q):
        s = q["s"][0]
        qt = self.md.quote(s)
        book = self.ibkr.depth(s) if self.ibkr else None
        # volume-at-price profile from today's 1-minute bars (what actually traded at each level)
        df = self.md.cache.get(("dom", s), 20, lambda: self.md.bars(s, "1m", "1d"))
        tick = 0.25 if s.endswith("=F") else 0.01
        step = tick * (8 if s.endswith("=F") else 10)
        prof = {}
        if len(df):
            lv = (df["Close"] / step).round() * step
            prof = df.groupby(lv)["Volume"].sum()
            prof = {f"{float(k):.4f}": int(v) for k, v in prof.items()}
        return {"symbol": s, "last": qt.get("last"), "bid": qt.get("bid"), "ask": qt.get("ask"),
                "bid_size": qt.get("bid_size"), "ask_size": qt.get("ask_size"), "book": book,
                "profile": prof, "step": step,
                "source": "IBKR level 2" if book else "Yahoo top of book + volume at price (not a live order book)"}

    def news(self, q):
        return self.md.news(q.get("s", [None])[0])

    def backtest(self, q):
        s, years = q["s"][0], int(q.get("years", ["10"])[0])
        df = self.md.bars(s, "1d", f"{years}y")
        bt = A.backtest_daily(df["Close"])
        for v in bt["strategies"].values():
            v.pop("returns")
        return bt

    def montecarlo(self, q):
        g = lambda k, d: float(q.get(k, [d])[0])
        s, strat = q["s"][0], q.get("strategy", ["Buy & hold"])[0]
        horizon, paths = int(g("horizon", 252)), min(int(g("paths", 3000)), 10000)
        df = self.md.bars(s, "1d", q.get("years", ["10y"])[0] if q.get("years", ["10"])[0].endswith("y") else q.get("years", ["10"])[0] + "y")
        bt = A.backtest_daily(df["Close"])
        r = bt["strategies"][strat]["returns"].iloc[1:]
        mc = A.monte_carlo_bootstrap(r, horizon=horizon, paths=paths, block=int(g("block", 20)), seed=int(g("seed", 7)),
                                     method=q.get("method", ["block"])[0], ruin=g("ruin", 20) / 100, target=g("target", 10) / 100,
                                     df_t=g("dft", 5), capital=g("capital", 100000), drift_shift=g("drift", 0) / 100)
        vol_sym = {"NQ=F": "^VXN", "QQQ": "^VXN", "ES=F": "^VIX", "SPY": "^VIX"}.get(s)
        sigma = (self.md.quote(vol_sym, book=False)["last"] / 100) if vol_sym else float(df["Close"].pct_change().tail(30).std() * math.sqrt(252))
        S0 = float(df["Close"].iloc[-1])
        mc["gbm_1m"] = A.gbm_distribution(S0, sigma, 21 / 252, self.md.risk_free())
        mc["gbm_1m"].update({"S0": S0, "sigma": sigma, "vol_source": vol_sym or "30d realised"})
        mc["strategy"] = strat
        mc["symbol"] = s
        return mc

    def vwaplab(self, q):
        s, iv = q["s"][0], q.get("interval", ["5m"])[0]
        per = {"1m": "7d", "2m": "60d", "5m": "60d", "15m": "60d", "30m": "60d", "60m": "730d"}.get(iv, "60d")
        df = self.md.bars(s, iv, per)
        mk = q.get("market", ["auto"])[0]
        if mk == "auto":
            mk = "futures" if s.endswith("=F") else "crypto" if s.endswith("-USD") else "forex" if s.endswith("=X") else "stock"
        pv = FUTURES_PV.get(s, 1) if mk == "futures" else float(q.get("qty", ["100" if mk == "stock" else "100000" if mk == "forex" else "1"])[0])
        fut = mk == "futures"
        res = A.vwap_strategies(df, point_value=pv, cost_pts=float(q.get("cost", ["0.5"])[0]), k_band=float(q.get("k", ["2"])[0]),
                                or_minutes=int(q.get("or", ["30"])[0]), futures=fut, market=mk)
        ctx = A.vwap_context(df, pv, futures=fut, market=mk)
        return {"symbol": s, "interval": iv, "market": mk, "point_value": pv, "bars": len(df),
                "from": str(df.index[0])[:10], "to": str(df.index[-1])[:10], "results": res, "context": ctx}

    def surface(self, q):
        s = q.get("s", ["QQQ"])[0]
        S = self.md.quote(s)["last"]
        return A.iv_surface(self.md.option_chains(s), S, self.md.risk_free())

    PROXY = {"NQ=F": "QQQ", "MNQ=F": "QQQ", "ES=F": "SPY", "MES=F": "SPY", "YM=F": "DIA", "RTY=F": "IWM",
             "^NDX": "QQQ", "^GSPC": "SPY", "GC=F": "GLD", "CL=F": "USO", "BTC-USD": "IBIT"}
    VOLIDX = {"QQQ": "^VXN", "SPY": "^VIX", "IWM": "^RVX", "DIA": "^VXD", "GLD": "^GVZ", "USO": "^OVX"}

    def chain(self, q):
        s = q.get("s", ["QQQ"])[0].upper()
        s = self.PROXY.get(s, s)
        S = self.md.quote(s, book=False)["last"]
        dates = self.md.option_dates(s)
        i = max(0, min(int(q.get("exp", ["0"])[0]), len(dates) - 1))
        for n in range(3):                             # today's date can be empty after the close: open the next one
            try:
                one = self.md.option_chain_one(s, dates[i])
                break
            except ValueError:
                if n == 2 or i != n or i + 1 >= len(dates):
                    raise
                i += 1
        close = self.md.bars(s, "1d", "2y")["Close"]
        vi = None
        if s in self.VOLIDX:
            try:
                vi = self.md.closes([self.VOLIDX[s]], "10y").iloc[:, 0].rename(self.VOLIDX[s])
            except Exception:
                vi = None
        out = A.chain_report([one], S, self.md.risk_free(), close, 0, vol_index=vi)
        out["expiries"], out["exp"] = dates, i
        out["underlying"] = s
        return out


    def signals(self, q):
        """Volatility-regime rules + quant strategy ensemble for a futures symbol (daily, 10 years)."""
        s = q.get("s", ["NQ=F"])[0]
        g = lambda k, d: float(q.get(k, [d])[0])
        df = self.md.bars(s, "1d", "10y")
        vsym = SG.VOL_FOR.get(s, "^VIX")
        try:
            vol = self.md.closes([vsym], "10y").iloc[:, 0]
        except Exception:
            vol = None
        out = SG.signal_report(df, vol, vsym, point_value=FUTURES_PV.get(s), account=g("account", 50000),
                               risk_pct=g("risk", 1), lo=g("lo", 0.30), hi=g("hi", 0.70), atr_mult=g("atr", 1.5))
        out["symbol"] = s
        return out

    def gamma(self, q):
        return self._once(("gm", q.get("s", ["NQ=F"])[0].upper(), q.get("show", ["0.12"])[0], q.get("days", ["45"])[0]), 45, lambda: self._gamma(q))

    def _gamma(self, q):
        """Gamma levels (call wall, put wall, gamma flip, magnet) from the ETF option chain, mapped to the futures price."""
        s = q.get("s", ["NQ=F"])[0].upper()
        proxy = self.PROXY.get(s, s)
        qt = self.md.quote(proxy, book=False) or {}
        S = qt.get("last") or 0.0
        if S <= 0:
            return {"ok": False, "error": f"No live price for {proxy} right now (Yahoo not answering). Press refresh in a moment.", "spot": 0, "symbol": s, "underlying": proxy}
        try:
            chains = self.md.option_chains(proxy, max_exp=12)
        except Exception:
            chains = None
        if not chains:
            return {"ok": False, "error": f"No option chain for {proxy} from Yahoo right now. Press refresh in a moment.", "spot": S, "symbol": s, "underlying": proxy}
        out = G.gamma_levels(chains, S, self.md.risk_free(), max_days=float(q.get("days", [45])[0]), show=float(q.get("show", [0.12])[0]))
        have = {c["expiry"] for c in chains}
        out["missing"] = [e for e in self.md.chain_missing.get(proxy, []) if e not in have]
        out.update({"symbol": s, "underlying": proxy, "demo": self.md.demo})
        if not out.get("ok"):
            return out
        ratio = 1.0
        if proxy != s:
            try:
                ratio = (self.md.quote(s, book=False) or {}).get("last", 0) / S or 1.0
            except Exception:
                ratio = 1.0
        out["ratio"] = ratio
        out["futures_spot"] = S * ratio
        for k in ("flip", "call_wall", "put_wall", "magnet"):
            out[k + "_fut"] = out[k] * ratio if out.get(k) else None
        for lv in out["levels"]:
            lv["price"] = lv["strike"] * ratio
        return out

    def board(self, q):
        s = q.get("s", ["NQ=F"])[0]; tf = q.get("tf", ["d"])[0]
        df = self.md.bars(s, "60m" if tf == "h" else "1d", "2y" if tf == "h" else "10y")
        vsym = SG.VOL_FOR.get(s, "^VIX")
        try:
            vol = self.md.closes([vsym], "10y").iloc[:, 0]
        except Exception:
            vol = None
        extra = None
        if tf != "h":
            try:
                cl = self.md.closes(["ES=F", "^VIX", "DX-Y.NYB", "^TNX", "GC=F"], "3y"); extra = {c: cl[c] for c in cl.columns}
            except Exception:
                extra = None
        out = BD.board(df, vol, extra, bars_per_year=(252 * 23 if tf == "h" else 252), vol_name=vsym)
        out.update({"symbol": s, "tf": tf, "vol_symbol": vsym})
        return out

    def surf_opt(self, q):
        s = q.get("s", ["QQQ"])[0].upper(); s = self.PROXY.get(s, s)
        S = self.md.quote(s, book=False)["last"]
        out = SF.options(self.md.option_chains(s, max_exp=10), S, self.md.risk_free())
        out["underlying"] = s; out["demo"] = bool(self.md.demo)
        return out

    def rithmic_status(self, q):
        return {"ok": True, "state": RT.status(), "systems": RT.SYSTEMS, "lib": RT._lib() is not None}

    def mread(self, q):
        """One plain signal from the QQQ or SPY option surfaces (IV, gamma, delta, volume, vanna, volga)."""
        s = q.get("s", ["QQQ"])[0].upper(); s = self.PROXY.get(s, s)
        S = self.md.quote(s, book=False)["last"]
        ch = self.md.option_chains(s, max_exp=10)
        opt = SF.options(ch, S, self.md.risk_free())
        rank = rv = None
        try:
            v = self.md.closes([self.VOLIDX.get(s, "^VIX")], "1y").iloc[:, 0].dropna()
            rank = float((v.iloc[:-1] < v.iloc[-1]).mean())
            d = self.md.bars(s, "1d", "3mo"); lr = np.log(d["Close"].astype(float)).diff().dropna()
            rv = float(lr.iloc[-20:].std() * math.sqrt(252)) if len(lr) > 15 else None
        except Exception:
            pass
        out = SF.market_read(opt, ch, rank, rv)
        out["underlying"] = s; out["demo"] = bool(self.md.demo)
        return out

    def sharpe(self, q):
        """Sharpe ratio = (average return - risk-free rate) / volatility of returns, yearly numbers, from daily closes."""
        s = q.get("s", ["NQ=F"])[0]
        rf = float(q.get("rf", ["0"])[0]) / 100.0
        df = self.md.bars(s, "1d", "5y")
        if df is None or len(df) < 40 or "Close" not in df.columns:
            return {"ok": False, "error": "Not enough daily history for this symbol."}
        c = df["Close"].dropna()
        r = c.pct_change().dropna()
        k = 365 if s.upper().endswith("-USD") else 252
        rows = []
        for label, n in (("1 month", 21), ("3 months", 63), ("6 months", 126), ("1 year", 252), ("3 years", 756)):
            if len(r) < max(15, int(n * 0.9)):
                continue
            x = r.tail(n)
            mu, sd = float(x.mean()) * k, float(x.std(ddof=1)) * math.sqrt(k)
            rows.append({"label": label, "days": int(len(x)), "ret": mu, "vol": sd, "total": float((1 + x).prod() - 1),
                         "sharpe": (mu - rf) / sd if sd > 0 else None})
        return {"ok": True, "symbol": s, "rf": rf, "periods_per_year": k, "rows": rows, "as_of": str(c.index[-1])[:10]}

    def _once(self, key, ttl, fn):
        """Several charts asking for the same heavy result: work it out once and share it. Errors are not kept."""
        with self._ol:
            lk = self._olk.setdefault(key, threading.Lock())
        with lk:
            hit = self._od.get(key)
            if hit and time.time() - hit[0] < ttl:
                return hit[1]
            out = fn()
            if out.get("ok"):
                self._od[key] = (time.time(), out)
            return out

    def exprange(self, q):
        return self._once(("rng", q.get("s", ["NQ=F"])[0]), 600, lambda: self._exprange(q))

    def _exprange(self, q):
        """Expected high-low range of the next session: day + week + month + implied vol (VXN / VIX)."""
        s = q.get("s", ["NQ=F"])[0]
        df = self.md.bars(s, "1d", "10y")
        vsym = SG.VOL_FOR.get(s, "^VIX")
        try:
            vol = self.md.closes([vsym], "10y").iloc[:, 0]
        except Exception:
            vol = None
        out = RG.expected_range(df, vol, SG.VOL_NAME.get(vsym, "VIX"))
        out["symbol"] = s
        out["demo"] = bool(self.md.demo)
        return out

    def voldesk(self, q):
        """Volatility desk for the Quant tab (fear gauges, IV vs realized, forecast, straddle edge, Greeks)."""
        s = q.get("s", ["NQ=F"])[0].upper()
        c = getattr(self, "_vd_cache", None)
        if c is None:
            c = self._vd_cache = {}
        hit = c.get(s)
        if hit and time.time() - hit[0] < 120:
            return hit[1]
        out = VD.report(self.md, s, self.PROXY, self.VOLIDX)
        c[s] = (time.time(), out)
        return out

    def meanrev(self, q):
        """Ornstein-Uhlenbeck mean reversion of VIX and VXN (fit by regression, plus simulated paths)."""
        out = {"ok": True}
        days = int(max(10, min(250, float(q.get("days", ["60"])[0])))); years = int(max(1, min(10, float(q.get("years", ["1"])[0]))))
        for key, sym, nm in (("vix", "^VIX", "VIX"), ("vxn", "^VXN", "VXN")):
            try:
                out[key] = MR.report(self.md.closes([sym], "10y").iloc[:, 0], nm, days, years)
            except Exception as e:
                out[key] = {"ok": False, "error": str(e)}
        return out

    def ivhist(self, q):
        """VIX and VXN over time with their IV percentile: on how many % of the last 252 days volatility was lower than that day."""
        years = int(max(1, min(10, float(q.get("years", ["1"])[0]))))
        out = {"ok": True}
        for key, sym in (("vxn", "^VXN"), ("vix", "^VIX")):
            try:
                c = self.md.closes([sym], "10y").iloc[:, 0].dropna().astype(float)
                pct = c.rolling(252).apply(lambda w: (w < w[-1]).mean(), raw=True)
                rank = (c - c.rolling(252).min()) / (c.rolling(252).max() - c.rolling(252).min())
                k = pct.dropna().index[-252 * years:]
                out[key] = {"dates": [str(i)[:10] for i in k], "iv": [round(float(x), 2) for x in c[k]],
                            "pct": [round(float(x) * 100, 1) for x in pct[k]], "rank": round(float(rank.iloc[-1]) * 100, 1)}
            except Exception as e:
                out[key] = {"error": str(e)}
        return out

    def volvol(self, q):
        """Volatility of volatility: how fast VIX and VXN themselves move (VVIX from CBOE, VXN one computed from its own changes)."""
        out = {"ok": True}
        for key, sym in (("vix", "^VIX"), ("vxn", "^VXN")):
            try:
                c = self.md.closes([sym], "2y").iloc[:, 0].dropna()
                lr = np.log(c).diff().dropna()
                rv = (lr.rolling(20).std() * math.sqrt(252) * 100).dropna()
                out[key] = {"level": float(c.iloc[-1]), "volvol": float(rv.iloc[-1]), "rank": float((rv.tail(252).iloc[:-1] < rv.iloc[-1]).mean()),
                            "source": "computed from the last 20 days of changes"}
            except Exception as e:
                out[key] = {"error": str(e)}
        try:
            vv = float(self.md.quote("^VVIX", book=False)["last"])
            if vv > 0 and "error" not in out["vix"]:
                out["vix"]["volvol"] = vv
                out["vix"]["source"] = "CBOE VVIX"
                try:
                    h = self.md.closes(["^VVIX"], "1y").iloc[:, 0].dropna()
                    out["vix"]["rank"] = float((h.iloc[:-1] < h.iloc[-1]).mean())
                except Exception:
                    pass
        except Exception:
            pass
        return out

    def surf_px(self, q):
        s = q.get("s", ["NQ=F"])[0]
        out = {"ok": True, "symbol": s, "demo": bool(self.md.demo)}
        try:
            out["season"] = SF.seasonality(self.md.bars(s, "60m", "2y"))
        except Exception as e:
            out["season"] = {"ok": False, "error": str(e)}
        d = self.md.bars(s, "1d", "3y")
        out["rv"] = SF.realized_surface(d["Close"])
        try:
            lst = [s] + [t for t in ["ES=F", "YM=F", "RTY=F", "GC=F", "CL=F", "DX-Y.NYB", "^TNX", "^VIX", "BTC-USD"] if t != s]
            cl = self.md.closes(lst, "2y")
            cl = cl[[c for c in lst if c in cl.columns]].dropna(how="all")
            out["corr"] = SF.correlation(cl)
        except Exception as e:
            out["corr"] = {"ok": False, "error": str(e)}
        lr = np.log(d["Close"].astype(float)).diff().dropna()
        rv = float(lr.iloc[-20:].std() * math.sqrt(252)) if len(lr) > 25 else None
        iv = None
        try:
            vsym = SG.VOL_FOR.get(s, "^VIX"); v = self.md.closes([vsym], "1y").iloc[:, 0].dropna()
            iv = float(v.iloc[-1]) / 100
        except Exception:
            pass
        out["cone"] = SF.cone(float(d["Close"].iloc[-1]), iv or rv, rv)
        out["iv_src"] = "vol index" if iv else "realized 20d"
        return out

    # ---- World page ----
    def calendar(self, q):
        return W.calendar(self.md.demo)

    def worldnews(self, q):
        return W.news(self.md.demo)

    def planes(self, q):
        return W.planes(self.md.demo, int(q.get("limit", [1500])[0]))

    def quant(self, q):
        s = q.get("s", ["NQ=F"])[0]
        close = self.md.bars(s, "1d", "10y")["Close"]
        try:
            hourly = self.md.bars(s, "60m", "6mo")
        except Exception:
            hourly = None
        out = A.quant_report(close, hourly)
        out["symbol"] = s
        return out

    def strategies(self, q):
        idx = pd.date_range("2020-01-01", periods=300, freq="B")
        return list(A.strategy_positions(pd.Series(np.linspace(100, 120, 300), index=idx)).keys())

    def bs(self, q):
        g = lambda k, d: float(q.get(k, [d])[0])
        S, K, T, r, sig = g("S", 100), g("K", 100), g("days", 30) / 365, g("r", 4) / 100, g("sigma", 25) / 100
        kind = q.get("kind", ["call"])[0]
        out = A.bs_greeks(S, K, T, r, sig, kind)
        xs = np.linspace(S * 0.8, S * 1.2, 81)
        out["curve"] = {"S": xs, "now": A.bs_price(xs, K, T, r, sig, kind),
                        "expiry": np.maximum(xs - K, 0) if kind == "call" else np.maximum(K - xs, 0)}
        return out

    def payoff(self, q):
        legs = json.loads(q["legs"][0])
        return A.strategy_payoff(legs, float(q["S"][0]))

    def var(self, q):
        tick = q.get("tickers", ["QQQ,SPY,TLT,GLD"])[0].split(",")
        w = q.get("weights", [""])[0]
        weights = [float(x) for x in w.split(",")] if w else None
        px = self.md.closes(tick, q.get("period", ["5y"])[0])
        if weights is not None and len(weights) != px.shape[1]:
            weights = None
        return A.var_report(px, weights, conf=float(q.get("conf", ["0.99"])[0]),
                            horizon=int(q.get("horizon", ["1"])[0]), notional=float(q.get("notional", ["100000"])[0]))

    # ------------------------------------------------------------------ portfolio / factor research
    def portfolio(self, q):
        g = lambda k, d: float(q.get(k, [d])[0])
        tick = [t.strip().upper() for t in q.get("tickers", ["QQQ,SPY,TLT,GLD,BTC-USD"])[0].split(",") if t.strip()][:20]
        px = self.md.closes(tick, q.get("period", ["3y"])[0])
        wl = lambda k: [float(x) for x in q[k][0].split(",")] if q.get(k, [""])[0] else None
        return RS.portfolio_report(px, rf=g("rf", 5) / 100, T=g("T", .5), weights=wl("weights"), current=wl("current"), value=g("value", 100000),
                                   allow_short=q.get("short", ["0"])[0] == "1", A=g("A", 3), window=int(g("window", 63)),
                                   max_w=g("maxw", 100) / 100, target=q.get("target", ["tangency"])[0])

    def capm(self, q):
        s, b = q.get("s", ["QQQ"])[0], q.get("bench", ["SPY"])[0]
        px = self.md.closes([s, b], q.get("period", ["3y"])[0])
        out = RS.capm(px[s], px[b], rf=float(q.get("rf", ["5"])[0]) / 100)
        out.update({"symbol": s, "bench_symbol": b})
        return out

    def research(self, q):
        s, b = q.get("s", ["NVDA"])[0].upper(), q.get("bench", ["SPY"])[0].upper()
        per, rf, win = q.get("period", ["5y"])[0], float(q.get("rf", ["5"])[0]) / 100, int(q.get("window", ["126"])[0])
        etfs = ["SPY", "IWM", "IWB", "IWD", "IWF"]
        tick = list(dict.fromkeys([s, b] + etfs))
        px = self.md.closes(tick, per)
        fac, src = None, "ETF proxies (SPY, IWM-IWB, IWD-IWF)"
        if q.get("src", ["etf"])[0] == "french" and not self.md.demo:
            try:
                fac = self.md.french_factors()
                src = "Kenneth French data library (daily 3 factors)"
            except Exception as e:
                src = f"ETF proxies (Kenneth French library not reachable: {type(e).__name__})"
        if fac is None:
            fac = RS.etf_factors(px[etfs], rf)
        out = RS.research_report(px[s], px[b], fac, src, rf=rf, window=win, name=s)
        out.update({"symbol": s, "bench_symbol": b})
        return out

    def pca(self, q):
        tick = q.get("tickers", ["AAPL,MSFT,NVDA,AMZN,META,GOOGL,AVGO,TSLA,JPM,XOM,JNJ,PG,KO,WMT,TLT,GLD"])[0].split(",")
        px = self.md.closes(tick, q.get("period", ["3y"])[0])
        return A.pca_report(px)

    def rt(self, q):
        """Real-time ticks from IBKR (no delay). Free real-time feeds (Binance, Finnhub) connect
        straight from the browser, so they don't go through this server."""
        s, since = q["s"][0], float(q.get("since", ["0"])[0])
        if self.ibkr is None:
            return {"provider": "IBKR", "connected": False, "error": "IBKR mode is off",
                    "help": "IBKR is the only zero-delay NQ source. 1) Install TWS or IB Gateway and log in. "
                            "2) In TWS: Edit, then Global Configuration, then API, then Settings: tick 'Enable ActiveX and Socket Clients', port 7497. "
                            "3) Have a CME real-time data subscription on the account. "
                            "4) Close this terminal and open START_IBKR.bat. "
                            "Until then use the 'Yahoo NQ' feed (free, ~10 min delayed) or Binance (crypto, live)."}
        return self.ibkr.realtime(s, since)

    def size(self, q):
        g = lambda k, d: float(q.get(k, [d])[0])
        return A.position_size(g("account", 50000), g("risk", 1), g("stop", 20), g("pv", 20))


def make_handler(api: API, auth=None, store=None):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _token(self):
            c = SimpleCookie(self.headers.get("Cookie", ""))
            return c["rod_session"].value if "rod_session" in c else None

        def _owner(self):
            return (auth.me(self._token()) if auth is not None else None) or "local"

        def _store(self):
            nonlocal store
            if store is None:
                from .store import Store
                store = Store()
            return store

        def _authed(self):
            return auth is None or auth.me(self._token()) is not None

        def _send(self, code, body: bytes, ctype="application/json", cookie=None):
            self.send_response(code)
            if cookie is not None:
                self.send_header("Set-Cookie", cookie)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            u = urlparse(self.path)
            if u.path == "/api/store/paper":
                if not self._authed():
                    return self._send(401, b'{"error":"login"}')
                try:
                    n = min(int(self.headers.get("Content-Length", 0)), 2_000_000)
                    body = json.loads(self.rfile.read(n) or b"{}")
                    self._store().put(self._owner(), "paper", body)
                    return self._send(200, b'{"ok":true}')
                except Exception:
                    return self._send(400, b'{"error":"could not save"}')
            if u.path == "/api/update_install":
                org = self.headers.get("Origin")
                if not self._authed() or not org or urlparse(org).netloc != self.headers.get("Host"):
                    return self._send(403, b'{"error":"not allowed"}')         # only our own page may restart the app
                from . import updater
                return self._send(200, json.dumps(updater.install_now()).encode())
            if u.path in ("/api/rithmic/login", "/api/rithmic/logout"):
                if not self._authed():
                    return self._send(401, b'{"error":"login"}')
                try:
                    n = min(int(self.headers.get("Content-Length", 0)), 4000)
                    b = json.loads(self.rfile.read(n) or b"{}")
                    out = RT.logout() if u.path.endswith("logout") else RT.login(b.get("user"), b.get("password"), b.get("system"), b.get("kind"))
                except Exception:
                    out = {"ok": False, "error": "Could not connect to Rithmic."}
                return self._send(200, json.dumps(out).encode())
            if auth is None or not u.path.startswith("/api/auth/"):
                return self._send(404, b'{"error":"unknown endpoint"}')
            act = u.path[10:]
            org = self.headers.get("Origin")
            if act.startswith("google") and org and urlparse(org).netloc != self.headers.get("Host"):
                return self._send(403, b'{"error":"wrong origin"}')       # only our own pages may use the Google sign-in
            try:
                n = min(int(self.headers.get("Content-Length", 0)), 600_000 if act == "profile" else 10_000)
                b = json.loads(self.rfile.read(n) or b"{}")
                if act == "logout":
                    out = auth.logout(self._token())
                    return self._send(200, json.dumps(out).encode(), cookie="rod_session=; Path=/; Max-Age=0")
                fn = {"signup": lambda: auth.signup(b.get("email"), b.get("password")),
                      "verify": lambda: auth.verify(b.get("email"), b.get("code")),
                      "resend": lambda: auth.resend(b.get("email")),
                      "login": lambda: auth.login(b.get("email"), b.get("password")),
                      "forgot": lambda: auth.forgot(b.get("email")),
                      "reset": lambda: auth.reset(b.get("email"), b.get("code"), b.get("password")),
                      "google_start": lambda: auth.google_start(self.server.server_port),
                      "google_finish": lambda: auth.google_finish(b.get("state"), b.get("credential")),
                      "google_poll": lambda: auth.google_poll(b.get("ticket")),
                      "profile": lambda: auth.update_profile(self._token(), b.get("name"), b.get("phone"), b.get("avatar")),
                      "password": lambda: auth.change_password(self._token(), b.get("current"), b.get("new"))}.get(act)
                if fn is None:
                    return self._send(404, b'{"error":"unknown endpoint"}')
                out = fn()
                tok = out.pop("_token", None)
                ck = f"rod_session={tok}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax" if tok else None
                return self._send(200, json.dumps(out).encode(), cookie=ck)
            except Exception as e:
                msg = str(e) if e.__class__.__name__ == "AuthError" else "Something went wrong. Try again."
                return self._send(400, json.dumps({"error": msg}).encode())

        def do_GET(self):
            u = urlparse(self.path)
            if auth is not None and u.path == "/api/auth/me":
                pr = auth.profile(self._token())
                return self._send(200 if pr else 401, json.dumps(pr if pr else {"error": "login"}).encode())
            if auth is not None and u.path == "/api/auth/config":
                return self._send(200, json.dumps({"google": auth.google_client_id()}).encode())
            if u.path == "/api/store/paper":
                if not self._authed():
                    return self._send(401, b'{"error":"login"}')
                return self._send(200, json.dumps({"data": self._store().get(self._owner(), "paper")}).encode())
            if u.path.startswith("/api/"):
                if not self._authed():
                    return self._send(401, b'{"error":"login"}')
                name = u.path[5:]
                fn = getattr(api, name, None)
                if fn is None or name.startswith("_"):
                    return self._send(404, b'{"error":"unknown endpoint"}')
                try:
                    data = clean(fn(parse_qs(u.query)))
                    return self._send(200, json.dumps(data, separators=(",", ":")).encode())
                except Exception as e:
                    traceback.print_exc()
                    try:
                        fr = traceback.extract_tb(e.__traceback__)[-1]; where = f" [at {Path(fr.filename).name}:{fr.lineno} in {fr.name}]"
                    except Exception:
                        where = ""
                    return self._send(500, json.dumps({"error": f"{type(e).__name__}: {e}{where}"}).encode())
            if auth is not None and u.path == "/google":
                return self._send(200, (WEB / "google.html").read_bytes(), "text/html; charset=utf-8")
            path = (WEB / (u.path.lstrip("/") or "index.html")).resolve()
            if WEB not in path.parents and path != WEB / "index.html" or not path.is_file():
                return self._send(404, b"not found", "text/plain")
            ctype = mimetypes.guess_type(str(path))[0] or "application/octet-stream"
            return self._send(200, path.read_bytes(), ctype)

    return Handler


class _Server(ThreadingHTTPServer):
    """HTTP server without the slow parts of the standard one: no reverse-DNS lookup of the PC name
    (socket.getfqdn can take 10-60 s on some Windows networks), a long connection queue, and on Windows
    no port sharing (an old copy of the app can never answer in place of the new one)."""
    daemon_threads = True
    request_queue_size = 128
    allow_reuse_address = sys.platform != "win32"

    def server_bind(self):
        import socketserver
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[0], self.server_address[1]


def serve(port=8765, demo=False, ibkr=False, host="127.0.0.1", login=False):
    md = MarketData(demo_mode=demo)
    depth = None
    if ibkr:
        from .ibkr import IBKRDepth
        depth = IBKRDepth()
    from .auth import Auth
    httpd = _Server((host, port), make_handler(API(md, depth), Auth() if login else None))
    return httpd, md
