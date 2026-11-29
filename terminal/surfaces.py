"""SURFACES page backend. Everything is computed from public data (option chains from Yahoo, or the demo generator).
Option surfaces use our own implied vol (from bid/ask mid) and Black-Scholes Greeks. Dealer GEX uses the same
convention as the gamma page: calls positive, puts negative. These are model estimates, not facts."""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
from scipy.stats import norm

from . import analytics as A


def _grid(z):
    """2-D numpy -> JSON-safe nested lists (None for NaN)."""
    a = np.asarray(z, float)
    return [[(round(float(v), 6) if math.isfinite(v) else None) for v in row] for row in a]


def _oi_at(df, col, grid_k):
    if df is None or len(df) == 0 or col not in df:
        return np.zeros_like(grid_k)
    d = df[["strike", col]].dropna().sort_values("strike")
    if len(d) < 2:
        return np.zeros_like(grid_k)
    return np.interp(grid_k, d["strike"], d[col].fillna(0), left=0, right=0)


def options(chains, S, r, lo=0.8, hi=1.2, n=31):
    base = A.iv_surface(chains, S, r, moneyness=(lo, hi))
    if not base["expiries"]:
        return {"ok": False, "error": "no option data"}
    K = np.array(base["strikes"], float)
    exps = base["expiries"]
    Tm = {c["expiry"]: c["T"] for c in chains}
    ivz = np.array([[np.nan if v is None else v for v in row] for row in base["iv"]], float)
    ny, nx = ivz.shape
    # fill small holes in each row by interpolation
    for j in range(ny):
        row = ivz[j]; ok = np.isfinite(row)
        if ok.sum() >= 3:
            ivz[j] = np.interp(K, K[ok], row[ok], left=np.nan, right=np.nan)
    byexp = {c["expiry"]: c for c in chains}
    g = {k: np.full((ny, nx), np.nan) for k in ("delta", "gamma", "vega", "theta", "vanna", "volga", "pitm", "price", "gex", "oi", "oi_call", "oi_put", "pcr", "volume", "skew", "dgex")}
    for j, e in enumerate(exps):
        T = float(Tm.get(e, 0.05)); sig = ivz[j]; ch = byexp.get(e)
        otm_call = K >= S
        with np.errstate(all="ignore"):
            gc = A.greeks_vec(S, K, T, r, sig, "call"); gp = A.greeks_vec(S, K, T, r, sig, "put")
            sq = math.sqrt(T); d1 = (np.log(S / K) + (r + .5 * sig ** 2) * T) / (sig * sq); d2 = d1 - sig * sq
            pdf = norm.pdf(d1)
            g["delta"][j] = np.where(otm_call, gc["delta"], gp["delta"])
            g["gamma"][j] = gc["gamma"] * S * .01 * 100          # $ gamma per 1% move per 100-share contract unit
            g["vega"][j] = gc["vega"]
            g["theta"][j] = np.where(otm_call, gc["theta"], gp["theta"])
            g["vanna"][j] = -pdf * d2 / sig / 100                  # d delta / d 1 vol point
            g["volga"][j] = gc["vega"] * d1 * d2 / sig / 100       # d vega / d 1 vol point
            g["pitm"][j] = np.where(otm_call, norm.cdf(d2), norm.cdf(-d2))
            g["price"][j] = [A.bs_price(S, k, T, r, sg, "call" if c else "put") if np.isfinite(sg) else np.nan for k, sg, c in zip(K, sig, otm_call)]
        if ch is not None:
            coi = _oi_at(ch["calls"], "openInterest", K); poi = _oi_at(ch["puts"], "openInterest", K)
            cv = _oi_at(ch["calls"], "volume", K); pv = _oi_at(ch["puts"], "volume", K)
            g["oi_call"][j] = coi; g["oi_put"][j] = poi; g["oi"][j] = coi + poi
            g["pcr"][j] = np.where(coi > 0, poi / np.maximum(coi, 1), np.nan)
            g["volume"][j] = cv + pv
            gm = gc["gamma"]
            g["gex"][j] = (coi - poi) * gm * 100 * S * S * .01
        atm = float(np.interp(S, K[np.isfinite(sig)], sig[np.isfinite(sig)])) if np.isfinite(sig).sum() > 1 else np.nan
        g["skew"][j] = (sig - atm) * 100
    g["iv"] = ivz * 100
    # strike-wise change of GEX across strikes (where gamma flips on the surface)
    g["dgex"] = np.gradient(np.nan_to_num(g["gex"]), axis=1)
    term = base["term"]
    # forward vol between consecutive expiries (from ATM IV)
    fwd = []
    for a, b in zip(term[:-1], term[1:]):
        v2 = (b["atm_iv"] ** 2 * b["T"] - a["atm_iv"] ** 2 * a["T"]) / max(b["T"] - a["T"], 1e-6)
        fwd.append({"from": a["expiry"], "to": b["expiry"], "fwd_iv": math.sqrt(v2) if v2 > 0 else None})
    # reading: skew, term, gex
    j0 = 0
    ks = K
    put_k = S * .95; call_k = S * 1.05
    rr = None
    try:
        iv_put = float(np.interp(put_k, ks, np.nan_to_num(ivz[j0], nan=np.nanmean(ivz[j0])))); iv_call = float(np.interp(call_k, ks, np.nan_to_num(ivz[j0], nan=np.nanmean(ivz[j0]))))
        rr = (iv_call - iv_put) * 100
    except Exception:
        pass
    net_gex = float(np.nansum(g["gex"]))
    return {"ok": True, "spot": S, "expiries": exps, "T": [float(Tm.get(e, 0)) for e in exps], "strikes": K.tolist(),
            "grids": {k: _grid(v) for k, v in g.items()}, "term": term, "fwd": fwd, "rr5": rr, "net_gex": net_gex,
            "atm_iv": (term[0]["atm_iv"] if term else None)}


