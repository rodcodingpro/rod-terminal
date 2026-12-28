"""Expected daily range (high - low, in points) for the next session.

Four inputs, all known at the close:
  day   = range of the last complete day
  week  = average range of the last 5 days
  month = average range of the last 22 days
  vol   = range implied by the options market (VXN for Nasdaq, VIX for S&P):
          close * (index / 100) / sqrt(252) * 1.6   (1.6 turns a 1-day sigma into an expected high-low range)

The model is a regression on the logs of these four numbers, fitted with only past data. Every model is
tested "out of sample": it is refitted as time moves on and only ever predicts days it has not seen.
"""
from __future__ import annotations

import math
from datetime import datetime
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

K_RANGE = 1.6          # E[high-low] ~ 1.6 x one-day sigma
MIN_TRAIN = 400        # days needed before the first out-of-sample forecast
REFIT_EVERY = 10

MODELS = [
    ("same", "Same as today", None),
    ("avg20", "20-day average", None),
    ("dwm", "Day + week + month", ["d", "w", "m"]),
    ("vol", "Options market (VXN)", ["v"]),
    ("all", "Day + week + month + VXN", ["d", "w", "m", "v"]),
]


def _day_index(s: pd.Series) -> pd.Series:
    idx = s.index
    if getattr(idx, "tz", None) is not None:
        idx = idx.tz_localize(None)
    s = s.copy()
    s.index = idx.normalize()
    return s[~s.index.duplicated(keep="last")]


def _in_progress(last_day: pd.Timestamp) -> bool:
    """True when the last daily bar is a session that is not finished yet (New York time, 17:00 settle)."""
    now = datetime.now(ZoneInfo("America/New_York"))
    today = pd.Timestamp(now.date())
    if last_day > today:
        return True
    if last_day == today and now.weekday() < 5 and now.hour < 17:
        return True
    return False


def _features(rng: pd.Series, close: pd.Series, vix: pd.Series | None) -> pd.DataFrame:
    f = pd.DataFrame({"d": rng})
    f["w"] = rng.rolling(5).mean()
    f["m"] = rng.rolling(22).mean()
    if vix is not None:
        v = vix.reindex(rng.index).ffill()
        f["v"] = close * (v / 100.0) / math.sqrt(252) * K_RANGE
    else:
        f["v"] = np.nan
    return f


def _fit(X: np.ndarray, y: np.ndarray):
    A = np.column_stack([np.ones(len(X)), X])
    lam = 1e-6 * np.eye(A.shape[1])
    lam[0, 0] = 0
    beta = np.linalg.solve(A.T @ A + lam, A.T @ y)
    res = y - A @ beta
    return beta, float(np.mean(np.exp(res)))      # beta + smearing factor for the exp() back-transform


def _predict(beta, smear, X: np.ndarray) -> np.ndarray:
    return np.exp(beta[0] + X @ beta[1:]) * smear


