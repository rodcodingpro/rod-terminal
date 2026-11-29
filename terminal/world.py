"""World page data: market news with photos and a location, economic calendar with impact folders, live aircraft.

Sources (all free, no keys):
  * economic calendar: the Forex Factory weekly JSON mirror (impact High / Medium / Low / Holiday, currency)
  * news: public RSS feeds (MarketWatch, CNBC, BBC Business, Yahoo Finance) with the story photo from the feed
  * aircraft: OpenSky Network (anonymous; optional OPENSKY_USER / OPENSKY_PASS env vars raise the daily limit)
In demo mode (or when a source is unreachable and demo is on) clearly labelled synthetic data is returned.
Nothing is invented in live mode: if a source fails the response says so.
"""
from __future__ import annotations

import base64
import datetime as dt
import hashlib
import html
import json
import math
import os
import random
import re
import threading
import time
import urllib.request
import xml.etree.ElementTree as ET
from email.utils import parsedate_to_datetime

UA = {"User-Agent": "Mozilla/5.0 (RodTerminal)"}
_cache: dict = {}
_lock = threading.Lock()


def _cached(key, ttl, fn):
    with _lock:
        hit = _cache.get(key)
        if hit and time.time() - hit[0] < ttl:
            return hit[1]
    val = fn()
    with _lock:
        _cache[key] = (time.time(), val)
    return val


def _get(url: str, timeout: float = 10, headers: dict | None = None) -> bytes:
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


# ====================================================================== gazetteer
# keyword regex -> (place, lat, lon, currency). First match wins, most specific first.
PLACES = [
    (r"\bfed\b|federal reserve|fomc|powell|wall street|nasdaq|s&p 500|dow jones|treasury|white house|washington|u\.s\.|\bus\b|american", "Washington / New York", 40.71, -74.0, "USD"),
    (r"\becb\b|lagarde|eurozone|euro zone|frankfurt|\bbund\b|germany|german|\bdax\b", "Frankfurt", 50.11, 8.68, "EUR"),
    (r"france|french|\bcac\b|paris|macron", "Paris", 48.86, 2.35, "EUR"),
    (r"italy|italian|rome|meloni", "Rome", 41.9, 12.5, "EUR"),
    (r"spain|spanish|madrid", "Madrid", 40.42, -3.7, "EUR"),
    (r"portugal|portuguese|lisbon", "Lisbon", 38.72, -9.14, "EUR"),
    (r"\bboj\b|bank of japan|japan|japanese|nikkei|yen|tokyo|ueda", "Tokyo", 35.68, 139.69, "JPY"),
    (r"bank of england|\bboe\b|\bftse\b|britain|british|\buk\b|london|sterling|\bpound\b|starmer", "London", 51.51, -0.13, "GBP"),
    (r"\bsnb\b|swiss|switzerland|zurich|franc", "Zurich", 47.37, 8.54, "CHF"),
    (r"pboc|china|chinese|beijing|yuan|shanghai|xi jinping", "Beijing", 39.9, 116.4, "CNY"),
    (r"hong kong|hang seng", "Hong Kong", 22.32, 114.17, "HKD"),
    (r"\brba\b|australia|australian|sydney|aussie|asx", "Sydney", -33.87, 151.21, "AUD"),
    (r"new zealand|rbnz|wellington|kiwi", "Wellington", -41.29, 174.78, "NZD"),
    (r"\bboc\b|bank of canada|canada|canadian|toronto|ottawa|loonie", "Ottawa", 45.42, -75.7, "CAD"),
    (r"opec|vienna", "Vienna (OPEC)", 48.21, 16.37, "USD"),
    (r"saudi|riyadh|aramco", "Riyadh", 24.71, 46.68, "USD"),
    (r"iran|tehran|israel|gaza|middle east|red sea|houthi", "Middle East", 31.77, 35.21, "USD"),
    (r"russia|russian|moscow|ukraine|kyiv|kremlin|putin", "Moscow / Kyiv", 50.45, 30.52, "EUR"),
    (r"india|indian|mumbai|sensex|nifty|rupee|modi", "Mumbai", 19.08, 72.88, "INR"),
    (r"korea|seoul|kospi|samsung", "Seoul", 37.57, 126.98, "KRW"),
    (r"taiwan|taipei|tsmc", "Taipei", 25.03, 121.57, "TWD"),
    (r"singapore", "Singapore", 1.35, 103.82, "SGD"),
    (r"brazil|brazilian|sao paulo|bovespa|real\b", "Sao Paulo", -23.55, -46.63, "BRL"),
    (r"mexico|mexican|peso", "Mexico City", 19.43, -99.13, "MXN"),
    (r"argentina|buenos aires|milei", "Buenos Aires", -34.6, -58.38, "ARS"),
    (r"south africa|johannesburg|rand\b", "Johannesburg", -26.2, 28.05, "ZAR"),
    (r"turkey|turkish|istanbul|lira", "Istanbul", 41.01, 28.98, "TRY"),
    (r"bitcoin|crypto|ethereum|coinbase|binance", "Crypto (New York)", 40.76, -73.98, "USD"),
    (r"gold|bullion|oil|crude|brent|wti|natural gas|commodit", "Commodities (New York)", 40.71, -74.0, "USD"),
    (r"nvidia|apple|microsoft|amazon|tesla|google|alphabet|meta\b|openai|silicon valley|san francisco", "Silicon Valley", 37.39, -122.08, "USD"),
]
CCY_HUB = {"USD": ("New York", 40.71, -74.0), "EUR": ("Frankfurt", 50.11, 8.68), "JPY": ("Tokyo", 35.68, 139.69),
           "GBP": ("London", 51.51, -0.13), "CHF": ("Zurich", 47.37, 8.54), "AUD": ("Sydney", -33.87, 151.21),
           "CAD": ("Ottawa", 45.42, -75.7), "NZD": ("Wellington", -41.29, 174.78), "CNY": ("Beijing", 39.9, 116.4)}

