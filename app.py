"""Rod Terminal desktop app (free): the terminal in its own native window, no browser.

    python app.py            # live Yahoo data
    python app.py --demo     # synthetic data
    python app.py --ibkr     # + IBKR real-time

Uses pywebview (Microsoft Edge WebView2 on Windows, already part of Windows 10/11).
Build a standalone RodTerminal.exe with BUILD_APP.bat.
"""
import argparse
import multiprocessing
import os
import socket
import sys
import threading
import time

try:
    import webview
except Exception:
    webview = None


def data_path():
    d = os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "RodTerminal")
    os.makedirs(d, exist_ok=True)
    return d


def log(*a):
    """Write to %APPDATA%\\RodTerminal\\app.log (the windowed .exe has no console)."""
    try:
        with open(os.path.join(data_path(), "app.log"), "a", encoding="utf-8") as f:
            f.write(time.strftime("%H:%M:%S ") + " ".join(str(x) for x in a) + "\n")
    except Exception:
        pass


if sys.stdout is None or sys.stderr is None:      # windowed exe: give prints somewhere to go
    try:
        _lf = open(os.path.join(data_path(), "app.log"), "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stdout or _lf
        sys.stderr = sys.stderr or _lf
    except Exception:
        pass


def free_port(preferred=8765):
    for port in (preferred, 0):
        with socket.socket() as s:
            try:
                s.bind(("127.0.0.1", port))
                return s.getsockname()[1]
            except OSError:
                continue


def kill_stale():
    """Windows: close any old copy of Rod Terminal (and its WebView2 helpers) that is still alive in the
    background. A stuck old copy is what made the next start hang."""
    if sys.platform != "win32" or not getattr(sys, "frozen", False):
        return
    try:
        import subprocess
        r = subprocess.run(["taskkill", "/F", "/T", "/IM", os.path.basename(sys.executable), "/FI", f"PID ne {os.getpid()}"],
                           capture_output=True, timeout=10, creationflags=0x08000000)
        log("cleanup of old copies:", (r.stdout or b"").decode("cp1252", "ignore").strip()[:200])
    except BaseException as e:
        log("cleanup skipped:", repr(e))


def hard_exit(delay=0.0):
    """Leave for real. Nothing (a stuck thread, a helper process) may keep the app alive after the window is closed."""
    def _x():
        time.sleep(delay)
        log("exit")
        os._exit(0)
    threading.Thread(target=_x, daemon=True).start()


def wait_port(port, seconds=20):
    t = time.time()
    while time.time() - t < seconds:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.15)
    return False


class Api:
    """Functions the web page can call through window.pywebview.api."""
    def __init__(self):
        # underscore names are NOT scanned by pywebview. A public attribute holding the Window object makes
        # pywebview walk the whole native window on the UI thread, which freezes the app ("not responding").
        self._window = None
        self._port = None
        self._full = None                         # the second full window

    def popout(self, ws, x=None, y=None):
        """Open a workspace (MARKET, QUANT, ORDER FLOW, WORLD...) in its own window on another monitor."""
        try:
            names = {"futures": "MARKET", "quant": "QUANT", "flow": "ORDER FLOW", "world": "WORLD"}
            ws, full = "".join(c for c in str(ws) if c.isalnum() or c in "_-")[:40], ws == "full"
            if full and self._full is not None:            # already open: bring it to the front
                try:
                    self._full.restore()
                    self._full.maximize()
                    return True
                except Exception:
                    self._full = None
            scr = None
            try:
                scrs = list(webview.screens)
            except Exception:
                scrs = []
            if x is not None and y is not None:
                for s in scrs:
                    if s.x <= x < s.x + s.width and s.y <= y < s.y + s.height:
                        scr = s
                        break
            if scr is None and scrs:                      # no drop point: use a monitor that is not the main window's
                mx = (self._window.x or 0) + 50 if self._window else 0
                my = (self._window.y or 0) + 50 if self._window else 0
                other = [s for s in scrs if not (s.x <= mx < s.x + s.width and s.y <= my < s.y + s.height)]
                scr = (other or scrs)[0]
            px, py, pw, ph = (scr.x + 60, scr.y + 60, max(900, min(1500, scr.width - 120)), max(600, min(900, scr.height - 160))) if scr else (None, None, 1400, 850)
            w = webview.create_window("Rod Terminal 2" if full else "Rod · " + names.get(ws, "WORKSPACE"),
                                      f"http://127.0.0.1:{self._port}/?" + ("full=1" if full else f"pop=1&ws={ws}"),
                                      x=px, y=py, width=pw, height=ph, min_size=(800, 500), background_color="#05070a", js_api=self)

            def _max():
                try:
                    w.maximize()
                except Exception as e:
                    log("maximize failed:", repr(e))
                threading.Thread(target=set_window_icon, args=("Rod",), daemon=True).start()
            w.events.shown += _max
            if full:
                self._full = w

                def _gone():
                    self._full = None
                w.events.closed += _gone
            return True
        except BaseException as e:
            log("popout failed:", repr(e))
            return False

    def fullscreen(self):
        try:
            w = webview.active_window() or self._window
        except Exception:
            w = self._window
        w.toggle_fullscreen()

    def save_text(self, name, text):
        path = os.path.join(os.path.expanduser("~"), "Documents", name)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)
        return path


