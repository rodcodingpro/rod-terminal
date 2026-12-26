"""Portfolio theory + factor research for the terminal. Pure numpy/pandas/scipy (no network here;
the server passes in the prices).  Everything returns plain lists / dicts.

 * portfolio_report : efficient frontier, tangency (max-Sharpe) portfolio, min-variance, capital market line,
                      raw + rolling Sharpe, utility of a rational investor, rebalance trades.
 * research_report  : Sharpe / Sortino (raw + rolling), CAPM (alpha, beta), Fama-French 3-factor regression,
                      rolling factor betas, loadings, benchmark (SPY) comparison.
 * capm             : quick alpha / beta of one asset against a benchmark.
"""
from __future__ import annotations

import io
import math
import zipfile
from typing import Optional

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from scipy.stats import norm, t as tdist

TD = 252


def _c(x):
    """-> JSON-safe python list/float (NaN/inf become None)."""
    if isinstance(x, (pd.Series, pd.Index)):
        x = x.to_numpy()
    a = np.asarray(x, dtype=float)
    if a.ndim == 0:
        v = float(a)
        return v if math.isfinite(v) else None
    return [None if not math.isfinite(v) else float(v) for v in a.reshape(-1)]


def _f(v) -> Optional[float]:
    try:
        v = float(v)
    except (TypeError, ValueError):
        return None
    return v if math.isfinite(v) else None


def _dates(idx) -> list[str]:
    return [d.strftime("%Y-%m-%d") for d in idx]


# ------------------------------------------------------------------ basic risk / return measures
def sharpe(r: np.ndarray, rf: float = 0.0, periods: int = TD) -> Optional[float]:
    r = np.asarray(r, float)
    if len(r) < 3:
        return None
    ex = r - rf / periods
    sd = ex.std(ddof=1)
    return float(ex.mean() / sd * math.sqrt(periods)) if sd > 0 else None


def sortino(r: np.ndarray, rf: float = 0.0, periods: int = TD) -> Optional[float]:
    r = np.asarray(r, float)
    if len(r) < 3:
        return None
    ex = r - rf / periods
    dd = math.sqrt(np.mean(np.minimum(ex, 0.0) ** 2))
    return float(ex.mean() / dd * math.sqrt(periods)) if dd > 0 else None


def max_drawdown(r: np.ndarray) -> float:
    eq = np.cumprod(1 + np.asarray(r, float))
    return float((eq / np.maximum.accumulate(eq) - 1).min()) if len(eq) else 0.0


def _roll(r: pd.Series, win: int, fn) -> list:
    out = [None] * len(r)
    a = r.to_numpy()
    for i in range(win, len(a) + 1):
        out[i - 1] = _f(fn(a[i - win:i]))
    return out


def perf(r: np.ndarray, rf: float) -> dict:
    r = np.asarray(r, float)
    n = len(r)
    mu = float(r.mean() * TD)
    vol = float(r.std(ddof=1) * math.sqrt(TD)) if n > 1 else 0.0
    cagr = float(np.prod(1 + r) ** (TD / max(n, 1)) - 1)
    return {"ann_return": mu, "cagr": cagr, "ann_vol": vol, "sharpe": sharpe(r, rf), "sortino": sortino(r, rf),
            "max_dd": max_drawdown(r), "total_return": float(np.prod(1 + r) - 1), "n": n,
            "best_day": float(r.max()) if n else None, "worst_day": float(r.min()) if n else None,
            "var95_1d": float(-np.percentile(r, 5)) if n else None}


# ------------------------------------------------------------------ OLS with t-stats
def ols(y: np.ndarray, X: np.ndarray, names: list[str]) -> dict:
    """y = X b + e  (X must already contain the intercept column first)."""
    n, k = X.shape
    b, *_ = np.linalg.lstsq(X, y, rcond=None)
    e = y - X @ b
    dof = max(n - k, 1)
    s2 = float(e @ e) / dof
    try:
        cov = s2 * np.linalg.inv(X.T @ X)
    except np.linalg.LinAlgError:
        cov = s2 * np.linalg.pinv(X.T @ X)
    se = np.sqrt(np.maximum(np.diag(cov), 0))
    tv = np.divide(b, se, out=np.zeros_like(b), where=se > 0)
    pv = 2 * (1 - tdist.cdf(np.abs(tv), dof))
    sst = float(((y - y.mean()) ** 2).sum())
    r2 = 1 - float(e @ e) / sst if sst > 0 else 0.0
    adj = 1 - (1 - r2) * (n - 1) / dof
    return {"names": names, "coef": _c(b), "se": _c(se), "t": _c(tv), "p": _c(pv), "r2": r2, "adj_r2": adj,
            "resid_vol": float(math.sqrt(s2)), "n": n}