HIGH = r"\bfed\b|fomc|powell|\becb\b|lagarde|\bboj\b|bank of england|rate (decision|cut|hike)|interest rate|inflation|\bcpi\b|nonfarm|payroll|jobs report|\bgdp\b|recession|\bwar\b|attack|sanction|tariff|default|crash|plunge|collapse|emergency|opec|bankruptcy|shutdown|invasion|missile"
MED = r"\bpmi\b|retail sales|unemployment|\bppi\b|trade (balance|deficit)|housing|consumer (confidence|sentiment)|earnings|guidance|forecast|yields?|downgrade|upgrade|merger|acquisition|oil|gold|\bipo\b|layoffs"
HOLIDAY = r"holiday|market(s)? (closed|shut)|bank holiday|thanksgiving|christmas"


def locate(text: str):
    t = text.lower()
    for pat, place, lat, lon, ccy in PLACES:
        if re.search(pat, t):
            return {"place": place, "lat": lat, "lon": lon, "ccy": ccy, "matched": True}
    return {"place": "New York (default: US markets)", "lat": 40.71, "lon": -74.0, "ccy": "USD", "matched": False}


def impact_of(text: str) -> str:
    t = text.lower()
    if re.search(HOLIDAY, t):
        return "holiday"
    if re.search(HIGH, t):
        return "high"
    if re.search(MED, t):
        return "medium"
    return "low"


# ====================================================================== calendar
def _ff(url):
    return json.loads(_get(url, 12).decode("utf-8", "replace"))


def calendar(demo: bool) -> dict:
    if demo:
        return _demo_calendar()

    def load():
        ev, err = [], None
        for u in ("https://nfs.faireconomy.media/ff_calendar_thisweek.json", "https://nfs.faireconomy.media/ff_calendar_nextweek.json"):
            try:
                ev += _ff(u)
            except Exception as e:                          # next week is often not published yet
                err = f"{type(e).__name__}: {e}"
        out = []
        for e in ev:
            try:
                ts = dt.datetime.fromisoformat(e["date"]).timestamp()
            except Exception:
                continue
            imp = {"high": "high", "medium": "medium", "low": "low", "holiday": "holiday", "non-economic": "holiday"}.get(str(e.get("impact", "")).lower(), "low")
            ccy = str(e.get("country", "")).upper()
            hub = CCY_HUB.get(ccy)
            out.append({"title": e.get("title", ""), "ccy": ccy, "impact": imp, "time": int(ts), "forecast": e.get("forecast") or "",
                        "previous": e.get("previous") or "", "actual": e.get("actual") or "",
                        "place": hub[0] if hub else ccy, "lat": hub[1] if hub else 0.0, "lon": hub[2] if hub else 0.0})
        out.sort(key=lambda x: x["time"])
        return {"ok": bool(out), "demo": False, "events": out, "error": None if out else (err or "calendar feed returned nothing")}
    return _cached("cal", 900, load)