# ------------------------------------------------------------------ price based
def seasonality(df60: pd.DataFrame):
    if df60 is None or len(df60) < 200:
        return {"ok": False}
    c = df60["Close"].astype(float)
    idx = c.index
    try:
        idx = idx.tz_convert("America/New_York") if idx.tz is not None else idx
    except Exception:
        pass
    r = np.log(c).diff().to_numpy() * 1e4
    t = pd.DataFrame({"r": r, "dow": idx.dayofweek, "h": idx.hour}, index=c.index).dropna()
    t = t[t["dow"] < 5]
    hours = sorted(t["h"].unique())
    days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    mean = np.full((5, len(hours)), np.nan); hit = mean.copy(); vol = mean.copy(); cnt = mean.copy()
    for i in range(5):
        for k, h in enumerate(hours):
            x = t[(t["dow"] == i) & (t["h"] == h)]["r"]
            if len(x) >= 5:
                mean[i, k] = x.mean(); hit[i, k] = (x > 0).mean() * 100; vol[i, k] = x.abs().mean(); cnt[i, k] = len(x)
    return {"ok": True, "days": days, "hours": [f"{h:02d}:00" for h in hours], "mean": _grid(mean), "hit": _grid(hit), "vol": _grid(vol), "n": _grid(cnt)}


def realized_surface(close: pd.Series, windows=(5, 10, 15, 20, 30, 45, 60, 90, 120), n_dates=130, step=2):
    c = close.dropna().astype(float)
    if len(c) < 200:
        return {"ok": False}
    lr = np.log(c).diff()
    cols = []
    for w in windows:
        cols.append((lr.rolling(w).std() * math.sqrt(252) * 100))
    m = pd.concat(cols, axis=1); m.columns = list(windows)
    m = m.dropna().iloc[-n_dates * step:][::step]
    dates = [d.strftime("%Y-%m-%d") for d in m.index]
    # rows = windows, cols = dates
    return {"ok": True, "dates": dates, "windows": list(windows), "z": _grid(m.to_numpy().T), "last": {str(w): float(m[w].iloc[-1]) for w in windows}}


def correlation(closes: pd.DataFrame, windows=(20, 60, 120, 250)):
    r = closes.pct_change().dropna(how="all")
    out = {"ok": True, "labels": list(closes.columns), "mats": {}}
    for w in windows:
        x = r.iloc[-w:]
        out["mats"][str(w)] = _grid(x.corr().to_numpy())
    # rolling correlation to the first column (the instrument), 60d window
    base = closes.columns[0]
    roll = pd.concat({c: r[base].rolling(60).corr(r[c]) for c in closes.columns[1:]}, axis=1).dropna().iloc[-260:][::2]
    out["roll"] = {"labels": list(roll.columns), "dates": [d.strftime("%Y-%m-%d") for d in roll.index], "z": _grid(roll.to_numpy().T)}
    return out


def cone(S: float, iv: float | None, rv: float | None, days=30, n_price=61, span=0.12):
    """Probability density of the price after t trading days (log-normal, zero drift). x = price, y = days."""
    res = {"ok": True, "spot": S}
    P = np.linspace(S * (1 - span), S * (1 + span), n_price)
    ts = np.arange(1, days + 1)
    for name, s in (("iv", iv), ("rv", rv)):
        if not s or not math.isfinite(s):
            continue
        z = []
        for t in ts:
            sd = s * math.sqrt(t / 252)
            z.append(norm.pdf((np.log(P / S) + .5 * sd * sd) / sd) / (sd * P) * S)
        q = {str(p): [float(S * math.exp(norm.ppf(p) * s * math.sqrt(t / 252) - .5 * s * s * t / 252)) for t in ts] for p in (.05, .16, .5, .84, .95)}
        res[name] = {"vol": s, "z": _grid(z), "q": q}
    res["prices"] = P.tolist(); res["days"] = ts.tolist()
    return res
