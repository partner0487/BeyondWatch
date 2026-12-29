<p align="center"><img src="assets-src/icon/icon.png" alt="BeyondWatch" width="128"></p>

<h1 align="center">BeyondWatch（超越手錶）</h1>

<p align="center">鬥陣特攻（Overwatch）輔助網站與桌面工具：陣容推薦、英雄數據、競技禁用推薦。<br>名字來自台灣玩家對 Overwatch 的暱稱「超越手錶」。</p>

<p align="center"><a href="https://beyond-watch.vercel.app">網站</a> ‧ <a href="https://beyond-watch.vercel.app/download/BeyondWatch-setup.exe">下載桌面版（Windows）</a> ‧ <a href="https://github.com/partner0487/BeyondWatch/releases">歷次版本</a></p>

## 網站

![陣容推薦](docs/screenshots/draft.png)
<sub>**陣容推薦**：依敵我陣容、地圖點位、牌位推薦英雄（克制、配合、地圖、分級、官方勝率），附推薦威能；支援 5v5、6v6</sub>

![英雄數據](docs/screenshots/heroes.png)
<sub>**英雄數據**：官方勝率、選用率、禁用率與分級，可選牌位、地圖；「改動」分頁列出這個版本的改動，自動分成增強／削弱／調整</sub>

![英雄頁](docs/screenshots/hero.png)
<sub>**英雄頁**：版本改動、技能（按鍵、冷卻）、推薦威能、各牌位與地圖勝率、對位優勢／劣勢與搭配</sub>

![玩家數據](docs/screenshots/player.png)
<sub>**玩家數據**：查公開生涯的牌位、勝率、KDA 與各英雄數據（玩家名稱已模糊）</sub>

另外還有：**禁用推薦**（依常用英雄推薦競技要禁誰）、**BattleTag 登入**（自動帶入常玩英雄和牌位，生涯資料需公開）、繁體中文／English、淺色／深色模式。

## 桌面版

![Tab 浮動視窗](docs/screenshots/overlay.jpg)
<sub>**Tab 浮動視窗**：按住 Tab 時，計分面板旁顯示推薦英雄和威能，單螢幕也不用切畫面（玩家名稱已模糊）</sub>

![換角畫面](docs/screenshots/heroselect.jpg)
<sub>**換角畫面**：開局選英雄或按 H 換英雄時，右邊自動顯示推薦（玩家名稱已模糊）</sub>

- **自動辨識**：讀計分面板、預選、禁用畫面和回合橫幅（5v5、6v6），結果自動填進陣容推薦
- **禁用投票**：預選畫面起自動顯示推薦禁用並在格子上畫框，避開隊友想玩的
- **對戰紀錄**：自動記下每場地圖、陣容、英雄和勝負，統計英雄、地圖、對手勝率；只存在本機
- **Alt+Shift+B** 叫出視窗；有新版時一鍵更新

**須知**：遊戲請用 16:9「無邊框視窗」（全螢幕會蓋住浮動視窗）。只讀螢幕畫面和按鍵狀態，不碰遊戲記憶體、不幫你操作。按 X 會收到系統匣，要結束請在圖示按右鍵。安裝檔沒有程式碼簽章，Windows 跳警告時按「其他資訊 → 仍要執行」。

## 資料來源

| 資料 | 來源 | 更新 |
|---|---|---|
| 勝率、選用率、禁用率 | [暴雪官方英雄數據](https://overwatch.blizzard.com/zh-tw/rates/) | 每天 |
| 克制、配合、地圖分數、英雄分級 | [Overpicker](https://overpicker.com) | 每天 |
| 推薦原因文字 | [cyrus123456/Overwatch-2-Hero-Counters](https://github.com/cyrus123456/Overwatch-2-Hero-Counters) | 固定 commit 匯入 |
| 威能投票 | [OWPerks](https://owperks.com/zh-TW) | 每天 |
| 英雄改動 | [暴雪官方更新說明](https://overwatch.blizzard.com/zh-tw/news/patch-notes/) | 每 6 小時 |
| 英雄技能、大招圖示 | [暴雪官方英雄介紹](https://overwatch.blizzard.com/zh-tw/heroes/)（技能經 OverFast API） | 每天 |
| 技能預設按鍵、冷卻時間 | 社群整理的公開資料（英文，改版後可能晚幾天更新） | 每天 |
| 玩家常玩英雄、牌位 | [OverFast API](https://github.com/TeKrop/overfast-api)（讀暴雪官網的公開生涯資料） | 登入時、之後每 15 分鐘 |

「白金+」這類牌位區間是本站估算的（官方沒有提供）；威能百分比是社群投票，不是遊戲內選用率。

本站非商業使用。

## 開發

| 目錄 | 內容 |
|---|---|
| `web/` | 網站（Vite + React + TypeScript），部署在 Vercel |
| `scraper/` | 每天抓數據的腳本（GitHub Actions 執行） |
| `desktop/` | 桌面版（Tauri + Rust），含遊戲畫面辨識 |
| `vision/` | 辨識模板的製作腳本 |

建置與發版步驟見 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)。

## 授權

© 2026 partner0487，保留所有權利。可以瀏覽原始碼、使用官方網站與桌面版，介紹或研究時引用請註明出處並附連結；未經同意不得複製、修改、散布或用於商業用途。遊戲名稱、英雄與圖示屬於暴雪娛樂，各資料來源依其條款使用。詳見 [LICENSE](LICENSE)。