BASE = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
ICON = os.path.join(BASE, "assets", "icon.ico")


def windows_taskbar_id():
    """Tell Windows this is its own app (not 'python'), so the taskbar shows our icon."""
    if sys.platform == "win32":
        try:
            import ctypes
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("Rod.Terminal")
        except Exception:
            pass


def set_window_icon(title):
    """Put the Rod icon on the window and the taskbar. Finds our window by process id (the title changes)."""
    if sys.platform != "win32" or not os.path.exists(ICON):
        return
    try:
        import ctypes, time
        from ctypes import wintypes
        u = ctypes.windll.user32
        u.LoadImageW.restype = ctypes.c_void_p
        u.SendMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p]
        pid = os.getpid()
        found = []
        CB = ctypes.WINFUNCTYPE(ctypes.c_bool, wintypes.HWND, wintypes.LPARAM)
        def cb(h, _):
            p = wintypes.DWORD()
            u.GetWindowThreadProcessId(h, ctypes.byref(p))
            if p.value == pid and u.IsWindowVisible(h) and not u.GetWindow(h, 4):
                n = u.GetWindowTextLengthW(h)
                if n:
                    found.append(h)
            return True
        big = small = None
        for _ in range(8):                       # retry a few times: the window is created late
            found.clear()
            u.EnumWindows(CB(cb), 0)
            if found:
                if big is None:
                    big = u.LoadImageW(None, ICON, 1, 256, 256, 0x10)
                    small = u.LoadImageW(None, ICON, 1, 32, 32, 0x10)
                for h in found:
                    u.SendMessageW(h, 0x80, 1, big)     # ICON_BIG (taskbar / alt-tab)
                    u.SendMessageW(h, 0x80, 0, small)   # ICON_SMALL (title bar)
            time.sleep(1.5)
    except Exception:
        pass


