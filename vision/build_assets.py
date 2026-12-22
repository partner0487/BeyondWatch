"""產生桌面版辨識用的模板包 desktop/src-tauri/assets/vision.pack

來源：
- 參考影片（Rank_ref.mp4，不進 git）：禁用投票畫面的英雄格子（遊戲內「選角卡」畫風，51 隻，用來辨識被禁英雄）、
  計分面板的 2D 頭像（影片裡出現過的英雄）、未知敵人的「?」
- vision/faces/*.png：實際遊戲截圖切下來的計分面板頭像（72×66，檔名「英雄id__來源.png」）；
  __fandom-ally／__fandom-enemy 是 fandom_faces.py 用 Fandom Wiki 的 2D 頭像合成的（表頭標 src=fandom、team），
  台服客戶端陣亡時頭像換成骷髏頭，檔名 dead__*.png；選角時還沒選的隊友是藍底問號、還沒看到的敵人是紅底問號，檔名 unknown__*.png
- vision/cards/*.png：台服「選擇偏好的英雄」畫面切下的選角卡（77×72），補影片沒有的英雄
- vision/ranks/*.png：計分面板右上角「對戰排名範圍」的牌位徽章（不含下面的段位數字，檔名「牌位__來源.png」；
  __icon 是 rank_badges.py 從 rank_badges.png 裁的，其他是實際截圖切的 54×46。
  牌位用官方英文：Bronze、Silver、Gold、Platinum、Emerald、Diamond、Master、Grandmaster、Champion、Top500）
- 官網 3D 頭像（meta.json 的 portrait）：計分面板 2D 頭像還沒收集到的英雄，用顏色＋構圖粗略比對
- 控制點字母（畫面上方中間圓圈裡的 A/B/C）：B、C 取自影片，影片沒有 A，用 Windows 的 Bahnschrift 字型畫一個斜體 A
  （畫出來的 B、C 跟影片裡的相似度約 0.9，A 跟 B、C 幾乎不像，所以可以當模板）

格式：4 bytes 小端序表頭長度 + JSON 表頭 + 各 PNG 檔接在後面
用法：python vision/build_assets.py Rank_ref.mp4
"""
import io, json, os, struct, subprocess, sys, urllib.request
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from grid import cells, CELL

ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'desktop/src-tauri/assets/vision.pack')
SLOT_X, SLOT_W, SLOT_H = 24, 72, 66  # 頭像格：表頭左端 + 24，寬 72、高 66
ALLY_Y = [188 + 66 * k for k in range(5)]
ENEMY_Y = [594 + 66 * k for k in range(5)]

# 計分面板 2D 頭像：(影片秒數, 隊伍, 第幾列, 英雄)
SLOTS_2D = [
    (314, 'ally', 0, 'hazard'), (314, 'ally', 1, 'cassidy'), (314, 'ally', 2, 'sierra'), (314, 'ally', 3, 'zenyatta'),
    (314, 'ally', 4, 'kiriko'), (389, 'enemy', 0, 'orisa'), (389, 'enemy', 1, 'genji'), (389, 'enemy', 2, 'cassidy'),
    (389, 'enemy', 3, 'kiriko'), (389, 'enemy', 4, 'lifeweaver'), (533, 'ally', 0, 'winston'), (533, 'ally', 1, 'anran'),
]
UNKNOWN = (314, 'enemy', 0)

# 控制點字母：影片第 1 回合是 C、第 2 回合是 B（尼泊爾）
LETTER_TIMES = {'C': [360, 375, 390, 405, 420, 440, 455, 470, 490], 'B': [590, 605, 620, 635, 650, 665, 690, 705, 725, 745]}
POINT_WIN = (900, 40, 120, 130)  # 1080p 座標：x, y, w, h（圓圈會上下移動，取寬一點）


def frame(video, t):
    raw = subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-ss', str(t), '-i', video, '-frames:v', '1',
                          '-f', 'image2pipe', '-vcodec', 'png', '-'], capture_output=True, check=True).stdout
    im = Image.open(io.BytesIO(raw)).convert('RGB')
    assert im.size == (1920, 1080), im.size
    return im


def panel_left(im):
    a = np.asarray(im)[170:176].mean(0).mean(1)
    for x in range(150, 700):
        if (a[x:x + 200] > 170).all():
            return x
    raise ValueError('找不到計分面板')


def _label(mask):
    """4 連通標記，回傳 [(像素數, ys, xs)]"""
    from scipy import ndimage as ndi
    lab, n = ndi.label(mask)
    out = []
    for i in range(1, n + 1):
        ys, xs = np.nonzero(lab == i)
        out.append((len(ys), ys, xs))
    return out


