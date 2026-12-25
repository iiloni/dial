#!/usr/bin/env python3
"""Dial Brand Package — SHA-256 Manifest Integrity Validator."""
import hashlib, json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def main() -> None:
    manifest = json.loads((ROOT / "package-manifest.json").read_text(encoding="utf-8"))
    bad = 0
    for item in manifest["entries"]:
        p = ROOT / item["path"]
        if not p.exists() or hashlib.sha256(p.read_bytes()).hexdigest() != item["sha256"]:
            print("MISMATCH:", item["path"])
            bad += 1
    raise SystemExit(1 if bad else 0)

if __name__ == "__main__":
    main()