def _demo_calendar():
    now = dt.datetime.now(dt.timezone.utc).replace(minute=30, second=0, microsecond=0)
    base = [("Non-Farm Employment Change", "USD", "high", "185K", "170K"), ("FOMC Member Speaks", "USD", "medium", "", ""), ("Core CPI m/m", "USD", "high", "0.3%", "0.3%"),
            ("ECB President Lagarde Speaks", "EUR", "high", "", ""), ("German Flash Manufacturing PMI", "EUR", "medium", "48.1", "47.8"), ("BOJ Press Conference", "JPY", "high", "", ""),
            ("Retail Sales m/m", "GBP", "medium", "0.4%", "0.1%"), ("Trade Balance", "AUD", "low", "5.1B", "5.0B"), ("SNB Chairman Speaks", "CHF", "medium", "", ""),
            ("Bank Holiday", "GBP", "holiday", "", ""), ("Employment Change", "CAD", "medium", "20.1K", "14.5K"), ("Caixin Services PMI", "CNY", "low", "51.2", "50.8"),
            ("Official Cash Rate", "NZD", "high", "5.25%", "5.50%"), ("Unemployment Claims", "USD", "medium", "225K", "219K"), ("Housing Starts", "CAD", "low", "1.41M", "1.43M")]
    out = []
    for i, (title, ccy, imp, f, p) in enumerate(base):
        hub = CCY_HUB[ccy]
        out.append({"title": title, "ccy": ccy, "impact": imp, "time": int((now + dt.timedelta(hours=i * 7 - 20)).timestamp()), "forecast": f, "previous": p, "actual": "",
                    "place": hub[0], "lat": hub[1], "lon": hub[2]})
    out.sort(key=lambda x: x["time"])
    return {"ok": True, "demo": True, "events": out, "error": None}


# ====================================================================== news
FEEDS = {
    "MarketWatch": "https://feeds.content.dowjones.io/public/rss/mw_topstories",
    "CNBC Markets": "https://www.cnbc.com/id/20910258/device/rss/rss.html",
    "CNBC Top": "https://www.cnbc.com/id/100003114/device/rss/rss.html",
    "BBC Business": "https://feeds.bbci.co.uk/news/business/rss.xml",
    "Yahoo Finance": "https://finance.yahoo.com/news/rssindex",
}
NS = {"media": "http://search.yahoo.com/mrss/", "content": "http://purl.org/rss/1.0/modules/content/"}


def _img(it) -> str:
    for tag in ("media:thumbnail", "media:content"):
        for el in it.findall(tag, NS):
            u = el.get("url")
            if u and (el.get("medium") in (None, "image") or re.search(r"\.(jpe?g|png|webp)", u, re.I)):
                return u
    enc = it.find("enclosure")
    if enc is not None and (enc.get("type", "").startswith("image") or re.search(r"\.(jpe?g|png|webp)", enc.get("url", ""), re.I)):
        return enc.get("url")
    for tag in ("description", "content:encoded"):
        el = it.find(tag, NS) if ":" in tag else it.find(tag)
        if el is not None and el.text:
            m = re.search(r'<img[^>]+src=["\']([^"\']+)', el.text)
            if m:
                return html.unescape(m.group(1))
    return ""


def _parse_feed(name: str, url: str) -> list[dict]:
    root = ET.fromstring(_get(url, 9))
    out = []
    for it in root.iter("item"):
        title = html.unescape((it.findtext("title") or "").strip())
        if not title:
            continue
        link = (it.findtext("link") or "").strip()
        try:
            ts = parsedate_to_datetime(it.findtext("pubDate")).timestamp()
        except Exception:
            ts = time.time()
        desc = re.sub(r"<[^>]+>", "", html.unescape(it.findtext("description") or "")).strip()
        out.append({"title": title, "link": link, "source": name, "time": int(ts), "summary": desc[:260], "image": _img(it)})
    return out


