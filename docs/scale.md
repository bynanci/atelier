# 把畫放回紙上 · Print size

一條在手機上幾乎看不到的細線，拿到桌上可能有兩指寬。先選你想要的紙，再看筆尖落在哪裡。

## 用手邊的尺

1. 在畫稿下方開啟「紙上尺度」。輸入整幅寬度（1–500 cm），或借用[紙上課](../lessons/README.md)裡一件作品的寬度。以〈薩達節宴〉為例，31.8 cm 是整頁的寬。你的 1500 × 1620 畫面會變成 31.8 × 34.344 cm。館藏頁上的繪畫區和紙頁各有範圍，沒有套用到你的構圖。
2. 拿實體尺量螢幕上兩端短刻線之間的距離，在「實測」輸入毫米數。例如量到 45 mm 就填 45。沒有輸入時畫面只供預覽。校正值只用於當次檢視。換螢幕、改變顯示縮放、旋轉裝置後請重新量測。
3. 點小圖或拖曳選框。左右、上下兩個滑桿也能用方向鍵調整。公分數從全幅左上角起算。右邊顯示的局部取自目前畫面，手繪層仍在原處。關閉視窗即可回到草稿。
4. **列印這個局部**。選 A4 直向、實際大小或 100%，關閉「符合紙張」及瀏覽器頁首頁尾。先量下方的 50 mm 對照線。若長度不合，檢查列印比例和印表機設定。可儲存為 PDF。印出範圍最多 150 × 155 mm，只含框內像素。

## Take the full sheet into a room

**Print size → Take the full sheet into a room** creates an offline file on demand. It contains the full visible drawing, including visible handwriting or image material. Check the picture before sharing. The exported texture is a PNG made from the visible layers. The input passage, note, file paths, trajectory and imported file metadata are omitted. No WebXR session, online viewer, camera, analytics or room scan is involved.

- **GLB** is a glTF 2.0 file with an embedded PNG and a single unlit, two-sided plane. Open in a local glTF viewer. Platforms may choose a default scale or lighting.
- **USDZ** contains one ASCII USD scene and the PNG, uncompressed and aligned to 64-byte boundaries. The scene uses Y up, +Z facing the viewer and one metre per unit. Some Quick Look versions require a binary USDC layer. See the optional conversion below.
- The width of a reference sheet sets the width of your drawing. No museum image, frame, physical relief or original surface texture is reconstructed. The geometry is a flat print, with the aspect ratio of the drawing and its lower edge at ground level. Recheck size with a physical ruler if an external viewer permits repositioning or resizing.

### Optional Apple packaging

For a viewer that requires USDC, start with a **fresh USDZ from your own trusted export**. In a separate Python 3.12 test environment install `usd-core==26.11` once. Run this script offline in a new folder with a copy of your own export named `sheet.usdz`. Keep the studio, Skill and MCP installations separate. No dependency is needed to use the ordinary browser downloads.

```py
from pathlib import Path
from zipfile import ZipFile
from pxr import Sdf, Usd, UsdUtils

with ZipFile("sheet.usdz") as package:
    for name in ("plate.usda", "sheet.png"):
        with Path(name).open("xb") as target:
            target.write(package.read(name))
if Path("quick-look.usdz").exists():
    raise FileExistsError("quick-look.usdz")
if not UsdUtils.CreateNewARKitUsdzPackage(Sdf.AssetPath("plate.usda"), "quick-look.usdz"):
    raise RuntimeError("ARKit packaging failed")
stage = Usd.Stage.Open("quick-look.usdz")
if not stage or not stage.GetDefaultPrim():
    raise ValueError("USDZ has no default prim")
print(stage.GetDefaultPrim().GetPath())
```

### What was checked

On 2026-12-29 a local Chromium print of a 648 × 488 pixel selection from a 31.8 cm drawing produced a single A4 page. The requested area was 137.376 × 103.456 mm. The image bounds read back from the PDF were 137.319 × 103.452 mm and its check line measured 50.006 mm. The crop was the only raster stored. PDF rounding, printer margins and driver scaling can affect results. A physical printer check remains open.

The same 1500 × 1620 test sheet produced a 0.318 × 0.34344 metre plane. The Khronos glTF validator reported no errors or warnings and noted the original non-power-of-two texture dimensions. OpenUSD 26.11 parsed both the browser USDZ and a local USDC repack and returned no validation issues. On-device Quick Look and Android AR placement remain untested.

From source, run `node --test tests/scale.test.cjs`, `python3 scripts/build_studio.py` and `python3 tests/browser_scale.py`. The tests check physical units, texture identity, crop pixels, private text exclusion, model headers and keyboard-accessible controls. Screen calibration divides the width of the displayed rule in CSS pixels by its measured length in mm. The uncalibrated preview uses 96 CSS pixels per inch. The print uses the selected physical width independently of this preview.
