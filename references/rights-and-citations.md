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

## 2. Verified Open-Access Museum Sources

| Institution | Image License | Metadata / Text License | Courtesy Credit Line Format |
| :--- | :--- | :--- | :--- |
| **National Palace Museum, Taipei (國立故宮博物院)** | Low-res (1M px): **CC0**; Medium-res: **CC BY 4.0** | **CC BY 4.0** | `國立故宮博物院，臺北，CC BY 4.0 @ www.npm.gov.tw` |
| **The Metropolitan Museum of Art (Met)** | Open Access (`isPublicDomain=true`): **CC0** | **CC0** (note: `metmuseum.org` essays are NOT CC0) | `The Metropolitan Museum of Art, New York (Open Access CC0)` |
| **Cleveland Museum of Art (CMA)** | `cc0=1`: **CC0-1.0** | **CC0-1.0** | `The Cleveland Museum of Art (Open Access CC0)` |
| **Art Institute of Chicago (AIC)** | `is_public_domain=true`: **CC0** | Artwork metadata **CC0**; `description` is **CC BY 4.0** | `Art Institute of Chicago (CC0 / description CC BY 4.0)` |
| **Rijksmuseum, Amsterdam** | Public Domain / **CC0** | Mostly **CC0** (verify per record) | `Rijksmuseum, Amsterdam (Public Domain / CC0)` |
| **National Gallery of Art (NGA)** | Open Access: **CC0-1.0** | **CC0-1.0** | `National Gallery of Art, Washington (Open Access CC0)` |
| **Japan ColBase (Tokyo/Kyoto/Nara/Kyushu National Museums)** | Expired-copyright works: Gov Standard Terms v2.0 (**CC BY**) | **CC BY** | `ColBase: Integrated Collections Database of the National Institutes for Cultural Heritage, Japan` |

## 3. Standard Citation Format in Responses

Always append a concise credit line whenever presenting an artwork:
> **Artist (Years)**, *Title* (Year). Collection. Public Domain / Open Access.
