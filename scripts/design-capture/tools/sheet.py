"""(선택 도구) 스크린샷 여러 장을 한 장에 모은 접촉 시트를 만들어요. 눈으로 훑어볼 때 써요.

Pillow가 필요해요: python3 -m pip install pillow

    python3 scripts/design-capture/tools/sheet.py desktop /tmp/sheet.png            # 처음 12장
    python3 scripts/design-capture/tools/sheet.py mobile /tmp/sheet.png 12 24       # 13번째부터 24장
"""
import os
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw
except ImportError:
    sys.exit('Pillow가 필요해요: python3 -m pip install pillow')

if len(sys.argv) < 3 or sys.argv[1] not in ('desktop', 'mobile'):
    sys.exit(__doc__)
SCREENS = Path(os.environ.get('DESIGN_CAPTURE_OUT') or Path(__file__).resolve().parents[3] / 'design') / 'screens'
tag, out = sys.argv[1], sys.argv[2]
start = int(sys.argv[3]) if len(sys.argv) > 3 else 0
count = int(sys.argv[4]) if len(sys.argv) > 4 else 12

names = sorted(p.name[:-len(f'-{tag}.png')] for p in SCREENS.glob(f'*-{tag}.png'))[start:start + count]
if not names:
    sys.exit('모을 스크린샷이 없어요')
cols = 3 if tag == 'desktop' else 6
cw, ch = (420, 330) if tag == 'desktop' else (200, 420)
rows = (len(names) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cw, rows * (ch + 18)), 'white')
draw = ImageDraw.Draw(sheet)
for i, name in enumerate(names):
    im = Image.open(SCREENS / f'{name}-{tag}.png').convert('RGB')
    w = cw - 6
    h = int(im.height * w / im.width)
    im = im.resize((w, h)).crop((0, 0, w, min(h, ch - 2)))
    x, y = (i % cols) * cw, (i // cols) * (ch + 18)
    draw.text((x + 3, y + 2), name[:46], fill='black')
    sheet.paste(im, (x + 3, y + 16))
sheet.save(out)
print(out, len(names))
