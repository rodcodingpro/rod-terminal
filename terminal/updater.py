"""Automatic updates. On start (installed Windows app only) it asks GitHub if there is a newer build:
 - only the web UI changed  -> downloads web.zip, uses it right away (no reinstall, a few seconds)
 - the Python part changed   -> downloads the installer and installs it silently, then reopens the app
Everything fails silently (no internet = the app just opens normally)."""
import json, os, shutil, subprocess, sys, tempfile, threading, time, urllib.request, zipfile
from pathlib import Path
from . import buildinfo

STATE = {"kind": "", "ready": False, "build": buildinfo.BUILD}
DATA = Path(os.environ.get("APPDATA", str(Path.home()))) / "RodTerminal" / "web_update"


def _log(*a):
    try:
        with open(DATA.parent / "app.log", "a", encoding="utf-8") as f:
            f.write(time.strftime("%H:%M:%S ") + "[update] " + " ".join(str(x) for x in a) + "\n")
    except Exception:
        pass


def pick_web(default: Path) -> Path:
    """Folder the server should serve: a newer downloaded UI if it matches this exact Python build."""
    try:
        cur = json.loads((DATA / "current.json").read_text())
        p = DATA / cur["dir"]
        if cur.get("pyhash") == buildinfo.PYHASH and cur.get("build", 0) > buildinfo.BUILD and (p / "index.html").is_file():
            return p
    except Exception:
        pass
    return default


def _get(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": "RodTerminal-updater"})
    return urllib.request.urlopen(req, timeout=timeout)


def _check():
    base = f"https://github.com/{buildinfo.REPO}/releases/download/app-latest/"
    with _get(base + "version.json") as r:
        v = json.loads(r.read().decode())
    _log("local", buildinfo.BUILD, buildinfo.PYHASH[:8], "remote", v.get("build"), str(v.get("pyhash"))[:8])
    if v.get("pyhash") != buildinfo.PYHASH:
        tmp = Path(tempfile.gettempdir()) / "RodTerminal-Update.exe"
        with _get(base + "RodTerminal-Setup.exe", 600) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f)
        if tmp.stat().st_size < 5_000_000:
            raise RuntimeError("installer download too small")
        STATE.update(kind="app", ready=True, build=v.get("build"))
        _log("installer downloaded, installing in 12 s")
        time.sleep(12)                                   # lets the page show "updating, will restart"
        flags = 0x00000008 | 0x00000200                   # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
        subprocess.Popen([str(tmp), "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/CLOSEAPPLICATIONS"], creationflags=flags, close_fds=True)
        time.sleep(1.5)
        os._exit(0)
    elif int(v.get("build", 0)) > buildinfo.BUILD:
        cur = {}
        try:
            cur = json.loads((DATA / "current.json").read_text())
        except Exception:
            pass
        if cur.get("build", 0) >= int(v["build"]) and cur.get("pyhash") == buildinfo.PYHASH:
            return                                        # already downloaded earlier and in use
        DATA.mkdir(parents=True, exist_ok=True)
        zp, d = DATA / "web.zip", DATA / f"web_{v['build']}"
        with _get(base + "web.zip", 120) as r, open(zp, "wb") as f:
            shutil.copyfileobj(r, f)
        shutil.rmtree(d, ignore_errors=True)
        with zipfile.ZipFile(zp) as z:
            for n in z.namelist():                        # refuse paths that try to leave the folder
                if n.startswith(("/", "\\")) or ".." in Path(n).parts:
                    raise RuntimeError("bad zip")
            z.extractall(d)
        if not (d / "index.html").is_file():
            raise RuntimeError("web.zip has no index.html")
        (DATA / "current.json").write_text(json.dumps({"dir": d.name, "build": int(v["build"]), "pyhash": buildinfo.PYHASH}))
        from . import server
        server.WEB = d
        STATE.update(kind="web", ready=True, build=int(v["build"]))
        _log("web UI updated to build", v["build"])
        for old in DATA.glob("web_*"):
            if old != d:
                shutil.rmtree(old, ignore_errors=True)


def start():
    if not getattr(sys, "frozen", False) or sys.platform != "win32" or buildinfo.PYHASH == "dev" or not buildinfo.REPO:
        return

    def run():
        time.sleep(6)
        try:
            _check()
        except Exception as e:
            _log("check failed:", repr(e))
    threading.Thread(target=run, daemon=True).start()