def _decorate(it: dict) -> dict:
    text = it["title"] + " " + it.get("summary", "")
    geo = locate(text)
    it.update({"place": geo["place"], "lat": geo["lat"], "lon": geo["lon"], "ccy": geo["ccy"], "geo_matched": geo["matched"], "impact": impact_of(text)})
    return it


def news(demo: bool) -> dict:
    if demo:
        return _demo_news()

    def load():
        items, errors = [], []
        for name, url in FEEDS.items():
            try:
                items += _parse_feed(name, url)
            except Exception as e:
                errors.append(f"{name}: {type(e).__name__}")
        seen, out = set(), []
        for it in sorted(items, key=lambda x: -x["time"]):
            k = re.sub(r"\W+", "", it["title"].lower())[:60]
            if k not in seen:
                seen.add(k)
                out.append(_decorate(it))
        return {"ok": bool(out), "demo": False, "items": out[:120], "errors": errors}
    return _cached("news", 240, load)


def _placeholder(title: str, seed: str) -> str:
    h = int(hashlib.md5(seed.encode()).hexdigest()[:6], 16) % 360
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
           f'<stop offset="0" stop-color="hsl({h},55%,32%)"/><stop offset="1" stop-color="hsl({(h + 50) % 360},60%,18%)"/></linearGradient></defs>'
           f'<rect width="320" height="200" fill="url(#g)"/><path d="M0 150 L60 120 L110 135 L170 80 L230 105 L320 40 L320 200 L0 200Z" fill="rgba(255,255,255,.12)"/></svg>')
    return "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode()


def _demo_news() -> dict:
    now = int(time.time())
    heads = [
        ("Fed officials signal patience on rate cuts as inflation cools", "MarketWatch"), ("ECB's Lagarde says rate path depends on incoming data", "CNBC Markets"),
        ("Nasdaq futures edge higher as Nvidia leads chip rally", "Yahoo Finance"), ("Japan yen weakens as BOJ keeps policy unchanged", "BBC Business"),
        ("Oil climbs as OPEC reviews output; Brent above $82", "CNBC Top"), ("UK retail sales beat forecasts, sterling firms", "BBC Business"),
        ("China factory activity stabilises, Beijing eyes more stimulus", "MarketWatch"), ("Gold hits record as investors seek safety", "CNBC Markets"),
        ("Australia jobs data surprise lifts Aussie dollar", "Yahoo Finance"), ("Bitcoin tops $100,000 as crypto ETFs see record inflows", "CNBC Top"),
        ("Swiss National Bank holds rates, franc steady", "BBC Business"), ("Canada inflation slows, Bank of Canada cut bets rise", "MarketWatch"),
        ("Tariff talks between US and EU resume in Brussels", "CNBC Top"), ("Brazil central bank surprises with hold on Selic", "Yahoo Finance"),
        ("Bank holiday: markets closed in London on Monday", "BBC Business"), ("India Sensex hits new high on foreign inflows", "MarketWatch"),
    ]
    out = []
    for i, (t, s) in enumerate(heads):
        out.append(_decorate({"title": t, "link": "#", "source": s, "time": now - i * 1500 - 300, "summary": "Demo headline (synthetic, not real news).", "image": _placeholder(t, t)}))
    return {"ok": True, "demo": True, "items": out, "errors": []}


# ====================================================================== aircraft
AIRPORTS = {"JFK": (40.64, -73.78), "LAX": (33.94, -118.41), "ORD": (41.98, -87.9), "ATL": (33.64, -84.43), "MIA": (25.8, -80.29), "LHR": (51.47, -0.45), "CDG": (49.0, 2.55),
            "FRA": (50.04, 8.56), "AMS": (52.31, 4.76), "LIS": (38.77, -9.13), "MAD": (40.49, -3.57), "DXB": (25.25, 55.36), "DEL": (28.56, 77.1), "SIN": (1.36, 103.99),
            "HKG": (22.31, 113.92), "PEK": (40.08, 116.58), "NRT": (35.77, 140.39), "SYD": (-33.94, 151.18), "JNB": (-26.14, 28.24), "GRU": (-23.43, -46.47), "EZE": (-34.82, -58.54),
            "MEX": (19.44, -99.07), "YYZ": (43.68, -79.63), "IST": (41.26, 28.74), "DOH": (25.27, 51.61), "ICN": (37.46, 126.44), "SFO": (37.62, -122.38), "CPT": (-33.97, 18.6)}
