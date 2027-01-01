"""Fails the build if any file in the Mac app needs a newer macOS than promised.

    python installer/checkmac.py dist/RodTerminal 11
"""
import os
import re
import subprocess
import sys

MAGIC = {b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe", b"\xca\xfe\xba\xbe", b"\xca\xfe\xba\xbf"}


def needs(path):
    """Newest macOS version the file asks for, as (major, minor), or None if it is not a Mac program file."""
    with open(path, "rb") as f:
        if f.read(4) not in MAGIC:
            return None
    out = subprocess.run(["otool", "-l", path], capture_output=True, text=True).stdout
    found = re.findall(r"LC_BUILD_VERSION.*?minos (\d+)\.(\d+)", out, re.S)
    found += re.findall(r"LC_VERSION_MIN_MACOSX.*?version (\d+)\.(\d+)", out, re.S)
    return max(((int(a), int(b)) for a, b in found), default=None)


if __name__ == "__main__":
    root, limit = sys.argv[1], int(sys.argv[2])
    seen, bad = 0, []
    for d, _, names in os.walk(root):
        for n in names:
            p = os.path.join(d, n)
            v = None if os.path.islink(p) else needs(p)
            if v:
                seen += 1
                if v[0] > limit:
                    bad.append((v, os.path.relpath(p, root)))
    for v, p in sorted(bad, reverse=True):
        print(f"needs macOS {v[0]}.{v[1]}: {p}")
    print(f"{seen} program files checked, {len(bad)} need more than macOS {limit}")
    sys.exit(1 if bad or not seen else 0)