def letter_mask(win):
    """控制點圓圈裡的字母遮罩（跟 desktop/src-tauri/src/vision/point.rs 同一套做法）；找不到回傳 None"""
    from scipy import ndimage as ndi
    a = np.asarray(win).astype(int)
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    lum = a.mean(axis=2)
    sat = a.max(axis=2) - a.min(axis=2)
    masks = [(R > G + 70) & (R > B + 40) & (R > 120), (B > R + 60) & (G > R + 30) & (B > 150), (lum > 195) & (sat < 45)]
    best = None
    for m in masks:
        m = ndi.binary_opening(m)
        for n, ys, xs in _label(m):
            h, w = ys.ptp() + 1, xs.ptp() + 1
            cx = (xs.min() + xs.max()) / 2
            if n < 250 or not (30 <= h <= 62 and 30 <= w <= 62 and 0.75 < h / w < 1.33) or abs(cx - 60) > 15:
                continue
            if best is None or n > best[0]:
                best = (n, (ys.min() + ys.max()) / 2, cx, min(h, w) / 2, np.median(lum[ys, xs]))
    if best is None:
        return None
    _, cy, cx, r, dl = best
    yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]
    dark = ((yy - cy) ** 2 + (xx - cx) ** 2 < (r * 0.8) ** 2) & (lum < dl * 0.55)
    if dark.sum() < 40:
        return None
    ys, xs = np.nonzero(dark)
    sub = dark[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    if sub.shape[0] < 14:
        return None
    return Image.fromarray((sub * 255).astype('uint8'))


def rendered_letter(ch, shear=0.26):
    from PIL import ImageDraw, ImageFont
    f = ImageFont.truetype('C:/Windows/Fonts/bahnschrift.ttf', 64)
    f.set_variation_by_name('SemiBold Condensed')
    im = Image.new('L', (120, 120), 0)
    ImageDraw.Draw(im).text((30, 15), ch, font=f, fill=255)
    im = im.transform(im.size, Image.AFFINE, (1, shear, -shear * 60, 0, 1, 0), Image.BILINEAR)
    a = np.asarray(im) > 128
    ys, xs = np.nonzero(a)
    return Image.fromarray((a[ys.min():ys.max() + 1, xs.min():xs.max() + 1] * 255).astype('uint8'))


def png(im):
    b = io.BytesIO()
    im.save(b, 'PNG', optimize=True)
    return b.getvalue()


def main(video):
    meta = json.load(open(os.path.join(ROOT, 'web/public/data/meta.json'), encoding='utf8'))
    items, blobs = [], []

    def add(kind, hid, im, extra=None):
        data = png(im)
        items.append({'kind': kind, 'id': hid, 'len': len(data)} | (extra or {}))
        blobs.append(data)

    # 1) 選角卡畫風（禁用英雄）：236 秒的畫面最乾淨；碧姬那格被滑鼠放大，改用 249 秒
    a, b = frame(video, 236), frame(video, 249)
    seen = set()
    for h, x, y in cells():
        add('card', h, (b if h == 'brigitte' else a).crop((x, y, x + CELL, y + CELL)))
        seen.add(h)
    cdir = os.path.join(os.path.dirname(__file__), 'cards')
    for name in sorted(os.listdir(cdir)):
        h = name[:-4]
        if name.endswith('.png') and h not in seen:
            add('card', h, Image.open(os.path.join(cdir, name)).convert('RGB'))

    # 2) 計分面板 2D 頭像、未知敵人
    cache = {}
    def slot(t, team, row):
        if t not in cache:
            cache[t] = frame(video, t)
        im = cache[t]
        L = panel_left(im)
        y = (ALLY_Y if team == 'ally' else ENEMY_Y)[row]
        return im.crop((L + SLOT_X, y, L + SLOT_X + SLOT_W, y + SLOT_H))
    for t, team, row, h in SLOTS_2D:
        add('face2d', h, slot(t, team, row))
    add('unknown', '', slot(*UNKNOWN))
    faces = os.path.join(os.path.dirname(__file__), 'faces')
    for name in sorted(os.listdir(faces)):
        if not name.endswith('.png') or '__' not in name:
            continue
        im = Image.open(os.path.join(faces, name)).convert('RGB')
        assert im.size == (SLOT_W, SLOT_H), (name, im.size)
        h = name.split('__')[0]
        kind = {'dead': 'dead', 'unknown': 'unknown'}.get(h, 'face2d')
        fandom = name.split('__fandom-')[1][:-4] if '__fandom-' in name else None  # ally／enemy
        add(kind, '' if kind != 'face2d' else h, im, {'src': 'fandom', 'team': fandom} if fandom else None)

    # 3) 控制點字母
    x, y, w, h = POINT_WIN
    for ch, times in LETTER_TIMES.items():
        n = 0
        for t in times:
            m = letter_mask(frame(video, t).crop((x, y, x + w, y + h)))
            if m is not None:
                add('letter', ch, m)
                n += 1
        print(f'字母 {ch}：{n}/{len(times)} 張')
    add('letter', 'A', rendered_letter('A'))

    # 4) 牌位徽章
    rdir = os.path.join(os.path.dirname(__file__), 'ranks')
    for name in sorted(os.listdir(rdir)):
        if name.endswith('.png') and '__' in name:
            im = Image.open(os.path.join(rdir, name)).convert('RGB')
            add('rank', name.split('__')[0], im)

    # 5) 官網 3D 頭像（縮成 96px，保留透明度）
    for h in meta['heroes']:
        with urllib.request.urlopen(h['portrait']) as r:
            im = Image.open(io.BytesIO(r.read())).convert('RGBA').resize((96, 96), Image.LANCZOS)
        add('face3d', h['id'], im)

    head = json.dumps({'items': items}, ensure_ascii=False).encode()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'wb') as f:
        f.write(struct.pack('<I', len(head)))
        f.write(head)
        for d in blobs:
            f.write(d)
    print(f'{len(items)} 張模板 → {OUT}（{os.path.getsize(OUT) / 1024:.0f} KB）')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'Rank_ref.mp4'))
