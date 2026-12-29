"""Run by GitHub Actions before building: stamps the build number + a hash of the Python part,
and creates version.json and web.zip (the files the app downloads to update itself)."""
import hashlib, json, os, sys, zipfile
from pathlib import Path
root = Path(__file__).resolve().parent.parent
h = hashlib.sha256()
files = sorted([root / "app.py", root / "requirements.txt"] + [p for p in (root / "terminal").glob("*.py") if p.name != "buildinfo.py"] + [p for p in (root / "assets").rglob("*") if p.is_file()])
for p in files:
    h.update(p.name.encode()); h.update(p.read_bytes().replace(b"\r\n", b"\n"))
pyhash, build, repo = h.hexdigest()[:16], int(os.environ.get("GITHUB_RUN_NUMBER", "1")), os.environ.get("GITHUB_REPOSITORY", "")
(root / "terminal" / "buildinfo.py").write_text(f'BUILD = {build}\nPYHASH = "{pyhash}"\nREPO = "{repo}"\n')
out = root / "out"; out.mkdir(exist_ok=True)
(out / "version.json").write_text(json.dumps({"build": build, "pyhash": pyhash}))
with zipfile.ZipFile(out / "web.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("build.json", json.dumps({"build": build}))   # the app checks that it got the right file
    for p in (root / "web").rglob("*"):
        if p.is_file():
            z.write(p, p.relative_to(root / "web").as_posix())
print("build", build, "pyhash", pyhash)
