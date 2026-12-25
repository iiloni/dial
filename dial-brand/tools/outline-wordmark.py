#!/usr/bin/env python3
"""Dial Brand Package — Outlined Manrope 800 Wordmark Verification (fontTools)."""
from pathlib import Path

FONT_PATH = Path(__file__).resolve().parent.parent / "wordmarks" / "source" / "Manrope-wght.ttf"

def main() -> None:
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont
    from fontTools.pens.svgPathPen import SVGPathPen
    inst = instantiateVariableFont(TTFont(str(FONT_PATH)), {"wght": 800})
    cmap, gs = inst.getBestCmap(), inst.getGlyphSet()
    for ch in "Dial":
        pen = SVGPathPen(gs)
        gs[cmap[ord(ch)]].draw(pen)
        print(ch, len(pen.getCommands()))

if __name__ == "__main__":
    main()
