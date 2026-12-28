"""Accounts for Rod Terminal: sign up, e-mail check code, log in, reset password.

Everything is stored in a local SQLite file (rod.db, in your user data folder). Passwords are never
stored: only a salted PBKDF2 hash. E-mails are sent through YOUR mail account (SMTP), set once in
mail.json (see README). Without it the code is shown on screen ("dev mode") so you are never locked out.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import smtplib
import sqlite3
import ssl
import threading
import time
from email.message import EmailMessage
from pathlib import Path

CODE_TTL = 15 * 60
SESSION_TTL = 30 * 24 * 3600
# Google sign-in: the app's public client ID (not a secret). mail.json or ROD_GOOGLE_CLIENT_ID can override it.
GOOGLE_CLIENT_ID = ""
GOOGLE_PORT = 8765          # the address registered at Google is http://127.0.0.1:8765/google
GOOGLE_TTL = 5 * 60
EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")


def data_dir() -> Path:
    base = os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), ".config")
    p = Path(base) / "RodTerminal"
    p.mkdir(parents=True, exist_ok=True)
    return p


class AuthError(Exception):
    pass


class Auth:
    def __init__(self, path: str | Path | None = None, mail_cfg: dict | None = None):
        self.path = str(path or (data_dir() / "rod.db"))
        self.lock = threading.Lock()
        self.fails: dict[str, list[float]] = {}
        self.flows: dict[str, dict] = {}          # Google sign-ins waiting for the browser
        self.mail_cfg = mail_cfg
        db = self._db()
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, salt TEXT, pw TEXT, verified INTEGER DEFAULT 0, created REAL);
            CREATE TABLE IF NOT EXISTS codes(email TEXT, purpose TEXT, hash TEXT, expires REAL, tries INTEGER DEFAULT 0, PRIMARY KEY(email, purpose));
            CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, email TEXT, expires REAL);""")
        for col in ("name TEXT DEFAULT ''", "phone TEXT DEFAULT ''", "avatar TEXT DEFAULT ''", "provider TEXT DEFAULT 'password'"):
            try:
                db.execute("ALTER TABLE users ADD COLUMN " + col)
            except sqlite3.OperationalError:
                pass
        db.commit(); db.close()

    def _db(self):
        return sqlite3.connect(self.path, timeout=10)

    # ------------------------------------------------------------ helpers
    @staticmethod
    def _hash(pw: str, salt: str) -> str:
        return hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), 200_000).hex()

    @staticmethod
    def _norm(email: str) -> str:
        e = (email or "").strip().lower()
        if not EMAIL_RE.match(e):
            raise AuthError("Please write a valid e-mail.")
        return e

    @staticmethod
    def _pw(pw: str) -> str:
        if not pw or len(pw) < 8:
            raise AuthError("Password needs at least 8 characters.")
        if len(pw) > 200:
            raise AuthError("Password is too long.")
        return pw

    def _mail_settings(self):
        if self.mail_cfg is not None:
            return self.mail_cfg
        cfg = {}
        f = data_dir() / "mail.json"
        if f.exists():
            try:
                cfg = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                cfg = {}
        for k in ("host", "port", "user", "password", "from"):
            v = os.environ.get("ROD_SMTP_" + k.upper())
            if v:
                cfg[k] = v
        return cfg if cfg.get("host") and cfg.get("user") and cfg.get("password") else {}

    def _send(self, email: str, code: str, purpose: str) -> dict:
        """Returns {'sent': True} or {'sent': False, 'dev_code': code, 'why': ...} when mail is not set up."""
        cfg = self._mail_settings()
        if not cfg:
            return {"sent": False, "dev_code": code, "why": "E-mail sending is not set up yet (see README, 'Send real e-mails')."}
        what = "reset your password" if purpose == "reset" else "confirm your e-mail"
        msg = EmailMessage()
        msg["Subject"] = f"Rod Terminal: your code is {code}"
        msg["From"] = cfg.get("from") or cfg["user"]
        msg["To"] = email
        msg.set_content(f"Hello,\n\nYour Rod Terminal code to {what} is:\n\n    {code}\n\n"
                        f"It works for 15 minutes. If you did not ask for it, ignore this e-mail.\n\nRod Terminal")
        try:
            port = int(cfg.get("port") or 587)
            if port == 465:
                with smtplib.SMTP_SSL(cfg["host"], port, timeout=12, context=ssl.create_default_context()) as s:
                    s.login(cfg["user"], cfg["password"]); s.send_message(msg)
            else:
                with smtplib.SMTP(cfg["host"], port, timeout=12) as s:
                    s.starttls(context=ssl.create_default_context()); s.login(cfg["user"], cfg["password"]); s.send_message(msg)
            return {"sent": True}
        except Exception as e:
            return {"sent": False, "dev_code": code, "why": f"Could not send the e-mail ({type(e).__name__}). Check mail.json."}

    def _new_code(self, email: str, purpose: str) -> dict:
        code = f"{secrets.randbelow(1_000_000):06d}"
        salt = secrets.token_hex(8)
        h = salt + ":" + hashlib.sha256((salt + code).encode()).hexdigest()
        with self.lock:
            db = self._db()
            db.execute("INSERT OR REPLACE INTO codes VALUES(?,?,?,?,0)", (email, purpose, h, time.time() + CODE_TTL))
            db.commit(); db.close()
        return self._send(email, code, purpose)

    def _check_code(self, email: str, purpose: str, code: str):
        with self.lock:
            db = self._db()
            row = db.execute("SELECT hash, expires, tries FROM codes WHERE email=? AND purpose=?", (email, purpose)).fetchone()
            if not row or row[1] < time.time():
                db.close(); raise AuthError("This code expired. Ask for a new one.")
            if row[2] >= 5:
                db.close(); raise AuthError("Too many wrong tries. Ask for a new code.")
            salt, h = row[0].split(":")
            ok = hmac.compare_digest(h, hashlib.sha256((salt + (code or "").strip()).encode()).hexdigest())
            if not ok:
                db.execute("UPDATE codes SET tries=tries+1 WHERE email=? AND purpose=?", (email, purpose))
                db.commit(); db.close(); raise AuthError("Wrong code.")
            db.execute("DELETE FROM codes WHERE email=? AND purpose=?", (email, purpose))
            db.commit(); db.close()

    def _session(self, email: str) -> str:
        tok = secrets.token_urlsafe(32)
        with self.lock:
            db = self._db()
            db.execute("DELETE FROM sessions WHERE expires<?", (time.time(),))
            db.execute("INSERT INTO sessions VALUES(?,?,?)", (tok, email, time.time() + SESSION_TTL))
            db.commit(); db.close()
        return tok

    # ------------------------------------------------------------ actions
    def signup(self, email, password):
        email, password = self._norm(email), self._pw(password)
        with self.lock:
            db = self._db()
            row = db.execute("SELECT verified FROM users WHERE email=?", (email,)).fetchone()
            if row and row[0]:
                db.close(); raise AuthError("This e-mail already has an account. Please log in.")
            salt = secrets.token_hex(16)
            db.execute("INSERT INTO users(email, salt, pw, verified, created) VALUES(?,?,?,0,?) "
                       "ON CONFLICT(email) DO UPDATE SET salt=excluded.salt, pw=excluded.pw", (email, salt, self._hash(password, salt), time.time()))
            db.commit(); db.close()
        return {"ok": True, "need_verify": True, **self._new_code(email, "verify")}

    def verify(self, email, code):
        email = self._norm(email)
        self._check_code(email, "verify", code)
        with self.lock:
            db = self._db()
            db.execute("UPDATE users SET verified=1 WHERE email=?", (email,)); db.commit(); db.close()
        return {"ok": True, "email": email}          # no auto log-in: the app sends you to the log-in screen

    def resend(self, email, purpose="verify"):
        email = self._norm(email)
        db = self._db(); row = db.execute("SELECT verified FROM users WHERE email=?", (email,)).fetchone(); db.close()
        if row and (purpose == "reset" or not row[0]):
            return {"ok": True, **self._new_code(email, "reset" if purpose == "reset" else "verify")}
        return {"ok": True, "sent": True}          # do not reveal which e-mails exist

    def login(self, email, password):
        email = self._norm(email)
        now = time.time()
        f = [t for t in self.fails.get(email, []) if now - t < 900]
        if len(f) >= 8:
            raise AuthError("Too many tries. Wait 15 minutes.")
        db = self._db(); row = db.execute("SELECT salt, pw, verified FROM users WHERE email=?", (email,)).fetchone(); db.close()
        if not row or not hmac.compare_digest(row[1], self._hash(password or "", row[0])):
            self.fails[email] = f + [now]
            raise AuthError("Wrong e-mail or password.")
        self.fails.pop(email, None)
        if not row[2]:
            return {"ok": True, "need_verify": True, **self._new_code(email, "verify")}
        return {"ok": True, "email": email, "_token": self._session(email)}

    def forgot(self, email):
        return self.resend(email, "reset")

    def reset(self, email, code, password):
        email, password = self._norm(email), self._pw(password)
        self._check_code(email, "reset", code)
        salt = secrets.token_hex(16)
        with self.lock:
            db = self._db()
            db.execute("UPDATE users SET salt=?, pw=?, verified=1 WHERE email=?", (salt, self._hash(password, salt), email))
            db.execute("DELETE FROM sessions WHERE email=?", (email,))
            db.commit(); db.close()
        return {"ok": True, "email": email}

    def me(self, token):
        if not token:
            return None
        db = self._db(); row = db.execute("SELECT email, expires FROM sessions WHERE token=?", (token,)).fetchone(); db.close()
        return row[0] if row and row[1] > time.time() else None

    # ------------------------------------------------------------ profile
    def profile(self, token):
        em = self.me(token)
        if not em:
            return None
        db = self._db(); r = db.execute("SELECT name, phone, avatar, provider, pw FROM users WHERE email=?", (em,)).fetchone(); db.close()
        return {"email": em, "name": r[0] or "", "phone": r[1] or "", "avatar": r[2] or "", "provider": r[3] or "password", "has_password": bool(r[4])}

    def update_profile(self, token, name, phone, avatar):
        em = self.me(token)
        if not em:
            raise AuthError("Please log in again.")
        name, phone = (name or "").strip(), (phone or "").strip()
        if len(name) > 60:
            raise AuthError("Name is too long (60 characters max).")
        if phone and not re.fullmatch(r"[0-9 +()\-]{5,25}", phone):
            raise AuthError("Phone: use only numbers, spaces, + ( ) -")
        if avatar and (not avatar.startswith("data:image/") or len(avatar) > 400_000):
            raise AuthError("That photo is too big. Try a smaller one.")
        with self.lock:
            db = self._db()
            db.execute("UPDATE users SET name=?, phone=?, avatar=? WHERE email=?", (name, phone, avatar or "", em))
            db.commit(); db.close()
        return {"ok": True, **self.profile(token)}

    def change_password(self, token, current, new):
        em = self.me(token)
        if not em:
            raise AuthError("Please log in again.")
        self._pw(new)
        db = self._db(); r = db.execute("SELECT salt, pw FROM users WHERE email=?", (em,)).fetchone(); db.close()
        if r[1] and not hmac.compare_digest(r[1], self._hash(current or "", r[0])):
            raise AuthError("Your current password is wrong.")
        salt = secrets.token_hex(16)
        with self.lock:
            db = self._db()
            db.execute("UPDATE users SET salt=?, pw=? WHERE email=?", (salt, self._hash(new, salt), em))
            db.commit(); db.close()
        return {"ok": True}

    # ------------------------------------------------------------ Google
    def google_client_id(self):
        cfg = {}
        f = data_dir() / "mail.json"
        if f.exists():
            try:
                cfg = json.loads(f.read_text(encoding="utf-8"))
            except Exception:
                cfg = {}
        return os.environ.get("ROD_GOOGLE_CLIENT_ID") or cfg.get("google_client_id") or GOOGLE_CLIENT_ID or None

    def google_start(self, port):
        """Opens Google in the normal browser. Returns the ticket that the app uses to ask if it is finished."""
        import urllib.parse, webbrowser
        cid = self.google_client_id()
        if not cid:
            raise AuthError("Google sign-in is not ready yet. Use your e-mail for now.")
        if port != GOOGLE_PORT:
            raise AuthError("Close every Rod Terminal window, open the app again and try Google once more.")
        now, ticket = time.time(), secrets.token_urlsafe(24)
        f = {"state": secrets.token_urlsafe(24), "nonce": secrets.token_urlsafe(24), "expires": now + GOOGLE_TTL, "email": None}
        with self.lock:
            self.flows = {k: v for k, v in self.flows.items() if v["expires"] > now}
            self.flows[ticket] = f
        url = "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
            "client_id": cid, "redirect_uri": f"http://127.0.0.1:{GOOGLE_PORT}/google", "response_type": "id_token",
            "scope": "openid email profile", "state": f["state"], "nonce": f["nonce"], "prompt": "select_account"})
        if not webbrowser.open(url):
            raise AuthError("Could not open your browser.")
        return {"ok": True, "ticket": ticket}

    def google_finish(self, state, credential):
        """Called by the page that Google sends the browser back to."""
        now = time.time()
        with self.lock:
            f = next((v for v in self.flows.values() if v["expires"] > now and hmac.compare_digest(v["state"], str(state or ""))), None)
        if not f or f["email"]:
            raise AuthError("This sign-in is too old. Go back to Rod Terminal and try again.")
        info = self._google_info(credential, f["nonce"])
        f["name"], f["email"] = (info.get("name") or "")[:60], info["email"].lower()
        return {"ok": True}

    def google_poll(self, ticket):
        with self.lock:
            f = self.flows.get(str(ticket or ""))
            if f and (f["email"] or f["expires"] <= time.time()):
                self.flows.pop(ticket)
        if not f or f["expires"] <= time.time():
            raise AuthError("Google sign-in took too long. Try again.")
        if not f["email"]:
            return {"ok": True, "waiting": True}
        email = f["email"]
        with self.lock:
            db = self._db()
            if db.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
                db.execute("UPDATE users SET verified=1 WHERE email=?", (email,))
            else:
                db.execute("INSERT INTO users(email, salt, pw, verified, created, name, provider) VALUES(?,?,?,1,?,?, 'google')",
                           (email, "00", "", time.time(), f["name"]))
            db.commit(); db.close()
        return {"ok": True, "email": email, "_token": self._session(email)}

    def _google_info(self, credential, nonce):
        import urllib.parse, urllib.request
        try:
            url = "https://oauth2.googleapis.com/tokeninfo?id_token=" + urllib.parse.quote(credential or "")
            info = json.loads(urllib.request.urlopen(url, timeout=10).read())       # Google checks the signature and the date
            part = credential.split(".")[1]
            got = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))).get("nonce")
        except Exception:
            raise AuthError("Google did not accept the sign-in. Try again.")
        if (info.get("aud") != self.google_client_id() or str(info.get("email_verified")) != "true" or not info.get("email")
                or not hmac.compare_digest(str(got or ""), nonce)):
            raise AuthError("Google sign-in could not be checked.")
        return info

    def logout(self, token):
        if token:
            with self.lock:
                db = self._db(); db.execute("DELETE FROM sessions WHERE token=?", (token,)); db.commit(); db.close()
        return {"ok": True}
