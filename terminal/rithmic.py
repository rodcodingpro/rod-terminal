"""Rithmic login (beta). The password lives only in this process's memory while connected: it is never written
to disk, never logged and never sent anywhere except to Rithmic itself.

What this does today: tries to sign in to Rithmic with the user's own login and says clearly what happened.
It does NOT place orders. The optional package `async_rithmic` does the real network part; without it the
login is refused BEFORE anything is sent."""
import asyncio

STATE = {"connected": False, "user": "", "system": "", "kind": "", "error": ""}
_client = None
_loop = None

SYSTEMS = ["Rithmic Paper Trading", "Rithmic 01", "Rithmic 04 Colo", "Rithmic Test"]


def status():
    return dict(STATE)


def _lib():
    try:
        import async_rithmic as ar
        return ar
    except Exception:
        return None


def login(user, password, system, kind="eval"):
    global _client, _loop
    user, system = (user or "").strip(), (system or "").strip()
    if not user or not password or not system:
        return {"ok": False, "code": "missing", "error": "Fill in your username, password and system."}
    if len(user) > 80 or len(password) > 200 or len(system) > 80:
        return {"ok": False, "code": "bad", "error": "That login looks wrong. Check it and try again."}
    ar = _lib()
    if ar is None:
        return {"ok": False, "code": "no_lib", "error": "The Rithmic connection part is not included in this version yet. Nothing was sent anywhere."}
    logout()
    try:
        _loop = asyncio.new_event_loop()
        gw = getattr(getattr(ar, "Gateway", None), "TEST" if "test" in system.lower() else "CHICAGO", None)
        kw = dict(user=user, password=password, system_name=system, app_name="RodTerminal", app_version="1.0")
        if gw is not None:
            kw["gateway"] = gw
        _client = ar.RithmicClient(**kw)
        _loop.run_until_complete(asyncio.wait_for(_client.connect(), 25))
        STATE.update(connected=True, user=user, system=system, kind=kind if kind in ("eval", "funded") else "eval", error="")
        return {"ok": True, "state": status(), "note": "Connected. Orders are not enabled in this beta."}
    except asyncio.TimeoutError:
        _drop()
        return {"ok": False, "code": "timeout", "error": "Rithmic did not answer in time. Check your internet and try again."}
    except Exception as e:
        _drop()
        m = str(e).lower()
        if "permission" in m or "not allowed" in m or "conformance" in m:
            return {"ok": False, "code": "app", "error": "Rithmic did not accept this app yet. Apps must be approved by Rithmic before they can sign in."}
        if "invalid" in m or "password" in m or "user" in m or "credential" in m:
            return {"ok": False, "code": "creds", "error": "Rithmic said the username, password or system is wrong."}
        return {"ok": False, "code": "fail", "error": "Could not connect to Rithmic."}


def _drop():
    global _client, _loop
    try:
        if _client is not None and _loop is not None:
            _loop.run_until_complete(asyncio.wait_for(_client.disconnect(), 8))
    except Exception:
        pass
    _client = None
    if _loop is not None:
        try:
            _loop.close()
        except Exception:
            pass
    _loop = None
    STATE.update(connected=False, user="", system="", kind="", error="")


def logout():
    _drop()
    return {"ok": True, "state": status()}
