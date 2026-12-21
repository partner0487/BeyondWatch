//! 開發用：對圖片檔跑計分面板辨識。
//! cargo run --release --bin analyze -- <meta.json> <圖片...>
use std::collections::HashMap;
use std::time::Instant;

use beyondwatch_lib::vision::img::Rgb;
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
    match r {
      None => println!("{name}: 不是計分面板 ({dt:?})"),
      Some(b) => {
        let fmt = |s: &beyondwatch_lib::vision::recognize::Slot| {
          format!(
            "{:?}:{}({:.2}/{:.2}{})",
            s.state,
            s.hero.as_deref().unwrap_or("-"),
            s.score,
            s.margin,
            s.source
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
      }
    }
  }
}
