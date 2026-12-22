<p align="center"><img src="assets-src/icon/icon.png" alt="BeyondWatch" width="128"></p>

<h1 align="center">BeyondWatch</h1>

<p align="center">鬥陣特攻 2（Overwatch 2）輔助網站與工具：英雄數據、陣容推薦、競技禁用推薦。</p>

<p align="center"><a href="https://beyond-watch.vercel.app">網站</a> ‧ <a href="https://beyond-watch.vercel.app/download/BeyondWatch-setup.exe">下載桌面版（Windows）</a> ‧ <a href="https://github.com/partner0487/BeyondWatch/releases">歷次版本</a></p>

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
  - 競技另有「黃金+、白金+、碧綠+、鑽石+、大師+」區間（`Platinum+|all-maps` 等）：官方一次只能選一個牌位、也沒有場數，
    `scraper/rank-ranges.ts` 先用 55 隻英雄的選用率反推各牌位占的場數比例（所有階級 ≈ 各牌位的加權平均，非負最小平方），
    再依比例加總：選用率、禁用率照牌位比例平均，勝率照「該英雄在各牌位的場數」加權。用這組比例把各牌位加回去，
    和官方「所有階級」的勝率平均只差 0.03～0.04 個百分點。分級（Overpicker）沒有區間，沿用最低那個牌位的。
    抓完會自動算；只想用現有資料重算：`node scraper/rank-ranges.ts`

## 威能（特殊能力）

