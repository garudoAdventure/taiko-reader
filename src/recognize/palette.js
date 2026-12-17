// 由範例圖 samples/Extreme_20End_EX_2.png（816×2672）實際取樣的顏色。
// 取樣座標 (x,y) 以原圖像素為準：
//   背景灰          (60,60)            → 204,204,204
//   軌道外框黑      (60,80)            → 0,0,0（2px）
//   軌道上下白邊    (60,82)、(60,108)  → 255,255,255（2px）
//   軌道漸層        (60,84)、(60,85)   → 212 / 170 灰
//   深色軌道        (60,95)            → 128,128,128
//   小節線          (215,88)、(407,88) → 255,255,255（2px 寬，橫跨整條軌道）
//   拍線            (47,88)、(71,88)   → 159 / 191 灰（2px 寬，較暗）
//   咚              (24,98)            → 255,66,66
//   咔              (354,96)           → 67,200,255
//   連打（黃）      (300,670)          → 255,239,67
//   氣球（橘）      (300,990)          → 255,191,67
//   GOGO 底色       (300,710)          → 255,192,192（軌道上方 18px 內）
//   HS 小字         (27,64)            → 255,0,0；BPM 小字 (27,68) → 0,0,255
// 抗鋸齒存在，因此以容差分類，不做精確比對。

export const COLORS = {
  bg: [204, 204, 204],
  laneDark: [128, 128, 128],
  bar: [255, 255, 255],
  don: [255, 66, 66],
  ka: [67, 200, 255],
  roll: [255, 239, 67],
  balloon: [255, 191, 67],
  gogo: [255, 192, 192],
};

const near = (v, t, tol) => Math.abs(v - t) <= tol;

export function classify(r, g, b) {
  const neutral = Math.abs(r - g) < 8 && Math.abs(g - b) < 8;
  if (neutral) {
    if (r >= 240) return 'bar';
    if (near(r, 204, 3)) return 'bg';
    if (near(r, 128, 12)) return 'laneDark';
    if (r >= 150 && r < 240) return 'lane';
    return 'other';
  }
  if (r > 200 && g < 130 && b < 130) return 'don';
  if (b > 200 && r < 140 && g > 150) return 'ka';
  if (r > 230 && g > 220 && b < 140) return 'roll';
  if (r > 230 && g >= 170 && g <= 215 && b < 130) return 'balloon';
  if (r > 240 && g >= 175 && g <= 210 && b >= 175 && b <= 210 && Math.abs(g - b) < 12) return 'gogo';
  return 'other';
}
