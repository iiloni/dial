#!/usr/bin/env python3
"""Dial Brand Package — Channel & Raster Derivation Pipeline."""
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SIZES = [16, 24, 32, 48, 64, 128, 192, 512, 1024]
CHANNELS = ["stable", "preview", "dev"]

def select_src(ch: str, sz: int) -> Path:
    if sz <= 24: return ROOT / ch / f"dial-favicon-{ch}.svg"
    if sz <= 48: return ROOT / ch / f"dial-icon-{ch}-small.svg"
    return ROOT / ch / f"dial-icon-{ch}.svg"

def main() -> None:
    for ch in CHANNELS:
        for sz in SIZES:
            out = ROOT / "validation" / "sizes" / f"{ch}-{sz}.png"
            out.parent.mkdir(parents=True, exist_ok=True)
            subprocess.run(["resvg", "--width", str(sz), "--height", str(sz), str(select_src(ch, sz)), str(out)], check=True)

if __name__ == "__main__":
    main()
