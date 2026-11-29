"""Quant analytics for the terminal. Pure numpy/pandas; no network.

Everything returns plain lists/dicts so the server can JSON-encode it.
"""
from __future__ import annotations

import math
from typing import Iterable

import numpy as np
import pandas as pd
from scipy.stats import norm

TD = 252  # trading days per year


def _clean(x) -> list:
    """Round and replace NaN/inf with None for JSON."""
    out = []
    for v in np.asarray(x, dtype=float).tolist():
        out.append(None if (v is None or not math.isfinite(v)) else round(v, 6))
    return out


# ============================================================ performance
def metrics(ret: pd.Series, periods: int = TD) -> dict:
    r = pd.Series(ret).dropna()
    if len(r) < 3 or r.std() == 0:
        return {k: 0.0 for k in ("cagr", "vol", "sharpe", "sortino", "mdd", "calmar", "var95", "cvar95", "hit")}
    eq = (1 + r).cumprod()
    yrs = len(r) / periods
    cagr = eq.iloc[-1] ** (1 / yrs) - 1 if eq.iloc[-1] > 0 else -1.0
    vol = r.std() * math.sqrt(periods)
    down = math.sqrt((np.minimum(r, 0) ** 2).mean()) * math.sqrt(periods)
    mdd = float((eq / eq.cummax() - 1).min())
    var95 = float(-np.percentile(r, 5))
    tail = r[r <= -var95]
    return {
        "cagr": float(cagr), "vol": float(vol),
        "sharpe": float(r.mean() / r.std() * math.sqrt(periods)),
        "sortino": float(r.mean() * periods / down) if down > 0 else 0.0,
        "mdd": mdd, "calmar": float(cagr / -mdd) if mdd < 0 else 0.0,
        "var95": var95, "cvar95": float(-tail.mean()) if len(tail) else var95,
        "hit": float((r[r != 0] > 0).mean()) if (r != 0).any() else 0.0,
    }


def equity_and_underwater(ret: pd.Series) -> tuple[pd.Series, pd.Series]:
    eq = (1 + ret.fillna(0)).cumprod()
    return eq, eq / eq.cummax() - 1


# ============================================================ daily strategies
def _sma(p, w):
    return p.rolling(w).mean()


def _rsi(p, n):
    d = p.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, np.nan))


def _stateful(long_in, long_out, short_in=None, short_out=None) -> np.ndarray:
    """Position machine: enter/exit on boolean signals (decided at the close)."""
    n = len(long_in); pos = np.zeros(n); cur = 0
    for i in range(n):
        if cur == 1 and long_out[i]:
            cur = 0
        elif cur == -1 and short_out is not None and short_out[i]:
            cur = 0
        if cur == 0:
            if long_in[i]:
                cur = 1
            elif short_in is not None and short_in[i]:
                cur = -1
        pos[i] = cur
    return pos


