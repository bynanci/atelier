# Rights, Public Domain & Citation Gate (Default-Deny)

`atelier` operates on a **fail-closed (default-deny)** rights policy. If an artwork's public-domain status or museum license is ambiguous, do not include it in `canon.json` or recommend imitating its visual signature.

## 1. Jurisdiction Baselines (as of 2026–2027)

- **Global Core Standard for `canon.json`**: Require `death_year <= 1955` (70+ years post-mortem) so every core masterwork is safely in the public domain across:
  - **Taiwan Copyright Act (著作權法)**: Art. 30 economic rights expire **life + 50 years** (Art. 35: Dec 31 of the final year). **Critical**: Art. 18 and Art. 43 preserve **moral rights (著作人格權)** perpetually—always credit the artist accurately and never distort attribution.
  - **EU / UK**: Standard term is **life + 70 years**.
  - **United States**: Works published **before 1931** entered PD by Jan 1, 2026 (works from **1931** enter PD on Jan 1, 2027).
- **20th-Century Modern Masters (e.g., Giorgio Morandi d. 1964, Edward Hopper d. 1967, Mark Rothko d. 1970)**:
  - May be discussed **conceptually** in `references/techniques/visual-grammar.md` (e.g., tonal restraint, architectural solitude) without bundling images or generating direct imitation prompts, until global 70-year PD clearance is reached.
- **Living Artists**: Strictly out of scope for style imitation. Decline politely and redirect to public-domain visual grammar or abstract principles of light, color, and composition.

## 2. Open-Access & Reference Museum Sources

`atelier` never bundles third-party artwork image files in the repository. It distinguishes between **Open-Access (CC0 / CC BY)** institutional records and **Reference-Only** museum catalog links for public-domain works:

### Verified Open-Access Collections (Image &/or Metadata Reuse)

| Institution | Image License | Metadata / Text License | Courtesy Credit Line Format |
| :--- | :--- | :--- | :--- |
| **National Palace Museum, Taipei (國立故宮博物院)** | Low-res (1M px): **CC0**; Medium-res: **CC BY 4.0** | **CC BY 4.0** | `國立故宮博物院，臺北，CC BY 4.0 @ www.npm.gov.tw` |
| **The Metropolitan Museum of Art (Met)** | Open Access (`isPublicDomain=true`): **CC0** | **CC0** (note: `metmuseum.org` essays are NOT CC0) | `The Metropolitan Museum of Art, New York (Open Access CC0)` |
| **Cleveland Museum of Art (CMA)** | `cc0=1`: **CC0-1.0** | **CC0-1.0** | `The Cleveland Museum of Art (Open Access CC0)` |
| **Art Institute of Chicago (AIC)** | `is_public_domain=true`: **CC0** | Artwork metadata **CC0**; `description` is **CC BY 4.0** | `Art Institute of Chicago (CC0 / description CC BY 4.0)` |
| **Rijksmuseum, Amsterdam** | Public Domain / **CC0** | Mostly **CC0** (verify per record) | `Rijksmuseum, Amsterdam (Public Domain / CC0)` |
| **National Gallery of Art (NGA)** | Open Access: **CC0-1.0** | **CC0-1.0** | `National Gallery of Art, Washington (Open Access CC0)` |
| **Japan ColBase (Tokyo/Kyoto/Nara/Kyushu National Museums)** | Expired-copyright works: Gov Standard Terms v2.0 (**CC BY**) | **CC BY** | `ColBase: Integrated Collections Database of the National Institutes for Cultural Heritage, Japan` |

### Reference-Only Catalog Links (Underlying Artwork Is PD; Check Photo Terms Before Reuse)

