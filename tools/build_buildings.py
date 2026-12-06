#!/usr/bin/env python3
"""建物樓層圖層（臺北市）：把臺北市建築管理工程處「臺北市建築執照套繪圖」SHP（TWD97 TM2）
轉成 WGS84 的精簡 JSON（buildings/taipei.json），網站開啟圖層時才載入。

資料集：https://data.gov.tw/dataset/151936（政府資料開放授權條款第1版，不定期更新）
下載：https://data.taipei/api/dataset/af067fb6-9e47-4f4c-a484-e72eba161319/resource/ccdfe8df-ef54-4c13-a93d-ba42968ced3b/download
欄位：bud_floor 樓層數、bud_const 構造、budatt_no 執照號碼（例如 101.0225.6F）。
注意：這是建築執照的套繪外框，不是全市每一棟建物；樓層 0 表示套繪圖上沒有填。

輸出格式：{"date":..., "f":[[樓層, 構造, 執照號, [環1, 環2...]], ...]}。
每個環是整數陣列 [x0, y0, dx1, dy1, dx2, dy2, ...]：x = 經度×1e5 − 12100000、y = 緯度×1e5 − 2500000，
之後每點存與前一點的差（約 1 m 精度），讓檔案小很多。
用法：python3 tools/build_buildings.py <解壓後的 shp 路徑（不含副檔名）> <資料版本日期>
需要 pyshp、pyproj。
"""
import json, os, sys
import shapefile
from pyproj import Transformer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src, date = sys.argv[1], sys.argv[2]
tf = Transformer.from_crs(3826, 4326, always_xy=True)
r = shapefile.Reader(src, encoding="utf-8")
out = []
for sr in r.iterShapeRecords():
    rec, shp = sr.record, sr.shape
    parts = list(shp.parts) + [len(shp.points)]
    rings = []
    for a, b in zip(parts[:-1], parts[1:]):
        pts = shp.points[a:b]
        lon, lat = tf.transform([p[0] for p in pts], [p[1] for p in pts])
        pts, last = [], None
        for x, y in zip(lon, lat):
            q = (round(x * 1e5) - 12100000, round(y * 1e5) - 2500000)
            if q != last: pts.append(q); last = q
        if len(pts) >= 3:
            ring = [pts[0][0], pts[0][1]]
            for (x0, y0), (x1, y1) in zip(pts[:-1], pts[1:]): ring += [x1 - x0, y1 - y0]
            rings.append(ring)
    if rings:
        out.append([int(rec["bud_floor"] or 0), rec["bud_const"] or "", rec["budatt_no"] or "", rings])
os.makedirs(os.path.join(ROOT, "buildings"), exist_ok=True)
with open(os.path.join(ROOT, "buildings", "taipei.json"), "w", encoding="utf-8") as f:
    json.dump({"date": date, "n": len(out), "f": out}, f, ensure_ascii=False, separators=(",", ":"))
print(len(out), "buildings")