def kalman_trend(logp: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Local linear trend Kalman filter: state = (level, slope). Returns filtered level and slope."""
    r = np.diff(logp); R = float(np.var(r)) if len(r) > 2 else 1e-4
    F = np.array([[1.0, 1.0], [0.0, 1.0]]); Q = np.diag([R * 0.05, R * 1e-3]); x = np.array([logp[0], 0.0]); P = np.eye(2) * R
    lev, slo = np.empty(len(logp)), np.empty(len(logp))
    for t, z in enumerate(logp):
        x = F @ x; P = F @ P @ F.T + Q
        S = P[0, 0] + R; K = P[:, 0] / S
        x = x + K * (z - x[0]); P = P - np.outer(K, P[0, :])
        lev[t], slo[t] = x
    return lev, slo


def strategy_positions(close: pd.Series) -> dict[str, pd.Series]:
    """Positions decided at the close of day t (traded from t+1)."""
    p = close.astype(float)
    r = p.pct_change()
    z = (p - _sma(p, 20)) / p.rolling(20).std()
    rv = r.rolling(60).std() * math.sqrt(TD)
    S = lambda a: pd.Series(a, index=p.index)
    hi55, lo55, hi20, lo20 = p.rolling(55).max().shift(1), p.rolling(55).min().shift(1), p.rolling(20).max().shift(1), p.rolling(20).min().shift(1)
    rsi2, sma200, sma5 = _rsi(p, 2), _sma(p, 200), _sma(p, 5)
    macd = p.ewm(span=12, adjust=False).mean() - p.ewm(span=26, adjust=False).mean()
    sig = macd.ewm(span=9, adjust=False).mean()
    mid, sd = _sma(p, 20), p.rolling(20).std()
    _, slope = kalman_trend(np.log(p.to_numpy()))
    rv20, rv120 = r.rolling(20).std(), r.rolling(120).std()
    month = (p.index.tz_localize(None) if p.index.tz is not None else p.index).to_period("M")
    pos_in_month = p.groupby(month).cumcount()
    days_left = p.groupby(month).cumcount(ascending=False)
    return {
        "Buy & hold": pd.Series(1.0, index=p.index),
        "MA 20/100": (_sma(p, 20) > _sma(p, 100)).astype(float).where(_sma(p, 100).notna(), 0.0),
        "MA 50/200": (_sma(p, 50) > _sma(p, 200)).astype(float).where(_sma(p, 200).notna(), 0.0),
        "TS momentum (vol tgt 15%)": (np.sign(p / p.shift(126) - 1) * 0.15 / rv).clip(-2, 2).fillna(0.0),
        "Mean reversion z20": S(np.where(z < -1, 1.0, np.where(z > 1, -1.0, 0.0))),
        "Buy dips in uptrend": ((z < -1.5) & (p > _sma(p, 200))).astype(float),
        "Donchian 55/20 (turtle)": S(_stateful((p > hi55).to_numpy(), (p < lo20).to_numpy(), (p < lo55).to_numpy(), (p > hi20).to_numpy())),
        "RSI(2) pullback (Connors)": S(_stateful(((rsi2 < 10) & (p > sma200)).to_numpy(), (p > sma5).to_numpy())),
        "MACD 12/26/9 (long/flat)": ((macd > sig) & (macd > 0)).astype(float),
        "Dual momentum 12-1": ((p.shift(21) / p.shift(252) - 1) > 0).astype(float),
        "Kalman trend filter": S((slope > 0).astype(float)).where(pd.Series(np.arange(len(p)), index=p.index) > 60, 0.0),
        "Low-vol regime": (rv20 < rv120).astype(float).where(rv120.notna(), 0.0),
        "Turn of month": ((days_left == 0) | (pos_in_month <= 2)).astype(float),
        "Bollinger reversion L/S": S(_stateful((p < mid - 2 * sd).to_numpy(), (p > mid).to_numpy(), (p > mid + 2 * sd).to_numpy(), (p < mid).to_numpy())),
        "Vol-targeted hold (15%)": (0.15 / rv).clip(0, 2).fillna(0.0),
    }


# ============================================================ market diagnostics (quant analysis)
def hurst(logp: np.ndarray, max_lag: int = 100) -> float:
    """Hurst exponent from the scaling of lagged differences: std(x[t+k]-x[t]) ~ k^H.
    H ~ 0.5 random walk, < 0.5 mean-reverting, > 0.5 trending."""
    lags = np.unique(np.floor(np.logspace(np.log10(2), np.log10(min(max_lag, len(logp) // 4)), 15)).astype(int))
    tau = [np.std(logp[k:] - logp[:-k]) for k in lags]
    return float(np.polyfit(np.log(lags), np.log(tau), 1)[0])


def variance_ratio(r: np.ndarray, q: int) -> dict:
    """Lo-MacKinlay variance ratio with heteroskedasticity-robust z."""
    n = len(r); mu = r.mean(); e = r - mu
    var1 = (e ** 2).sum() / (n - 1)
    rq = np.convolve(r, np.ones(q), "valid")
    m = q * (n - q + 1) * (1 - q / n)
    vr = ((rq - q * mu) ** 2).sum() / m / var1
    e2 = e ** 2; den = e2.sum() ** 2
    theta = sum((2 * (q - j) / q) ** 2 * n * (e2[j:] * e2[:-j]).sum() / den for j in range(1, q))
    zs = (vr - 1) / math.sqrt(theta) if theta > 0 else 0.0
    return {"q": q, "vr": float(vr), "z": float(zs), "p": float(2 * (1 - norm.cdf(abs(zs))))}


def garch11(r: np.ndarray) -> dict:
    """GARCH(1,1) by maximum likelihood (returns in %)."""
    from scipy.optimize import minimize
    x = (r - r.mean()) * 100; v0 = x.var()
    def nll(th):
        w, a, b = th
        if w <= 0 or a < 0 or b < 0 or a + b >= 0.999:
            return 1e10
        h = np.empty(len(x)); h[0] = v0
        for t in range(1, len(x)):
            h[t] = w + a * x[t - 1] ** 2 + b * h[t - 1]
        return 0.5 * np.sum(np.log(h) + x ** 2 / h)
    best = min((minimize(nll, s0, method="Nelder-Mead", options={"maxiter": 600, "xatol": 1e-6, "fatol": 1e-6}) for s0 in
                ([v0 * .05, .08, .9], [v0 * .1, .12, .8], [v0 * .02, .05, .93])), key=lambda o: o.fun)
    w, a, b = best.x
    h = np.empty(len(x)); h[0] = v0
    for t in range(1, len(x)):
        h[t] = w + a * x[t - 1] ** 2 + b * h[t - 1]
    h_next = w + a * x[-1] ** 2 + b * h[-1]
    pers = a + b; VL = w / (1 - pers)
    fc = [VL + pers ** k * (h_next - VL) for k in range(22)]
    ann = lambda v: np.sqrt(np.asarray(v) * TD) / 100
    return {"omega": float(w), "alpha": float(a), "beta": float(b), "persistence": float(pers),
            "half_life": float(math.log(0.5) / math.log(pers)) if 0 < pers < 1 else None,
            "long_run_vol": float(ann(VL)), "vol_now": float(ann(h_next)), "cond_vol": ann(h), "forecast": ann(fc)}


def hmm2(r: np.ndarray, iters: int = 60) -> dict:
    """2-state Gaussian hidden Markov model (Baum-Welch, scaled). State 1 = high volatility."""
    n = len(r); v = r.var()
    mu = np.array([r.mean(), r.mean()]); var = np.array([v * .5, v * 2.0])
    A = np.array([[.98, .02], [.05, .95]]); pi = np.array([.5, .5])
    for _ in range(iters):
        B = np.exp(-(r[:, None] - mu) ** 2 / (2 * var)) / np.sqrt(2 * np.pi * var) + 1e-300
        al = np.empty((n, 2)); c = np.empty(n)
        al[0] = pi * B[0]; c[0] = al[0].sum(); al[0] /= c[0]
        for t in range(1, n):
            al[t] = (al[t - 1] @ A) * B[t]; c[t] = al[t].sum(); al[t] /= c[t]
        be = np.empty((n, 2)); be[-1] = 1
        for t in range(n - 2, -1, -1):
            be[t] = (A @ (B[t + 1] * be[t + 1])) / c[t + 1]
        g = al * be; g /= g.sum(1, keepdims=True)
        xi = (al[:-1, :, None] * A[None] * (B[1:] * be[1:])[:, None, :]) / c[1:, None, None]
        A = xi.sum(0) / g[:-1].sum(0)[:, None]; A /= A.sum(1, keepdims=True)
        pi = g[0]; w = g.sum(0)
        mu = (g * r[:, None]).sum(0) / w; var = np.maximum((g * (r[:, None] - mu) ** 2).sum(0) / w, v * 1e-3)
    hi = int(np.argmax(var)); lo = 1 - hi
    return {"p_high": g[:, hi], "mu": [float(mu[lo] * TD), float(mu[hi] * TD)], "vol": [float(np.sqrt(var[lo] * TD)), float(np.sqrt(var[hi] * TD))],
            "stay": [float(A[lo, lo]), float(A[hi, hi])], "duration": [float(1 / (1 - A[lo, lo])), float(1 / (1 - A[hi, hi]))],
            "share_high": float(g[:, hi].mean())}


def quant_report(close: pd.Series, hourly: pd.DataFrame | None = None) -> dict:
    p = close.dropna().astype(float); lp = np.log(p.to_numpy()); r = np.diff(lp); dates = p.index
    out = {"n": len(r), "from": str(dates[0])[:10], "to": str(dates[-1])[:10]}
    out["hurst"] = hurst(lp)
    win, step = 252, 5
    rh = [(str(dates[i])[:10], hurst(lp[i - win:i], 50)) for i in range(win, len(lp), step)]
    out["hurst_roll"] = {"dates": [a for a, _ in rh], "h": [b for _, b in rh]}
    out["vr"] = [variance_ratio(r, q) for q in (2, 5, 10, 20)]
    k = np.arange(1, 21); e = r - r.mean(); den = (e ** 2).sum(); ab = np.abs(r) - np.abs(r).mean()
    acf = [float((e[j:] * e[:-j]).sum() / den) for j in k]; acf_abs = [float((ab[j:] * ab[:-j]).sum() / (ab ** 2).sum()) for j in k]
    from scipy.stats import chi2, skew, kurtosis
    lb = len(r) * (len(r) + 2) * sum(a * a / (len(r) - j) for j, a in zip(k[:10], acf[:10]))
    out["acf"] = {"lag": k.tolist(), "r": acf, "abs": acf_abs, "band": 1.96 / math.sqrt(len(r)), "ljung_box_p": float(1 - chi2.cdf(lb, 10))}
    g = garch11(r[-2500:]); n_hist = min(750, len(g["cond_vol"]))
    rv20 = pd.Series(r).rolling(20).std().to_numpy() * math.sqrt(TD)
    out["garch"] = {k2: v for k2, v in g.items() if k2 not in ("cond_vol", "forecast")}
    out["garch"].update({"dates": [str(d)[:10] for d in dates[-n_hist:]], "cond": _clean(g["cond_vol"][-n_hist:]), "rv20": _clean(rv20[-n_hist:]), "forecast": _clean(g["forecast"])})
    hm = hmm2(r[-2500:]); nh = min(750, len(hm["p_high"]))
    out["hmm"] = {k2: v for k2, v in hm.items() if k2 != "p_high"}
    out["hmm"].update({"dates": [str(d)[:10] for d in dates[-nh:]], "p_high": _clean(hm["p_high"][-nh:]), "rv20": _clean(rv20[-nh:]), "p_now": float(hm["p_high"][-1])})
    rs = pd.Series(r, index=dates[1:])
    dow = rs.groupby(rs.index.dayofweek).agg(["mean", "std", "count"])
    out["dow"] = {"labels": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][:int(dow.index.max()) + 1],
                  "mean_bps": _clean(dow["mean"].reindex(range(int(dow.index.max()) + 1)) * 1e4),
                  "t": _clean((dow["mean"] / (dow["std"] / np.sqrt(dow["count"]))).reindex(range(int(dow.index.max()) + 1)))}
    mon = rs.groupby(rs.index.month).mean() * 1e4
    out["month"] = {"labels": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], "mean_bps": _clean(mon.reindex(range(1, 13)))}
    if hourly is not None and len(hourly) > 50:
        hc = hourly["Close"].astype(float); hr = np.log(hc).diff().dropna()
        idx = hr.index.tz_convert("America/New_York") if hr.index.tz is not None else hr.index
        grp = pd.Series(hr.to_numpy(), index=idx.hour)
        hm_ = grp.groupby(level=0).agg(["mean", lambda x: np.abs(x).mean(), "count"])
        hm_ = hm_[hm_.iloc[:, 2] >= 10]
        out["hour"] = {"labels": [f"{h:02d}h" for h in hm_.index], "mean_bps": _clean(hm_.iloc[:, 0] * 1e4), "absmove_bps": _clean(hm_.iloc[:, 1] * 1e4)}
    rs_ = pd.Series(r)
    v21, v63, v252 = (rs_.rolling(w).std().to_numpy() * math.sqrt(TD) for w in (21, 63, 252))
    nv = min(1000, len(r)); cur = {f"v{w}": float(rs_.tail(w).std() * math.sqrt(TD)) for w in (10, 21, 63, 126, 252) if len(rs_) > w}
    vv = v21[~np.isnan(v21)]
    out["vol_ann"] = {"dates": [str(d)[:10] for d in dates[-nv:]], "v21": _clean(v21[-nv:]), "v63": _clean(v63[-nv:]), "v252": _clean(v252[-nv:]),
                      "current": cur, "full": float(r.std(ddof=1) * math.sqrt(TD)),
                      "pctile_21": float((vv < vv[-1]).mean()) if len(vv) else None, "min21": float(vv.min()) if len(vv) else None, "max21": float(vv.max()) if len(vv) else None,
                      "median21": float(np.median(vv)) if len(vv) else None,
                      "exp_move": {k2: float(r.std(ddof=1) * math.sqrt(n2)) for k2, n2 in (("1d", 1), ("1w", 5), ("1m", 21), ("1y", 252))}}
    x = lp - pd.Series(lp).rolling(50).mean().to_numpy(); ok = ~np.isnan(x)
    xx = x[ok]; b = np.polyfit(xx[:-1], np.diff(xx), 1)[0] if len(xx) > 30 else 0
    out["ou_half_life"] = float(-math.log(2) / b) if b < 0 else None
    sd = r.std()
    out["dist"] = {"skew": float(skew(r)), "kurt": float(kurtosis(r)), "tail3": float((np.abs(r - r.mean()) > 3 * sd).mean()), "tail3_normal": 0.0027,
                   "ann_vol": float(sd * math.sqrt(TD)), "ann_ret": float(r.mean() * TD)}
    return out


def backtest_daily(close: pd.Series, cost: float = 0.0002) -> dict:
    """Run all daily strategies. Returns equity, underwater and metrics per strategy."""
    close = close.dropna()
    r = close.pct_change().fillna(0.0)
    out = {"dates": [d.strftime("%Y-%m-%d") for d in close.index], "strategies": {}}
    for name, pos in strategy_positions(close).items():
        held = pos.shift(1).fillna(0.0)
        strat = held * r - held.diff().abs().fillna(held.abs()) * cost
        eq, uw = equity_and_underwater(strat)
        m = metrics(strat.iloc[1:])
        m["exposure"] = float(held.abs().mean())
        out["strategies"][name] = {"equity": _clean(eq), "underwater": _clean(uw), "metrics": m,
                                   "returns": strat}
    return out


# ============================================================ Monte Carlo
def monte_carlo_bootstrap(returns: Iterable[float], horizon: int = TD, paths: int = 3000,
                          block: int = 20, seed: int = 7, method: str = "block", ruin: float = 0.2,
                          target: float = 0.1, df_t: float = 5.0, capital: float = 100000.0, drift_shift: float = 0.0) -> dict:
    """Future paths from historical daily returns.
    method: block = block bootstrap (keeps volatility clustering) | iid = plain bootstrap | normal = Gaussian | student = fat-tailed t.
    ruin = drawdown that counts as 'ruin'; target = return you hope for; drift_shift = extra yearly drift added (what-if)."""
    r = np.asarray([x for x in returns if x is not None and math.isfinite(x)], dtype=float)
    rng = np.random.default_rng(seed)
    mu, sd = float(r.mean()), float(r.std(ddof=1))
    if method == "iid":
        sim_r = r[rng.integers(0, len(r), size=(paths, horizon))]
    elif method == "normal":
        sim_r = rng.normal(mu, sd, size=(paths, horizon))
    elif method == "student":
        df_t = max(2.5, df_t)
        sim_r = mu + sd * rng.standard_t(df_t, size=(paths, horizon)) / math.sqrt(df_t / (df_t - 2))
    else:
        block = max(2, min(int(block), len(r) - 2))
        n_blocks = math.ceil(horizon / block)
        starts = rng.integers(0, len(r) - block, size=(paths, n_blocks))
        idx = (starts[..., None] + np.arange(block)).reshape(paths, -1)[:, :horizon]
        sim_r = r[idx]
    if drift_shift:
        sim_r = sim_r + drift_shift / TD
    sim = np.cumprod(1 + sim_r, axis=1)
    eq = np.concatenate([np.ones((paths, 1)), sim], axis=1)
    dd = eq / np.maximum.accumulate(eq, axis=1) - 1
    mdd = dd.min(axis=1)
    pct = [1, 5, 10, 25, 50, 75, 90, 95, 99]
    fan = np.percentile(eq, pct, axis=0)
    final = eq[:, -1] - 1
    hist, edges = np.histogram(final, bins=40)
    mh, me = np.histogram(mdd, bins=30)
    yrs = max(horizon / TD, 1e-9)
    cagr = (eq[:, -1]) ** (1 / yrs) - 1 if yrs > 0 else final
    path_sh = np.where(sim_r.std(axis=1, ddof=1) > 0, sim_r.mean(axis=1) / sim_r.std(axis=1, ddof=1) * math.sqrt(TD), 0.0)
    underwater = (dd < -1e-9).mean(axis=1)
    es5 = float(final[final <= np.percentile(final, 5)].mean())
    return {
        "fan": {str(p): _clean(f) for p, f in zip(pct, fan)},
        "final_pct": {str(p): float(np.percentile(final, p)) for p in pct},
        "p_loss": float((final < 0).mean()),
        "mdd_median": float(np.median(mdd)), "mdd_p5": float(np.percentile(mdd, 5)),
        "hist": {"counts": hist.tolist(), "edges": _clean(edges)},
        "mdd_hist": {"counts": mh.tolist(), "edges": _clean(me)},
        "sample_paths": [_clean(eq[i, ::max(1, horizon // 120)]) for i in range(12)],
        "options": {"method": method, "horizon": horizon, "paths": paths, "block": block, "ruin": ruin, "target": target, "capital": capital, "drift_shift": drift_shift},
        "p_ruin": float((mdd <= -ruin).mean()), "p_target": float((final >= target).mean()), "p_double": float((final >= 1).mean()),
        "mean_final": float(final.mean()), "median_final": float(np.median(final)), "std_final": float(final.std(ddof=1)),
        "es5_final": es5, "worst": float(final.min()), "best": float(final.max()),
        "cagr_pct": {str(p): float(np.percentile(cagr, p)) for p in (5, 25, 50, 75, 95)},
        "sharpe_median": float(np.median(path_sh)), "pct_time_underwater": float(underwater.mean()),
        "hist_stats": {"daily_mean": mu, "daily_sd": sd, "ann_mean": mu * TD, "ann_vol": sd * math.sqrt(TD), "n": int(len(r))},
        "capital_pct": {str(p): float(capital * (1 + np.percentile(final, p))) for p in pct},
        "terminal_x": _clean(np.sort(final)[:: max(1, paths // 200)]),
    }


def gbm_distribution(S0: float, sigma: float, T: float, r: float = 0.04) -> dict:
    """Risk-neutral log-normal distribution of the price at T (Black-Scholes world)."""
    mu = math.log(S0) + (r - sigma**2 / 2) * T
    sd = sigma * math.sqrt(T)
    q = lambda p: float(math.exp(norm.ppf(p, mu, sd)))
    x = np.linspace(q(0.001), q(0.999), 200)
    pdf = norm.pdf(np.log(x), mu, sd) / x
    return {"x": _clean(x), "pdf": _clean(pdf), "p16": q(.16), "p84": q(.84), "p2_5": q(.025),
            "p97_5": q(.975), "exp_move_pct": sigma * math.sqrt(T)}


# ============================================================ Black-Scholes
def bs_price(S, K, T, r, sigma, kind="call", q=0.0):
    S, K, T, sigma = map(lambda a: np.asarray(a, float), (S, K, T, sigma))
    T = np.maximum(T, 1e-8)
    sigma = np.maximum(sigma, 1e-8)
    d1 = (np.log(S / K) + (r - q + 0.5 * sigma**2) * T) / (sigma * np.sqrt(T))
    d2 = d1 - sigma * np.sqrt(T)
    if kind == "call":
        return S * np.exp(-q * T) * norm.cdf(d1) - K * np.exp(-r * T) * norm.cdf(d2)
    return K * np.exp(-r * T) * norm.cdf(-d2) - S * np.exp(-q * T) * norm.cdf(-d1)


def bs_greeks(S, K, T, r, sigma, kind="call", q=0.0) -> dict:
    T = max(float(T), 1e-8)
    d1 = (math.log(S / K) + (r - q + 0.5 * sigma**2) * T) / (sigma * math.sqrt(T))
    d2 = d1 - sigma * math.sqrt(T)
    pdf, dq, dr = norm.pdf(d1), math.exp(-q * T), math.exp(-r * T)
    gamma = dq * pdf / (S * sigma * math.sqrt(T))
    vega = S * dq * pdf * math.sqrt(T)
    if kind == "call":
        delta = dq * norm.cdf(d1)
        theta = -S * dq * pdf * sigma / (2 * math.sqrt(T)) - r * K * dr * norm.cdf(d2) + q * S * dq * norm.cdf(d1)
        rho = K * T * dr * norm.cdf(d2)
    else:
        delta = -dq * norm.cdf(-d1)
        theta = -S * dq * pdf * sigma / (2 * math.sqrt(T)) + r * K * dr * norm.cdf(-d2) - q * S * dq * norm.cdf(-d1)
        rho = -K * T * dr * norm.cdf(-d2)
    price = float(bs_price(S, K, T, r, sigma, kind, q))
    return {"price": price, "delta": delta, "gamma": gamma, "vega_1pt": vega / 100,
            "theta_day": theta / 365, "rho_1pct": rho / 100,
            "prob_itm": float(norm.cdf(d2) if kind == "call" else norm.cdf(-d2))}


def implied_vol(price, S, K, T, r=0.04, kind="call", q=0.0):
    """Vectorised implied vol by bisection (robust, ~1e-6 precision). NaN if no solution."""
    price, K, T = (np.asarray(a, float) for a in np.broadcast_arrays(price, K, T))
    lo, hi = np.full(price.shape, 1e-4), np.full(price.shape, 5.0)
    intrinsic = np.maximum(S - K * np.exp(-r * T), 0) if kind == "call" else np.maximum(K * np.exp(-r * T) - S, 0)
    bad = (price <= intrinsic + 1e-9) | (T <= 0) | ~np.isfinite(price)
    for _ in range(60):
        mid = (lo + hi) / 2
        too_high = bs_price(S, K, T, r, mid, kind, q) > price
        hi = np.where(too_high, mid, hi)
        lo = np.where(too_high, lo, mid)
    iv = (lo + hi) / 2
    iv[bad | (iv > 4.99)] = np.nan
    return iv


def strategy_payoff(legs: list[dict], S0: float, width: float = 0.3, n: int = 241) -> dict:
    """legs: [{kind: call|put|stock, qty, K, premium}]; P&L at expiry per unit."""
    x = np.linspace(S0 * (1 - width), S0 * (1 + width), n)
    pnl = np.zeros_like(x)
    for leg in legs:
        q, K, prem = float(leg.get("qty", 1)), float(leg.get("K", S0)), float(leg.get("premium", 0))
        if leg["kind"] == "stock":
            pnl += q * (x - prem)
        elif leg["kind"] == "call":
            pnl += q * (np.maximum(x - K, 0) - prem)
        else:
            pnl += q * (np.maximum(K - x, 0) - prem)
    sign = np.sign(pnl)
    be = x[1:][np.diff(sign) != 0]
    return {"x": _clean(x), "pnl": _clean(pnl), "max_profit": float(pnl.max()), "max_loss": float(pnl.min()),
            "breakevens": _clean(be)}


# ============================================================ intraday / VWAP
def _market_clock(index: pd.DatetimeIndex, market: str):
    """(session-date series, minutes since the session clock started).
    futures: CME session starts 18:00 New York (RTH clock = New York time); stock: New York date;
    crypto: UTC day; forex: day starts 17:00 New York."""
    idx = index if index.tz is not None else index.tz_localize("UTC")
    ny, utc = idx.tz_convert("America/New_York"), idx.tz_convert("UTC")
    if market == "crypto":
        loc = utc
    elif market == "forex":
        loc = ny + pd.Timedelta(hours=7)
    elif market == "futures":
        return pd.Series((ny + pd.Timedelta(hours=6)).date, index=index), (ny.hour * 60 + ny.minute).to_numpy()
    else:
        loc = ny
    return pd.Series(loc.date, index=index), (loc.hour * 60 + loc.minute).to_numpy()


def session_keys(index: pd.DatetimeIndex, futures: bool, market: str | None = None) -> pd.Series:
    """Session id. CME equity futures sessions start 18:00 New York time."""
    return _market_clock(index, market or ("futures" if futures else "stock"))[0]


def session_vwap(df: pd.DataFrame, futures: bool = True, market: str | None = None) -> pd.DataFrame:
    """Adds vwap, upper/lower 1σ and 2σ bands (volume-weighted std of typical price)."""
    d = df.copy()
    tp = (d["High"] + d["Low"] + d["Close"]) / 3
    v = d["Volume"].fillna(0).clip(lower=0)
    key = session_keys(d.index, futures, market)
    pv, vv, pv2 = (tp * v).groupby(key).cumsum(), v.groupby(key).cumsum(), (tp * tp * v).groupby(key).cumsum()
    vw = (pv / vv.replace(0, np.nan)).fillna(d["Close"])
    sd = np.sqrt(np.maximum(pv2 / vv.replace(0, np.nan) - vw**2, 0)).fillna(0)
    d["vwap"], d["sd"] = vw, sd
    for k in (1, 2):
        d[f"up{k}"], d[f"dn{k}"] = vw + k * sd, vw - k * sd
    d["session"] = key.values
    return d


def vwap_strategies(df: pd.DataFrame, point_value: float = 20.0, cost_pts: float = 0.5,
                    k_band: float = 2.0, rth=("09:30", "16:00"), or_minutes: int = 30,
                    futures: bool = True, market: str | None = None) -> dict:
    """Three intraday VWAP rules, flat at the session end. P&L in points and $ per contract."""
    market = market or ("futures" if futures else "stock")
    d = session_vwap(df, futures, market)
    mins = _market_clock(d.index, market)[1]
    if market in ("crypto", "forex"):
        rth = ("00:00", "23:59")
    step = int(pd.Series(d.index).diff().dt.total_seconds().median() // 60) or 5
    t0, t1 = (int(h) * 60 + int(m) for h, m in (s.split(":") for s in rth))
    or_end = t0 + or_minutes
    close, vw, sd, sess = d["Close"].to_numpy(), d["vwap"].to_numpy(), d["sd"].to_numpy(), d["session"].to_numpy()
    high, low = d["High"].to_numpy(), d["Low"].to_numpy()
    out = {}
    for mode in ("VWAP trend", "VWAP band fade", "Opening range + VWAP"):
        pos, cum, trades = 0, 0.0, 0
        orh = orl = None
        curve, days, last_sess = [], [], None
        for i in range(len(d)):
            if sess[i] != last_sess:
                if pos:
                    cum -= cost_pts; trades += 1; pos = 0
                last_sess, orh, orl = sess[i], None, None
            elif pos:
                cum += pos * (close[i] - close[i - 1])
            bar_start, bar_end = mins[i], mins[i] + step
            if bar_start < or_end and bar_end > t0:          # bar overlaps the opening range
                orh = high[i] if orh is None else max(orh, high[i])
                orl = low[i] if orl is None else min(orl, low[i])
            tradeable = or_end <= bar_end <= t1                # decide at bar close, inside RTH
            want = pos
            if not tradeable:
                want = 0
            elif mode == "VWAP trend":
                want = 1 if close[i] > vw[i] else -1
            elif mode == "VWAP band fade":
                if pos == 0:
                    want = 1 if close[i] < vw[i] - k_band * sd[i] else (-1 if close[i] > vw[i] + k_band * sd[i] else 0)
                elif (pos == 1 and close[i] >= vw[i]) or (pos == -1 and close[i] <= vw[i]):
                    want = 0
            else:
                if orh is not None and pos == 0:
                    want = 1 if (close[i] > orh and close[i] > vw[i]) else (-1 if (close[i] < orl and close[i] < vw[i]) else 0)
                if pos == 1 and close[i] < vw[i]:
                    want = 0
                if pos == -1 and close[i] > vw[i]:
                    want = 0
            if want != pos:
                cum -= cost_pts * abs(want - pos); trades += abs(want - pos); pos = want
            if i == len(d) - 1 or sess[i + 1] != sess[i]:
                curve.append(cum); days.append(str(sess[i]))
        daily = np.diff(np.concatenate([[0.0], curve]))
        s = daily.std(ddof=1) if len(daily) > 2 else 0
        peak = np.maximum.accumulate(curve) if curve else np.array([0])
        out[mode] = {"days": days, "pnl_pts": _clean(curve), "pnl_usd": _clean(np.array(curve) * point_value),
                     "total_usd": float(curve[-1] * point_value) if curve else 0.0, "trades": int(trades),
                     "sharpe": float(daily.mean() / s * math.sqrt(TD)) if s > 0 else 0.0,
                     "t_stat": float(daily.mean() / s * math.sqrt(len(daily))) if s > 0 else 0.0,
                     "mdd_usd": float((np.array(curve) - peak).min() * point_value) if curve else 0.0,
                     "n_days": len(curve)}
        du = daily * point_value
        win, loss = du[du > 0], du[du < 0]
        o = out[mode]
        o.update({"daily_usd": _clean(du), "dd_usd": _clean((np.array(curve) - peak) * point_value) if curve else [],
                  "win_rate": float((du > 0).mean()) if len(du) else 0.0, "avg_win": float(win.mean()) if len(win) else 0.0,
                  "avg_loss": float(loss.mean()) if len(loss) else 0.0,
                  "profit_factor": float(win.sum() / -loss.sum()) if len(loss) and loss.sum() < 0 else None,
                  "best_usd": float(du.max()) if len(du) else 0.0, "worst_usd": float(du.min()) if len(du) else 0.0,
                  "avg_daily_usd": float(du.mean()) if len(du) else 0.0, "trades_per_day": float(trades / max(len(du), 1)),
                  "expectancy_usd": float(du.mean()) if len(du) else 0.0})
        hc, he = np.histogram(du, bins=min(25, max(5, len(du) // 4))) if len(du) > 4 else (np.array([1]), np.array([0.0, 1.0]))
        o["hist"] = {"counts": hc.tolist(), "edges": _clean(he)}
    return out


def vwap_context(df: pd.DataFrame, point_value: float, futures: bool = True, market: str | None = None) -> dict:
    """Extra charts/numbers for the VWAP lab: last session with bands, buy&hold, how price behaves around the VWAP."""
    market = market or ("futures" if futures else "stock")
    d = session_vwap(df, futures, market)
    sess = d["session"].to_numpy()
    last = d[d["session"] == sess[-1]]
    prev = d[d["session"] == sess[-2]] if len(set(sess)) > 1 else last
    def pack(x):
        ny = x.index.tz_convert("America/New_York") if x.index.tz is not None else x.index
        return {"t": [t.strftime("%H:%M") for t in ny], "close": _clean(x["Close"]), "vwap": _clean(x["vwap"]), "up1": _clean(x["up1"]), "dn1": _clean(x["dn1"]),
                "up2": _clean(x["up2"]), "dn2": _clean(x["dn2"]), "volume": _clean(x["Volume"].fillna(0)), "date": str(x["session"].iloc[0])}
    g = d.groupby("session")
    day_close, day_open = g["Close"].last(), g["Close"].first()
    day_vw = g["vwap"].last()
    rng = (g["High"].max() - g["Low"].min())
    dist = (d["Close"] - d["vwap"]) / d["sd"].replace(0, np.nan)
    z = dist.dropna().to_numpy()
    hz, ez = np.histogram(np.clip(z, -4, 4), bins=40) if len(z) else (np.array([1]), np.array([0.0, 1.0]))
    cum_bh = ((day_close - day_close.iloc[0]) * point_value).to_numpy()
    # reversion: after |z|>2, how often does price touch the VWAP again in the same session
    touch = 0; ev = 0
    cl, vw, ss, zz = d["Close"].to_numpy(), d["vwap"].to_numpy(), sess, dist.to_numpy()
    for i in range(len(d) - 1):
        prev_out = i == 0 or not np.isfinite(zz[i - 1]) or abs(zz[i - 1]) <= 2
        if np.isfinite(zz[i]) and abs(zz[i]) > 2 and prev_out:
            ev += 1
            j = i + 1
            while j < len(d) and ss[j] == ss[i]:
                if (cl[j] - vw[j]) * (cl[i] - vw[i]) <= 0:
                    touch += 1
                    break
                j += 1
    return {"last_session": pack(last), "prev_session": pack(prev), "days": [str(x) for x in day_close.index], "buy_hold_usd": _clean(cum_bh),
            "range_pts": _clean(rng), "close_vs_vwap": _clean((day_close - day_vw) / day_vw * 100),
            "z_hist": {"counts": hz.tolist(), "edges": _clean(ez)},
            "stats": {"sessions": int(len(day_close)), "pct_close_above_vwap": float((day_close > day_vw).mean()), "avg_range_pts": float(rng.mean()),
                      "avg_range_usd": float(rng.mean() * point_value), "up_days": float((day_close > day_open).mean()),
                      "pct_bars_above_vwap": float((d["Close"] > d["vwap"]).mean()), "touch_after_2sd": (touch / ev) if ev else None, "events_2sd": ev,
                      "last_close": float(d["Close"].iloc[-1]), "last_vwap": float(d["vwap"].iloc[-1]), "last_sd": float(d["sd"].iloc[-1])}}


# ============================================================ options surface
def iv_surface(chains: list[dict], S: float, r: float = 0.04, moneyness=(0.7, 1.3)) -> dict:
    """chains: [{expiry, T, calls: DataFrame, puts: DataFrame}] -> OTM implied-vol surface.
    Uses OTM options (puts below spot, calls above) and our own IV from the bid/ask mid."""
    lo, hi = moneyness
    rows = []
    for ch in chains:
        T = ch["T"]
        for kind, df in (("put", ch["puts"]), ("call", ch["calls"])):
            if df is None or len(df) == 0:
                continue
            df = df.copy()
            mid = (df["bid"].fillna(0) + df["ask"].fillna(0)) / 2
            mid = mid.where(mid > 0, df.get("lastPrice"))
            otm = (df["strike"] < S) if kind == "put" else (df["strike"] >= S)
            df = df[otm & (df["strike"] / S).between(lo, hi)]
            if len(df) == 0:
                continue
            iv = implied_vol(mid.loc[df.index].to_numpy(), S, df["strike"].to_numpy(), T, r, kind)
            for k, v, oi in zip(df["strike"], iv, df.get("openInterest", pd.Series(0, index=df.index))):
                if np.isfinite(v):
                    rows.append((ch["expiry"], T, float(k), float(v), float(oi or 0)))
    if not rows:
        return {"expiries": [], "strikes": [], "iv": [], "smiles": {}, "term": []}
    tab = pd.DataFrame(rows, columns=["expiry", "T", "K", "iv", "oi"])
    grid_k = np.round(np.linspace(S * lo, S * hi, 25), 2)
    exps = list(dict.fromkeys(tab["expiry"]))
    z = []
    for e in exps:
        t = tab[tab["expiry"] == e].sort_values("K")
        z.append(_clean(np.interp(grid_k, t["K"], t["iv"], left=np.nan, right=np.nan)) if len(t) > 1 else [None] * len(grid_k))
    atm = [{"expiry": e, "T": float(tab[tab.expiry == e]["T"].iloc[0]),
            "atm_iv": float(np.interp(S, *tab[tab.expiry == e].sort_values("K")[["K", "iv"]].T.to_numpy()))}
           for e in exps if (tab.expiry == e).sum() > 1]
    smiles = {e: {"K": _clean(tab[tab.expiry == e].sort_values("K")["K"]),
                  "iv": _clean(tab[tab.expiry == e].sort_values("K")["iv"])} for e in exps[:6]}
    return {"expiries": exps, "strikes": grid_k.tolist(), "iv": z, "smiles": smiles, "term": atm, "spot": S}


# ============================================================ option chain + Greeks
def greeks_vec(S, K, T, r, sigma, kind="call", q=0.0) -> dict:
    """Vectorised Black-Scholes Greeks (per 1 option, not x100)."""
    K = np.asarray(K, float); sigma = np.asarray(sigma, float); T = max(float(T), 1e-8)
    with np.errstate(all="ignore"):
        sq = np.sqrt(T); d1 = (np.log(S / K) + (r - q + 0.5 * sigma**2) * T) / (sigma * sq); d2 = d1 - sigma * sq
        pdf, dq, dr = norm.pdf(d1), math.exp(-q * T), math.exp(-r * T)
        gamma = dq * pdf / (S * sigma * sq); vega = S * dq * pdf * sq / 100
        if kind == "call":
            delta = dq * norm.cdf(d1); rho = K * T * dr * norm.cdf(d2) / 100
            theta = (-S * dq * pdf * sigma / (2 * sq) - r * K * dr * norm.cdf(d2) + q * S * dq * norm.cdf(d1)) / 365
            pitm = norm.cdf(d2)
        else:
            delta = -dq * norm.cdf(-d1); rho = -K * T * dr * norm.cdf(-d2) / 100
            theta = (-S * dq * pdf * sigma / (2 * sq) + r * K * dr * norm.cdf(-d2) - q * S * dq * norm.cdf(-d1)) / 365
            pitm = norm.cdf(-d2)
    return {"delta": delta, "gamma": gamma, "vega": vega, "theta": theta, "rho": rho, "pitm": pitm}


def realized_vol(close: pd.Series, n: int) -> float | None:
    lr = np.log(close).diff().dropna()
    return float(lr.iloc[-n:].std() * math.sqrt(TD)) if len(lr) >= n else None


def chain_report(chains: list[dict], S: float, r: float, close: pd.Series, exp_idx: int = 0,
                 width: float = 0.15, vol_index: pd.Series | None = None) -> dict:
    """Option chain for one expiry with our own IV and Greeks, plus vol context:
    ATM IV, realized vol (20d/60d), IV/RV, expected move, 25-delta skew, put/call ratios,
    max pain and dealer gamma exposure (GEX) by strike."""
    exp_idx = max(0, min(exp_idx, len(chains) - 1))
    ch = chains[exp_idx]; T = ch["T"]
    sides = {}
    for kind, df in (("call", ch["calls"]), ("put", ch["puts"])):
        df = df.copy()
        df = df[(df["strike"] / S).between(1 - width, 1 + width)]
        bid, ask = df["bid"].fillna(0).astype(float), df["ask"].fillna(0).astype(float)
        mid = ((bid + ask) / 2).where((bid > 0) & (ask > 0), df.get("lastPrice", pd.Series(np.nan, index=df.index)).astype(float))
        iv = implied_vol(mid.to_numpy(float), S, df["strike"].to_numpy(float), T, r, kind)
        g = greeks_vec(S, df["strike"].to_numpy(float), T, r, np.where(np.isfinite(iv), iv, np.nan), kind)
        oi = df.get("openInterest", pd.Series(0, index=df.index)).fillna(0).astype(float).to_numpy()
        vol = df.get("volume", pd.Series(0, index=df.index)).fillna(0).astype(float).to_numpy()
        sides[kind] = pd.DataFrame({"K": df["strike"].astype(float).to_numpy(), "bid": bid.to_numpy(), "ask": ask.to_numpy(),
                                    "mid": mid.to_numpy(float), "iv": iv, "oi": oi, "vol": vol,
                                    **{k: np.asarray(v, float) for k, v in g.items()}}).set_index("K")
    strikes = sorted(set(sides["call"].index) | set(sides["put"].index))
    # keep ~45 strikes nearest the money
    strikes = sorted(sorted(strikes, key=lambda k: abs(k - S))[:45])
    c, p = sides["call"].reindex(strikes), sides["put"].reindex(strikes)
    otm_iv = np.where(np.array(strikes) >= S, c["iv"], p["iv"])
    ok = np.isfinite(otm_iv)
    atm_iv = float(np.interp(S, np.array(strikes)[ok], otm_iv[ok])) if ok.sum() > 1 else None
    # 25-delta skew
    def iv_at_delta(side, target):
        d = side[["delta", "iv"]].dropna().sort_values("delta")
        return float(np.interp(target, d["delta"], d["iv"])) if len(d) > 1 else None
    p25, c25 = iv_at_delta(p, -0.25), iv_at_delta(c, 0.25)
    # max pain
    Ks = np.array(strikes); coi, poi = c["oi"].fillna(0).to_numpy(), p["oi"].fillna(0).to_numpy()
    pain = [float((coi * np.maximum(k - Ks, 0)).sum() + (poi * np.maximum(Ks - k, 0)).sum()) for k in Ks]
    max_pain = float(Ks[int(np.argmin(pain))]) if len(Ks) else None
    # dealer gamma exposure ($ per 1% move), convention: dealers long calls / short puts sold to customers
    gex = (c["gamma"].fillna(0) * coi - p["gamma"].fillna(0) * poi) * 100 * S * S * 0.01
    atm_k = float(Ks[np.argmin(abs(Ks - S))]) if len(Ks) else None
    straddle = float(c.loc[atm_k, "mid"] + p.loc[atm_k, "mid"]) if atm_k is not None else None
    rv20, rv60 = realized_vol(close, 20), realized_vol(close, 60)
    lr = np.log(close).diff().dropna(); rv_hist = (lr.rolling(20).std() * math.sqrt(TD)).dropna().iloc[-252:]
    rv_pct = float((rv_hist < rv20).mean()) if rv20 and len(rv_hist) else None
    ivr = None
    if vol_index is not None and len(vol_index) > 20:
        v = vol_index.dropna().iloc[-252:]; ivr = {"name": vol_index.name, "last": float(v.iloc[-1]),
                                                     "rank": float((v.iloc[-1] - v.min()) / (v.max() - v.min() or 1)),
                                                     "pct": float((v < v.iloc[-1]).mean())}
    tot_coi, tot_poi = float(coi.sum()), float(poi.sum())
    return {"spot": S, "expiry": ch["expiry"], "expiries": [x["expiry"] for x in chains], "T": T, "days": T * 365, "r": r,
            "strikes": Ks.tolist(),
            "calls": {k: _clean(c[k]) for k in c.columns}, "puts": {k: _clean(p[k]) for k in p.columns},
            "atm_iv": atm_iv, "atm_strike": atm_k, "straddle": straddle,
            "exp_move": S * atm_iv * math.sqrt(T) if atm_iv else None,
            "rv20": rv20, "rv60": rv60, "rv_pct": rv_pct, "iv_rv": atm_iv / rv20 if atm_iv and rv20 else None,
            "skew25": (p25 - c25) if p25 and c25 else None, "put25": p25, "call25": c25,
            "pcr_oi": tot_poi / tot_coi if tot_coi else None,
            "pcr_vol": float(p["vol"].fillna(0).sum() / (c["vol"].fillna(0).sum() or 1)),
            "max_pain": max_pain, "gex": _clean(gex), "gex_total": float(gex.sum()), "iv_index": ivr,
            "otm_iv": _clean(otm_iv)}


# ============================================================ risk
def position_size(account: float, risk_pct: float, stop_pts: float, point_value: float) -> dict:
    risk_usd = account * risk_pct / 100
    per_contract = stop_pts * point_value
    n = int(risk_usd // per_contract) if per_contract > 0 else 0
    return {"risk_usd": risk_usd, "risk_per_contract": per_contract, "contracts": n,
            "actual_risk": n * per_contract}


# ============================================================ Value at Risk
def var_report(prices: pd.DataFrame, weights=None, conf: float = 0.99, horizon: int = 1,
               notional: float = 100_000.0, window: int = 250, sims: int = 20000, seed: int = 3) -> dict:
    """Portfolio VaR / Expected Shortfall four ways + a rolling backtest (Kupiec POF test).
    VaR is reported as a positive loss in % of portfolio and in $ for `notional`."""
    from scipy.stats import chi2, kurtosis, skew
    rets = np.log(prices).diff().dropna()
    n_assets = rets.shape[1]
    w = np.full(n_assets, 1 / n_assets) if weights is None else np.asarray(weights, float) / np.sum(weights)
    port = rets.to_numpy() @ w
    a = 1 - conf
    h = math.sqrt(horizon)
    hist_var = -np.percentile(port, a * 100) * h
    hist_es = -port[port <= np.percentile(port, a * 100)].mean() * h
    mu, sd = port.mean(), port.std(ddof=1)
    z = norm.ppf(a)
    para_var = -(mu + z * sd) * h
    para_es = (-(mu) + sd * norm.pdf(z) / a) * h
    s, k = float(skew(port)), float(kurtosis(port))          # excess kurtosis
    zcf = z + (z**2 - 1) * s / 6 + (z**3 - 3 * z) * k / 24 - (2 * z**3 - 5 * z) * s**2 / 36
    cf_var = -(mu + zcf * sd) * h
    cov = np.cov(rets.to_numpy().T) if n_assets > 1 else np.array([[sd**2]])
    rng = np.random.default_rng(seed)
    L = np.linalg.cholesky(cov + 1e-12 * np.eye(n_assets))
    sim = (rng.standard_normal((sims, n_assets)) @ L.T + rets.mean().to_numpy()) @ w * h
    mc_var = -np.percentile(sim, a * 100)
    mc_es = -sim[sim <= -mc_var].mean()
    # rolling historical-VaR backtest
    exc, var_path = [], []
    for t in range(window, len(port)):
        v = -np.percentile(port[t - window:t], a * 100)
        var_path.append(v)
        exc.append(port[t] < -v)
    exc = np.array(exc)
    n, x = len(exc), int(exc.sum())
    pi = x / n if n else 0
    if 0 < x < n:
        lr = -2 * ((n - x) * math.log(1 - a) + x * math.log(a) - (n - x) * math.log(1 - pi) - x * math.log(pi))
    else:
        lr = -2 * (n * math.log(1 - a)) if x == 0 else float("inf")
    pval = float(1 - chi2.cdf(lr, 1)) if math.isfinite(lr) else 0.0
    hist, edges = np.histogram(port, bins=60)
    # component VaR (parametric): contribution of each asset
    port_sd = math.sqrt(w @ cov @ w)
    contrib = w * (cov @ w) / port_sd * -z * h if port_sd > 0 else w * 0
    dates = [d.strftime("%Y-%m-%d") for d in rets.index]
    return {
        "conf": conf, "horizon": horizon, "notional": notional, "n_obs": len(port), "tickers": list(prices.columns),
        "weights": _clean(w), "skew": s, "excess_kurtosis": k, "daily_vol": float(sd),
        "methods": {
            "Historical": {"var": float(hist_var), "es": float(hist_es)},
            "Parametric (normal)": {"var": float(para_var), "es": float(para_es)},
            "Cornish-Fisher": {"var": float(cf_var), "es": None},
            "Monte Carlo (normal, cov)": {"var": float(mc_var), "es": float(mc_es)},
        },
        "hist": {"counts": hist.tolist(), "edges": _clean(edges)},
        "backtest": {"dates": dates[window + 1:], "returns": _clean(port[window:]), "var": _clean(-np.array(var_path)),
                     "exceptions": x, "expected": a * n, "n": n, "kupiec_p": pval},
        "component_var": _clean(contrib), "corr": _clean(np.corrcoef(rets.to_numpy().T).reshape(-1)) if n_assets > 1 else [1.0],
        **_var_extra(rets, port, w, cov, dates, conf, horizon, notional, mu, sd, s, k),
    }



def _var_extra(rets, port, w, cov, dates, conf, horizon, notional, mu, sd, skw, kurt) -> dict:
    """More VaR context: per-asset table, several confidence levels, horizons, stress, tails, rolling vol, drawdown."""
    z_ = norm.ppf
    n_assets = rets.shape[1]
    vols = rets.std(ddof=1).to_numpy()
    port_sd = math.sqrt(max(w @ cov @ w, 1e-18))
    h = math.sqrt(horizon)
    a = 1 - conf
    mvar = (cov @ w) / port_sd                                   # d sigma / d w
    comp = w * mvar                                              # contribution to sigma
    assets = []
    for i, t in enumerate(rets.columns):
        assets.append({"symbol": t, "weight": float(w[i]), "ann_ret": float(rets.iloc[:, i].mean() * TD), "ann_vol": float(vols[i] * math.sqrt(TD)),
                       "standalone_var": float(-(rets.iloc[:, i].mean() + z_(a) * vols[i]) * h), "marginal_var": float(-z_(a) * mvar[i] * h),
                       "component_var": float(-z_(a) * comp[i] * h), "pct_risk": float(comp[i] / port_sd) if port_sd > 0 else 0.0,
                       "worst_day": float(rets.iloc[:, i].min()), "best_day": float(rets.iloc[:, i].max())})
    weighted_vol = float((w * vols).sum())
    levels = {}
    for c in (0.90, 0.95, 0.975, 0.99, 0.999):
        al = 1 - c
        hv = -np.percentile(port, al * 100) * h
        pv_ = -(mu + z_(al) * sd) * h
        tail = port[port <= np.percentile(port, al * 100)]
        levels[str(c)] = {"hist": float(hv), "param": float(pv_), "es": float(-tail.mean() * h) if len(tail) else None}
    horizons = {str(hh): {"var": float(-np.percentile(port, a * 100) * math.sqrt(hh)), "param": float(-(mu * hh + z_(a) * sd * math.sqrt(hh)))} for hh in (1, 5, 10, 21, 63)}
    cum = np.cumprod(1 + port)
    dd = cum / np.maximum.accumulate(cum) - 1
    rv = pd.Series(port).rolling(21).std().to_numpy() * math.sqrt(TD)
    order = np.argsort(port)[:8]
    worst = [{"date": dates[i], "ret": float(port[i]), "usd": float(port[i] * notional)} for i in order]
    shocks = []
    for name, sh in (("All assets -5%", -.05), ("All assets -10%", -.10), ("All assets -20%", -.20)):
        shocks.append({"name": name, "pct": float(sh), "usd": float(sh * notional)})
    beta_like = (cov @ w) / (w @ cov @ w) if port_sd > 0 else np.ones(n_assets)
    shocks.append({"name": "Portfolio -3 sigma day", "pct": float(mu - 3 * sd), "usd": float((mu - 3 * sd) * notional)})
    shocks.append({"name": "Worst day in history", "pct": float(port.min()), "usd": float(port.min() * notional)})
    shocks.append({"name": "Worst 5-day stretch", "pct": float(pd.Series(port).rolling(5).sum().min()), "usd": float(pd.Series(port).rolling(5).sum().min() * notional)})
    shocks.append({"name": "Worst 21-day stretch", "pct": float(pd.Series(port).rolling(21).sum().min()), "usd": float(pd.Series(port).rolling(21).sum().min() * notional)})
    return {"assets": assets, "levels": levels, "horizons": horizons, "stress": shocks, "worst_days": worst,
            "diversification_ratio": float(weighted_vol / port_sd) if port_sd > 0 else 1.0, "port_ann_vol": float(port_sd * math.sqrt(TD)),
            "port_ann_ret": float(mu * TD), "port_sharpe": float(mu / sd * math.sqrt(TD)) if sd > 0 else None, "max_dd": float(dd.min()),
            "dates_all": dates, "drawdown": _clean(dd), "rolling_vol": _clean(rv), "cum": _clean(cum),
            "returns_pct": {"p01": float(np.percentile(port, 1)), "p05": float(np.percentile(port, 5)), "p50": float(np.percentile(port, 50)),
                            "p95": float(np.percentile(port, 95)), "p99": float(np.percentile(port, 99)), "min": float(port.min()), "max": float(port.max())},
            "pos_days": float((port > 0).mean()), "norm_pdf": _clean(norm.pdf(np.linspace(-4, 4, 41)))}


# ============================================================ PCA / factor structure
def pca_report(prices: pd.DataFrame, n_show: int = 5, window: int = 120, step: int = 5) -> dict:
    """PCA on standardised daily log returns: eigen-spectrum, loadings, factor returns,
    and the rolling 'absorption ratio' (share of variance in the first PCs = how tightly
    the market moves together; spikes before / during crises)."""
    rets = np.log(prices).diff().dropna()
    X = ((rets - rets.mean()) / rets.std()).to_numpy()
    corr = np.corrcoef(X.T)
    vals, vecs = np.linalg.eigh(corr)
    order = np.argsort(vals)[::-1]
    vals, vecs = vals[order], vecs[:, order]
    for j in range(vecs.shape[1]):                       # sign convention: mostly positive loadings
        if vecs[:, j].sum() < 0:
            vecs[:, j] *= -1
    expl = vals / vals.sum()
    k = min(n_show, len(vals))
    factors = X @ vecs[:, :k]
    # Marchenko-Pastur upper edge: eigenvalues above it are "real" structure, not noise
    q = X.shape[1] / X.shape[0]
    mp_max = (1 + math.sqrt(q)) ** 2
    ab = []
    n_ab = max(1, round(X.shape[1] / 5))
    for t in range(window, len(X), step):
        c = np.corrcoef(X[t - window:t].T)
        ev = np.sort(np.linalg.eigvalsh(c))[::-1]
        ab.append((rets.index[t].strftime("%Y-%m-%d"), float(ev[:n_ab].sum() / ev.sum())))
    return {
        "tickers": list(prices.columns), "n_obs": len(X), "corr": _clean(corr.reshape(-1)), "eigvals": _clean(vals),
        "explained": _clean(expl), "cum_explained": _clean(np.cumsum(expl)), "mp_max": mp_max,
        "n_significant": int((vals > mp_max).sum()),
        "loadings": [_clean(vecs[:, j]) for j in range(k)],
        "factor_cum": [_clean(np.cumsum(factors[:, j]) / math.sqrt(len(vals))) for j in range(k)],
        "dates": [d.strftime("%Y-%m-%d") for d in rets.index],
        "absorption": {"dates": [a for a, _ in ab], "ratio": [b for _, b in ab], "n_pc": n_ab, "window": window},
    }
