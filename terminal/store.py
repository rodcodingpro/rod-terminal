"""Small per-user storage in SQLite (rod.db), so the paper account survives a change of browser / launcher."""
from __future__ import annotations
import json
import sqlite3
import threading
import time
from pathlib import Path

from .auth import data_dir

MAX_BYTES = 2_000_000


class Store:
    def __init__(self, path: str | Path | None = None):
        self.path = str(path or (data_dir() / "rod.db"))
        self.lock = threading.Lock()
        with self.lock:
            db = sqlite3.connect(self.path, timeout=10)
            db.execute("CREATE TABLE IF NOT EXISTS kv(owner TEXT, k TEXT, v TEXT, updated REAL, PRIMARY KEY(owner, k))")
            db.commit(); db.close()

    def get(self, owner: str, key: str):
        with self.lock:
            db = sqlite3.connect(self.path, timeout=10)
            r = db.execute("SELECT v FROM kv WHERE owner=? AND k=?", (owner, key)).fetchone(); db.close()
        return json.loads(r[0]) if r else None

    def put(self, owner: str, key: str, value) -> None:
        raw = json.dumps(value)
        if len(raw) > MAX_BYTES:
            raise ValueError("too big")
        with self.lock:
            db = sqlite3.connect(self.path, timeout=10)
            db.execute("INSERT INTO kv(owner,k,v,updated) VALUES(?,?,?,?) ON CONFLICT(owner,k) DO UPDATE SET v=excluded.v, updated=excluded.updated", (owner, key, raw, time.time()))
            db.commit(); db.close()
