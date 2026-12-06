#!/usr/bin/env python3
"""風能資源圖層：從 Global Wind Atlas v4（DTU 與世界銀行，CC BY 4.0）抓臺灣範圍的
100 m 高度年平均風速與風功率密度，轉成網站用的靜態檔（wind/ 目錄）。

為什麼不直接連：GWA 官方「國家 GeoTIFF 下載」不提供臺灣（TWN 回 Country not found／403），
網頁版地圖用的是 tiles-stag.ramtt.xyz 這台沒有公開文件的 staging 圖磚伺服器，網址隨時可能改，
所以先抓下來存成靜態檔，網站不依賴外部伺服器。

輸出：
  wind/ws100.png    100 m 年平均風速，分級上色（顯示用）
  wind/pd100.png    100 m 風功率密度，分級上色（顯示用）
  wind/val100.png   點查用的數值圖：R = 風速 × 20（0.05 m/s 一級），G、B = 風功率密度（W/m²，高位、低位），A = 0 表示無資料
  wind/meta.js      範圍（Web Mercator 圖磚邊界換算的經緯度）、分級、資料日期

用法（repo 根目錄）：python3 tools/build_wind.py [圖磚快取目錄]
需要 numpy、tifffile、imagecodecs、Pillow。
"""
import json, math, os, sys, time, urllib.request, datetime
import numpy as np, tifffile
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "wind")
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, ".gwa-cache")
Z = 9
W, E, S, N = 119.25, 122.1, 21.85, 25.35   # 臺灣本島、澎湖、綠島、蘭嶼與西部近海（不含金門、馬祖）
TILE = "https://tiles-stag.ramtt.xyz/titiler/gwa4_3857/{lay}_mean_hgt100m/tiles/WebMercatorQuad/{z}/{x}/{y}.tif"

tx = lambda lon: int((lon + 180) / 360 * 2 ** Z)
ty = lambda lat: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** Z)
lon_of = lambda x: x / 2 ** Z * 360 - 180
lat_of = lambda y: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / 2 ** Z))))
XS = range(tx(W), tx(E) + 1)
YS = range(ty(N), ty(S) + 1)

# 分級（下限值）與顏色：藍→綠→黃→橙→紅→紫，風速與風功率密度共用同一組色票
COLORS = ["#2c3e8c", "#2f6db5", "#3a9bd0", "#5cc3c7", "#7fd3a0", "#b5e07a", "#e6e65c",
          "#f6c445", "#f59c34", "#ec6a2b", "#d63b2b", "#a8233f", "#7a1d5c"]
WS_BREAKS = [0, 3, 4, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 10]          # m/s
PD_BREAKS = [0, 50, 100, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1200]  # W/m²


def fetch(lay):
    os.makedirs(CACHE, exist_ok=True)
    rows = []
    for y in YS:
        row = []
        for x in XS:
            f = os.path.join(CACHE, f"{lay}_{x}_{y}.tif")
            if not os.path.exists(f):
                u = TILE.format(lay=lay, z=Z, x=x, y=y)
                for k in range(3):
                    try:
                        d = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"}), timeout=60).read()
                        open(f, "wb").write(d); break
                    except Exception as e:
                        print("retry", u, e); time.sleep(3)
            row.append(tifffile.imread(f).astype(np.float32))
        rows.append(np.hstack(row))
    return np.vstack(rows)


def classify(a, breaks):
    rgb = np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in COLORS], np.uint8)
    idx = np.clip(np.searchsorted(np.array(breaks), a, side="right") - 1, 0, len(breaks) - 1)
    img = np.zeros(a.shape + (4,), np.uint8)
    img[..., :3] = rgb[idx]
    img[..., 3] = np.where(np.isfinite(a) & (a > -900), 255, 0)
    return img


def main():
    os.makedirs(OUT, exist_ok=True)
    ws, pd = fetch("ws"), fetch("pd")
    bad = ~np.isfinite(ws) | (ws < -900) | ~np.isfinite(pd) | (pd < -900)
    ws = np.clip(np.nan_to_num(ws), 0, 12.75); pd = np.clip(np.nan_to_num(pd), 0, 65535)
    for name, a, br in (("ws100", ws, WS_BREAKS), ("pd100", pd, PD_BREAKS)):
        img = classify(np.where(bad, -999, a), br)
        Image.fromarray(img, "RGBA").save(os.path.join(OUT, name + ".png"), optimize=True)
    v = np.zeros(ws.shape + (4,), np.uint8)
    v[..., 0] = np.round(ws * 20).astype(np.uint8)
    p = np.round(pd).astype(np.uint16)
    v[..., 1] = p >> 8; v[..., 2] = p & 255; v[..., 3] = np.where(bad, 0, 255)
    Image.fromarray(v, "RGBA").save(os.path.join(OUT, "val100.png"), optimize=True)
    meta = dict(bounds=[[lat_of(YS[-1] + 1), lon_of(XS[0])], [lat_of(YS[0]), lon_of(XS[-1] + 1)]],
                size=[ws.shape[1], ws.shape[0]], colors=COLORS, ws=WS_BREAKS, pd=PD_BREAKS,
                fetched=datetime.date.today().isoformat(), height=100, zoom=Z)
    open(os.path.join(OUT, "meta.js"), "w", encoding="utf-8").write(
        "// 由 tools/build_wind.py 產生，請勿手改\nwindow.GWA_META=" + json.dumps(meta, ensure_ascii=False) + ";\n")
    print("ok", ws.shape, "ws", float(ws[~bad].min()), float(ws[~bad].max()), "pd max", float(pd[~bad].max()))


if __name__ == "__main__":
    main()
