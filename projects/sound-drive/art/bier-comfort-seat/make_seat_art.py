#!/usr/bin/env python3
"""make_seat_art.py - renders Bier Comfort's seat (seat.html, our own drawing: a sport seat seen from the side, facing
left) into apps/scaune_calde_ro/seat_art.js: one picture per state, as PNG in base64.

States: idle; all (the whole seat lit: forward / back and height); tilt (the cushion); back (backrest and headrest);
head (the headrest). Rendered by headless Chrome at SCALE times the part (x 160-680) of the 760 x 266 box the Move page gives the seat (the
app resamples to the screen's own scale), background the Bier card colour (#1c1c1e): the screen draws pictures opaque.

  python3 projects/sound-drive/art/bier-comfort-seat/make_seat_art.py
"""
import base64, io, os, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'apps', 'scaune_calde_ro', 'seat_art.js')
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
X, W, H, SCALE = 160, 520, 266, 1.25          # the part of the 760 x 266 box rendered: x 160-680
STATES = ['idle', 'all', 'tilt', 'back', 'head']


def render(state, tmp):
    png = os.path.join(tmp, state + '.png')
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=%s' % SCALE,
                    '--window-size=%d,%d' % (W, H), '--screenshot=' + png, 'file://' + os.path.join(HERE, 'seat.html') + '#' + state],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    data = open(png, 'rb').read()
    try:
        from PIL import Image                 # RGB only and optimised: about a third smaller
        im = Image.open(io.BytesIO(data)).convert('RGB')
        buf = io.BytesIO(); im.save(buf, 'PNG', optimize=True); data = buf.getvalue()
    except ImportError:
        pass
    return data


def main():
    with tempfile.TemporaryDirectory() as tmp:
        pics = {s: render(s, tmp) for s in STATES}
    lines = ["'use strict';",
             '// seat_art.js - made by projects/sound-drive/art/bier-comfort-seat/make_seat_art.py from seat.html; do not edit.',
             '// Bier Comfort\'s seat (our own drawing), one PNG per state, rendered at %s x; it covers x %d-%d of the 760 x 266 box.' % (SCALE, X, X + W),
             'module.exports = {', '    scale: %s, x: %d, bw: %d, bh: %d, w: %d, h: %d,' % (SCALE, X, W, H, round(W * SCALE), round(H * SCALE)), '    png: {']
    for s in STATES:
        lines.append("        %s: '%s'," % (s, base64.b64encode(pics[s]).decode('ascii')))
    lines += ['    },', '};', '']
    open(OUT, 'w', newline='\n').write('\n'.join(lines))
    print('seat_art.js: ' + ', '.join('%s %d KB' % (s, len(pics[s]) // 1024) for s in STATES))


if __name__ == '__main__':
    sys.exit(main())
