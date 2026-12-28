"""Gamma exposure (GEX) levels from option chains.

What this computes (all from public option chains, no paid data):
  * net GEX: dollar gamma dealers hold per 1% move in the underlying
  * gamma flip (zero-gamma level): the price where net GEX changes sign
  * call wall / put wall: strikes with the biggest call / put gamma
  * gamma magnet: strike with the largest absolute net gamma
  * a GEX-vs-price curve (re-prices every option's gamma at hypothetical spots)

Convention (the common retail one, same as the OPTIONS tab): customers are net long calls and
long puts bought from dealers, so dealers are long call gamma and short put gamma:
    GEX(K) = (call_gamma * call_OI - put_gamma * put_OI) * 100 * S^2 * 1%
Positive net GEX -> dealers hedge against the move (dampens volatility, mean reversion).
Negative net GEX -> dealers hedge with the move (amplifies volatility, trends and gaps).
This is an ESTIMATE: open interest is end-of-day, and the real dealer book is unknown.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd

from .analytics import greeks_vec, implied_vol, _clean


def _mid(df: pd.DataFrame) -> np.ndarray:
    bid = df["bid"].fillna(0).astype(float)
    ask = df["ask"].fillna(0).astype(float)
    last = df["lastPrice"].astype(float) if "lastPrice" in df else pd.Series(np.nan, index=df.index)
    return ((bid + ask) / 2).where((bid > 0) & (ask > 0), last).to_numpy(float)


def _prep(chains: list[dict], S: float, r: float, width: float, max_days: float):
    """One row per (expiry, strike) with IV and open interest for calls and puts."""
    rows = []
    for ch in chains:
        T = float(ch["T"])
        if T * 365 > max_days:
            continue
        for kind, df in (("call", ch["calls"]), ("put", ch["puts"])):
            df = df[(df["strike"] / S).between(1 - width, 1 + width)]
            if df.empty:
                continue
            K = df["strike"].to_numpy(float)
            iv = implied_vol(_mid(df), S, K, T, r, kind)
            if "impliedVolatility" in df:                      # fall back to Yahoo's own IV where ours failed
                yiv = df["impliedVolatility"].to_numpy(float)
                iv = np.where(np.isfinite(iv), iv, np.where(yiv > 0.01, yiv, np.nan))
            oi = df["openInterest"].fillna(0).astype(float).to_numpy() if "openInterest" in df else np.zeros(len(df))
            for k, v, o in zip(K, iv, oi):
                if np.isfinite(v) and o > 0:
                    rows.append((ch["expiry"], T, kind, float(k), float(v), float(o)))
    return pd.DataFrame(rows, columns=["expiry", "T", "kind", "K", "iv", "oi"])


def _groups(d: pd.DataFrame) -> list:
    return [(kind, sign, T, g["K"].to_numpy(float), g["iv"].to_numpy(float), g["oi"].to_numpy(float))
            for kind, sign in (("call", 1.0), ("put", -1.0)) for T, g in d[d["kind"] == kind].groupby("T")]


def _net_gex_at(spot: float, groups: list, r: float) -> float:
    tot = 0.0
    for kind, sign, T, K, iv, oi in groups:
        tot += sign * float(np.nansum(greeks_vec(spot, K, T, r, iv, kind)["gamma"] * oi)) * 100 * spot * spot * 0.01
    return tot


def gamma_levels(chains: list[dict], S: float, r: float = 0.04, width: float = 0.25, max_days: float = 45,
                 show: float = 0.12) -> dict:
    d = _prep(chains, S, r, width, max_days)
    if d.empty:
        return {"ok": False, "error": "no usable option data (no open interest or no quotes)", "spot": S}

    # per-strike exposure at the current spot
    d["gamma"] = np.nan
    for (T, kind), g in d.groupby(["T", "kind"]):
        d.loc[g.index, "gamma"] = greeks_vec(S, g["K"].to_numpy(float), T, r, g["iv"].to_numpy(float), kind)["gamma"]
    d["gex"] = d["gamma"] * d["oi"] * 100 * S * S * 0.01 * np.where(d["kind"] == "call", 1.0, -1.0)
    d = d[np.isfinite(d["gex"])]
    by_k = d.pivot_table(index="K", columns="kind", values="gex", aggfunc="sum").fillna(0.0)
    for c in ("call", "put"):
        if c not in by_k:
            by_k[c] = 0.0
    by_k["net"] = by_k["call"] + by_k["put"]
    oi_k = d.pivot_table(index="K", columns="kind", values="oi", aggfunc="sum").fillna(0.0)
    net_total = float(by_k["net"].sum())

    ratio_k = by_k.index.to_numpy(float) / S
    vis = by_k[(ratio_k >= 1 - show) & (ratio_k <= 1 + show)]
    if vis.empty:
        vis = by_k
    above, below = vis[vis.index >= S], vis[vis.index <= S]
    call_wall = float(above["call"].idxmax()) if len(above) and above["call"].max() > 0 else None
    put_wall = float(below["put"].idxmin()) if len(below) and below["put"].min() < 0 else None
    magnet = float(vis["net"].abs().idxmax())

    # gamma flip: re-price gamma at hypothetical spots and look for the sign change closest to spot
    grid = np.linspace(S * (1 - show * 1.25), S * (1 + show * 1.25), 61)
    groups = _groups(d)
    curve = [_net_gex_at(float(x), groups, r) for x in grid]
    flip = None
    best = math.inf
    for i in range(len(grid) - 1):
        a, b = curve[i], curve[i + 1]
        if a == 0 or a * b < 0:
            x = float(grid[i] - a * (grid[i + 1] - grid[i]) / (b - a)) if b != a else float(grid[i])
            if abs(x - S) < best:
                best, flip = abs(x - S), x
    flip_note = None
    if flip is None:
        flip_note = ("net gamma stays positive across the whole range" if curve[len(curve) // 2] > 0
                     else "net gamma stays negative across the whole range")

    # per-expiry share
    per_exp = []
    for (exp, T), g in d.groupby(["expiry", "T"]):
        per_exp.append({"expiry": exp, "days": round(T * 365, 1), "net_gex": float(g["gex"].sum()),
                        "abs_gex": float(g["gex"].abs().sum())})
    per_exp.sort(key=lambda x: x["days"])

    top_pos = vis["net"].nlargest(3)
    top_neg = vis["net"].nsmallest(3)
    levels = []
    def add(name, k, kind, val=None):
        if k is not None and np.isfinite(k):
            levels.append({"name": name, "strike": float(k), "kind": kind, "value": None if val is None else float(val)})
    add("Call wall", call_wall, "resistance", by_k["call"].get(call_wall) if call_wall else None)
    add("Put wall", put_wall, "support", by_k["put"].get(put_wall) if put_wall else None)
    add("Gamma flip", flip, "flip")
    add("Gamma magnet", magnet, "magnet", by_k["net"].get(magnet))
    for k, v in top_pos.items():
        if v > 0 and float(k) not in (call_wall, magnet):
            add("Positive gamma", k, "pos", v)
    for k, v in top_neg.items():
        if v < 0 and float(k) not in (put_wall, magnet):
            add("Negative gamma", k, "neg", v)

    return {
        "ok": True, "spot": S, "net_gex": net_total,
        "regime": "positive" if net_total > 0 else "negative",
        "flip": flip, "flip_note": flip_note, "call_wall": call_wall, "put_wall": put_wall, "magnet": magnet,
        "above_flip": (S > flip) if flip is not None else None,
        "strikes": vis.index.to_numpy(float).tolist(),
        "call_gex": _clean(vis["call"]), "put_gex": _clean(vis["put"]), "net": _clean(vis["net"]),
        "curve": {"spot": _clean(grid), "net": _clean(curve)},
        "per_expiry": per_exp, "levels": levels,
        "pcr_oi": float(oi_k["put"].sum() / oi_k["call"].sum()) if "put" in oi_k and "call" in oi_k and oi_k["call"].sum() > 0 else None,
        "expiries_used": sorted(d["expiry"].unique().tolist()),
        "n_contracts": int(len(d)),
    }