| Institution / Archive | Usage Note in `atelier` | Courtesy Credit Line Format |
| :--- | :--- | :--- |
| **Tate, London** | Catalog permalink reference; photographic reproduction rights vary—do not bundle images. | `Tate, London (Public Domain artwork; reference link)` |
| **The National Gallery, London** | Catalog permalink reference; verify institutional image licensing before reproducing photos. | `The National Gallery, London (Public Domain artwork; reference link)` |
| **Hamburger Kunsthalle** | Online collection permalink (`HK-5161`); verify photographic rights before republishing. | `Hamburger Kunsthalle, Hamburg (Public Domain artwork; reference link)` |
| **Musée d'Orsay, Paris** | Referenced via Google Arts & Culture partner asset pages; do not bundle RMN-GP photography. | `Musée d'Orsay, Paris (Public Domain artwork; reference link)` |
| **National Museum, Oslo (Nasjonalmuseet)** | Collection permalink (`NG.M.01914`); verify per-object download license before reuse. | `Nasjonalmuseet, Oslo (Public Domain artwork; reference link)` |
| **Van Gogh Museum, Amsterdam** | Collection permalink (`s0176V1962`); verify museum download terms before republishing photos. | `Van Gogh Museum, Amsterdam (Public Domain artwork; reference link)` |
| **Academia Sinica / Chen Cheng-po Cultural Foundation** | Digital archive record (`OCJ1-14-0001`) for 1927 *Outside Chiayi Street II* (private collection); underlying work is PD (`death_year=1947`), archival photography rights respected. | `Private Collection; digitized by Academia Sinica & Chen Cheng-po Cultural Foundation` |
| **National Museum of Korea, Seoul (국립중앙박물관)** | Referenced via Wikimedia Commons PD-Art records for National Treasure No. 216 (*Inwangjesaekdo*, `death_year=1759`) and National Treasure No. 180 (*Sehando*, `death_year=1856`); check museum media terms before reproducing photos. | `National Museum of Korea, Seoul (Public Domain artwork; reference link)` |
| **The National Museum of Modern Art, Tokyo (東京国立近代美術館)** | Cultural Heritage Online permalink (`Bunka-89756`) for Uemura Shōen's *Mother and Child* (`death_year=1949`); do not bundle images. | `The National Museum of Modern Art, Tokyo (Public Domain artwork; reference link)` |
| **Hilma af Klint Foundation, Stockholm** | Referenced via Wikimedia Commons PD-Art record (`The Swan, No. 17`, `death_year=1944`); verify foundation photographic rights before republishing. | `Hilma af Klint Foundation, Stockholm (Public Domain artwork; reference link)` |

## 3. Standard Citation Format in Responses

Always append a concise credit line whenever presenting an artwork:
> **Artist (Years)**, *Title* (Year). Collection. Public Domain / Open Access.

## 4. Opt-In Zero-Tracker IIIF Brushstroke Crops (v1.3)

`atelier` remains **offline-first with zero network requests by default**. Optional `rights.iiif_manifest` and `rights.detail_crop_url` fields in `canon.json` are strictly default-deny and allowed only for verified open-access IIIF collections:

| Institution | IIIF Policy in `atelier` | Mandatory License & Attribution |
| :--- | :--- | :--- |
| **National Palace Museum, Taipei (6 works)** | Verified `iiifod.npm.gov.tw/iiif/2/` crops (bounded `<= 1200px`) & `GetJson` manifests (5/6 verified; `guan-daosheng-bamboo-rock-1310` manifest-only pending residential `imageName` verification). | **`CC BY 4.0`** — must render `國立故宮博物院，臺北，CC BY 4.0 @ www.npm.gov.tw` beneath every loaded crop. |
| **Rijksmuseum, Amsterdam (2 works)** | IIIF Image 3.0 & Presentation 3.0 via `iiif.micr.io` (`QkOGy`, `uRWXq`). Catalog `rights.source_url` stays `www.rijksmuseum.nl/...`. | **`CC0`** — `Rijksmuseum, Amsterdam (...) · Public Domain / CC0`. |
| **National Gallery of Art, Washington (1 work)** | `api.nga.gov/iiif/` crop verified `openaccess=1` (`corot-ville-davray-1865`). | **`CC0`** — `National Gallery of Art, Washington (1955.9.1) · Open Access CC0`. |
| **Art Institute of Chicago (2 works)** | Verified `is_public_domain=true` (`16568`, `111442`), bounded allowlisted `full/800,/0/default.jpg` + `api.artic.edu` manifest; click-to-load only with graceful fallback for Cloudflare challenges. | **`CC0`** — `Art Institute of Chicago (...) · Public Domain CC0`. |
| **Tate, London & 23 other reference-only works (25 total)** | **Hard-denied** from IIIF fields in `scripts/validate_canon.py`; strictly permalink-only. | Catalog permalink credit line only. |

In `gallery/index.html`, no `<img>` or `fetch()` executes on load; clicking a detail button sends **1 request** with `referrerpolicy="no-referrer"` (and no `crossorigin` attribute so `file://` works cleanly), displays the verbatim attribution and license, and falls back calmly to the museum permalink when offline or WAF-challenged.
