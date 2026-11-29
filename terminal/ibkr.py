"""OPTIONAL: real-time (no delay) quotes, time & sales and Level-2 depth from Interactive Brokers.

Free data can't give you real-time CME futures (NQ/ES): the exchange charges for it. IBKR is
the cheapest route for a retail account:
  1. Subscribe to CME real-time data in IBKR Client Portal (Settings > Market Data Subscriptions,
     e.g. "CME Real-Time (NP, L2)" for the order book; non-professional fees are a few $/month).
  2. pip install ib_async        (maintained fork of ib_insync)
  3. Open TWS or IB Gateway, enable API (Configure > API > Settings), port 7497 = paper / 7496 = live
  4. python run.py --ibkr

The terminal then streams NQ in real time (REALTIME tab, provider IBKR) and the DOM shows the real book.
This module was written without a live IBKR connection to test against. Errors are shown in the UI.
"""
from __future__ import annotations

import asyncio
import collections
import math
import threading
import time

_SYMBOLS = {"NQ=F": ("NQ", "CME"), "ES=F": ("ES", "CME"), "YM=F": ("YM", "CBOT"), "RTY=F": ("RTY", "CME"),
            "MNQ=F": ("MNQ", "CME"), "MES=F": ("MES", "CME"), "GC=F": ("GC", "COMEX"), "CL=F": ("CL", "NYMEX")}


def _ok(x):
    return x is not None and not (isinstance(x, float) and math.isnan(x))


class IBKRDepth:
    def __init__(self, host="127.0.0.1", port=7497, client_id=17, rows=10):
        self.host, self.port, self.client_id, self.rows = host, port, client_id, rows
        self.books: dict[str, dict] = {}
        self.quotes: dict[str, dict] = {}
        self.ticks: dict[str, collections.deque] = collections.defaultdict(lambda: collections.deque(maxlen=3000))
        self.error: str | None = None
        self.connected = False
        self._subs: set[str] = set()
        self._want: set[str] = set()
        threading.Thread(target=self._run, daemon=True).start()

    # called from HTTP threads
    def depth(self, symbol: str):
        self._want.add(symbol)
        return self.books.get(symbol)

    def realtime(self, symbol: str, since: float = 0.0) -> dict:
        self._want.add(symbol)
        q = self.quotes.get(symbol)
        ticks = [t for t in list(self.ticks[symbol]) if t[0] > since]
        return {"provider": "IBKR", "connected": self.connected, "error": self.error, "quote": q,
                "ticks": ticks[-1000:], "book": self.books.get(symbol)}

    # IB event-loop thread
    def _contract(self, sym, ContFuture, Stock, Crypto):
        if sym in _SYMBOLS:
            return ContFuture(*_SYMBOLS[sym])
        if sym.endswith("-USD"):
            return Crypto(sym.split("-")[0], "PAXOS", "USD")
        return Stock(sym, "SMART", "USD")

    def _run(self):
        try:
            from ib_async import IB, ContFuture, Crypto, Stock
        except ImportError:
            try:
                from ib_insync import IB, ContFuture, Crypto, Stock
            except ImportError:
                self.error = "ib_async / ib_insync not installed: pip install ib_async"
                return
        asyncio.set_event_loop(asyncio.new_event_loop())
        ib = IB()
        try:
            ib.connect(self.host, self.port, clientId=self.client_id, timeout=8)
            self.connected = True
        except Exception as e:
            self.error = f"IBKR connect failed ({self.host}:{self.port}): {e}"
            return
        ib.reqMarketDataType(1)              # 1 = real-time (needs subscription), 3 = delayed
        live = {}
        while True:
            for sym in list(self._want - self._subs):
                self._subs.add(sym)
                try:
                    c = self._contract(sym, ContFuture, Stock, Crypto)
                    ib.qualifyContracts(c)
                    md = ib.reqMktData(c, "", False, False)
                    try:
                        dep = ib.reqMktDepth(c, numRows=self.rows)
                    except Exception as e:
                        dep, self.error = None, f"depth {sym}: {e}"
                    live[sym] = (md, dep, {"last": None, "vol": None})
                except Exception as e:
                    self.error = f"subscribe {sym}: {e}"
            now = time.time()
            for sym, (md, dep, st) in live.items():
                last = md.last if _ok(md.last) else None
                self.quotes[sym] = {"last": last, "bid": md.bid if _ok(md.bid) else None,
                                    "ask": md.ask if _ok(md.ask) else None,
                                    "bid_size": md.bidSize if _ok(md.bidSize) else None,
                                    "ask_size": md.askSize if _ok(md.askSize) else None,
                                    "volume": md.volume if _ok(md.volume) else None, "time": now}
                vol = md.volume if _ok(md.volume) else None
                if last is not None and (last != st["last"] or vol != st["vol"]):
                    size = (vol - st["vol"]) if (vol is not None and st["vol"] is not None) else (md.lastSize or 0)
                    side = 1 if (md.ask and last >= md.ask) else (-1 if (md.bid and last <= md.bid) else 0)
                    self.ticks[sym].append((now, last, float(size or 0), side))
                    st["last"], st["vol"] = last, vol
                if dep is not None:
                    self.books[sym] = {
                        "bids": [{"price": l.price, "size": l.size} for l in dep.domBids[: self.rows]],
                        "asks": [{"price": l.price, "size": l.size} for l in dep.domAsks[: self.rows]],
                        "time": now, "source": "IBKR L2"}
            ib.sleep(0.1)
