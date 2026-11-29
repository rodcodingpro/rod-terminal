"""Market board: a wide set of trend / momentum / volatility / statistical / seasonality / cross-asset readings with a simple signal each.
Signals are +1 (bullish lean), 0 (neutral) or -1 (bearish lean). They are descriptive readings of the past, not predictions or advice."""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

GROUPS = ["Trend", "Momentum", "Volatility", "Statistics", "Seasonality", "Cross-asset", "Levels"]


def _rsi(c, n=14):
    d = c.diff(); up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean(); dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    return 100 - 100 / (1 + up / dn.replace(0, np.nan))


def _tr(df):
    pc = df.Close.shift(); return pd.concat([df.High - df.Low, (df.High - pc).abs(), (df.Low - pc).abs()], axis=1).max(axis=1)


def _adx(df, n=14):
    up, dn = df.High.diff(), -df.Low.diff()
    pdm = np.where((up > dn) & (up > 0), up, 0.0); mdm = np.where((dn > up) & (dn > 0), dn, 0.0)
    atr = _tr(df).ewm(alpha=1 / n, adjust=False).mean()
    pdi = 100 * pd.Series(pdm, index=df.index).ewm(alpha=1 / n, adjust=False).mean() / atr
    mdi = 100 * pd.Series(mdm, index=df.index).ewm(alpha=1 / n, adjust=False).mean() / atr
    dx = 100 * (pdi - mdi).abs() / (pdi + mdi).replace(0, np.nan)
    return dx.ewm(alpha=1 / n, adjust=False).mean(), pdi, mdi


def _hurst(c):
    x = np.log(c.dropna().values[-504:])
    if len(x) < 100:
        return None
    lags = range(2, 30); tau = [np.std(x[l:] - x[:-l]) for l in lags]
    return float(np.polyfit(np.log(list(lags)), np.log(tau), 1)[0])


def _half_life(c):
    y = np.log(c.dropna().values[-504:])
    if len(y) < 100:
        return None
    dy, yl = np.diff(y), y[:-1] - y[:-1].mean(); b = np.polyfit(yl, dy, 1)[0]
    return None if b >= 0 else float(-math.log(2) / b)


def _pct(s, n=252):
    s = s.dropna().tail(n)
    return float((s.iloc[-1] > s).mean()) if len(s) > 20 else None


