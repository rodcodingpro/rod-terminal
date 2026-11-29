"""Quant Terminal launcher.

    python run.py            # real data via yfinance, opens your browser
    python run.py --demo     # synthetic data (works offline)
    python run.py --ibkr     # + Level-2 DOM from Interactive Brokers TWS (optional)
"""
import argparse
import os
import subprocess
import sys
import threading
import webbrowser

from terminal.server import serve

def app_window(url):
    """Open the terminal in its own maximized app window (Edge/Chrome 'app mode': no tabs, no address bar).
    Returns the browser process, or None if no Edge/Chrome was found."""
    pf = [os.environ.get("ProgramFiles", r"C:\Program Files"), os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
          os.environ.get("LOCALAPPDATA", "")]
    cands = [os.path.join(b, *r) for r in (("Microsoft", "Edge", "Application", "msedge.exe"),
                                           ("Google", "Chrome", "Application", "chrome.exe")) for b in pf if b]
    prof = os.path.join(os.environ.get("APPDATA", os.path.expanduser("~")), "RodTerminal", "window")
    for exe in cands:
        if os.path.exists(exe):
            return subprocess.Popen([exe, f"--app={url}", "--start-maximized", f"--user-data-dir={prof}",
                                     "--no-first-run", "--no-default-browser-check"])
    return None


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="Rod Terminal")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--demo", action="store_true", help="use synthetic data")
    ap.add_argument("--ibkr", action="store_true", help="Level-2 depth from IBKR TWS/Gateway")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--no-login", action="store_true", help="skip the log-in screen")
    ap.add_argument("--window", action="store_true", help="own app window (no tabs), closes the server when closed")
    a = ap.parse_args()
    httpd, md = serve(a.port, a.demo, a.ibkr, login=not a.no_login)
    url = f"http://127.0.0.1:{a.port}"
    print(f"\n  ROD TERMINAL running at {url}   ({'DEMO data' if md.demo else 'live Yahoo Finance data'})")
    print("  Press Ctrl+C to stop.\n")
    if a.window:
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        proc = app_window(url)
        if proc is None:
            webbrowser.open(url)
            threading.Event().wait()
        proc.wait()
        sys.exit(0)
    if not a.no_browser:
        threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("bye")