def rolling_ols(y: np.ndarray, X: np.ndarray, win: int) -> np.ndarray:
    n, k = X.shape
    out = np.full((n, k), np.nan)
    for i in range(win, n + 1):
        try:
            b, *_ = np.linalg.lstsq(X[i - win:i], y[i - win:i], rcond=None)
            out[i - 1] = b
        except np.linalg.LinAlgError:
            pass
    return out


# ------------------------------------------------------------------ CAPM quick numbers
def capm(asset: pd.Series, bench: pd.Series, rf: float = 0.05) -> dict:
    a, b = asset.pct_change(), bench.pct_change()
    df = pd.concat([a, b], axis=1).dropna()
    df.columns = ["a", "b"]
    if len(df) < 30:
        raise ValueError("not enough overlapping history for alpha/beta")
    rfd = rf / TD
    y, x = (df["a"] - rfd).to_numpy(), (df["b"] - rfd).to_numpy()
    res = ols(y, np.column_stack([np.ones(len(x)), x]), ["alpha", "beta"])
    alpha_d, beta = res["coef"]
    te = float((df["a"] - df["b"]).std(ddof=1) * math.sqrt(TD))
    ex_ret = float((df["a"] - df["b"]).mean() * TD)
    pa, pb = perf(df["a"].to_numpy(), rf), perf(df["b"].to_numpy(), rf)
    corr = float(np.corrcoef(df["a"], df["b"])[0, 1])
    return {"alpha_daily": alpha_d, "alpha_ann": alpha_d * TD, "beta": beta, "r2": res["r2"], "corr": corr,
            "t_alpha": res["t"][0], "t_beta": res["t"][1], "p_alpha": res["p"][0], "p_beta": res["p"][1],
            "tracking_error": te, "info_ratio": ex_ret / te if te > 0 else None,
            "treynor": (pa["ann_return"] - rf) / beta if beta else None,
            "jensen": pa["ann_return"] - (rf + beta * (pb["ann_return"] - rf)),
            "asset": pa, "bench": pb, "n": len(df), "from": str(df.index[0])[:10], "to": str(df.index[-1])[:10]}


# ------------------------------------------------------------------ Fama-French data (optional download)
FRENCH_URL = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_Research_Data_Factors_daily_CSV.zip"