`scraper/owperks.ts` 抓 [OWPerks](https://owperks.com/zh-TW) 首頁（一頁就有全部英雄 × 4 個威能），輸出 `web/public/data/perks.json`，
每天跟官方數據一起更新（抓失敗就沿用上次的檔案）。百分比是 OWPerks 的社群投票比例，不是遊戲內的實際選用率；
名稱與說明是 OWPerks 的台灣中文，圖示直接用 OWPerks 的圖。非商業使用。

陣容推薦頁：桌面版認出你正在玩的英雄時，上方顯示那隻的推薦威能（次要、主要各列兩個，票數高的在前）；
推薦英雄點開也會列出票數最高的威能。

```bash
node scraper/owperks.ts
```

## 克制、配合、地圖分數與英雄分級

分數來自 [Overpicker](https://overpicker.com)：`scraper/overpicker.ts` 讀各頁面裡的資料，輸出 `web/public/data/overpicker.json`，每天跟官方數據一起更新（抓失敗就沿用上次的檔案）。

- 克制、配合：55×55 的分數表，-2～2（原站 -20～20 除以 10）
- 地圖：每張地圖每隻英雄的分數，-2～2；也有各點位的分數（控制＝子地圖、護送／混合＝A/B/C 段分攻守、推進＝機器人在哪一側、閃點＝五個點），陣容推薦頁可以選點位
- 分級：S～D，Overpicker 自評、社群投票、青銅到宗師各階級各一份

```bash
node scraper/overpicker.ts
```

推薦卡上的原因文字來自 [cyrus123456/Overwatch-2-Hero-Counters](https://github.com/cyrus123456/Overwatch-2-Hero-Counters)，由 `scraper/import-relations.ts` 固定在某個 commit 匯入，簡體轉台灣用語、英雄名換成台灣官方譯名，輸出 `web/public/data/relations.json`：

```bash
cd scraper && npm install
node build-skill-glossary.ts   # 技能名稱對照：大陸譯名 ↔ 官網台灣技能名，輸出 skill-glossary.json
node import-relations.ts       # 要更新時先改 relations-source.ts 的 COMMIT
```

技能名稱：自動配對（`skill-glossary.json`）＋人工修正（`skill-aliases.json`：修正配錯的、刪掉和一般用詞撞名的如「飞行」「收割」、補上「睡眠针」「铃铛」這類簡稱）。單字技能名（源氏「闪」等）不替換。

Overpicker 分數和原因文字方向一致時才顯示原因（例如 Overpicker 說 A 克制 B，且原因資料裡也有 A 克制 B）。

陣容推薦分數＝Overpicker 分級（S +6、A +3、B 0、C −3、D −6；選了地圖用 Overpicker 自評，否則用所選階級的分級）＋ 官方勝率（與 50% 的差 × 0.3）＋ 對上敵方（分數 × 3，克制加分、被克制扣分）＋ 與隊友配合（分數 × 1.5）＋ 地圖（分數 × 1.5），權重在 `web/src/lib/recommend.ts`。什麼都還沒填時就是照分級排、同分級看勝率；填了敵方、隊友後克制和配合為主。

禁用推薦分數＝官方勝率（與 50% 的差）＋ 選用率 × 0.15 ＋ 禁用率 × 0.05 ＋ 克制你的常用英雄（分數 × 2.5）− 被你的常用英雄克制（分數 × 1.5）；常用英雄超過 3 隻時，克制分依比例縮小。常用英雄存在瀏覽器 localStorage。

## 桌面版（Tauri）

`desktop/` 把 `web/` 的網站包成 Windows 程式，多了：

- 全域快捷鍵 **Alt+Shift+B** 顯示／隱藏視窗（遊戲中也能叫出）
- 導覽列「置頂」「精簡」：視窗保持在最上層、縮成窄長條放螢幕側邊（遊戲要設成**無邊框視窗**，全螢幕模式蓋不過去）
- 開啟時鬥陣特攻已經在執行，就跳過大招開場畫面，直接進「陣容推薦」
- 啟動時抓網站上每天更新的數據，離線時用內建的那份
- 記住視窗位置大小；重複開啟只會叫出原本的視窗；外部連結用瀏覽器開

需要 Rust（rustup）與 Visual Studio C++ 建置工具。

```bash
cd desktop
npm install
npm run dev     # 開發：會自動啟動 web 的 Vite
npm run build   # 打包（desktop/build.mjs）：desktop/src-tauri/target/release/bundle/nsis/ 裡的安裝檔
```

網站右上角的「下載桌面版」下載 `web/public/download/BeyondWatch-setup.exe`（跟網站一起部署在 Vercel）。
GitHub Releases 也放一份（檔名固定 `BeyondWatch-setup.exe`，
`https://github.com/partner0487/BeyondWatch/releases/latest/download/BeyondWatch-setup.exe` 永遠是最新版）。

#### 自動更新

桌面版開啟約 3 秒後會查 `releases/latest/download/latest.json`，版本比自己新就在右下角提醒，
按「立即更新」會在 App 裡下載安裝檔、驗證簽章，然後關掉 App、跑安裝程式（只顯示進度條），裝好自動重新開啟。
設定和紀錄在 AppData，不會被刪。用的是 Tauri 的 updater 外掛（`tauri.conf.json` 的 `plugins.updater`）。
Release 沒有 `latest.json`（0.1.3 以前）或驗證失敗時，退回直接問 GitHub 最新 Release，只提供「下載新版」用瀏覽器下載。

安裝檔要用更新簽章私鑰簽過，App 才會接受。私鑰放在 `~/.tauri/beyondwatch.key`（**不在 repo 裡，要自己備份**；
弄丟了已安裝的 App 就沒辦法自動更新，只能手動下載新版），公鑰寫在 `tauri.conf.json`。
`npm run build` 找得到私鑰（或環境變數 `TAURI_SIGNING_PRIVATE_KEY`）就會簽章、產生 `latest.json`，
並把安裝檔複製到 `web/public/download`；找不到就只打包安裝檔（不能拿來發版）。

#### 發新版

1. `desktop/src-tauri/tauri.conf.json` 和 `Cargo.toml` 的 version 加一。
2. `desktop/release-notes.md` 寫這版改了什麼（第一段會顯示在桌面版的更新提醒）。
3. 打包並發版：

```bash
cd desktop && npm run build
git add -A && git commit -m "桌面版 x.y.z" && git push
gh release create vX.Y.Z ../web/public/download/BeyondWatch-setup.exe src-tauri/target/release/bundle/nsis/latest.json \
  --target main --title "BeyondWatch X.Y.Z" --notes-file release-notes.md
```

Release 一定要附 `latest.json`，tag 是 `v` 加版本號。
桌面版打包時（`TAURI_ENV_PLATFORM` 有設定）`web/vite.config.ts` 會把 `dist/download` 刪掉，安裝檔不會被包進 App 裡。
安裝檔沒有程式碼簽章（Windows 的 Authenticode，跟上面的更新簽章不同），第一次手動執行 Windows 會跳
「Windows 已保護您的電腦」，按「其他資訊 → 仍要執行」。

### 自動辨識陣容（預選畫面、按 Tab、回合橫幅）

桌面版在鬥陣特攻是前景視窗時，按下 **Tab** 會抓一張畫面辨識計分面板，結果自動填進「陣容推薦」頁：

- 我方、敵方英雄，自己是哪一列（自動選「我要玩」的位置）。每列的職責看最左邊的圖示（盾牌／三條線／十字）：競技是 1 坦、2 輸出、2 輔助的順序，快速對戰自己排第一、其他人順序不定；只少一列圖示時用「1 坦 2 輸出 2 輔助」推回來，快速對戰的敵方列沒有圖示就不限職責
- 本場被禁的英雄（最多 5 隻，推薦裡會排除）；陣亡的格子（骷髏頭或復活倒數）沿用之前的結果
- 預選／禁用畫面：遊戲在前景時每秒看一次畫面，認出「選擇偏好的英雄」畫面就讀右上角的地圖、自己的職責
  （英雄格只有自己能選的那區亮著），左邊隊友的偏好英雄先填進我方（虛線框，不一定會選；按 Tab 後換成實際英雄）
- 禁用階段（不用按 Tab）：遊戲在前景時每秒看一次畫面。看到「禁用英雄」投票畫面就讀右上角的地圖、自動切到「陣容推薦」，
  開打前（還沒有禁用、還沒看到敵方）那一頁最上面就是「推薦禁用」前三名（預選時隊友想玩的英雄不推薦禁、自己想玩的一起算進常用英雄；
  常用英雄在「禁用推薦」頁設定）。看到「禁用結果」就讀每張頭像下面的名字（逐段文字辨識、找最像的英雄名）填進已禁用，推薦禁用就收起來。
  每場只自動切一次頁，手動換頁不會被拉回來；關掉「自動填入陣容」就不會切
- 回合橫幅：每回合開始時（選英雄畫面、備戰時間）左上角會寫「地圖·子地圖」和「進攻方／防守方」，遊戲在前景時每秒讀一次（約 10～20 ms），
  自動選好點位：控制模式看子地圖名，護送、混合是「A 段進攻／防守」。子地圖名認不出來時在「點位」選一次，之後會記住
- 控制點字母：放開 Tab 後讀畫面上方中間圓圈裡的字母（A/B/C）。同一回合也讀到橫幅時自動記住「字母 → 子地圖」，
  之後只看到字母也能選對（尼泊爾已知：A 村莊、B 聖壇、C 聖所）
- 每秒看畫面的這幾項（預選、禁用、回合橫幅）在雙螢幕時，切到另一個螢幕看 BeyondWatch 或瀏覽器也照樣讀：
  記住遊戲在哪個螢幕，前景視窗在別的螢幕就讀遊戲那個螢幕（前景視窗在同一個螢幕會蓋住遊戲，就不讀）
- 頭像比對：彩色比不到 0.75、但灰階最像的和彩色最像的是同一隻（彩色至少 0.6），就算認出。同造型換了底色
  （模板是敵方紅底、這格是我方藍底）或頭像變暗、被擊殺訊息蓋到都還認得到；以前會被當成陣亡變灰的頭像，一直是問號。這樣認到的領先第二名 0.25 以上，
  就跟一般 2D 頭像一樣有把握，對手換英雄時直接換掉（不用連續認到好幾次）
- 地圖：用 Windows 內建的文字辨識讀計分面板右上角的地圖名，台服、英文、國服名稱都認得（系統要裝繁中、簡中或英文其中一種語言；地圖換了就當作新的一場）
- 局內換角也跟得上：每按一次 Tab 就更新；陣亡、不確定的格子沿用上一次的結果
- 牌位範圍：競技的計分面板右上角有「對戰排名範圍：[最低] – [最高]」兩個徽章（青銅、白銀、黃金、白金、碧綠、鑽石、大師、宗師、王者、前 500 名），
  在右上角一條範圍裡找最像 `vision/ranks/*.png` 的兩個徽章（不含段位數字），左邊是最低、右邊是最高。
  白金、碧綠、鑽石形狀很像，所以分數 = 形狀相似度 − 3 × 徽章顏色差；形狀相似度要 0.85 以上、
  而且比同位置第二像的別的牌位高 0.08 以上才採用。先在半解析度粗找、再用原尺寸細找，約 40 ms。
  認出後「英雄數據」和「陣容推薦」的勝率自動切到「最低牌位+」（旁邊顯示兩個牌位的小徽章）
  （黃金～大師用「X+」區間；最低是青銅、白銀時用所有階級；宗師、王者、前 500 名用「宗師及王者」），每頁每場只切一次，手動改了不會被拉回。
  模板：`vision/rank_badges.png`（10 個牌位的大、小圖示）用 `python vision/rank_badges.py` 裁出大圖示縮到遊戲大小
  （`牌位__icon.png`）、小圖示給網站用（`web/public/ranks/`）；另外有從實際對戰截圖切的黃金、白金、碧綠（`牌位__來源.png`）。
  實際截圖 300 張認錯 0 張，10 個牌位貼到截圖上模擬也都認得
- 從按下到抓到畫面通常 10 ms 內，辨識約 0.1 秒
- Tab 浮動視窗（單螢幕用，設定裡可關）：按住 Tab 時在遊戲那個螢幕的右邊（1080p 座標 x 1622、y 190，計分面板右邊、
  牌位範圍下面、技能列上面）顯示半透明小視窗：推薦英雄前三名（知道自己的位置時只列那個位置，不然每個位置一隻）、自己英雄票數最高的威能。
  放開 Tab 就收起來。鍵盤監聽執行緒收到 Tab 就直接顯示（不等辨識），用 Win32 `SW_SHOWNOACTIVATE` 顯示、不搶焦點，滑鼠點擊穿透
  （`desktop/src-tauri/src/vision/overlay.rs`）。內容是主視窗「陣容推薦」頁算好送過去的（事件 `overlay-data`），
  所以開著浮動視窗時，按 Tab 看到計分面板也會自動切到陣容推薦（每場一次）

陣容推薦頁的「自動偵測」面板可以：

- **測試模式**：不限前景視窗（例如全螢幕播放錄影時按 Tab），用完記得關
- **保存截圖**：每次按 Tab 的畫面存到資料夾（沒認出計分面板的存成 `miss_*.jpg`），禁用階段的畫面讀到的內容一變就存一張 `ban_*.jpg`，方便回報問題。
  一張約 220 KB，最多留最近 500 張（約 110 MB），超過自動刪最舊的；預設關閉
- **教它認英雄**：只有部分英雄有遊戲內頭像模板，其他英雄先用官網立繪粗略比對，猜的格子會出現在這裡讓你確認，確認後就學起來
- **新的一場**：清掉這場累積的結果
- 開發測試：測試模式下可以呼叫 `vision_simulate`（`{ down: true/false }`）模擬按下／放開 Tab，不必對系統送出真的按鍵

限制：只支援 16:9、遊戲畫面填滿整個螢幕（全螢幕或無邊框視窗）。

辨識用的模板在 `desktop/src-tauri/assets/vision.pack`，由參考錄影（太大，不進 git）和 `vision/faces/`
（實際遊戲截圖切下來的計分面板頭像，檔名「英雄id__來源.png」；`dead__*.png` 是陣亡的骷髏頭、`unknown__*.png` 是還沒選的隊友）、
`vision/cards/`（台服預選畫面切下的選角卡，補影片裡沒有的英雄）產生：

```bash
python vision/rank_badges.py                      # 從 rank_badges.png 裁牌位模板與小圖示
python vision/build_assets.py Rank_ref.mp4        # 重建模板包
cd desktop/src-tauri
cargo run --release --bin analyze -- ../../web/public/data/meta.json 截圖.png   # 離線辨識截圖（含地圖）
cargo test --lib                                                              # 地圖名稱、回合橫幅的測試
```

除錯紀錄：`%TEMP%\beyondwatch-vision.log`；學到的頭像、待確認、截圖在 `%APPDATA%\app.beyondwatch.desktop\vision\`。

程式圖示原檔在 `assets-src/icon/`，改完用 `npx tauri icon ../assets-src/icon/icon.png` 重新產生。
換圖示後只重新打包不會更新 exe 裡的圖示，要先 `touch src-tauri/build.rs` 再 `npm run build`（產生的 android/、ios/ 資料夾用不到，可刪）。

## 部署

Vercel，Root Directory 設 `web`、Preset 選 Vite；`web/vercel.json` 讓 `/draft` 這類網址直接開也正常。
