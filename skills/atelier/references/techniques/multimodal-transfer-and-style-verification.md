# Multimodal Transfer & 48-Master Style Verification

Atelier translates local **images**, **video frame sequences**, and **PCM audio** into provisional hand-painted studies across **48 public-domain works**, **9 physical media presets**, and **11 brushwork grammars**—completely offline with zero external Python dependencies and zero network uploads.

## 1. Eleven Brushwork Grammars Across 48 Masters

| Grammar | Physical Medium & Mark Behavior | Representative Masters |
| :--- | :--- | :--- |
| `monumental_raindrop` | Dense vertical *yudian cun* strokes + reserved valley mist band | Fan Kuan, Guo Xi, Li Tang, Jeong Seon |
| `splash_calligraphic` | Sweeping wet-dry ink arcs with *feibai* breaks & generous *Ma* | Xu Wei, Sesshū, Tōhaku, Ni Zan, Ma Yuan, Shitao |
| `rinpa_tarashikomi` | Oxidized silver-leaf square grid + wet-in-wet pooled mineral rings | Sakai Hōitsu |
| `ukiyoe_bokashi` | Hand-wiped horizontal *bokashi* wash + flat planes + carved keylines | Hokusai, Hiroshige |
| `fresco_geometry` | Dead-matte lime plaster mineral blocks + subtle *giornata* seams | Fra Angelico |
| `chiaroscuro_impasto` | Deep transparent umber glazes vs. sculpted lit impasto | Rembrandt, Caravaggio, La Tour, Chardin, Millet |
| `swirling_impasto` | Elongated directional tangent strokes with raised highlight edges | Van Gogh, Munch, Chen Cheng-po, Turner |
| `broken_taches` | Criss-crossing chromatic brush slabs with multiply glaze vibration | Monet, Cézanne, Morisot, Cassatt, Corot, Bruegel |
| `north_window_matte` | Hushed chalky low-contrast washes & soft lost edges | Vermeer, Hammershøi, Gwen John, Uemura Shōen |
| `charcoal_lithograph` | Coarse dry charcoal sweeps, directional cross-hatching & dust bloom | Käthe Kollwitz |
| `raking_bas_relief` | Oblique 26°/22° elevation heightfield & diagonal clay-knife marks | Huang Tu-shui |

## 2. How Each Input Modality Maps to Paint

- **Image**: Box-averaged to a `48 × 52` tonal/RGB grid with Sobel gradient magnitude and contour tangent (`atan2(gx, -gy)`), mapped through **10-band Kubelka–Munk subtractive pigment mixing** onto the chosen master's swatches.
- **Video**: Extracts temporal average structure, frame-to-frame luminance delta motion energy, and optical-flow-like directional trails rendered as sweeping dry-brush kinetic streaks.
- **Sound**: Pure Goertzel multi-band spectral analysis across `32` time windows maps **low frequencies (80–200 Hz)** to lower pooled grounds, **mid frequencies (360–1050 Hz)** to sweeping central brushwork, **high frequencies (1900–4200 Hz)** to fine upper accents, **onset transients** to vertical strokes, and **silent pauses** to untouched bare paper (*Ma*).

## 3. Zero-Dependency CLI Usage

```bash
# Transfer a local PNG/PPM image through a specific master
python3 skills/atelier/scripts/media_transfer.py --image photo.png --artist hokusai-great-wave-1831 --format png --output wave.png

# Transfer a local PCM WAV recording with automatic master selection
python3 skills/atelier/scripts/media_transfer.py --audio voice.wav --artist auto --format svg --output sound.svg

# Transfer ordered video frames directory
python3 skills/atelier/scripts/media_transfer.py --video-frames frames/ --artist turner-rain-steam-speed-1844 --format markdown

# Verify all 48 canon artists, 9 physical media, 11 grammars, and 3 modalities
python3 -IS scripts/verify_artist_styles.py --self-test
```

## 4. Guardrails

- User handwriting, photos, and marks on `#marks` / `#your-marks` are **never smoothed, cropped, filtered, or uploaded**.
- Every exported SVG keeps `<g id="your-marks"/>` on top of the transferred draft.
- Generated briefs strictly avoid 1st-order keyword soup and carry full artist, year, and museum credit lines.