def board(df: pd.DataFrame, vol: pd.Series | None = None, extra: dict | None = None, bars_per_year: int = 252, vol_name: str = "^VXN") -> dict:
    df = df.dropna(subset=["Close"]).copy()
    if len(df) < 120:
        return {"ok": False, "error": "not enough history"}
    c, h, l = df.Close, df.High, df.Low; v = df["Volume"].fillna(0) if "Volume" in df else pd.Series(0, index=df.index)
    r = c.pct_change(); last = float(c.iloc[-1]); rows: list[dict] = []

    def add(group, name, value, sig, note):
        rows.append({"group": group, "name": name, "value": value if isinstance(value, str) else (None if value is None or (isinstance(value, float) and not math.isfinite(value)) else round(float(value), 4)), "signal": int(sig), "note": note})

    # ---------------- trend
    for n in (20, 50, 100, 200):
        if len(c) > n:
            m = c.rolling(n).mean().iloc[-1]; d = last / m - 1
            add("Trend", f"Price vs SMA{n}", f"{d * 100:+.2f}%", 1 if d > .002 else -1 if d < -.002 else 0, f"Price is {'above' if d > 0 else 'below'} its {n}-bar average.")
    e12, e26 = c.ewm(span=12, adjust=False).mean(), c.ewm(span=26, adjust=False).mean(); macd = e12 - e26; sg = macd.ewm(span=9, adjust=False).mean(); hist = macd - sg
    add("Trend", "EMA 12 / 26", f"{(e12.iloc[-1] / e26.iloc[-1] - 1) * 100:+.2f}%", 1 if e12.iloc[-1] > e26.iloc[-1] else -1, "Fast average above slow = uptrend bias.")
    add("Trend", "MACD histogram", hist.iloc[-1], 1 if hist.iloc[-1] > 0 else -1, "Rising above zero = momentum building up." if hist.iloc[-1] > 0 else "Below zero = momentum leaning down.")
    adx, pdi, mdi = _adx(df); a = adx.iloc[-1]
    add("Trend", "ADX 14", a, (1 if pdi.iloc[-1] > mdi.iloc[-1] else -1) if a > 22 else 0, f"ADX {a:.0f}: {'strong trend' if a > 25 else 'weak / no trend'}. +DI {pdi.iloc[-1]:.0f} vs -DI {mdi.iloc[-1]:.0f}.")
    for n in (20, 55):
        hi, lo = h.rolling(n).max().iloc[-1], l.rolling(n).min().iloc[-1]; pos = (last - lo) / max(1e-9, hi - lo)
        add("Trend", f"Donchian {n} position", f"{pos * 100:.0f}%", 1 if pos > .8 else -1 if pos < .2 else 0, f"Where price sits inside the {n}-bar high/low channel (100% = at the high).")
    n = min(len(c), 252); pos = (last - l.tail(n).min()) / max(1e-9, h.tail(n).max() - l.tail(n).min())
    add("Trend", "52-week range position", f"{pos * 100:.0f}%", 1 if pos > .7 else -1 if pos < .3 else 0, f"{(last / h.tail(n).max() - 1) * 100:.1f}% from the 52-week high.")
    ar_up = 100 * (25 - h.tail(26).values[::-1].argmax()) / 25; ar_dn = 100 * (25 - l.tail(26).values[::-1].argmin()) / 25
    add("Trend", "Aroon 25 (up - down)", ar_up - ar_dn, 1 if ar_up - ar_dn > 50 else -1 if ar_up - ar_dn < -50 else 0, "Time since the last 25-bar high versus low.")
    s20, s50 = c.rolling(20).mean(), c.rolling(50).mean()
    add("Trend", "Golden / death cross (50/200)", "golden" if c.rolling(50).mean().iloc[-1] > c.rolling(200).mean().iloc[-1] else "death", 1 if c.rolling(50).mean().iloc[-1] > c.rolling(200).mean().iloc[-1] else -1, "50-bar average above the 200-bar average.")
    # ---------------- momentum
    rsi = _rsi(c).iloc[-1]; add("Momentum", "RSI 14", rsi, -1 if rsi > 75 else 1 if rsi < 25 else (1 if rsi > 55 else -1 if rsi < 45 else 0), "Above 70 stretched up, below 30 stretched down; 45-55 = neutral.")
    ll, hh = l.rolling(14).min(), h.rolling(14).max(); k = 100 * (c - ll) / (hh - ll).replace(0, np.nan); kk = k.rolling(3).mean().iloc[-1]
    add("Momentum", "Stochastic %K", kk, -1 if kk > 85 else 1 if kk < 15 else 0, "Close inside the last 14-bar range. Extremes often mean-revert.")
    tp = (h + l + c) / 3; cci = ((tp - tp.rolling(20).mean()) / (0.015 * tp.rolling(20).apply(lambda x: np.abs(x - x.mean()).mean(), raw=True))).iloc[-1]
    add("Momentum", "CCI 20", cci, -1 if cci > 150 else 1 if cci < -150 else (1 if cci > 50 else -1 if cci < -50 else 0), "Distance from the typical price in mean deviations.")
    wr = -100 * (hh - c) / (hh - ll).replace(0, np.nan); add("Momentum", "Williams %R", wr.iloc[-1], -1 if wr.iloc[-1] > -10 else 1 if wr.iloc[-1] < -90 else 0, "Near 0 = overbought, near -100 = oversold.")
    for n in (5, 20, 60, 120):
        if len(c) > n:
            roc = last / c.iloc[-n - 1] - 1; add("Momentum", f"Rate of change {n}", f"{roc * 100:+.2f}%", 1 if roc > 0 else -1, f"Return over the last {n} bars.")
    ao = ((h + l) / 2).rolling(5).mean() - ((h + l) / 2).rolling(34).mean(); add("Momentum", "Awesome oscillator", ao.iloc[-1], 1 if ao.iloc[-1] > 0 else -1, "Fast minus slow median-price average.")
    if v.sum() > 0:
        mf = tp * v; pos_mf = mf.where(tp > tp.shift(), 0).rolling(14).sum(); neg_mf = mf.where(tp < tp.shift(), 0).rolling(14).sum(); mfi = (100 - 100 / (1 + pos_mf / neg_mf.replace(0, np.nan))).iloc[-1]
        add("Momentum", "Money flow index 14", mfi, -1 if mfi > 80 else 1 if mfi < 20 else 0, "RSI that also uses volume.")
        obv = (np.sign(c.diff()).fillna(0) * v).cumsum(); add("Momentum", "On-balance volume trend (20)", f"{'up' if obv.iloc[-1] > obv.iloc[-21] else 'down'}", 1 if obv.iloc[-1] > obv.iloc[-21] else -1, "Is volume flowing in on up days?")
    # ---------------- volatility
    atr = _tr(df).ewm(alpha=1 / 14, adjust=False).mean(); atrp = atr / c
    add("Volatility", "ATR 14", f"{atr.iloc[-1]:.2f}  ({atrp.iloc[-1] * 100:.2f}%)", 0, "Average true range: typical bar range. Used for stops and position size.")
    p = _pct(atrp); add("Volatility", "ATR percentile (1y)", None if p is None else p * 100, 0, "High = unusually wide ranges.")
    for n in (10, 20, 60):
        rv = r.rolling(n).std().iloc[-1] * math.sqrt(bars_per_year) * 100; add("Volatility", f"Realized vol {n}", f"{rv:.1f}%", 0, "Annualized standard deviation of returns.")
    rv20 = r.rolling(20).std() * math.sqrt(bars_per_year) * 100; pr = _pct(rv20)
    add("Volatility", "Realized vol percentile (1y)", None if pr is None else pr * 100, 0, "Where today's 20-bar volatility ranks in the last year.")
    ma, sd = c.rolling(20).mean(), c.rolling(20).std(); bb = (c - (ma - 2 * sd)) / (4 * sd); bw = (4 * sd / ma); bwp = _pct(bw)
    add("Volatility", "Bollinger %B", f"{bb.iloc[-1] * 100:.0f}%", -1 if bb.iloc[-1] > 1 else 1 if bb.iloc[-1] < 0 else 0, "Outside the bands = stretched move.")
    add("Volatility", "Bollinger squeeze", "SQUEEZE" if bwp is not None and bwp < .15 else "normal", 0, "Very narrow bands often come before a big move (direction unknown).")
    kc_up = ma + 1.5 * atr; kc_dn = ma - 1.5 * atr; sq = (ma + 2 * sd < kc_up).iloc[-1] and (ma - 2 * sd > kc_dn).iloc[-1]
    add("Volatility", "Keltner squeeze (TTM)", "ON" if sq else "off", 0, "Bollinger bands inside Keltner channels = energy building.")
    park = (np.log(h / l) ** 2 / (4 * math.log(2))).rolling(20).mean().pow(.5).iloc[-1] * math.sqrt(bars_per_year) * 100; add("Volatility", "Parkinson vol 20", f"{park:.1f}%", 0, "Volatility from high/low range (less noisy than close-to-close).")
    vv = rv20.rolling(20).std().iloc[-1] / max(1e-9, rv20.rolling(20).mean().iloc[-1]); add("Volatility", "Vol of vol (20)", vv, 0, "How unstable volatility itself is.")
    if vol is not None and len(vol.dropna()) > 30:
        vl = float(vol.dropna().iloc[-1]); vp = _pct(vol); rvl = float(rv20.iloc[-1])
        add("Volatility", f"{vol_name} (implied vol)", f"{vl:.1f}", 0, "Options-implied volatility index.")
        add("Volatility", f"{vol_name} percentile (1y)", None if vp is None else vp * 100, 1 if vp is not None and vp < .3 else -1 if vp is not None and vp > .8 else 0, "Low implied vol = calm / complacent; very high = fear.")
        vrp = vl - rvl; add("Volatility", "Variance risk premium (IV - RV20)", f"{vrp:+.1f} pts", 1 if vrp > 2 else -1 if vrp < -2 else 0, "Positive = options richer than realized moves (normal). Negative = market moving more than priced.")
    # ---------------- statistics
    for n in (20, 50, 100):
        z = (last - c.rolling(n).mean().iloc[-1]) / max(1e-9, c.rolling(n).std().iloc[-1]); add("Statistics", f"Z-score {n}", z, -1 if z > 2 else 1 if z < -2 else 0, "Distance from the average in standard deviations. Beyond +-2 is stretched.")
    H = _hurst(c)
    if H is not None:
        mom = c.iloc[-1] / c.iloc[-21] - 1; add("Statistics", "Hurst exponent", H, (1 if mom > 0 else -1) if H > .55 else (-1 if mom > 0 else 1) if H < .45 else 0, ">0.55 trends tend to continue; <0.45 moves tend to revert; ~0.5 random.")
    hl = _half_life(c); add("Statistics", "Mean-reversion half-life", f"{hl:.0f} bars" if hl else "none", 0, "How fast price pulls back to its long-run level (if it does at all).")
    ac = r.tail(250).autocorr(1); add("Statistics", "Return autocorrelation (lag 1)", ac, 1 if ac > .08 else -1 if ac < -.08 else 0, "Positive = moves follow through; negative = moves reverse.")
    add("Statistics", "Skew (60)", r.tail(60).skew(), 0, "Negative = bigger down moves than up moves.")
    add("Statistics", "Excess kurtosis (60)", r.tail(60).kurt(), 0, "High = fat tails, more surprises.")
    for n in (60, 252):
        sh = r.tail(n).mean() / max(1e-9, r.tail(n).std()) * math.sqrt(bars_per_year); add("Statistics", f"Sharpe ({n})", sh, 1 if sh > .5 else -1 if sh < -.5 else 0, "Return per unit of risk over the window.")
    dd = c / c.cummax() - 1; add("Statistics", "Drawdown from peak", f"{dd.iloc[-1] * 100:.1f}%", 0, f"Worst drawdown in this sample: {dd.min() * 100:.1f}%.")
    up20 = (r.tail(20) > 0).mean(); add("Statistics", "Up bars (last 20)", f"{up20 * 100:.0f}%", 1 if up20 > .6 else -1 if up20 < .4 else 0, "Share of positive bars recently.")
    streak = 0
    for x in r.dropna().values[::-1]:
        if (x > 0) == (r.dropna().values[-1] > 0): streak += 1
        else: break
    add("Statistics", "Current streak", f"{streak} {'up' if r.iloc[-1] > 0 else 'down'}", 0, "Consecutive bars in the same direction.")
    # ---------------- seasonality (needs daily-like data)
    if bars_per_year <= 260 and isinstance(df.index, pd.DatetimeIndex):
        rr = r.dropna(); dow = rr.groupby(rr.index.dayofweek).agg(["mean", lambda x: (x > 0).mean()]); dow.columns = ["m", "hit"]
        names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]; nxt = (df.index[-1].dayofweek + 1) % 5 if df.index[-1].dayofweek < 4 else 0
        for day, lab in ((df.index[-1].dayofweek, "last bar's weekday"), (nxt, "next weekday")):
            if day in dow.index:
                m, hit = dow.loc[day]; add("Seasonality", f"{names[day]} ({lab})", f"{m * 100:+.3f}% avg, {hit * 100:.0f}% up", 1 if hit > .55 and m > 0 else -1 if hit < .45 and m < 0 else 0, "Average return and share of up days on this weekday in the sample.")
        mo = rr.groupby(rr.index.month).agg(["mean", lambda x: (x > 0).mean()]); mo.columns = ["m", "hit"]; cm = df.index[-1].month
        if cm in mo.index:
            m, hit = mo.loc[cm]; add("Seasonality", f"Month: {pd.Timestamp(2000, cm, 1).strftime('%B')}", f"{m * 100:+.3f}%/day, {hit * 100:.0f}% up", 1 if hit > .55 and m > 0 else -1 if hit < .45 and m < 0 else 0, "Average daily return in this calendar month.")
        td = pd.Series(rr.index.day, index=rr.index); tom = rr[(td <= 3) | (td >= 28)]; rest = rr.drop(tom.index)
        add("Seasonality", "Turn of the month (last 3 + first 3 days)", f"{tom.mean() * 100:+.3f}% vs {rest.mean() * 100:+.3f}%/day", 1 if tom.mean() > rest.mean() * 1.5 and tom.mean() > 0 else 0, "Days around month end often get fund flows.")
        dn3 = (rr.rolling(3).sum() < 0) & (rr.rolling(3).apply(lambda x: (x < 0).all(), raw=True) > 0); fwd = rr.shift(-1)[dn3].dropna()
        if len(fwd) > 20: add("Seasonality", "Next bar after 3 down bars in a row", f"{fwd.mean() * 100:+.3f}%, {(fwd > 0).mean() * 100:.0f}% up (n={len(fwd)})", 1 if (fwd > 0).mean() > .56 else 0, "Short-term bounce statistic from this sample.")
    # ---------------- cross-asset
    for sym, label in (("ES=F", "S&P 500 futures"), ("^VIX", "VIX"), ("DX-Y.NYB", "Dollar index"), ("^TNX", "10Y yield"), ("GC=F", "Gold")):
        s = (extra or {}).get(sym)
        if s is None or len(s.dropna()) < 80: continue
        j = pd.concat([r, s.pct_change()], axis=1, join="inner").dropna().tail(60)
        if len(j) < 40: continue
        co = j.iloc[:, 0].corr(j.iloc[:, 1]); add("Cross-asset", f"Correlation with {label} (60)", co, 0, "Daily-return correlation. Changes in these links can warn of regime shifts.")
        if sym == "ES=F":
            rel = (c.iloc[-1] / c.iloc[-21]) / (s.dropna().iloc[-1] / s.dropna().iloc[-21]) - 1; add("Cross-asset", "Relative strength vs S&P (20)", f"{rel * 100:+.2f}%", 1 if rel > .01 else -1 if rel < -.01 else 0, "Is this market leading or lagging the S&P 500?")
    # ---------------- levels
    lv = []
    if len(df) > 2:
        P = (h.iloc[-1] + l.iloc[-1] + c.iloc[-1]) / 3; rg = h.iloc[-1] - l.iloc[-1]
        lv = [("R2", P + rg), ("R1", 2 * P - l.iloc[-1]), ("Pivot", P), ("S1", 2 * P - h.iloc[-1]), ("S2", P - rg), ("Last bar high", h.iloc[-1]), ("Last bar low", l.iloc[-1]), ("Last close", c.iloc[-1]),
              ("20-bar high", h.tail(20).max()), ("20-bar low", l.tail(20).min()), ("52-week high", h.tail(252).max()), ("52-week low", l.tail(252).min())]
        a14 = float(atr.iloc[-1]); lv += [("Last + 1 ATR", last + a14), ("Last - 1 ATR", last - a14)]
        if vol is not None and len(vol.dropna()):
            em = last * float(vol.dropna().iloc[-1]) / 100 / math.sqrt(bars_per_year); lv += [("Implied 1-sigma up (1 bar)", last + em), ("Implied 1-sigma down (1 bar)", last - em)]
    levels = [{"name": n, "price": round(float(p), 4)} for n, p in lv]
    # ---------------- summary
    out_groups = {}
    for g in GROUPS:
        it = [x for x in rows if x["group"] == g and x["signal"] != 0 or (x["group"] == g)]
        sc = [x["signal"] for x in rows if x["group"] == g and x["signal"] != 0]
        out_groups[g] = {"n": len([x for x in rows if x["group"] == g]), "bull": sum(1 for s in sc if s > 0), "bear": sum(1 for s in sc if s < 0), "score": float(np.mean(sc)) if sc else 0.0}
    sigs = [x["signal"] for x in rows if x["group"] in ("Trend", "Momentum", "Statistics", "Seasonality") and x["signal"] != 0]
    score = float(np.mean(sigs)) if sigs else 0.0
    label = "BULLISH" if score > .25 else "BEARISH" if score < -.25 else "MIXED"
    return {"ok": True, "asof": str(df.index[-1]), "last": last, "rows": rows, "levels": levels, "groups": out_groups,
            "overall": {"score": score, "label": label, "bull": sum(1 for s in sigs if s > 0), "bear": sum(1 for s in sigs if s < 0), "n": len(rows)}}