def refresh_saved_icon():
    """After an update with a new logo, Windows keeps showing its saved copy of the old icon on the shortcuts.
    Tell it to read the icon again. Runs once per new icon (installed Windows app only)."""
    if sys.platform != "win32" or not getattr(sys, "frozen", False) or not os.path.exists(ICON):
        return
    try:
        import ctypes, hashlib, subprocess
        with open(ICON, "rb") as f:
            tag = hashlib.sha256(f.read()).hexdigest()[:16]
        mark = os.path.join(data_path(), "icon.txt")
        if os.path.exists(mark):
            with open(mark, encoding="utf-8") as f:
                if f.read().strip() == tag:
                    return
        from ctypes import wintypes
        # 1) Windows' own icon refresh tool (hidden, closes nothing)
        tool = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "ie4uinit.exe")
        if os.path.exists(tool):
            subprocess.run([tool, "-show"], creationflags=0x08000000, timeout=20)
        # 2) tell the desktop and the taskbar that our shortcuts changed, then reload all icons
        shell = ctypes.windll.shell32
        buf = ctypes.create_unicode_buffer(wintypes.MAX_PATH)
        shell.SHGetFolderPathW(None, 0x10, None, 0, buf)                 # the real Desktop (also inside OneDrive)
        pins = os.path.join(os.environ.get("APPDATA", ""), r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")
        notify = shell.SHChangeNotify
        notify.argtypes = [ctypes.c_long, ctypes.c_uint, ctypes.c_void_p, ctypes.c_void_p]
        notify.restype = None
        for path in [os.path.join(d, "Rod Terminal.lnk") for d in (buf.value, pins) if d] + [sys.executable]:
            if os.path.exists(path):
                notify(0x2000, 0x0005, ctypes.cast(ctypes.c_wchar_p(path), ctypes.c_void_p), None)   # SHCNE_UPDATEITEM
        notify(0x08000000, 0x1000, None, None)                           # SHCNE_ASSOCCHANGED
        with open(mark, "w", encoding="utf-8") as f:
            f.write(tag)
        log("asked Windows to reload the app icon")
    except Exception as e:
        log("icon refresh failed:", repr(e))


def loading_html():
    """Empty dark page (same colour as the app) while the data server starts. The nice loading screen
    is the one inside the app. Text only shows if something goes wrong."""
    return ('<html><body style="margin:0;background:#05070a;color:#d8dee9;font-family:Segoe UI,Arial,sans-serif;'
            'display:flex;align-items:center;justify-content:center;height:100vh">'
            '<div id=m style="opacity:.7;letter-spacing:.1em;font-size:14px;text-align:center;padding:20px"></div></body></html>')


def set_native_icon(win):
    """Windows (WinForms): give the Form the Rod icon directly. Also works when the .ico has PNG sizes."""
    if sys.platform != "win32" or not os.path.exists(ICON):
        return
    try:
        import System.Drawing as D
        f = win.native
        ic = D.Icon(ICON)
        def put():
            f.Icon = ic
        if getattr(f, "InvokeRequired", False):
            from System import Action
            f.Invoke(Action(put))
        else:
            put()
    except Exception:
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--demo", action="store_true")
    ap.add_argument("--ibkr", action="store_true")
    a = ap.parse_args()
    t0 = time.time()
    log("---- start", time.strftime("%Y-%m-%d"), "frozen" if getattr(sys, "frozen", False) else "dev")
    sys.setswitchinterval(0.002)                     # the data server shares this process: keep the window snappy
    kill_stale()
    port = free_port()
    windows_taskbar_id()
    api = Api()
    api._port = port
    # The window opens AT ONCE (with an empty dark page), so Windows never says "not responding".
    win = webview.create_window("Rod Terminal", html=loading_html(), width=1600, height=950,
                                min_size=(1100, 700), maximized=True, background_color="#05070a", js_api=api)
    api._window = win
    state = {"up": False, "err": ""}

    def start_server():
        try:
            t = time.time()
            from terminal.server import serve
            log(f"server modules loaded in {time.time() - t:.1f}s")
            httpd, _ = serve(port, a.demo, a.ibkr, login=True)
            state["up"] = True
            try:
                from terminal import updater
                updater.start()
            except BaseException:
                pass
            log(f"server listening on {port} after {time.time() - t0:.1f}s")
            httpd.serve_forever()
        except BaseException:
            import traceback
            state["err"] = traceback.format_exc()
            log("SERVER FAILED:\n" + state["err"])

    def go():
        threading.Thread(target=start_server, daemon=True).start()
        t = time.time()
        while not state["up"] and not state["err"] and time.time() - t < 120:
            time.sleep(0.1)
        up = state["up"] and wait_port(port, 10)
        if up:
            for _ in range(5):
                try:
                    win.load_url(f"http://127.0.0.1:{port}")
                    log(f"loaded the app page after {time.time() - t0:.1f}s")
                    break
                except BaseException as e:
                    log("load_url failed:", repr(e))
                    time.sleep(1)
        else:
            try:
                win.evaluate_js("document.getElementById('m').textContent='The data server did not start. Details: %APPDATA%\\\\RodTerminal\\\\app.log'")
            except Exception:
                pass

    def shown():
        log(f"window shown after {time.time() - t0:.1f}s")
        threading.Thread(target=set_window_icon, args=("Rod",), daemon=True).start()
        threading.Thread(target=set_native_icon, args=(win,), daemon=True).start()
        threading.Thread(target=refresh_saved_icon, daemon=True).start()

    data_dir = os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "RodTerminal")
    os.makedirs(data_dir, exist_ok=True)
    # private_mode=False + storage_path keep your drawings and indicators between sessions
    win.events.shown += shown

    def _closed():
        log("main window closed")
        hard_exit(2.5)                               # safety net: the process always ends, even if cleanup hangs
        for w in list(webview.windows):
            try:
                w.destroy()
            except Exception:
                pass
    win.events.closed += _closed
    webview.start(go, private_mode=False, storage_path=data_dir, icon=ICON)
    hard_exit()
    time.sleep(3)


if __name__ == "__main__":
    multiprocessing.freeze_support()
    main()
