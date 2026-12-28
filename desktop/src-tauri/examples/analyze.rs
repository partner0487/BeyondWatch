//! 開發用：對圖片檔跑計分面板辨識（放在 examples，才不會被打包進安裝檔）。
//! cargo run --release --example analyze -- <meta.json> <圖片...>
//! 地圖的國服名稱讀 meta.json 同資料夾的 relations.json
use std::collections::HashMap;
use std::time::Instant;

use beyondwatch_lib::vision::img::Rgb;
use beyondwatch_lib::vision::ocr::{self, MapNames};
use beyondwatch_lib::vision::recognize::{Db, Role, analyze};

fn main() {
  let args: Vec<String> = std::env::args().skip(1).collect();
  let meta: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&args[0]).expect("meta.json")).unwrap();
  let roles: HashMap<String, Role> = meta["heroes"]
    .as_array()
    .unwrap()
    .iter()
    .filter_map(|h| Some((h["id"].as_str()?.to_string(), Role::parse(h["role"].as_str()?)?)))
    .collect();
  let rel: serde_json::Value = std::path::Path::new(&args[0])
    .parent()
    .and_then(|d| std::fs::read_to_string(d.join("relations.json")).ok())
    .and_then(|s| serde_json::from_str(&s).ok())
    .unwrap_or_default();
  let maps: Vec<MapNames> = meta["maps"]
    .as_array()
    .unwrap()
    .iter()
    .filter_map(|m| {
      let id = m["id"].as_str()?.to_string();
      let mut names: Vec<String> = [&m["name"], &m["nameEn"], &rel["maps"][&id]["nameCn"]]
        .iter()
        .filter_map(|v| v.as_str().map(String::from))
        .collect();
      names.dedup();
      Some(MapNames { id, names })
    })
    .collect();
  let heroes: Vec<MapNames> = meta["heroes"]
    .as_array()
    .unwrap()
    .iter()
    .filter_map(|h| {
      let id = h["id"].as_str()?.to_string();
      let names = [&h["name"], &h["nameEn"]]
        .iter()
        .filter_map(|v| v.as_str().map(String::from))
        .collect();
      Some(MapNames { id, names })
    })
    .collect();
  #[cfg(windows)]
  let reader = ocr::Ocr::new();
  let t = Instant::now();
  let mut db = Db::new(roles).expect("pack");
  if std::env::var("BW_NO2D").is_ok() {
    db.clear_faces2d();
  }
  eprintln!("模板載入 {:?}", t.elapsed());
  for f in &args[1..] {
    let im = image::open(f).expect("image").to_rgb8();
    let frame = Rgb::from_image(&im);
    let t = Instant::now();
    let r = analyze(&db, &frame);
    let dt = t.elapsed();
    let name = std::path::Path::new(f).file_name().unwrap().to_string_lossy();
    let t = Instant::now();
    let point = db.letters.read(&beyondwatch_lib::vision::recognize::View::new(&frame));
    let pt_dt = t.elapsed();
    match r {
      None => {
        let hero = beyondwatch_lib::vision::recognize::is_hero_select(&beyondwatch_lib::vision::recognize::View::new(&frame));
        println!("{name}: 不是計分面板 ({dt:?})  控制點 {point:?} ({pt_dt:?})  換角畫面 {hero}");
        {
          // 禁用投票畫面：隊伍禁用分數、英雄格子位置
          let v = beyondwatch_lib::vision::recognize::View::new(&frame);
          let t = Instant::now();
          let team = beyondwatch_lib::vision::recognize::read_team_bans(&db, &v);
          let t_team = t.elapsed();
          let t = Instant::now();
          let grid = beyondwatch_lib::vision::recognize::read_ban_grid(&db, &v);
          println!(
            "  ban  : 隊伍在投 {team:?} ({t_team:?})  格子 {} ({:?})",
            grid.as_ref().map_or("None".to_string(), |g| format!("{} 隻", g.len())),
            t.elapsed()
          );
          if std::env::var("BW_GRID").is_ok() {
            let cells = beyondwatch_lib::vision::recognize::ban_grid_cells(&db, &v);
            let mut ids: Vec<&String> = cells.iter().map(|c| &c.0).collect();
            ids.sort();
            let dups: Vec<_> = ids.windows(2).filter(|w| w[0] == w[1]).map(|w| w[0]).collect();
            println!("    格子 {} 格，重複 {dups:?}", cells.len());
            for (id, r, s) in &cells {
              println!(
                "    {} {id} {:.0} {:.0} {:.0} {:.0} {s:.2}",
                if *s < 0.75 { "低分" } else { "cell" },
                r[0],
                r[1],
                r[2],
                r[3]
              );
            }
          }
        }
        #[cfg(windows)]
        {
          let v = beyondwatch_lib::vision::recognize::View::new(&frame);
          if let Ok(dir) = std::env::var("BW_DUMP") {
            let _ = ocr::banner_name(&v)[1].to_image().save(format!("{dir}/{name}.name.png"));
            let _ = ocr::banner_side(&v)[0].to_image().save(format!("{dir}/{name}.side.png"));
          }
          if let Some(pre) = beyondwatch_lib::vision::recognize::read_preselect(&db, &v) {
            let mut map = None;
            let texts = reader.read_with(&beyondwatch_lib::vision::recognize::preselect_map(&v), |s| {
              map = ocr::match_banner(s, &maps);
              map.is_some()
            });
            let prefs: Vec<String> = pre
              .prefs
              .iter()
              .map(|p| p.as_ref().map_or("-".into(), |p| format!("{}({:.2})", p.id, p.score)))
              .collect();
            println!("  預選 {name}: 職責 {:?} 偏好 {} 地圖 {map:?} {texts:?}", pre.role, prefs.join(" "));
          }
          let t = Instant::now();
          let tb = Instant::now();
          if let Some(b) = ocr::read_ban_screen(&reader, &v, &heroes) {
            println!("  禁用畫面 {name}: {b:?} ({:?})", tb.elapsed());
          }
          let got = ocr::read_banner(&reader, &v, &maps);
          if got.is_some() || std::env::var("BW_BANNER_ALL").is_ok() {
            println!("  banner {name}: {got:?} ({:?})", t.elapsed());
          }
        }
      }
      Some(b) => {
        let fmt = |s: &beyondwatch_lib::vision::recognize::Slot| {
          format!(
            "{:?}:{}({:.2}/{:.2}{})L{:.0}",
            s.state,
            s.hero.as_deref().unwrap_or("-"),
            s.score,
            s.margin,
            s.source,
            beyondwatch_lib::vision::face_lum(&s.image)
          )
        };
        println!("{name} ({dt:?}) me={:?}", b.me);
        println!(
          "  bans : {}",
          b.bans
            .iter()
            .map(|p| format!("{}({:.2})", p.id, p.score))
            .collect::<Vec<_>>()
            .join(" ")
        );
        println!("  ally : {}", b.ally.iter().map(fmt).collect::<Vec<_>>().join(" "));
        println!("  enemy: {}", b.enemy.iter().map(fmt).collect::<Vec<_>>().join(" "));
        {
          use beyondwatch_lib::vision::recognize as rz;
          let v = rz::View::new(&frame);
          if let Some(left) = rz::panel_left(&v) {
            let rows = rz::rows(&v, left);
            let r = |ys: &[f64]| {
              ys.iter()
                .map(|&y| format!("{:?}", rz::row_role(&v, left, y, rows.h)))
                .collect::<Vec<_>>()
                .join(" ")
            };
            println!("  rows : {} 列", rows.ally.len());
            println!("  roles: {} | {}", r(&rows.ally), r(&rows.enemy));
            let t = std::time::Instant::now();
            let hits = rz::rank_hits(&db, &v);
            println!(
              "  rank : {:?} 最像 {:?} ({:?})",
              b.rank.as_ref().map(|r| (&r.low, &r.high)),
              hits,
              t.elapsed()
            );
          }
        }
        #[cfg(windows)]
        {
          let t = Instant::now();
          let hdr = ocr::header(&beyondwatch_lib::vision::recognize::View::new(&frame));
          let mut found = None;
          let texts = reader.read_with(&hdr, |s| {
            found = ocr::match_map(s, &maps);
            found.is_some()
          });
          println!("  map  : {:?}  {:?} ({:?})", found, texts, t.elapsed());
        }
      }
    }
  }
}