def expected_range(df: pd.DataFrame, vix: pd.Series | None, vol_name: str = "VXN") -> dict:
    if df is None or len(df) < MIN_TRAIN + 60 or not {"High", "Low", "Close"}.issubset(df.columns):
        return {"ok": False, "error": "Not enough daily history for this symbol."}
    d = df[["High", "Low", "Close"]].dropna().copy()
    d = d[(d["High"] > d["Low"])]
    ix0 = d.index.tz_localize(None) if getattr(d.index, "tz", None) is not None else d.index
    d.index = ix0.normalize()
    d = d[~d.index.duplicated(keep="last")]
    vv = _day_index(vix.dropna()) if vix is not None and len(vix.dropna()) else None

    partial = None
    if _in_progress(d.index[-1]):
        partial = d.iloc[-1]
        d = d.iloc[:-1]
    rng = d["High"] - d["Low"]
    close = d["Close"]
    F = _features(rng, close, vv)
    has_vol = vv is not None and F["v"].notna().sum() > MIN_TRAIN
    target = rng.shift(-1)                          # next day's range

    # ---------------- out-of-sample walk forward
    n = len(F)
    ok = F[["d", "w", "m"]].notna().all(axis=1) & target.notna()
    if has_vol:
        ok &= F["v"].notna()
    ix = np.flatnonzero(ok.values)
    if len(ix) < MIN_TRAIN + 60:
        return {"ok": False, "error": "Not enough clean history to test the model."}
    L = np.log(F.replace(0, np.nan))
    yl = np.log(target.replace(0, np.nan))
    preds = {k: np.full(n, np.nan) for k, _, _ in MODELS}
    start = ix[MIN_TRAIN]
    refit_at = None
    betas = {}
    # plain arrays: the same numbers as reading the tables row by row, about 100 times faster (that work made the charts wait)
    XL, YL = {k: L[cols].to_numpy(float) for k, _, cols in MODELS if cols is not None}, yl.to_numpy(float)
    XOK, YOK = {k: np.isfinite(x).all(axis=1) for k, x in XL.items()}, np.isfinite(YL)
    day, avg20 = F["d"].to_numpy(float), rng.rolling(20, min_periods=1).mean().to_numpy(float)
    for i in ix[ix >= start]:
        if refit_at is None or i - refit_at >= REFIT_EVERY:
            tr = ix[ix < i]
            for k, _, cols in MODELS:
                if cols is None or (("v" in cols) and not has_vol):
                    continue
                good = tr[XOK[k][tr] & YOK[tr]]
                betas[k] = _fit(XL[k][good], YL[good])
            refit_at = i
        preds["same"][i] = day[i]
        preds["avg20"][i] = avg20[i]
        for k, _, cols in MODELS:
            if cols is None or k not in betas:
                continue
            if XOK[k][i]:
                preds[k][i] = math.exp(betas[k][0][0] + float(XL[k][i] @ betas[k][0][1:])) * betas[k][1]
    actual = target.values
    test = np.isfinite(preds["same"]) & np.isfinite(actual)
    base = None
    models = []
    for k, name, cols in MODELS:
        if cols is not None and "v" in cols and not has_vol:
            continue
        m = test & np.isfinite(preds[k])
        if m.sum() < 30:
            continue
        mae = float(np.mean(np.abs(preds[k][m] - actual[m])))
        if k == "same":
            base = mae
        models.append({"key": k, "name": name, "mae": mae, "n": int(m.sum())})
    for m in models:
        m["vs_base"] = (m["mae"] / base - 1.0) if base else None
    best = min(models, key=lambda m: m["mae"])

    # ---------------- today's forecast from the best "all" model fitted on every day we have
    use = "all" if has_vol else "dwm"
    cols = ["d", "w", "m", "v"] if use == "all" else ["d", "w", "m"]
    tr = ix
    Xt, yt = L.iloc[tr][cols].values, yl.iloc[tr].values
    good = np.isfinite(Xt).all(axis=1) & np.isfinite(yt)
    beta, smear = _fit(Xt[good], yt[good])
    last = F.iloc[-1]
    xl = np.log(last[cols].astype(float).replace(0, np.nan).values)
    if not np.isfinite(xl).all():
        return {"ok": False, "error": "Latest inputs are missing."}
    pred = float(_predict(beta, smear, xl.reshape(1, -1))[0])

    # honest bands: how far the real range was from the forecast in the out-of-sample test (ratio actual / forecast)
    mk = test & np.isfinite(preds[use])
    ratio = actual[mk] / preds[use][mk]
    q = lambda p: float(np.quantile(ratio, p))
    hist = rng.tail(500)
    pct = float((hist < pred).mean())
    ref = float(close.iloc[-1])
    out = {
        "ok": True, "model": use, "vol_name": vol_name, "has_vol": bool(has_vol),
        "as_of": str(d.index[-1].date()), "for_session": "today" if partial is not None else "tomorrow",
        "ref_price": ref, "pred": pred, "pred_pct": pred / ref,
        "band50": [pred * q(.25), pred * q(.75)], "band80": [pred * q(.10), pred * q(.90)],
        "inputs": {"day": float(last["d"]), "week": float(last["w"]), "month": float(last["m"]),
                   "vol_implied": float(last["v"]) if has_vol and np.isfinite(last["v"]) else None,
                   "vol_last": float(vv.reindex(d.index).ffill().iloc[-1]) if has_vol else None},
        "percentile": pct,
        "hit80": float(np.mean((ratio >= q(.10)) & (ratio <= q(.90)))),
        "models": models, "best": best["key"], "n_test": int(test.sum()),
        "test_from": str(d.index[start].date()),
    }
    if partial is not None:
        sofar = float(partial["High"] - partial["Low"])
        out["today_so_far"] = sofar
        out["used"] = sofar / pred if pred else None
        out["today_high"] = float(partial["High"])
        out["today_low"] = float(partial["Low"])
    return out