ROUTES = [("JFK", "LHR"), ("LAX", "NRT"), ("LHR", "DXB"), ("FRA", "SIN"), ("SFO", "HKG"), ("ATL", "CDG"), ("LIS", "GRU"), ("SYD", "SIN"), ("DXB", "SYD"), ("ORD", "FRA"),
          ("MIA", "MAD"), ("DEL", "LHR"), ("JNB", "DOH"), ("EZE", "MAD"), ("YYZ", "AMS"), ("PEK", "LAX"), ("ICN", "SFO"), ("IST", "JFK"), ("MEX", "MAD"), ("CPT", "LHR"), ("HKG", "LHR"), ("DOH", "SIN")]


def _gc_point(a, b, f):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    d = 2 * math.asin(math.sqrt(math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2))
    if d < 1e-9:
        return a[0], a[1], 0.0
    A, B = math.sin((1 - f) * d) / math.sin(d), math.sin(f * d) / math.sin(d)
    x = A * math.cos(la1) * math.cos(lo1) + B * math.cos(la2) * math.cos(lo2)
    y = A * math.cos(la1) * math.sin(lo1) + B * math.cos(la2) * math.sin(lo2)
    z = A * math.sin(la1) + B * math.sin(la2)
    lat, lon = math.atan2(z, math.hypot(x, y)), math.atan2(y, x)
    # initial heading at that point toward b
    la, lo = lat, lon
    y2 = math.sin(la2 - 0) * 0
    hy = math.sin(lo2 - lo) * math.cos(la2)
    hx = math.cos(la) * math.sin(la2) - math.sin(la) * math.cos(la2) * math.cos(lo2 - lo)
    return math.degrees(lat), math.degrees(lon), (math.degrees(math.atan2(hy, hx)) + 360) % 360


def _sim_planes(limit: int) -> list:
    rnd = random.Random(int(time.time() // 600))
    out = []
    for i in range(min(limit, 420)):
        a, b = ROUTES[i % len(ROUTES)]
        f = rnd.random()
        lat, lon, hdg = _gc_point(AIRPORTS[a], AIRPORTS[b], f)
        out.append([f"sim{i:04d}", f"{a}-{b}", round((lon + rnd.uniform(-.8, .8) + 180) % 360 - 180, 3), round(max(-90, min(90, lat + rnd.uniform(-.6, .6))), 3), 10000, 245.0, round(hdg, 1)])
    return out


def planes(demo: bool, limit: int = 1500) -> dict:
    limit = max(100, min(int(limit), 6000))
    if demo:
        return {"ok": True, "simulated": True, "source": "SIMULATED flights on major routes (demo mode)", "t": int(time.time()), "planes": _sim_planes(limit)}

    def load():
        hdr = {}
        u, p = os.environ.get("OPENSKY_USER"), os.environ.get("OPENSKY_PASS")
        if u and p:
            hdr["Authorization"] = "Basic " + base64.b64encode(f"{u}:{p}".encode()).decode()
        try:
            d = json.loads(_get("https://opensky-network.org/api/states/all", 20, hdr).decode())
            rows = []
            for s in d.get("states") or []:
                if s[8] or s[5] is None or s[6] is None:     # on the ground / no position
                    continue
                rows.append([s[0], (s[1] or "").strip(), round(s[5], 3), round(s[6], 3), round(s[7] or s[13] or 0), round(s[9] or 0, 1), round(s[10] or 0, 1)])
            return {"ok": True, "simulated": False, "source": "OpenSky Network (real ADS-B)", "t": int(d.get("time") or time.time()), "all": rows}
        except Exception as e:
            return {"ok": False, "simulated": True, "error": f"{type(e).__name__}: {e}", "source": "OpenSky unreachable: SIMULATED routes shown",
                    "t": int(time.time()), "all": None}
    d = _cached("planes", 100, load)
    if d.get("all") is None:
        return {**{k: v for k, v in d.items() if k != "all"}, "planes": _sim_planes(limit)}
    rows = d["all"]
    if len(rows) > limit:
        step = len(rows) / limit
        rows = [rows[int(i * step)] for i in range(limit)]
    return {**{k: v for k, v in d.items() if k != "all"}, "total": len(d["all"]), "planes": rows}
