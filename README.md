<p align="center"><img src="assets-src/icon/icon.png" alt="BeyondWatch" width="128"></p>

<h1 align="center">BeyondWatch（超越手錶）</h1>

<p align="center">鬥陣特攻（Overwatch）輔助網站與桌面工具：陣容推薦、英雄數據、競技禁用推薦。<br>名字來自台灣玩家對 Overwatch 的暱稱「超越手錶」。</p>

<p align="center"><a href="https://beyond-watch.vercel.app">網站</a> ‧ <a href="https://beyond-watch.vercel.app/download/BeyondWatch-setup.exe">下載桌面版（Windows）</a> ‧ <a href="https://github.com/partner0487/BeyondWatch/releases">歷次版本</a></p>

![陣容推薦](docs/screenshots/draft.png)

## 功能

**網站**

- **陣容推薦**：依敵我陣容、地圖與點位、牌位推薦英雄（克制、配合、地圖分數、分級、官方勝率），附推薦威能；支援 5v5 和 6v6（6v6 每人可選任何職責，最多兩個坦克）
- **英雄數據**：官方勝率、選用率、禁用率與 S～D 分級，可選牌位（含「白金+」這類區間）與地圖；「改動」列出這個版本（含熱修正）的英雄改動，5v5、6v6 分開，自動分成增強／削弱／調整
- **英雄頁**：版本改動、技能（含預設按鍵、冷卻）、推薦威能、各牌位與各地圖勝率、對位優勢／劣勢與搭配
- **禁用推薦**：依你的常用英雄推薦競技要禁誰
- **BattleTag 登入**：輸入 BattleTag，自動把競技最常玩的英雄設成常用英雄，並顯示各位置牌位（生涯資料要設成公開；改完要打完一場，保守估計一小時後才查得到）
- **玩家數據**：查任何公開生涯資料的玩家，競技／快速的牌位、勝率、KDA、各職責與各英雄的時數和每 10 分鐘數據
- **開啟桌面版**：已安裝桌面版（0.2.8 以上）的話，右上角「開啟桌面版」直接在桌面版打開同一頁
- 淺色／深色模式：預設跟著系統，右上角按鈕可切換（桌面版在「設定」裡）
- 繁體中文／English：依瀏覽器語言自動選，右上角「EN／中」可切換（桌面版在「設定」裡）；英文模式的克制原因暫時沒有說明文字

**桌面版**（多了這些）

- **自動辨識**：5v5、6v6 都支援；按 Tab 讀計分面板（雙方英雄、禁用、地圖、牌位範圍），預選、禁用畫面和回合開始的橫幅不用按 Tab 也會讀，結果自動填進陣容推薦；認出牌位就把數據切到「最低牌位+」
- **Tab 浮動視窗**：按住 Tab 時，計分面板右邊顯示推薦英雄和你這隻英雄的威能，單螢幕也不用切畫面
- **換角畫面**：按 H 換英雄，或禁用結束進入開局選英雄時，右邊自動顯示推薦英雄和威能，畫面關掉（確認、Esc、再按 H）就收起來
- **禁用投票**：不用按 Tab，從「選擇偏好的英雄」畫面開始，左下角就自動顯示推薦禁用（會避開隊友想玩的、優先禁克制你和隊友的），在推薦的英雄格子上畫框，並標出隊伍正在投的英雄
- **對戰紀錄**：每場自動記下地圖、雙方陣容、你玩的英雄和勝負（讀比賽結束畫面，錯了可以手動改），統計各英雄、各地圖的勝率和最常輸給哪些對手；只存在這台電腦，可匯出／匯入備份
- **Alt+Shift+B** 在遊戲中叫出視窗；有新版時一鍵自動更新
- 右上角「設定」（齒輪）：自動偵測、Tab 浮動視窗、略過開場畫面、開機自動啟動的開關，淺色／深色模式、音效、語言，以及目前版本和「檢查更新」

![Tab 浮動視窗](docs/screenshots/overlay.jpg)
<sub>Tab 浮動視窗示意：實際對戰錄影的計分面板（玩家名稱已模糊）加上浮動視窗的畫面</sub>

![換角畫面](docs/screenshots/heroselect.jpg)
<sub>換角畫面示意：開局選英雄時右邊顯示推薦英雄和威能（玩家名稱已模糊）</sub>

![英雄數據](docs/screenshots/heroes.png)

![英雄頁](docs/screenshots/hero.png)

![玩家數據](docs/screenshots/player.png)

**安裝與使用須知**

- 自動辨識只支援 16:9、遊戲畫面填滿整個螢幕；遊戲顯示模式請用「無邊框視窗」，「全螢幕」模式下浮動視窗會被遊戲蓋住看不到（桌面版偵測到會提醒）
- 桌面版只讀取螢幕畫面和 Tab、H 鍵是否按下，不讀寫遊戲記憶體、不注入遊戲、不會幫你操作；浮動視窗是蓋在遊戲上的獨立透明視窗
- 按視窗的 X 會收到右下角系統匣，背景偵測照常；要完全結束請在系統匣圖示按右鍵 →「結束 BeyondWatch」
- 安裝檔沒有程式碼簽章，第一次執行 Windows 會跳「Windows 已保護您的電腦」，按「其他資訊 → 仍要執行」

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

- GitHub Actions 每天台灣 04:00 更新，輸出到 `web/public/data/`，有變動才 commit；官方數據另外每天存一份快照（`history/`）
- 「白金+」這類區間是本站依各牌位的場數比例估算的（官方沒有提供），見 `scraper/rank-ranges.ts`
- 威能百分比是 OWPerks 的社群投票，不是遊戲內的實際選用率
- 推薦分數的權重在 `web/src/lib/recommend.ts`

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
