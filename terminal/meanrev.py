"""Mean reversion of VIX / VXN: Ornstein-Uhlenbeck model fitted by regression, plus simulated future paths.
   dV = kappa (theta - V) dt + sigma dW   ->  exact daily step  V[t+1] = theta + phi (V[t] - theta) + s * eps,  phi = exp(-kappa dt).
   Fit: regress today's change on yesterday's level:  V[t+1] - V[t] = a + b V[t] + e   ->  phi = 1 + b, theta = -a / b."""
from __future__ import annotations
import math
import numpy as np
import pandas as pd

TD = 252


def fit_ou(v: np.ndarray) -> dict:
    x, y = v[:-1], v[1:] - v[:-1]
    n = len(x)
    X = np.column_stack([np.ones(n), x])
    (a, b), *_ = np.linalg.lstsq(X, y, rcond=None)
    e = y - (a + b * x)
    s = float(e.std(ddof=2))
    se_b = s / math.sqrt(max(((x - x.mean()) ** 2).sum(), 1e-12))
    tstat = float(b / se_b) if se_b > 0 else 0.0
    ok = bool(b < 0 and b > -1)
    phi = float(1 + b)
    if not ok or phi <= 0:       # no mean reversion found: report it honestly
        return {"ok": False, "b": float(b), "t": tstat}
    kappa = -math.log(phi) * TD                 # speed, per year
    theta = float(-a / b)                       # the level it is pulled back to
    sd_inf = s / math.sqrt(1 - phi ** 2)        # typical distance from the mean (stationary)
    return {"ok": True, "phi": phi, "kappa": float(kappa), "theta": theta, "sigma_d": s, "sd_inf": float(sd_inf),
            "half_life_days": float(math.log(2) / -math.log(phi)), "t": tstat}


def simulate(v0: float, fit: dict, days: int = 60, n: int = 3000, floor: float = 8.0, seed: int = 7) -> dict:
    rng = np.random.default_rng(seed)
    phi, th, s = fit["phi"], fit["theta"], fit["sigma_d"]
    P = np.empty((n, days + 1))
    P[:, 0] = v0
    for t in range(days):
        P[:, t + 1] = np.maximum(th + phi * (P[:, t] - th) + s * rng.standard_normal(n), floor)
    q = lambda p: np.percentile(P, p, axis=0)
    return {"paths": [[round(float(x), 3) for x in P[i]] for i in range(24)],
            "p05": [round(float(x), 3) for x in q(5)], "p25": [round(float(x), 3) for x in q(25)], "p50": [round(float(x), 3) for x in q(50)],
            "p75": [round(float(x), 3) for x in q(75)], "p95": [round(float(x), 3) for x in q(95)]}


def report(close: pd.Series, name: str, days: int = 60, hist: int = 252) -> dict:
    c = close.dropna().astype(float)
    if len(c) < 300:
        return {"ok": False, "error": "not enough history"}
    v = c.to_numpy()
    fit = fit_ou(v)
    out = {"ok": fit["ok"], "name": name, "last": float(v[-1]), "n": len(v), "from": str(c.index[0])[:10], "to": str(c.index[-1])[:10]}
    h = c.tail(hist)
    out["hist"] = {"dates": [str(i)[:10] for i in h.index], "v": [round(float(x), 3) for x in h.to_numpy()]}
    if not fit["ok"]:
        out.update(fit)
        return out
    z = (v[-1] - fit["theta"]) / fit["sd_inf"]
    out.update(fit)
    out["z"] = float(z)
    out["pull_1m"] = float(fit["theta"] + fit["phi"] ** 21 * (v[-1] - fit["theta"]))       # where the average path is in about a month
    out["sim"] = simulate(float(v[-1]), fit, days=days)
    out["days"] = days
    return out
