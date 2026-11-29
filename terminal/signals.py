"""Futures signal engine: volatility-regime rules + a quant strategy ensemble.

Two layers:
  1. RULES   "VXN low AND price above MA20/MA100 -> SHORT" style rules. Each rule is back-tested on
             10 years of data so you can SEE whether history agrees with it (t-stat, win rate, last 2 years).
  2. QUANT   16 daily strategies (trend, momentum, mean reversion, vol-targeting, regime switch, vol risk premium).
             Each one has a position today (BUY / SELL / FLAT). The composite is an equal-weight vote.
             Nothing is selected by past performance, to avoid cherry-picking.

Everything is decided at the close of day t and traded from t+1, with 2 bps cost per unit of turnover
(same convention as the Strategy tab). This is research, not advice: past results do not guarantee future ones.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from . import analytics as A
from .analytics import TD, _clean, metrics

VOL_FOR = {"NQ=F": "^VXN", "MNQ=F": "^VXN", "^NDX": "^VXN", "QQQ": "^VXN",
           "ES=F": "^VIX", "MES=F": "^VIX", "^GSPC": "^VIX", "SPY": "^VIX",
           "YM=F": "^VXD", "DIA": "^VXD", "RTY=F": "^RVX", "IWM": "^RVX",
           "GC=F": "^GVZ", "GLD": "^GVZ", "CL=F": "^OVX", "USO": "^OVX"}
VOL_NAME = {"^VXN": "VXN", "^VIX": "VIX", "^VXD": "VXD", "^RVX": "RVX", "^GVZ": "GVZ", "^OVX": "OVX"}

# directional voters only: always-long exposures (buy & hold, vol-targeted hold, turn of month) would bias the vote
NON_VOTERS = {"Buy & hold", "Turn of month", "Vol-targeted hold (15%)", "Low-vol regime"}
COST = 0.0002


def _norm(s: pd.Series) -> pd.Series:
    s = s.copy()
    idx = pd.DatetimeIndex(s.index)
    if idx.tz is not None:
        idx = idx.tz_localize(None)
    s.index = idx.normalize()
    return s[~s.index.duplicated(keep="last")].sort_index()


def _bt(close: pd.Series, pos: pd.Series, cost: float = COST) -> pd.Series:
    r = close.pct_change().fillna(0.0)
    held = pos.reindex(close.index).fillna(0.0).shift(1).fillna(0.0)
    return held * r - held.diff().abs().fillna(held.abs()) * cost


def _label(p: float) -> str:
    return "BUY" if p > 0.05 else "SELL" if p < -0.05 else "FLAT"


# ============================================================ extra quant strategies
def _hold(long_c: pd.Series, short_c: pd.Series) -> pd.Series:
    """Enter on a signal and hold until the opposite one (state machine via forward fill)."""
    s = pd.Series(np.nan, index=long_c.index)
    s[long_c.fillna(False)] = 1.0
    s[short_c.fillna(False)] = -1.0
    return s.ffill().fillna(0.0)


def extra_strategies(close: pd.Series, vol: pd.Series | None, high: pd.Series | None = None,
                     low: pd.Series | None = None) -> dict[str, pd.Series]:
    p = close.astype(float)
    r = p.pct_change()
    out: dict[str, pd.Series] = {}
    h = high.astype(float) if high is not None else p
    l = low.astype(float) if low is not None else p
    tr = pd.concat([h - l, (h - p.shift()).abs(), (l - p.shift()).abs()], axis=1).max(axis=1)
    atr = tr.rolling(14).mean()

    # A) Keltner breakout: close beyond EMA20 +- 2 ATR, hold until the opposite break
    ema20 = p.ewm(span=20, adjust=False).mean()
    out["Keltner breakout (EMA20 +- 2 ATR)"] = _hold(p > ema20 + 2 * atr, p < ema20 - 2 * atr).where(atr.notna(), 0.0)

    # B) Ichimoku cloud: price outside the cloud and Tenkan/Kijun agree
    tenkan, kijun = (h.rolling(9).max() + l.rolling(9).min()) / 2, (h.rolling(26).max() + l.rolling(26).min()) / 2
    sa = ((tenkan + kijun) / 2).shift(26)
    sb = ((h.rolling(52).max() + l.rolling(52).min()) / 2).shift(26)
    top, bot = pd.concat([sa, sb], axis=1).max(axis=1), pd.concat([sa, sb], axis=1).min(axis=1)
    out["Ichimoku cloud"] = np.where((p > top) & (tenkan > kijun), 1.0, np.where((p < bot) & (tenkan < kijun), -1.0, 0.0))
    out["Ichimoku cloud"] = pd.Series(out["Ichimoku cloud"], index=p.index).where(sb.notna(), 0.0)

    # C) Kaufman efficiency ratio switch: efficient (trending) tape -> follow 20d move, noisy tape -> fade the z-score
    er = (p - p.shift(20)).abs() / p.diff().abs().rolling(20).sum()
    z20 = (p - p.rolling(20).mean()) / p.rolling(20).std()
    out["Efficiency-ratio switch (trend / fade)"] = pd.Series(
        np.where(er > 0.30, np.sign(p - p.shift(20)), np.where(z20 > 1.5, -1.0, np.where(z20 < -1.5, 1.0, 0.0))), index=p.index).where(er.notna(), 0.0)

    # D) Sharpe momentum: 6-month return divided by its volatility, only strong readings
    sm = (p / p.shift(126) - 1) / (r.rolling(126).std() * math.sqrt(126))
    out["Sharpe momentum (6m)"] = pd.Series(np.where(sm > 0.5, 1.0, np.where(sm < -0.5, -1.0, 0.0)), index=p.index).where(sm.notna(), 0.0)

    # E) Short-term reversal inside an uptrend: buy a sharp 3-day drop while above the 200d average
    r3 = p / p.shift(3) - 1
    z3 = (r3 - r3.rolling(250).mean()) / r3.rolling(250).std()
    s200 = p.rolling(200).mean()
    out["3-day dip buy in uptrend"] = _hold(((z3 < -1.5) & (p > s200)), (p > p.rolling(5).mean()) | (p < s200)).where(z3.notna() & s200.notna(), 0.0).clip(lower=0.0)

    # F) Regression trend: slope t-stat of the last 60 closes
    n_reg = 60
    x = np.arange(n_reg, dtype=float); xm = x - x.mean(); sxx = float((xm ** 2).sum())
    def _tstat(w):
        y = np.log(w); b = float((xm * (y - y.mean())).sum() / sxx); res = y - y.mean() - b * xm
        se = math.sqrt(max(float((res ** 2).sum()) / (n_reg - 2), 1e-18) / sxx)
        return b / se
    tt = p.rolling(n_reg).apply(_tstat, raw=True)
    out["Regression trend (60d t-stat)"] = pd.Series(np.where(tt > 2, 1.0, np.where(tt < -2, -1.0, 0.0)), index=p.index).where(tt.notna(), 0.0)

    # G) Bollinger squeeze breakout: narrow bands (bottom 20% of the year) then break of the band
    mid, sd = p.rolling(20).mean(), p.rolling(20).std()
    bw = (4 * sd / mid)
    squeezed = (bw.rolling(120).rank(pct=True) < 0.20).shift(1).fillna(False)
    out["Bollinger squeeze breakout"] = _hold(squeezed & (p > mid + 2 * sd), squeezed & (p < mid - 2 * sd)).where(bw.notna(), 0.0)

    # 1) multi-horizon momentum vote: average sign of 1/3/6/12-month returns (skip the latest month for 12m)
    votes = pd.concat([np.sign(p / p.shift(21) - 1), np.sign(p / p.shift(63) - 1),
                       np.sign(p / p.shift(126) - 1), np.sign(p.shift(21) / p.shift(252) - 1)], axis=1)
    out["Multi-horizon momentum vote"] = votes.mean(axis=1).where(votes.notna().all(axis=1), 0.0)

    # 2) trend sized to 15% annual vol (MA20/100 direction, long/short)
    rv = r.rolling(60).std() * math.sqrt(TD)
    trend = np.where(p.rolling(20).mean() > p.rolling(100).mean(), 1.0, -1.0)
    out["Trend L/S, vol-sized (15%)"] = (pd.Series(trend, index=p.index) * 0.15 / rv).clip(-1.5, 1.5).fillna(0.0)

    if vol is not None and len(vol) > 300:
        v = vol.reindex(p.index).ffill()
        rank = v.rolling(252, min_periods=120).rank(pct=True)
        z = (p - p.rolling(20).mean()) / p.rolling(20).std()
        trend_dir = pd.Series(trend, index=p.index)
        # 3) regime switch: calm market -> follow the trend, stressed market -> fade stretches (z-score)
        stress_pos = pd.Series(np.where(z < -1, 1.0, np.where(z > 1, -1.0, 0.0)), index=p.index)
        out["Vol-regime switch (trend calm / revert stress)"] = pd.Series(
            np.where(rank < 0.5, trend_dir, stress_pos), index=p.index).where(rank.notna(), 0.0)
        # 4) volatility risk premium: implied vol rich vs realised -> long (premium sellers stabilise the market)
        rv20 = r.rolling(20).std() * math.sqrt(TD) * 100
        # 5) fear spike: buy while the vol index sits in its top 15% of the year (panic is usually a buying zone)
        out["Fear spike buy (vol top 15%)"] = (rank >= 0.85).astype(float).where(rank.notna(), 0.0)
        out["Vol risk premium carry"] = (v > rv20 * 1.1).astype(float).where(rv20.notna() & v.notna(), 0.0)
    return out


# ============================================================ report
def signal_report(df: pd.DataFrame, vol: pd.Series | None, vol_sym: str, point_value: float | None = None,
                  account: float = 50000, risk_pct: float = 1.0, lo: float = 0.30, hi: float = 0.70,
                  atr_mult: float = 1.5) -> dict:
    df = pd.DataFrame({c: _norm(df[c].astype(float)) for c in ("High", "Low", "Close") if c in df})
    close = df["Close"].dropna()
    df = df.reindex(close.index)
    vol = _norm(vol).dropna() if vol is not None and len(vol) else None
    n = len(close)
    last = float(close.iloc[-1])
    vname = VOL_NAME.get(vol_sym, vol_sym)

    ma20, ma100 = close.rolling(20).mean(), close.rolling(100).mean()
    above20, above100 = close > ma20, close > ma100
    ma_state = pd.Series(np.where(above20 & above100, "ABOVE", np.where(~above20 & ~above100, "BELOW", "BETWEEN")), index=close.index)
    ma_state[ma100.isna()] = "NA"

    vr = None
    if vol is not None:
        v = vol.reindex(close.index).ffill()
        rank = v.rolling(252, min_periods=120).rank(pct=True)
        state = pd.Series(np.where(rank <= lo, "LOW", np.where(rank >= hi, "HIGH", "MID")), index=close.index)
        state[rank.isna()] = "NA"
        vr = {"v": v, "rank": rank, "state": state}

    ret = close.pct_change()
    fwd5 = close.shift(-5) / close - 1
    recent = close.index >= close.index[-1] - pd.Timedelta(days=730)

    # ---------------- rules (the user's idea + the mirror images, each back-tested)
    cond = {"ABOVE": "price above MA20 and MA100", "BELOW": "price below MA20 and MA100", "BETWEEN": "price between MA20 and MA100"}
    RULES = [
        dict(id="fade_calm", name="Complacency fade", vol={"LOW"}, ma={"ABOVE"}, action="SHORT",
             why="Calm market and price stretched above both averages: bet on a snap-back."),
        dict(id="trend_calm", name="Calm uptrend", vol={"LOW"}, ma={"ABOVE"}, action="LONG",
             why="Same condition, trend-following version: calm markets with price above both averages tend to grind higher."),
        dict(id="dip_stress", name="Dip in fear", vol={"HIGH"}, ma={"BETWEEN"}, action="LONG",
             why="Fear is high and price is between the averages (pullback inside a trend): buy the dip."),
        dict(id="break_stress", name="Breakdown in fear", vol={"HIGH"}, ma={"BELOW"}, action="SHORT",
             why="Fear is high and price is below both averages: ride the down-trend."),
        dict(id="squeeze", name="Coiled / no edge", vol={"LOW"}, ma={"BETWEEN"}, action="WAIT",
             why="Calm and directionless: stay out until price commits."),
    ]
    rules_out, active_now = [], []
    for ru in RULES:
        info = {"id": ru["id"], "name": ru["name"], "action": ru["action"], "why": ru["why"],
                "when": f"{vname} {next(iter(ru['vol']))} + {cond[next(iter(ru['ma']))]}"}
        if vr is None:
            info.update({"active": False, "stats": None, "verdict": "no volatility data"})
            rules_out.append(info)
            continue
        act = vr["state"].isin(ru["vol"]) & ma_state.isin(ru["ma"])
        info["active"] = bool(act.iloc[-1])
        if ru["action"] == "WAIT":
            info["stats"] = {"days": int(act.sum()), "pct_time": float(act.mean())}
            info["verdict"] = "stand aside"
        else:
            sgn = 1.0 if ru["action"] == "LONG" else -1.0
            sret = (sgn * ret.shift(-1))[act].dropna()           # signal at close t, return of day t+1
            f5 = (sgn * fwd5)[act].dropna()
            t = float(sret.mean() / sret.std() * math.sqrt(len(sret))) if len(sret) > 20 and sret.std() > 0 else 0.0
            s2 = (sgn * ret.shift(-1))[act & recent].dropna()
            t2 = float(s2.mean() / s2.std() * math.sqrt(len(s2))) if len(s2) > 20 and s2.std() > 0 else 0.0
            info["stats"] = {"days": int(len(sret)), "pct_time": float(act.mean()), "avg_5d": float(f5.mean()) if len(f5) else None,
                             "win_5d": float((f5 > 0).mean()) if len(f5) else None, "t": t,
                             "ann": float(sret.mean() * TD), "days_2y": int(len(s2)), "t_2y": t2,
                             "avg_5d_2y": float((sgn * fwd5)[act & recent].dropna().mean()) if len(s2) else None}
            if len(sret) < 40:
                info["verdict"] = "too few samples"
            elif t >= 2 and t2 > 0:
                info["verdict"] = "history agrees"
            elif t <= -2:
                info["verdict"] = "history says the OPPOSITE"
            elif abs(t) < 1:
                info["verdict"] = "no measurable edge"
            else:
                info["verdict"] = "weak / unproven"
        if info["active"]:
            active_now.append(info)
        rules_out.append(info)
    dirs = {a["action"] for a in active_now if a["action"] != "WAIT"}
    stance = "WAIT" if not dirs else (next(iter(dirs)) if len(dirs) == 1 else "CONFLICT")

    # ---------------- quant strategies
    pos_all = dict(A.strategy_positions(close))
    pos_all.update(extra_strategies(close, vol.reindex(close.index).ffill() if vol is not None else None,
                                   df["High"] if "High" in df else None, df["Low"] if "Low" in df else None))
    strategies, votes, vote_pos = [], [], {}
    for name, pos in pos_all.items():
        pos = pos.reindex(close.index).fillna(0.0)
        sr = _bt(close, pos)
        m = metrics(sr.iloc[1:])
        r12 = float((1 + sr.iloc[-252:]).prod() - 1) if n > 260 else None
        cur = float(pos.iloc[-1])
        item = {"name": name, "pos": cur, "signal": _label(cur), "voter": name not in NON_VOTERS,
                "sharpe": m["sharpe"], "cagr": m["cagr"], "mdd": m["mdd"], "ret12m": r12,
                "exposure": float(pos.shift(1).abs().mean())}
        strategies.append(item)
        if item["voter"]:
            vote_pos[name] = np.sign(pos).where(pos.abs() > 0.05, 0.0)
            votes.append(float(vote_pos[name].iloc[-1]))
    nb, ns = sum(v > 0 for v in votes), sum(v < 0 for v in votes)
    score = float(np.mean(votes)) if votes else 0.0
    comp_label = "BUY" if score >= 0.25 else "SELL" if score <= -0.25 else "WAIT"

    # composite back-test: position = +1 / -1 / 0 from the daily vote
    cs = pd.concat(vote_pos.values(), axis=1).mean(axis=1) if vote_pos else pd.Series(0.0, index=close.index)
    cpos = pd.Series(np.where(cs >= 0.25, 1.0, np.where(cs <= -0.25, -1.0, 0.0)), index=close.index)
    csr, bsr = _bt(close, cpos), _bt(close, pd.Series(1.0, index=close.index))
    ceq, beq = (1 + csr).cumprod(), (1 + bsr).cumprod()
    step = max(1, n // 500)
    keep = [i for i in range(n) if i % step == 0 or i == n - 1]
    comp = {"score": score, "label": comp_label, "n_buy": nb, "n_sell": ns, "n_flat": len(votes) - nb - ns, "n": len(votes),
            "metrics": metrics(csr.iloc[1:]), "bh_metrics": metrics(bsr.iloc[1:]),
            "ret12m": float((1 + csr.iloc[-252:]).prod() - 1) if n > 260 else None,
            "bh_ret12m": float((1 + bsr.iloc[-252:]).prod() - 1) if n > 260 else None,
            "exposure": float(cpos.shift(1).abs().mean()),
            "dates": [close.index[i].strftime("%Y-%m-%d") for i in keep],
            "equity": _clean(ceq.iloc[keep]), "bh_equity": _clean(beq.iloc[keep])}

    # ---------------- sizing: 1.5 x ATR(14) stop
    sizing = None
    if {"High", "Low"} <= set(df.columns):
        h, l, c0 = df["High"].astype(float), df["Low"].astype(float), df["Close"].astype(float)
        tr = pd.concat([h - l, (h - c0.shift()).abs(), (l - c0.shift()).abs()], axis=1).max(axis=1)
        atr = float(tr.rolling(14).mean().iloc[-1])
        stop = atr_mult * atr
        pv = point_value or 1.0
        risk_usd = account * risk_pct / 100
        per_c = stop * pv
        sizing = {"atr": atr, "stop_pts": stop, "point_value": pv, "risk_usd": risk_usd,
                  "per_contract_risk": per_c, "contracts": int(risk_usd // per_c) if per_c > 0 else 0,
                  "micro_contracts": int(risk_usd // (per_c / 10)) if (point_value in (20, 50) and per_c > 0) else None,
                  "account": account, "risk_pct": risk_pct, "atr_mult": atr_mult,
                  "one_micro_risk": per_c / 10 if point_value in (20, 50) else None}

    # ---------------- quant dashboard: the numbers a quant looks at before trading
    qs = []
    lr = np.log(close).diff().dropna()
    if len(lr) > 260:
        z20 = float((close.iloc[-1] - close.iloc[-20:].mean()) / close.iloc[-20:].std())
        dd = float(close.iloc[-1] / close.iloc[-252:].max() - 1)
        rv20, rv60 = float(lr.iloc[-20:].std() * math.sqrt(TD)), float(lr.iloc[-60:].std() * math.sqrt(TD))
        vov = float(lr.rolling(20).std().iloc[-120:].std() / lr.rolling(20).std().iloc[-120:].mean())
        ac1 = float(lr.iloc[-120:].autocorr(1))
        k5 = lr.rolling(5).sum().iloc[-504:].var() / (5 * lr.iloc[-504:].var())
        er = float(abs(close.iloc[-1] - close.iloc[-21]) / close.diff().abs().iloc[-20:].sum())
        sk = float(lr.iloc[-250:].skew()); ku = float(lr.iloc[-250:].kurt())
        var95 = float(-np.percentile(lr.iloc[-504:], 5)); cvar95 = float(-lr.iloc[-504:][lr.iloc[-504:] <= -var95].mean()) if (lr.iloc[-504:] <= -var95).any() else var95
        em = float(last * rv20 / math.sqrt(TD))
        mu, sg = float(csr.iloc[-504:].mean() * TD), float(csr.iloc[-504:].std() * math.sqrt(TD))
        kelly = max(-1.0, min(2.0, mu / (sg * sg))) if sg > 0 else 0.0
        qs = [
            ("Price z-score (20d)", z20, f"{z20:+.2f} sigma from the 20-day mean", "x"),
            ("Drawdown from 1y high", dd, "how far below the 52-week high", "pct"),
            ("Realized vol 20d / 60d", rv20, f"20d {rv20*100:.1f}% vs 60d {rv60*100:.1f}% (annualised)", "pct"),
            ("Vol of vol", vov, "how unstable volatility itself is (higher = risky regime)", "x"),
            ("Autocorrelation (lag 1, 6m)", ac1, "positive = momentum, negative = mean reversion", "x"),
            ("Variance ratio (5d, 2y)", float(k5), "above 1 = trending, below 1 = mean reverting", "x"),
            ("Efficiency ratio (20d)", er, "0 = pure noise, 1 = straight line", "x"),
            ("Skew / excess kurtosis (1y)", sk, f"skew {sk:+.2f}, kurtosis {ku:+.1f} (fat tails if above 1)", "x"),
            ("1-day VaR / CVaR 95%", var95, f"VaR {var95*100:.2f}%, CVaR {cvar95*100:.2f}% of price (2y history)", "pct"),
            ("Expected 1-day move", em, f"about +-{em:,.1f} points from realized vol", "pts"),
            ("Kelly fraction of the vote", kelly, "growth-optimal leverage of the combined vote (use half or less)", "x"),
        ]
    quant_stats = [{"k": k, "v": float(v), "hint": h, "fmt": f} for k, v, h, f in qs]

    regime = None
    if vr is not None:
        v = vr["v"]
        rv20 = float(ret.iloc[-20:].std() * math.sqrt(TD) * 100)
        regime = {"name": vname, "symbol": vol_sym, "last": float(v.iloc[-1]), "rank": float(vr["rank"].iloc[-1]) if pd.notna(vr["rank"].iloc[-1]) else None,
                  "state": str(vr["state"].iloc[-1]), "chg5": float(v.iloc[-1] / v.iloc[-6] - 1) if len(v) > 6 else None,
                  "lo": lo, "hi": hi, "realized20": rv20, "iv_rv": float(v.iloc[-1] / rv20) if rv20 > 0 else None,
                  "min_1y": float(v.iloc[-252:].min()), "max_1y": float(v.iloc[-252:].max())}
    return {"as_of": close.index[-1].strftime("%Y-%m-%d"), "price": last, "bars": n,
            "regime": regime, "vol_symbol": vol_sym,
            "ma": {"ma20": float(ma20.iloc[-1]), "ma100": float(ma100.iloc[-1]), "state": str(ma_state.iloc[-1]),
                   "dist20": float(last / ma20.iloc[-1] - 1), "dist100": float(last / ma100.iloc[-1] - 1),
                   "trend": "UP" if ma20.iloc[-1] > ma100.iloc[-1] else "DOWN"},
            "rules": rules_out, "rule_stance": stance, "rules_active": [a["name"] for a in active_now],
            "strategies": sorted(strategies, key=lambda x: -x["sharpe"]),
            "composite": comp, "sizing": sizing, "quant_stats": quant_stats}
