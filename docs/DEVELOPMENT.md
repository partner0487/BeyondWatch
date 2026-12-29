# 開發

## 網站（`web/`，Vite + React + TypeScript）

```bash
cd web && npm install && npm run dev
```

## 數據（`scraper/`，Node 22.18 以上）

```bash
node scraper/scrape.ts        # 官方數據（會順便算牌位區間）
node scraper/overpicker.ts    # 克制、配合、地圖、分級
node scraper/history.ts       # 官方數據每日快照，存到 history/（不部署，之後畫走勢用；數據沒變不存）
node scraper/owperks.ts       # 威能（中、英文各一份：perks.json、perks.en.json）
node scraper/patches.ts       # 這個版本的英雄改動（官方更新說明，中、英文各一份；GitHub Actions 每 6 小時）
node scraper/abilities.ts     # 英雄技能（官網，經 OverFast；中、英文各一份；按鍵和冷卻另外從社群 Wiki 補）
node scraper/ult-icons.ts     # 開場大招環的大招圖示（官網技能圖示；出新英雄時在 ultimates.ts 加大招名稱再跑）
cd scraper && npm install && node import-relations.ts   # 推薦原因（先改 relations-source.ts 的 COMMIT；另產生英文版 relations.en.json）
```

- GitHub Actions 每天台灣 04:00 跑，輸出到 `web/public/data/`，有變動才 commit
- 「白金+」這類牌位區間依各牌位場數比例估算：`scraper/rank-ranges.ts`
- 推薦分數的權重：`web/src/lib/recommend.ts`

## 桌面版（`desktop/`，Tauri；需要 Rust 和 Visual Studio C++ 建置工具）

```bash
cd desktop && npm install
npm run dev     # 開發（會自動啟動 web）
npm run build   # 打包、簽章，安裝檔複製到 web/public/download
```

## 發新版

1. `desktop/src-tauri/tauri.conf.json` 和 `Cargo.toml` 的 version 加一，`desktop/release-notes.md` 寫這版改了什麼（第一段會顯示在更新提醒）
2. 打包、提交，然後發 Release（一定要附 `latest.json`）：

```bash
cd desktop && npm run build
gh release create vX.Y.Z ../web/public/download/BeyondWatch-setup.exe src-tauri/target/release/bundle/nsis/latest.json \
  --target main --title "BeyondWatch X.Y.Z" --notes-file release-notes.md
```

自動更新的簽章私鑰在 `~/.tauri/beyondwatch.key`，**不在 repo 裡，要自己備份**，弄丟了已安裝的 App 就沒辦法自動更新。
安裝檔沒有 Windows 程式碼簽章，第一次執行會跳「Windows 已保護您的電腦」，按「其他資訊 → 仍要執行」。

## 辨識模板

```bash
python vision/rank_badges.py                  # 從 vision/rank_badges.png 裁牌位徽章
python vision/build_assets.py Rank_ref.mp4    # 重建 desktop/src-tauri/assets/vision.pack（參考錄影不進 git）
cd desktop/src-tauri
cargo run --release --example analyze -- ../../web/public/data/meta.json 截圖.png   # 離線辨識截圖
cargo run --release --example result -- ../../web/public/data/meta.json 截圖.png    # 離線辨識比賽結果（勝利／落敗／平手、對戰時間）；BW_RESULT_DEBUG=1 印出讀到的字
```

模板來源：`vision/faces/`（計分面板頭像，`unknown__*` 是還沒選英雄的「?」）、`vision/cards/`（選角卡）、`vision/ranks/`（牌位徽章）。
除錯紀錄在 `%TEMP%\beyondwatch-vision.log`，學到的頭像在 `%APPDATA%\app.beyondwatch.desktop\vision\`。
認不出的頭像會出現在陣容推薦頁的「教它認英雄」。

## 部署

Vercel，Root Directory 設 `web`、Preset 選 Vite。

- `web/vercel.json`：網址都導回 `index.html`（單頁應用），加上安全標頭和快取設定
- 搜尋引擎：`web/index.html` 有網站說明、分享預覽（`web/public/og.png`）與結構化資料；各頁標題、說明在 `web/src/lib/seo.ts`（換頁時由 `PageMeta.tsx` 套用；`npm run build` 最後由 `web/scripts/prerender.ts` 替各分頁和 55 個英雄頁產生自己的 HTML，不跑 JavaScript 也看得到標題、說明與英雄技能）；`web/public/robots.txt`、`sitemap.xml`（新增頁面時記得加進 sitemap）
- `web/public/googlee304293fac8af2fb.html` 是 Google Search Console 的驗證檔，**不要刪**

## 安全

- 桌面版的內容安全政策（CSP）在 `desktop/src-tauri/tauri.conf.json`，網頁能用的桌面權限在 `desktop/src-tauri/capabilities/default.json`（外部連結只允許 https）
- 新增外部圖片、API 網域時，確認 CSP 的 `img-src`、`connect-src` 有涵蓋（目前允許所有 https）

## 介面語言

繁中與英文：介面文字寫成 `t('中文', 'English')`（`web/src/lib/i18n.ts`），語言在載入時決定、切換時重新整理。有英文版的資料檔是 `xxx.en.json`，英文介面讀它，讀不到就用中文版。
