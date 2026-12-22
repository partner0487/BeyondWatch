"""
從 vision/rank_badges.png（10 個牌位徽章的大圖示＋小圖示）裁出牌位模板。

- 大圖示（上排，Tab 計分面板右上角看到的那種）縮到遊戲 1080p 的大小（約 0.37 倍）
  → vision/ranks/<牌位>__icon.png，給 build_assets.py 打包成辨識模板。
- 小圖示（下排）原尺寸 → web/public/ranks/<牌位>.png，網站介面用。

用法：python vision/rank_badges.py
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
SRC = os.path.join(HERE, 'rank_badges.png')
NAMES = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Emerald',
         'Diamond', 'Master', 'Grandmaster', 'Champion', 'Top500']
# (y0, y1, x0, x1)
BIG = [(93, 191, 83, 197), (78, 207, 284, 392), (77, 208, 477, 596), (83, 212, 669, 790), (79, 206, 877, 995),
       (301, 432, 71, 208), (317, 435, 267, 412), (317, 434, 450, 628), (301, 435, 641, 820), (311, 435, 849, 1026)]
SMALL = [(216, 250, 120, 160), (209, 255, 319, 359), (209, 255, 517, 558), (207, 250, 709, 751), (207, 251, 916, 958),
         (440, 484, 117, 163), (442, 482, 316, 365), (439, 480, 510, 568), (437, 484, 700, 762), (437, 482, 905, 968)]
SCALE = 0.37  # 和遊戲內 1080p 實際截圖比對，0.37 最像
PAD = 4       # 留一點背景，讓位置可以微調


def main():
    src = Image.open(SRC).convert('RGB')
    os.makedirs(os.path.join(ROOT, 'web', 'public', 'ranks'), exist_ok=True)
    for n, (y0, y1, x0, x1), (sy0, sy1, sx0, sx1) in zip(NAMES, BIG, SMALL):
        big = src.crop((x0 - PAD, y0 - PAD, x1 + PAD, y1 + PAD))
        w, h = big.size
        big.resize((round(w * SCALE), round(h * SCALE)), Image.BOX).save(os.path.join(HERE, 'ranks', f'{n}__icon.png'))
        # 小圖示：背景 (31,31,31) 去掉變透明
        sm = src.crop((sx0, sy0, sx1, sy1)).convert('RGBA')
        px = [(r, g, b, 0 if max(abs(r - 31), abs(g - 31), abs(b - 31)) < 10 else a) for r, g, b, a in sm.getdata()]
        sm.putdata(px)
        sm.save(os.path.join(ROOT, 'web', 'public', 'ranks', f'{n}.png'))
        print(n, big.size, '→', (round(w * SCALE), round(h * SCALE)), 'small', sm.size)


if __name__ == '__main__':
    main()
