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

## 部署

Vercel，Root Directory 設 `web`、Preset 選 Vite；`web/vercel.json` 讓 `/draft` 這類網址直接開也正常。
