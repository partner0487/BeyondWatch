"""從 Overwatch Fandom Wiki 下載計分面板的 2D 英雄頭像，合成成計分面板頭像格（72×66）當辨識模板

來源：https://overwatch.fandom.com/wiki/Category:Overwatch_2_hero_icons 裡的「<英雄> Hero.png」（Sombra 是 .webp；256×256，透明背景），
跟遊戲計分面板用的是同一套 2D 頭像。縮成 64px、放在頭像格 (4, 1)，透明處補上我方藍底／敵方紅底
（位置和底色是拿 vision/faces 的實際截圖量的：相關度約 0.89）。
模板包表頭標 src=fandom、team=ally／enemy，辨識時藍底的只比我方、紅底的只比敵方。

輸出 vision/faces/<英雄id>__fandom-ally.png、__fandom-enemy.png；build_assets.py 重建模板包時會一起收進去。
新英雄出來、Wiki 有圖之後重跑一次就好。

用法：
  python vision/fandom_faces.py           # 下載並合成到 vision/faces/
  python vision/fandom_faces.py --pack    # 另外直接更新 desktop/src-tauri/assets/vision.pack 裡的 fandom 模板（不需要參考影片）
"""
import io, json, os, struct, sys, unicodedata, urllib.parse, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..')
FACES = os.path.join(os.path.dirname(__file__), 'faces')
PACK = os.path.join(ROOT, 'desktop/src-tauri/assets/vision.pack')
API = 'https://overwatch.fandom.com/api.php'
UA = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'}
SLOT_W, SLOT_H = 72, 66
SIZE, DX, DY = 64, 4, 1
BG = {'ally': (17, 139, 186), 'enemy': (134, 30, 47)}


def api(**q):
    q['format'] = 'json'
    with urllib.request.urlopen(urllib.request.Request(API + '?' + urllib.parse.urlencode(q), headers=UA), timeout=60) as r:
        return json.load(r)


def hero_id(name):
    """Wiki 檔名的英雄名 → 本站 id（Lúcio → lucio、D.Va → dva、Soldier 76 → soldier-76）"""
    n = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower()
    return n.replace('.', '').replace(' ', '-')


def icons():
    """[(英雄名, 圖片網址)]"""
    files = api(action='query', list='categorymembers', cmtitle='Category:Overwatch_2_hero_icons', cmtype='file', cmlimit=500)
    titles = [m['title'] for m in files['query']['categorymembers'] if m['title'].rsplit('.', 1)[0].endswith(' Hero')]
    out = []
    for i in range(0, len(titles), 40):
        info = api(action='query', prop='imageinfo', iiprop='url', titles='|'.join(titles[i:i + 40]))
        for p in info['query']['pages'].values():
            out.append((p['title'][len('File:'):].rsplit('.', 1)[0][:-len(' Hero')], p['imageinfo'][0]['url']))
    return sorted(out)


def synth(icon, team):
    ic = icon.convert('RGBA').resize((SIZE, SIZE), Image.LANCZOS)
    slot = Image.new('RGBA', (SLOT_W, SLOT_H), BG[team] + (255,))
    slot.alpha_composite(ic, (DX, DY))
    return slot.convert('RGB')


def patch_pack(files):
    """把 vision.pack 裡標成 fandom 的 face2d 換成 files（[(英雄id, 隊伍, 檔案路徑)]）"""
    raw = open(PACK, 'rb').read()
    n = struct.unpack('<I', raw[:4])[0]
    head = json.loads(raw[4:4 + n])
    pos, kept, blobs = 4 + n, [], []
    for it in head['items']:
        data = raw[pos:pos + it['len']]
        pos += it['len']
        if it.get('src') != 'fandom':
            kept.append(it)
            blobs.append(data)
    old = len(head['items']) - len(kept)
    for hid, team, path in files:
        data = open(path, 'rb').read()
        kept.append({'kind': 'face2d', 'id': hid, 'len': len(data), 'src': 'fandom', 'team': team})
        blobs.append(data)
    head = json.dumps({'items': kept}, ensure_ascii=False).encode()
    with open(PACK, 'wb') as f:
        f.write(struct.pack('<I', len(head)))
        f.write(head)
        for d in blobs:
            f.write(d)
    print(f'模板包：拿掉舊的 fandom 模板 {old} 張、加入 {len(files)} 張 → {os.path.getsize(PACK) / 1024:.0f} KB')


def main():
    meta = json.load(open(os.path.join(ROOT, 'web/public/data/meta.json'), encoding='utf8'))
    ids = {h['id'] for h in meta['heroes']}
    files, skipped = [], []
    for name, url in icons():
        hid = hero_id(name)
        if hid not in ids:
            skipped.append(name)
            continue
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
            icon = Image.open(io.BytesIO(r.read()))
        for team in BG:
            path = os.path.join(FACES, f'{hid}__fandom-{team}.png')
            synth(icon, team).save(path, optimize=True)
            files.append((hid, team, path))
    have = {h for h, _, _ in files}
    print(f'{len(have)} 隻英雄、{len(files)} 張 → {FACES}')
    if skipped:
        print('本站沒有的英雄（略過）：', ', '.join(skipped))
    missing = sorted(ids - have)
    if missing:
        print('Wiki 沒有圖的英雄：', ', '.join(missing))
    if '--pack' in sys.argv:
        patch_pack(files)


if __name__ == '__main__':
    main()