def parse_french(raw: bytes) -> pd.DataFrame:
    """Kenneth French daily 3-factor CSV (percent) -> DataFrame[Mkt-RF, SMB, HML, RF] in decimals."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        txt = z.read(z.namelist()[0]).decode("latin-1")
    rows = []
    for ln in txt.splitlines():
        p = [x.strip() for x in ln.split(",")]
        if len(p) >= 5 and p[0].isdigit() and len(p[0]) == 8:
            try:
                rows.append((pd.Timestamp(p[0]), *[float(x) / 100 for x in p[1:5]]))
            except ValueError:
                continue
    if len(rows) < 500:
        raise ValueError("unexpected Fama-French file")
    df = pd.DataFrame(rows, columns=["date", "Mkt-RF", "SMB", "HML", "RF"]).set_index("date")
    return df


def etf_factors(px: pd.DataFrame, rf: float) -> pd.DataFrame:
    """ETF-proxy factors (needs SPY, IWM, IWB, IWD, IWF closes):
       Mkt-RF = SPY - rf,  SMB = IWM - IWB (small minus big),  HML = IWD - IWF (value minus growth)."""
    r = px.pct_change().dropna()
    out = pd.DataFrame({"Mkt-RF": r["SPY"] - rf / TD, "SMB": r["IWM"] - r["IWB"], "HML": r["IWD"] - r["IWF"], "RF": rf / TD}, index=r.index)
    return out


# ------------------------------------------------------------------ research report
def research_report(stock: pd.Series, bench: pd.Series, factors: pd.DataFrame, factor_src: str, rf: float = 0.05,
                    window: int = 126, name: str = "") -> dict:
    ra, rb = stock.pct_change().dropna(), bench.pct_change().dropna()
    df = pd.concat([ra, rb], axis=1, join="inner").dropna()
    df.columns = ["a", "b"]
    df = df.join(factors, how="inner").dropna()
    if len(df) < max(60, window // 2):
        raise ValueError("not enough overlapping history for the factor regression")
    window = int(min(window, max(30, len(df) // 3)))
    rfd = df["RF"].to_numpy() if "RF" in df else np.full(len(df), rf / TD)
    ex_a = df["a"].to_numpy() - rfd
    mkt = df["Mkt-RF"].to_numpy()
    X1 = np.column_stack([np.ones(len(df)), mkt])
    X3 = np.column_stack([np.ones(len(df)), mkt, df["SMB"].to_numpy(), df["HML"].to_numpy()])
    capm_fit = ols(ex_a, X1, ["alpha", "MKT"])
    ff_fit = ols(ex_a, X3, ["alpha", "MKT", "SMB", "HML"])
    rb1, rb3 = rolling_ols(ex_a, X1, window), rolling_ols(ex_a, X3, window)
    dates = _dates(df.index)
    ra_, rb_ = df["a"].to_numpy(), df["b"].to_numpy()
    eq_a, eq_b = np.cumprod(1 + ra_), np.cumprod(1 + rb_)
    r_ser = pd.Series(ra_, index=df.index)
    b_ser = pd.Series(rb_, index=df.index)
    rf_ann = rf
    rolling = {
        "sharpe": _roll(r_ser, window, lambda v: sharpe(v, rf_ann)),
        "sharpe_bench": _roll(b_ser, window, lambda v: sharpe(v, rf_ann)),
        "sortino": _roll(r_ser, window, lambda v: sortino(v, rf_ann)),
        "sortino_bench": _roll(b_ser, window, lambda v: sortino(v, rf_ann)),
        "vol": _roll(r_ser, window, lambda v: v.std(ddof=1) * math.sqrt(TD)),
        "vol_bench": _roll(b_ser, window, lambda v: v.std(ddof=1) * math.sqrt(TD)),
        "beta_capm": _c(rb1[:, 1]), "alpha_capm": _c(rb1[:, 0] * TD),
        "alpha_ff": _c(rb3[:, 0] * TD), "mkt": _c(rb3[:, 1]), "smb": _c(rb3[:, 2]), "hml": _c(rb3[:, 3]),
    }
    # factor premia (annualised) so the user can read "loading x premium = contribution"
    prem = {k: float(df[k].mean() * TD) for k in ("Mkt-RF", "SMB", "HML")}
    contrib = {"MKT": ff_fit["coef"][1] * prem["Mkt-RF"], "SMB": ff_fit["coef"][2] * prem["SMB"], "HML": ff_fit["coef"][3] * prem["HML"],
               "alpha": ff_fit["coef"][0] * TD}
    return {"name": name, "factor_src": factor_src, "window": window, "n": len(df), "from": dates[0], "to": dates[-1], "rf": rf_ann,
            "stock": perf(ra_, rf), "bench": perf(rb_, rf), "capm": {**capm_fit, "alpha_ann": capm_fit["coef"][0] * TD, "beta": capm_fit["coef"][1]},
            "ff3": {**ff_fit, "alpha_ann": ff_fit["coef"][0] * TD}, "premia": prem, "contrib": contrib,
            "dates": dates, "eq": _c(eq_a), "eq_bench": _c(eq_b), "rolling": rolling,
            "hist": _hist(ra_)}


def _hist(r: np.ndarray, bins: int = 50) -> dict:
    c, e = np.histogram(r, bins=bins)
    mu, sd = float(r.mean()), float(r.std(ddof=1))
    mid = (e[:-1] + e[1:]) / 2
    pdf = norm.pdf(mid, mu, sd) * len(r) * (e[1] - e[0])
    return {"counts": c.tolist(), "edges": _c(e), "normal": _c(pdf), "mu": mu, "sd": sd,
            "skew": float(((r - mu) ** 3).mean() / sd ** 3) if sd > 0 else 0.0, "kurt": float(((r - mu) ** 4).mean() / sd ** 4 - 3) if sd > 0 else 0.0}


# ------------------------------------------------------------------ portfolio theory
def _opt(fun, n, cons, bounds, x0):
    r = minimize(fun, x0, method="SLSQP", bounds=bounds, constraints=cons, options={"maxiter": 300, "ftol": 1e-10})
    return r.x if r.success or r.x is not None else x0


def portfolio_report(prices: pd.DataFrame, rf: float = 0.05, T: float = 0.5, weights=None, current=None, value: float = 100000.0,
                     allow_short: bool = False, A: float = 3.0, window: int = 63, n_front: int = 36, max_w: float = 1.0,
                     target: str = "tangency") -> dict:
    rets = prices.pct_change().dropna()
    names = list(prices.columns)
    n = len(names)
    if n < 2:
        raise ValueError("Use at least 2 tickers.")
    mu = rets.mean().to_numpy() * TD
    cov = rets.cov().to_numpy() * TD
    vol = np.sqrt(np.diag(cov))
    lo, hi = (-1.0, 2.0) if allow_short else (0.0, max(max_w, 1.0 / n + 1e-9))
    bounds = [(lo, hi)] * n
    sum1 = {"type": "eq", "fun": lambda w: w.sum() - 1}
    x0 = np.full(n, 1.0 / n)
    pv = lambda w: float(math.sqrt(max(w @ cov @ w, 1e-14)))

    w_tan = _opt(lambda w: -((w @ mu - rf) / pv(w)), n, [sum1], bounds, x0)
    w_min = _opt(lambda w: float(w @ cov @ w), n, [sum1], bounds, x0)
    w_eq = x0.copy()
    w_tan = np.where(np.abs(w_tan) < 1e-4, 0.0, w_tan)
    w_tan = w_tan / w_tan.sum()

    def stats(w):
        m, s = float(w @ mu), pv(w)
        return {"ret": m, "vol": s, "sharpe": (m - rf) / s if s > 0 else None}

    # efficient frontier
    t_lo, t_hi = float(w_min @ mu), float(mu.max() if not allow_short else mu.max() * 1.15)
    front = []
    for tr in np.linspace(t_lo, t_hi, n_front):
        c = [sum1, {"type": "eq", "fun": lambda w, tr=tr: w @ mu - tr}]
        try:
            w = _opt(lambda w: float(w @ cov @ w), n, c, bounds, x0)
            if abs(float(w @ mu) - tr) < 5e-4 and abs(w.sum() - 1) < 1e-4:
                front.append({"ret": float(w @ mu), "vol": pv(w), "w": _c(w)})
        except Exception:
            continue
    # user / target weights
    if weights is None or len(weights) != n or not np.isfinite(weights).all() or abs(sum(weights)) < 1e-9:
        w_user = w_tan.copy() if target != "equal" else w_eq.copy()
    else:
        w_user = np.asarray(weights, float) / float(np.sum(weights))
    if target == "minvar" and weights is None:
        w_user = w_min.copy()
    cur = None
    if current is not None and len(current) == n and abs(sum(current)) > 1e-9:
        cur = np.asarray(current, float) / float(np.sum(current))
    else:
        cur = w_eq.copy()

    # random portfolios (cloud) for the picture
    rng = np.random.default_rng(11)
    cloud = []
    for _ in range(500):
        w = rng.dirichlet(np.ones(n) * .6)
        s = stats(w)
        cloud.append([s["vol"], s["ret"], s["sharpe"]])

    # rolling Sharpe of the portfolios
    series = {"Your target": rets.to_numpy() @ w_user, "Tangency (max Sharpe)": rets.to_numpy() @ w_tan,
              "Min variance": rets.to_numpy() @ w_min, "Equal weight": rets.to_numpy() @ w_eq}
    win = int(min(window, max(20, len(rets) // 3)))
    idx = rets.index
    roll = {k: _roll(pd.Series(v, index=idx), win, lambda a: sharpe(a, rf)) for k, v in series.items()}
    eq = {k: _c(np.cumprod(1 + v)) for k, v in series.items()}
    perfs = {k: perf(v, rf) for k, v in series.items()}
    # drawdown (underwater), rolling volatility, rolling annual return, rolling-Sharpe summary, monthly returns
    dd = {}
    for k, v in series.items():
        e = np.cumprod(1 + v)
        dd[k] = _c(e / np.maximum.accumulate(e) - 1)
    roll_vol = {k: _roll(pd.Series(v, index=idx), win, lambda a: a.std(ddof=1) * math.sqrt(TD)) for k, v in series.items()}
    roll_ret = {k: _roll(pd.Series(v, index=idx), win, lambda a: a.mean() * TD) for k, v in series.items()}
    roll_stats = {}
    for k, arr in roll.items():
        z = [x for x in arr if x is not None]
        roll_stats[k] = ({"now": z[-1], "avg": float(np.mean(z)), "min": float(np.min(z)), "max": float(np.max(z)),
                          "pct_pos": float(np.mean([x > 0 for x in z]))} if z else None)
    mr = pd.Series(series["Your target"], index=idx)
    mm = (1 + mr).groupby([mr.index.year, mr.index.month]).prod() - 1
    monthly = [{"y": int(a), "m": int(b), "r": float(v)} for (a, b), v in mm.items()]

    # Per-asset table
    assets = []
    for i, nm in enumerate(names):
        r = rets.iloc[:, i].to_numpy()
        assets.append({"symbol": nm, "ret": float(mu[i]), "vol": float(vol[i]), "sharpe": (mu[i] - rf) / vol[i] if vol[i] > 0 else None,
                       "sortino": sortino(r, rf), "max_dd": max_drawdown(r), "w_tan": float(w_tan[i]), "w_min": float(w_min[i]), "w_user": float(w_user[i]),
                       "last": float(prices.iloc[-1, i])})

    # rational investor: complete portfolio y* = (mu_t - rf) / (A sigma_t^2) in the tangency portfolio
    st = stats(w_tan)
    y_star = (st["ret"] - rf) / (A * st["vol"] ** 2) if st["vol"] > 0 else 0.0
    util = lambda m, s: m - 0.5 * A * s ** 2
    cl = {"y": y_star, "ret": rf + y_star * (st["ret"] - rf), "vol": abs(y_star) * st["vol"]}
    cl["utility"] = util(cl["ret"], cl["vol"])
    cand = [("Risk-free asset", rf, 0.0)] + [(k, perfs[k]["ann_return"], perfs[k]["ann_vol"]) for k in series] + \
           [("Tangency + risk-free (optimal)", cl["ret"], cl["vol"])]
    utils = [{"name": k, "ret": m, "vol": s, "utility": util(m, s)} for k, m, s in cand]
    # expected path to T (log-normal, tangency vs risk-free vs your target)
    horizon = []
    for nm, m, s in [("Risk-free", rf, 0.0), ("Tangency", st["ret"], st["vol"]), ("Your target", stats(w_user)["ret"], stats(w_user)["vol"])]:
        sd = s * math.sqrt(T)
        horizon.append({"name": nm, "exp": value * math.exp(m * T), "lo": value * math.exp((m - .5 * s * s) * T - 1.645 * sd),
                        "hi": value * math.exp((m - .5 * s * s) * T + 1.645 * sd),
                        "p_beat_rf": float(norm.cdf(((m - .5 * s * s) - (rf)) * math.sqrt(T) / s)) if s > 0 else None})
    # rebalance trades
    last = prices.iloc[-1].to_numpy()
    cur_val, tgt_val = cur * value, w_user * value
    trades = []
    for i, nm in enumerate(names):
        d = tgt_val[i] - cur_val[i]
        trades.append({"symbol": nm, "price": float(last[i]), "current_w": float(cur[i]), "target_w": float(w_user[i]), "drift": float(cur[i] - w_user[i]),
                       "current_usd": float(cur_val[i]), "target_usd": float(tgt_val[i]), "trade_usd": float(d), "shares": float(d / last[i]) if last[i] else None,
                       "side": "BUY" if d > 0 else "SELL" if d < 0 else "HOLD"})
    turnover = float(np.abs(w_user - cur).sum() / 2)
    # risk contributions
    pvol = pv(w_user)
    rc = (w_user * (cov @ w_user)) / (pvol ** 2) if pvol > 0 else np.zeros(n)
    # capital market line for the plot
    s_max = max([f["vol"] for f in front] + [st["vol"] * 1.5, float(vol.max())])
    cml = [{"vol": 0.0, "ret": rf}, {"vol": s_max, "ret": rf + (st["ret"] - rf) / st["vol"] * s_max if st["vol"] > 0 else rf}]
    return {"tickers": names, "rf": rf, "T": T, "A": A, "value": value, "n_obs": len(rets), "from": str(rets.index[0])[:10], "to": str(rets.index[-1])[:10],
            "window": win, "allow_short": allow_short,
            "tangency": {**stats(w_tan), "w": _c(w_tan)}, "minvar": {**stats(w_min), "w": _c(w_min)}, "equal": {**stats(w_eq), "w": _c(w_eq)},
            "user": {**stats(w_user), "w": _c(w_user)}, "current": {**stats(cur), "w": _c(cur)},
            "frontier": front, "cloud": cloud, "cml": cml, "assets": assets, "corr": _c(np.corrcoef(rets.to_numpy().T).reshape(-1)),
            "dates": _dates(idx), "equity": eq, "rolling_sharpe": roll, "perf": perfs,
            "drawdown": dd, "rolling_vol": roll_vol, "rolling_ret": roll_ret, "roll_stats": roll_stats, "monthly": monthly,
            "utility": {"A": A, "optimal": cl, "table": utils, "formula": "U = E[r] - (A/2) sigma^2"},
            "horizon": horizon, "trades": trades, "turnover": turnover, "risk_contrib": _c(rc)}
