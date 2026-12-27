"""Volatility desk: are options cheap or expensive? Fear gauges (VIX / VXN), implied vs realized volatility,
own volatility forecast, straddle edge and ATM Greeks. Every block is optional: one failure never hides the rest."""
from __future__ import annotations
import math
import numpy as np
import pandas as pd
from scipy.stats import norm

from . import analytics as A

TD = 252


def _nd(x: pd.Series) -> pd.Series:
    x = x.copy(); i = pd.to_datetime(x.index)
    if getattr(i, "tz", None) is not None:
        i = i.tz_localize(None)
    x.index = i.normalize()
    return x[~x.index.duplicated(keep="last")]


def _gauge(c: pd.Series) -> dict:
    c = c.dropna().astype(float)
    y = c.tail(252)
    last = float(c.iloc[-1])
    rank = float((y.iloc[:-1] < last).mean()) if len(y) > 20 else None
    ch = lambda n: float(last - c.iloc[-1 - n]) if len(c) > n else None
    return {"last": last, "rank": rank, "chg5": ch(5), "chg21": ch(21), "hi": float(y.max()), "lo": float(y.min())}


def _bs_straddle(S, K, T, r, sig):
    if sig <= 0 or T <= 0:
        return None
    sq = math.sqrt(T); d1 = (math.log(S / K) + (r + 0.5 * sig * sig) * T) / (sig * sq); d2 = d1 - sig * sq
    c = S * norm.cdf(d1) - K * math.exp(-r * T) * norm.cdf(d2)
    p = K * math.exp(-r * T) * norm.cdf(-d2) - S * norm.cdf(-d1)
    return float(c + p)


