<p align="center"><img src="assets-src/icon/icon.png" alt="BeyondWatch" width="128"></p>

<h1 align="center">BeyondWatch</h1>

<p align="center">鬥陣特攻（Overwatch）輔助網站與桌面工具：陣容推薦、英雄數據、競技禁用推薦。</p>

<p align="center"><a href="https://beyond-watch.vercel.app">網站</a> ‧ <a href="https://beyond-watch.vercel.app/download/BeyondWatch-setup.exe">下載桌面版（Windows）</a> ‧ <a href="https://github.com/partner0487/BeyondWatch/releases">歷次版本</a></p>

![陣容推薦](docs/screenshots/draft.png)

## 功能

**網站**

- **陣容推薦**：依敵我陣容、地圖與點位、牌位推薦英雄（克制、配合、地圖分數、分級、官方勝率），附推薦威能
- **英雄數據**：官方勝率、選用率、禁用率與 S～D 分級，可選牌位（含「白金+」這類區間）與地圖，點英雄看推薦威能
- **禁用推薦**：依你的常用英雄推薦競技要禁誰
- **BattleTag 登入**：輸入 BattleTag，自動把競技最常玩的英雄設成常用英雄，並顯示各位置牌位（生涯資料要設成公開；改完要打完一場，保守估計一小時後才查得到）
- **玩家數據**：查任何公開生涯資料的玩家，競技／快速的牌位、勝率、KDA、各職責與各英雄的時數和每 10 分鐘數據
- 淺色／深色模式：預設跟著系統，右上角按鈕可切換（桌面版在「設定」裡）

**桌面版**（多了這些）

- **自動辨識**：按 Tab 讀計分面板（雙方英雄、禁用、地圖、牌位範圍），預選、禁用畫面和回合開始的橫幅不用按 Tab 也會讀，結果自動填進陣容推薦；認出牌位就把數據切到「最低牌位+」
- **Tab 浮動視窗**：按住 Tab 時，計分面板右邊顯示推薦英雄和你這隻英雄的威能，單螢幕也不用切畫面
- **換角畫面**：按 H 換英雄，或禁用結束進入開局選英雄時，右邊自動顯示推薦英雄，畫面關掉（確認、Esc、再按 H）就收起來
- **禁用投票**：不用按 Tab，從「選擇偏好的英雄」畫面開始，左下角就自動顯示推薦禁用（會避開隊友想玩的、優先禁克制你和隊友的），在推薦的英雄格子上畫框，並標出隊伍正在投的英雄
- 置頂、精簡模式，**Alt+Shift+B** 在遊戲中叫出視窗；有新版時一鍵自動更新
- 右上角「設定」（齒輪）：自動偵測、Tab 浮動視窗、開機自動啟動的開關，以及淺色／深色模式和音效

![Tab 浮動視窗](docs/screenshots/overlay.jpg)
<sub>Tab 浮動視窗示意：實際對戰錄影的計分面板（玩家名稱已模糊）加上浮動視窗的畫面</sub>

![英雄數據](docs/screenshots/heroes.png)

![玩家數據](docs/screenshots/player.png)

自動辨識只支援 16:9、遊戲畫面填滿整個螢幕（全螢幕或無邊框視窗；要用「置頂」蓋在遊戲上得用無邊框視窗）。

## 資料來源

| 資料 | 來源 | 更新 |
|---|---|---|
| 勝率、選用率、禁用率 | [暴雪官方英雄數據](https://overwatch.blizzard.com/zh-tw/rates/) | 每天 |
| 克制、配合、地圖分數、英雄分級 | [Overpicker](https://overpicker.com) | 每天 |
| 推薦原因文字 | [cyrus123456/Overwatch-2-Hero-Counters](https://github.com/cyrus123456/Overwatch-2-Hero-Counters) | 固定 commit 匯入 |
| 威能投票 | [OWPerks](https://owperks.com/zh-TW) | 每天 |
| 計分面板頭像模板（辨識用） | [Overwatch Fandom Wiki](https://overwatch.fandom.com/wiki/Category:Overwatch_2_hero_icons) | 新英雄出來時手動更新 |
| 玩家常玩英雄、牌位 | [OverFast API](https://github.com/TeKrop/overfast-api)（讀暴雪官網的公開生涯資料） | 登入時、之後每 6 小時 |

- GitHub Actions 每天台灣 04:00 更新，輸出到 `web/public/data/`，有變動才 commit
- 「白金+」這類區間是本站依各牌位的場數比例估算的（官方沒有提供），見 `scraper/rank-ranges.ts`
- 威能百分比是 OWPerks 的社群投票，不是遊戲內的實際選用率
- 推薦分數的權重在 `web/src/lib/recommend.ts`

本站非商業使用。

## 開發

**網站**（`web/`，Vite + React + TypeScript）

```bash
cd web && npm install && npm run dev
```

**數據**（`scraper/`，Node 22.18 以上）

```bash
node scraper/scrape.ts        # 官方數據（會順便算牌位區間）
node scraper/overpicker.ts    # 克制、配合、地圖、分級
node scraper/owperks.ts       # 威能
cd scraper && npm install && node import-relations.ts   # 推薦原因（先改 relations-source.ts 的 COMMIT）
```

**桌面版**（`desktop/`，Tauri；需要 Rust 和 Visual Studio C++ 建置工具）

```bash
cd desktop && npm install
npm run dev     # 開發（會自動啟動 web）
npm run build   # 打包、簽章，安裝檔複製到 web/public/download
```

**發新版**

1. `desktop/src-tauri/tauri.conf.json` 和 `Cargo.toml` 的 version 加一，`desktop/release-notes.md` 寫這版改了什麼（第一段會顯示在更新提醒）
2. 打包、提交，然後發 Release（一定要附 `latest.json`）：

```bash
cd desktop && npm run build
gh release create vX.Y.Z ../web/public/download/BeyondWatch-setup.exe src-tauri/target/release/bundle/nsis/latest.json \
  --target main --title "BeyondWatch X.Y.Z" --notes-file release-notes.md
```

自動更新的簽章私鑰在 `~/.tauri/beyondwatch.key`，**不在 repo 裡，要自己備份**，弄丟了已安裝的 App 就沒辦法自動更新。
安裝檔沒有 Windows 程式碼簽章，第一次執行會跳「Windows 已保護您的電腦」，按「其他資訊 → 仍要執行」。

**辨識模板**

```bash
python vision/rank_badges.py                  # 從 vision/rank_badges.png 裁牌位徽章
python vision/fandom_faces.py --pack          # 從 Fandom Wiki 下載 2D 頭像、合成計分面板頭像模板並更新模板包（新英雄出來重跑）
python vision/build_assets.py Rank_ref.mp4    # 重建 desktop/src-tauri/assets/vision.pack（參考錄影不進 git）
cd desktop/src-tauri
cargo run --release --example analyze -- ../../web/public/data/meta.json 截圖.png   # 離線辨識截圖
```

模板來源：`vision/faces/`（計分面板頭像，`unknown__*` 是還沒選英雄的「?」，`*__fandom-*` 是用 Wiki 頭像合成的）、`vision/cards/`（選角卡）、`vision/ranks/`（牌位徽章）。
除錯紀錄在 `%TEMP%\beyondwatch-vision.log`，學到的頭像和保存的截圖在 `%APPDATA%\app.beyondwatch.desktop\vision\`。
「設定」的除錯區有測試模式（不限前景視窗，可對著錄影測）和保存截圖；認不出的頭像會出現在陣容推薦頁的「教它認英雄」。

## 部署

Vercel，Root Directory 設 `web`、Preset 選 Vite。
