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


# ------------------------------------------------------------------ one market read from the option surfaces
def market_read(opt, chains, iv_rank=None, rv20=None):
    """Turn the option surfaces (IV, gamma, delta, vanna, volga, volume) of QQQ/SPY into ONE plain signal.
    Each factor gives a vote from -1 (bearish) to +1 (bullish). Volga does not vote: it only says how careful to be."""
    if not opt.get("ok"):
        return {"ok": False, "error": opt.get("error", "no option data")}
    S = float(opt["spot"]); K = np.array(opt["strikes"], float)
    G = {k: np.array([[np.nan if v is None else v for v in r] for r in opt["grids"][k]], float) for k in ("gex", "vanna", "volga", "delta", "oi_call", "oi_put")}
    rows = min(6, G["gex"].shape[0])
    for k in G:
        G[k] = np.nan_to_num(G[k][:rows])
    oc, op = G["oi_call"], G["oi_put"]
    clip = lambda x, a=-1.0, b=1.0: float(max(a, min(b, x)))
    f = []
    # ---- IV
    atm = opt.get("atm_iv"); term = opt.get("term") or []; rr = opt.get("rr5")
    parts, txt = [], []
    if rr is not None:
        parts.append(0.3 if rr > -1 else -0.5 if rr < -3 else -0.1)
        txt.append(f"Calls minus puts IV (5% away) is {rr:+.1f} pts: " + ("puts are much more expensive, people are paying for protection." if rr < -3 else "puts are a bit more expensive than calls (normal)." if rr <= -1 else "calls are as expensive as puts: relaxed, risk-on."))
    if len(term) >= 3 and term[0].get("atm_iv") and term[-1].get("atm_iv"):
        ratio = term[0]["atm_iv"] / term[min(3, len(term) - 1)]["atm_iv"]
        parts.append(-0.6 if ratio > 1.05 else 0.2 if ratio < 0.97 else 0.0)
        txt.append("Near-term IV is higher than later IV (backwardation): the market fears something soon." if ratio > 1.05 else "Later IV is higher than near-term IV (contango): normal, calm market." if ratio < 0.97 else "IV term structure is flat.")
    if iv_rank is not None:
        parts.append(-0.3 if iv_rank > 0.8 else 0.3 if iv_rank < 0.3 else 0.0)
        txt.append(f"The volatility index is higher than {iv_rank * 100:.0f}% of the last year.")
    iv_rv = (atm / rv20) if (atm and rv20) else None
    f.append({"key": "iv", "name": "IV", "vote": clip(sum(parts) / len(parts)) if parts else 0.0, "text": " ".join(txt) or "Not enough IV data.",
              "val": f"ATM {atm * 100:.1f}%" if atm else "-", "extra": (f"IV/RV {iv_rv:.2f}x" if iv_rv else "")})
    # ---- gamma
    gk = G["gex"].sum(axis=0); net = float(gk.sum()); cum = np.cumsum(gk); flip = None
    for i in range(1, len(K)):
        if cum[i - 1] * cum[i] < 0:
            x = float(K[i - 1] + (K[i] - K[i - 1]) * (-cum[i - 1]) / (cum[i] - cum[i - 1]))
            if flip is None or abs(x - S) < abs(flip - S):
                flip = x
    up = K >= S; dn = ~up
    cw = float(K[up][np.argmax(gk[up])]) if up.any() and gk[up].max() > 0 else None
    pw = float(K[dn][np.argmin(gk[dn])]) if dn.any() and gk[dn].min() < 0 else None
    gv = (0.5 if S > flip else -0.5) if flip else (0.2 if net > 0 else -0.2)
    gt = ("Net gamma is POSITIVE: dealers calm the market (moves fade, range)." if net > 0 else "Net gamma is NEGATIVE: dealers add to moves (faster, trending, bigger swings).")
    if flip:
        gt += f" Price is {'above' if S > flip else 'below'} the gamma flip ({flip:,.1f}): " + ("support." if S > flip else "weak ground.")
    f.append({"key": "gamma", "name": "GAMMA", "vote": gv, "text": gt, "val": "POSITIVE" if net > 0 else "NEGATIVE", "extra": f"flip {flip:,.1f}" if flip else ""})
    # ---- delta
    ad = np.abs(G["delta"]); cs = float((oc * ad)[:, up].sum()); ps = float((op * ad)[:, dn].sum()); tot = cs + ps
    tilt = (cs - ps) / tot if tot > 0 else 0.0
    f.append({"key": "delta", "name": "DELTA", "vote": clip(tilt * 2), "text": f"Open interest weighted by delta: {'calls' if tilt > 0 else 'puts'} carry more directional weight ({abs(tilt) * 100:.0f}% tilt). " + ("The crowd is positioned for UP." if tilt > .1 else "The crowd is positioned for DOWN." if tilt < -.1 else "Balanced, no clear lean."),
              "val": f"{tilt * 100:+.0f}% tilt", "extra": ""})
    # ---- volume (today's option volume, calls vs puts)
    cv = pv = 0.0
    for ch in chains[:rows]:
        for df, side in ((ch.get("calls"), "c"), (ch.get("puts"), "p")):
            if df is not None and len(df) and "volume" in df:
                s_ = float(np.nansum(df["volume"].to_numpy(float)))
                if side == "c": cv += s_
                else: pv += s_
    if cv + pv < 500:
        f.append({"key": "volume", "name": "VOLUME", "vote": 0.0, "text": "Option volume is thin right now (market closed or very early), so it does not vote.", "val": "thin", "extra": ""})
    else:
        pcr = pv / max(cv, 1.0); vv = 0.7 if pcr < .7 else 0.3 if pcr < .9 else 0.0 if pcr < 1.1 else -0.3 if pcr < 1.4 else -0.7
        f.append({"key": "volume", "name": "VOLUME", "vote": vv, "text": f"Today more {'calls' if pcr < 1 else 'puts'} trade than {'puts' if pcr < 1 else 'calls'} (put/call volume {pcr:.2f}). " + ("Buyers are active." if pcr < .9 else "Sellers / hedgers are active." if pcr > 1.1 else "Balanced flow."),
                  "val": f"P/C {pcr:.2f}", "extra": f"{(cv + pv) / 1000:,.0f}K contracts"})
    # ---- vanna
    vn_net = float((G["vanna"] * (oc - op)).sum()); vn_den = float((np.abs(G["vanna"]) * (oc + op)).sum()); vn = vn_net / vn_den if vn_den > 0 else 0.0
    e = (-1 if iv_rv > 1.15 else 1 if iv_rv < 0.9 else 0) if iv_rv else 0
    vvote = clip(vn * 1.0) * (-e if e else 0.3) * 0.7
    vt = ("Vanna is positive: when IV FALLS, dealer hedging tends to BUY (support); when IV rises, they sell." if vn > 0 else "Vanna is negative: when IV FALLS, dealer hedging tends to SELL; when IV rises, they buy.")
    vt += " IV is expensive vs real moves, so IV is more likely to fall." if e < 0 else " IV is cheap vs real moves, so IV is more likely to rise." if e > 0 else " IV is fair, so this is a small effect."
    f.append({"key": "vanna", "name": "VANNA", "vote": vvote, "text": vt + " (estimate)", "val": "positive" if vn > 0 else "negative", "extra": f"{vn:+.2f}"})
    # ---- volga (no vote: how careful to be)
    wing = np.abs(K / S - 1) > 0.05; vg = np.abs(G["volga"]) * (oc + op); wsh = float(vg[:, wing].sum() / vg.sum()) if vg.sum() > 0 else 0.0
    lvl = "HIGH" if wsh >= .5 else "NORMAL" if wsh >= .3 else "LOW"
    f.append({"key": "volga", "name": "VOLGA", "vote": None, "text": {"HIGH": "Most option convexity sits in the far wings: if volatility jumps, option prices (and hedging) jump fast. Expect sudden moves. Trade smaller.", "NORMAL": "Volatility convexity is normal.", "LOW": "Little volatility convexity: a vol jump would not change much."}[lvl],
              "val": lvl, "extra": f"{wsh * 100:.0f}% in wings"})
    votes = [x["vote"] for x in f if x["vote"] is not None]
    score = float(sum(votes) / len(votes)); stance = "LONG" if score > .2 else "SHORT" if score < -.2 else "WAIT"
    agree = sum(1 for v in votes if (v > 0.05) == (score > 0) and abs(v) > .05) if stance != "WAIT" else sum(1 for v in votes if abs(v) <= .25)
    conf = "HIGH" if agree >= 4 and lvl != "HIGH" else "MEDIUM" if agree >= 3 else "LOW"
    sizing = "Trade SMALL: volatility can jump." if lvl == "HIGH" else "Normal size with a stop."
    head = {"LONG": f"Options lean LONG ({agree} of {len(votes)} factors agree).", "SHORT": f"Options lean SHORT ({agree} of {len(votes)} factors agree).", "WAIT": "Factors disagree: no clear edge. Waiting is a position."}[stance]
    return {"ok": True, "spot": S, "stance": stance, "score": score, "confidence": conf, "headline": head, "sizing": sizing,
            "factors": f, "levels": {"call_wall": cw, "put_wall": pw, "flip": flip}, "n_exp": rows}