def report(md, symbol: str, proxy_map: dict, vol_map: dict) -> dict:
    proxy = proxy_map.get(symbol.upper(), symbol.upper())
    vsym = vol_map.get(proxy, "^VXN" if proxy in ("QQQ",) else "^VIX")
    vname = {"^VXN": "VXN", "^VIX": "VIX"}.get(vsym, vsym)
    out = {"ok": True, "symbol": symbol, "proxy": proxy, "vol_symbol": vsym, "vol_name": vname, "demo": bool(md.demo)}

    # ---- 1. fear gauges
    try:
        cl = md.closes(["^VXN", "^VIX"], "2y")
        out["gauges"] = {"vxn": _gauge(cl["^VXN"]), "vix": _gauge(cl["^VIX"])}
        g = out["gauges"]; out["gap"] = g["vxn"]["last"] - g["vix"]["last"]
    except Exception as e:
        out["gauges"] = None; out["gauges_error"] = str(e)
        cl = None

    # ---- 2. implied vs realized history
    close = None
    try:
        close = _nd(md.bars(proxy, "1d", "3y")["Close"].dropna().astype(float))
        lr = np.log(close).diff().dropna()
        rv20 = (lr.rolling(20).std() * math.sqrt(TD) * 100)
        rv60 = (lr.rolling(60).std() * math.sqrt(TD) * 100)
        iv = _nd(md.closes([vsym], "3y").iloc[:, 0].dropna().astype(float))
        df = pd.concat([iv.rename("iv"), rv20.rename("rv20"), rv60.rename("rv60")], axis=1).dropna().tail(252)
        df.index = [str(i)[:10] for i in df.index]
        gap = df["iv"] - df["rv20"]
        out["hist"] = {"dates": list(df.index), "iv": [round(float(x), 2) for x in df["iv"]], "rv": [round(float(x), 2) for x in df["rv20"]]}
        out["prem"] = {"iv": float(df["iv"].iloc[-1]), "rv20": float(df["rv20"].iloc[-1]), "rv60": float(df["rv60"].iloc[-1]),
                       "premium": float(gap.iloc[-1]), "ratio": float(df["iv"].iloc[-1] / df["rv20"].iloc[-1]),
                       "avg_gap": float(gap.mean()), "pct_days": float((gap > 0).mean()), "pctile": float((gap.iloc[:-1] < gap.iloc[-1]).mean())}
    except Exception as e:
        out["hist"] = None; out["prem"] = None; out["hist_error"] = str(e)

    # ---- 3. own volatility forecast (annualized %, next ~30 days)
    try:
        r = np.log(close).diff().dropna().to_numpy()
        m20 = float(np.std(r[-20:], ddof=1) * math.sqrt(TD) * 100)
        lam = 0.94; v = float(np.var(r[:30])); 
        for x in r[30:]:
            v = lam * v + (1 - lam) * x * x
        ew = math.sqrt(v * TD) * 100
        gr = None
        try:
            gg = A.garch11(r[-2500:]); fc = np.asarray(gg["forecast"], float)
            gr = float(np.sqrt(np.mean(fc[:21] ** 2)) * 100) if len(fc) else None
        except Exception:
            gr = None
        models = [("Last 20 days", m20), ("EWMA (fast)", ew)] + ([("GARCH(1,1)", gr)] if gr else [])
        blend = float(np.mean([m[1] for m in models]))
        iv_now = out["prem"]["iv"] if out.get("prem") else None
        out["forecast"] = {"models": [{"name": n, "vol": v_, "vs_iv": (v_ - iv_now) if iv_now else None} for n, v_ in models],
                           "blend": blend, "blend_vs_iv": (blend - iv_now) if iv_now else None,
                           "lo": min(m[1] for m in models), "hi": max(m[1] for m in models), "iv": iv_now}
    except Exception as e:
        out["forecast"] = None; out["forecast_error"] = str(e)

    # ---- 4. option chain: term structure, straddle edge, Greeks, skew
    try:
        S = float(md.quote(proxy, book=False)["last"]); rf = md.risk_free()
        chains = md.option_chains(proxy, max_exp=12)
        try:
            sv = A.iv_surface(chains, S, rf)
            out["term"] = [{"expiry": t["expiry"], "days": max(1, round(t["T"] * 365)), "iv": t["atm_iv"] * 100} for t in sv.get("term", [])[:6]]
        except Exception:
            out["term"] = []
        idx = int(np.argmin([abs(c["T"] * 365 - 30) for c in chains]))
        cr = A.chain_report(chains, S, rf, close if close is not None else pd.Series(dtype=float), idx)
        T = cr["T"]; K0 = cr["atm_strike"]; stk = cr["straddle"]
        if K0 is not None and stk:
            fv = None
            if out.get("forecast"):
                fv = _bs_straddle(S, K0, T, rf, out["forecast"]["blend"] / 100)
            out["straddle"] = {"expiry": cr["expiry"], "days": cr["days"], "strike": K0, "price": stk, "fair": fv,
                               "edge": (stk - fv) if fv else None, "contract": ((stk - fv) * 100) if fv else None,
                               "breakeven_pct": stk / S * 100, "move1s_pct": (cr["exp_move"] / S * 100) if cr.get("exp_move") else None, "spot": S}
            ks = cr["strikes"]; i = int(np.argmin([abs(k - K0) for k in ks]))
            gc = {k: cr["calls"][k][i] for k in ("delta", "gamma", "theta", "vega", "rho", "mid", "iv") if k in cr["calls"]}
            out["greeks"] = {**gc, "strike": K0, "expiry": cr["expiry"], "days": cr["days"], "spot": S}
        out["skew"] = {"put25": cr.get("put25"), "call25": cr.get("call25"), "rr": ((cr["call25"] - cr["put25"]) * 100) if cr.get("put25") and cr.get("call25") else None}
        if out["skew"]["put25"]: out["skew"]["put25"] *= 100
        if out["skew"]["call25"]: out["skew"]["call25"] *= 100
        if cr.get("atm_iv"): out["atm_iv"] = cr["atm_iv"] * 100
    except Exception as e:
        out["straddle"] = None; out["greeks"] = None; out["skew"] = None; out["term"] = out.get("term") or []
        out["chain_error"] = str(e)
    return out
