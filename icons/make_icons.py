#!/usr/bin/env python3
"""The Bier apps' icons: a graphite tile with three slanted stripes and a white mark, 140 x 140 PNG with a
transparent border (AGENTS.md). Needs Pillow. From the repo root: python3 icons/make_icons.py"""
import math, os
from PIL import Image, ImageDraw

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SIZE, K = 140, 8                       # drawn K times larger, then scaled down for smooth edges
LIGHT, DARK, RED, WHITE, TILE = '#5fb4ff', '#1c69d4', '#e2001a', '#ffffff', '#1c1c1e'
MARK = 0.9                             # the mark's size on the tile, around the centre


class Pen:
    def __init__(self):
        self.img = Image.new('RGBA', (SIZE * K, SIZE * K), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)

    def pt(self, p, mark=True):
        s = MARK if mark else 1
        return ((70 + (p[0] - 70) * s) * K, (70 + (p[1] - 70) * s) * K)

    def dot(self, x, y, r, c, mark=True):
        cx, cy = self.pt((x, y), mark)
        r *= K * (MARK if mark else 1)
        self.d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=c)

    def line(self, pts, c, w=6):
        """A path with round ends and joints: a dot at every step along it."""
        for a, b in zip(pts, pts[1:]):
            n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) * 4))
            for i in range(n + 1):
                self.dot(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, w / 2, c)

    def poly(self, pts, c, mark=True):
        self.d.polygon([self.pt(p, mark) for p in pts], fill=c)


def quad(a, c, b, n=24):
    return [tuple((1 - t) ** 2 * a[i] + 2 * (1 - t) * t * c[i] + t * t * b[i] for i in (0, 1))
            for t in (k / n for k in range(n + 1))]


def cubic(a, c1, c2, b, n=32):
    return [tuple((1 - t) ** 3 * a[i] + 3 * (1 - t) ** 2 * t * c1[i] + 3 * (1 - t) * t * t * c2[i] + t ** 3 * b[i]
                  for i in (0, 1)) for t in (k / n for k in range(n + 1))]


def arc(cx, cy, r, a0, a1, n=48):
    """Degrees, clockwise from 3 o'clock (y down)."""
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * k / n)),
             cy + r * math.sin(math.radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]


def cockpit(p):
    p.line(arc(70, 71, 30, 150, 390), WHITE)
    p.line([(70, 71), (87, 54)], RED)
    p.dot(70, 71, 6, WHITE)
    p.line([(52, 93), (88, 93)], LIGHT, 5)


def bier_map(p):
    left = cubic((70, 98), (56, 82), (47, 72), (47, 61))
    right = cubic((93, 61), (93, 72), (84, 82), (70, 98))
    p.poly(left + arc(70, 61, 23, 180, 360) + right, WHITE)
    p.dot(70, 61, 8, RED)


def route(p):
    p.line([(52, 96), (52, 70)] + quad((52, 70), (52, 57), (65, 57)) + [(90, 57)], WHITE, 8)
    p.line([(78, 43), (93, 57), (78, 71)], WHITE, 8)
    p.dot(52, 96, 5, RED)


def view(p):
    eye = quad((43, 70), (70, 40), (97, 70)) + quad((97, 70), (70, 100), (43, 70))
    p.line(eye, WHITE)
    p.dot(70, 70, 11, LIGHT)
    p.dot(70, 70, 4, WHITE)
    p.line([(52, 42), (40, 46)], RED, 5)
    p.line([(88, 42), (100, 46)], RED, 5)


def heat(p):
    p.line([(52, 46), (59, 80), (85, 80)], WHITE, 8)
    p.line([(59, 80), (54, 96)], WHITE, 8)
    for x in (75, 91):
        p.line(quad((x, 44), (x - 8, 52), (x, 59)) + quad((x, 59), (x + 8, 66), (x, 72)), RED, 5)


def icon(draw):
    p = Pen()
    p.d.rounded_rectangle([12 * K, 12 * K, 128 * K, 128 * K], radius=28 * K, fill=TILE)
    for x, c in ((80, LIGHT), (92, DARK), (104, RED)):
        p.poly([(x, 120), (x + 6, 108), (x + 14, 108), (x + 8, 120)], c, mark=False)
    draw(p)
    return p.img.resize((SIZE, SIZE), Image.LANCZOS)


ICONS = {
    'projects/cockpit-plus/apps/id7_cockpit_plus/icon.png': cockpit,
    'projects/maps-on-cluster/apps/robertn_waze_cluster/package/rhmiData/variantGroups/Common/images/'
    'robertn_waze_cluster_icon.png': bier_map,
    'projects/sound-drive/apps/waze_eta_ro/icon.png': route,
    'projects/side-view/apps/amn_sideview/icon.png': view,
    'projects/sound-drive/apps/scaune_calde_ro/icon.png': heat,
}

if __name__ == '__main__':
    for path, draw in ICONS.items():
        icon(draw).save(os.path.join(ROOT, path), optimize=True)
        print(path)
