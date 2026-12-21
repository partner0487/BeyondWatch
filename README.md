# BeyondWatch

鬥陣特攻 2（Overwatch 2）輔助網站與工具：英雄數據、陣容推薦、競技禁用推薦。

前身為「Overwatch2 最佳陣容模擬器」（2022 網頁程式設計期末專題）。

## 開發

網站在 `web/`（Vite + React + TypeScript）：

```bash
cd web
npm install
npm run dev
```

## 官方英雄數據

`scraper/scrape.ts` 抓 [暴雪官方英雄數據頁](https://overwatch.blizzard.com/zh-tw/rates/)，輸出到 `web/public/data/`；GitHub Actions 每天台灣 04:00 自動更新，有變動才 commit。手動執行：

```bash
node scraper/scrape.ts   # Node 22.18 以上
```

- `meta.json`：英雄（中英文名、角色、子角色、頭像）、地圖（中英文名、模式）
- `stats/{PC|Console}-{comp|qp}-{Americas|Asia|Europe}.json`：`{ "階級|地圖": { 英雄: [勝率, 選用率, 禁用率] } }`
  - 競技：各階級 × 全部地圖，加上全部階級 × 各地圖；快速對戰不分階級（官方的階級篩選對快速對戰無效）

## 克制、配合與地圖推薦資料

來自 [cyrus123456/Overwatch-2-Hero-Counters](https://github.com/cyrus123456/Overwatch-2-Hero-Counters)，經作者同意使用，謝謝！
`scraper/import-cyrus.ts` 固定在某個 commit 匯入，簡體轉台灣用語、英雄名換成台灣官方譯名，輸出 `web/public/data/relations.json`：

```bash
cd scraper && npm install
node build-skill-glossary.ts   # 技能名稱對照：cyrus 的大陸譯名 ↔ 官網台灣技能名，輸出 skill-glossary.json
node import-cyrus.ts           # 要更新時先改 cyrus.ts 的 COMMIT
```

技能名稱：自動配對（`skill-glossary.json`）＋人工修正（`skill-aliases.json`：修正配錯的、刪掉和一般用詞撞名的如「飞行」「收割」、補上「睡眠针」「铃铛」這類簡稱）。單字技能名（源氏「闪」等）不替換。

陣容推薦分數＝官方勝率（與 50% 的差 × 0.8）＋ 克制敵方（強度 × 2）− 被克制（強度 × 2）＋ 與隊友配合（強度 × 1.2）＋ 地圖推薦（2～3），權重在 `web/src/lib/recommend.ts`。

禁用推薦分數＝官方勝率（與 50% 的差）＋ 選用率 × 0.15 ＋ 禁用率 × 0.05 ＋ 克制你的常用英雄（強度 × 2.5）− 被你的常用英雄克制（強度 × 1）；常用英雄超過 3 隻時，克制分依比例縮小。常用英雄存在瀏覽器 localStorage。

## 桌面版（Tauri）

`desktop/` 把 `web/` 的網站包成 Windows 程式，多了：

- 全域快捷鍵 **Alt+Shift+B** 顯示／隱藏視窗（遊戲中也能叫出）
- 導覽列「置頂」「精簡」：視窗保持在最上層、縮成窄長條放螢幕側邊（遊戲要設成**無邊框視窗**，全螢幕模式蓋不過去）
- 啟動時抓網站上每天更新的數據，離線時用內建的那份
- 記住視窗位置大小；重複開啟只會叫出原本的視窗；外部連結用瀏覽器開

需要 Rust（rustup）與 Visual Studio C++ 建置工具。

```bash
cd desktop
npm install
npm run dev     # 開發：會自動啟動 web 的 Vite
npm run build   # 打包：desktop/src-tauri/target/release/bundle/nsis/ 裡的安裝檔
```

程式圖示原檔在 `assets-src/icon/`，改完用 `npx tauri icon ../assets-src/icon/icon.png` 重新產生。

## 部署

Vercel，Root Directory 設 `web`、Preset 選 Vite；`web/vercel.json` 讓 `/draft` 這類網址直接開也正常。
