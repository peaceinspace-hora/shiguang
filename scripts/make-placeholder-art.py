#!/usr/bin/env python3
"""
由舊 Demo（04_DEMO/index.html）內嵌的「經典金繪」精靈圖產生【開發用暫代圖】，
格式與尺寸完全依 docs/render-contract-v01.md，讓網站在正式美術交付前就能跑完整流程。
  用法：python3 -I scripts/make-placeholder-art.py <demo 已拆出的 asset 資料夾> <demo 原始 html> <輸出資料夾>
暫代圖 manifest 的 status 一律為 "placeholder"；不得作為正式美術。
"""
import json, re, sys, math
from pathlib import Path
from PIL import Image

assets, demo_html, out = map(Path, sys.argv[1:4])
CARDS = ['023', '117', '042', '288']          # Demo 的 cards[0..3] 對應卡號（見 cards-v01.json legacyIndex）
BASE, THUMB, BACK = (1176, 1440), (360, 441), (1256, 2000)

def cover(im, size):
    w, h = im.size; tw, th = size
    s = max(tw / w, th / h)
    im2 = im.resize((math.ceil(w * s), math.ceil(h * s)), Image.LANCZOS)
    x = (im2.width - tw) // 2; y = (im2.height - th) // 2
    return im2.crop((x, y, x + tw, y + th)), s, x, y

def simplify(pts, eps):
    """Douglas-Peucker（封閉多邊形先切成開放折線）。"""
    def dp(p, e):
        if len(p) < 3: return p
        (x1, y1), (x2, y2) = p[0], p[-1]
        dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy) or 1e-9
        idx, dmax = 0, 0
        for i in range(1, len(p) - 1):
            d = abs(dy * p[i][0] - dx * p[i][1] + x2 * y1 - y2 * x1) / L
            if d > dmax: idx, dmax = i, d
        if dmax > e:
            return dp(p[:idx + 1], e)[:-1] + dp(p[idx:], e)
        return [p[0], p[-1]]
    mid = len(pts) // 2
    return dp(pts[:mid + 1], eps)[:-1] + dp(pts[mid:] + [pts[0]], eps)[:-1]

sprite = Image.open(assets / 'asset02.jpeg').convert('RGB')       # 2x2，每格 627x627
back_sheet = Image.open(assets / 'asset01.jpeg').convert('RGB')   # 2x2 卡背，取左上
html = demo_html.read_text(encoding='utf-8')
shapes_src = re.search(r'const shapes=\[(.*?)\n\]\nfunction poly', html, re.S).group(1)
shapes = [[[tuple(map(float, p.split(','))) for p in s.split()] for s in re.findall(r"'([^']+)'", row)]
          for row in re.findall(r'\[(.*?)\]', shapes_src.replace('\n', ' '))]
assert len(shapes) == 4 and all(len(r) == 2 for r in shapes), shapes

man = {
  "$schema": "./art-manifest.schema-v01.json", "manifestVersion": 1, "style": "classic",
  "generatedAt": "2026-12-14T00:00:00+08:00", "contentSource": "cards-v01.json（開發用暫代圖，非正式美術）",
  "canvas": {"base": list(BASE), "thumb": list(THUMB), "back": list(BACK)},
  "shared": {"back": {"src": "classic/_shared/v1/back.webp"}}, "cards": {},
}
for i, cid in enumerate(CARDS):
    cell = sprite.crop(((i % 2) * 627, (i // 2) * 627, (i % 2) * 627 + 627, (i // 2) * 627 + 627))
    base, s, ox, oy = cover(cell, BASE)
    d = out / 'classic' / cid / 'v1'; d.mkdir(parents=True, exist_ok=True)
    base.save(d / 'base.webp', 'WEBP', quality=80, method=6)
    # 縮圖＝可見區（中央 90%）
    bw, bh = BASE; cx, cy = int(bw * .05), int(bh * .05)
    base.crop((cx, cy, bw - cx, bh - cy)).resize(THUMB, Image.LANCZOS).save(d / 'thumb.webp', 'WEBP', quality=78, method=6)
    relief = []
    for rid, depth, poly in (('mid', 'mid', shapes[i][0]), ('near', 'near', shapes[i][1])):
        pts = [((x * s - ox) / BASE[0], (y * s - oy) / BASE[1]) for x, y in poly]
        pts = [(min(1, max(0, x)), min(1, max(0, y))) for x, y in pts]
        e = 0.0008
        while True:
            q = simplify(pts, e)
            if len(q) <= 60: break
            e *= 1.4
        relief.append({"id": rid, "depth": depth, "clip": [[round(x, 4), round(y, 4)] for x, y in q]})
    man["cards"][cid] = {"assetVersion": 1, "status": "placeholder",
        "base": {"src": f"classic/{cid}/v1/base.webp"}, "thumb": {"src": f"classic/{cid}/v1/thumb.webp"},
        "relief": relief, "motion": {"kind": "none"},
        "production": {"attempts": 0, "notes": "開發用暫代圖：取自舊 Demo 經典金繪，非正式美術"}}

man["cards"]["288"]["motion"] = {"kind": "custom", "module": "storm-288",
    "brief": "海浪翻動、船身起伏、衣袍隨風飄動（暫代：沿用 Demo 的 canvas 場景動畫）"}
cell0 = back_sheet.crop((0, 0, 512, 768))
back, *_ = cover(cell0, BACK)
bd = out / 'classic' / '_shared' / 'v1'; bd.mkdir(parents=True, exist_ok=True)
back.save(bd / 'back.webp', 'WEBP', quality=82, method=6)
(out / 'manifest.json').write_text(json.dumps(man, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
print('ok', {c: [len(r['clip']) for r in man['cards'][c]['relief']] for c in CARDS})
