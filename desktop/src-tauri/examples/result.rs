//! 開發用：對圖片檔跑比賽結果辨識（勝利／落敗／平手、地圖、對戰時間）。
//! cargo run --release --example result -- <meta.json> <圖片...>
//! 設 BW_RESULT_DEBUG=1 會印出每一塊讀到的字
use beyondwatch_lib::vision::img::Rgb;
use beyondwatch_lib::vision::ocr::{self, MapNames};
use beyondwatch_lib::vision::recognize::View;

fn main() {
  let args: Vec<String> = std::env::args().skip(1).collect();
  let meta: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&args[0]).expect("meta.json")).unwrap();
  let maps: Vec<MapNames> = meta["maps"]
    .as_array()
    .unwrap()
    .iter()
    .filter_map(|m| {
      let names = [&m["name"], &m["nameEn"]].iter().filter_map(|v| v.as_str().map(String::from)).collect();
      Some(MapNames { id: m["id"].as_str()?.to_string(), names })
    })
    .collect();
  #[cfg(windows)]
  {
    let r = ocr::Ocr::new();
    for f in &args[1..] {
      let im = image::open(f).expect("image").to_rgb8();
      let frame = Rgb::from_image(&im);
      let v = View::new(&frame);
      let t = std::time::Instant::now();
      let got = ocr::read_result(&r, &v, &maps);
      println!(
        "{} summary={} {:?} ({} ms)",
        std::path::Path::new(f).file_name().unwrap().to_string_lossy(),
        ocr::looks_like_summary(&v),
        got,
        t.elapsed().as_millis()
      );
    }
  }
  #[cfg(not(windows))]
  let _ = (maps, View::new, Rgb::new);
}
