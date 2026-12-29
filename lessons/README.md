# 紙上課 · Paper lessons

在工作台或典藏畫廊選「紙上課」。展開畫名可查來源、作品年代與尺寸。兩張小畫都是 Atelier 為教學畫的抽象習作。按「並排播放」或慢慢拖動尺，找出兩邊開始分岔的那一刻。沒有分數、帳號、動態牆或練習天數。

## 亮處怎麼留下來

> 爸把燈留在巷口。水裡還有一盞，隔了好多年才亮。

看左邊的短筆往裡走，右邊的底色停在紙上。等右邊再落一層，亮處的位置偏了一點。我會把那條錯開的縫讀成兩段時間之間的距離。也許說話的人只想畫兩盞燈。

在一張紙上摺出中線。左右各放一點亮，一邊留出紙色，另一邊疊上暖色。保留兩張不同的讀法。可把[這段開頭和練習](pairs/light.json)換成自己的話。

## 重量往哪裡走

> 公車已經轉彎，我的影子還掛在上一站。

一次把力氣壓在紙的下方，一次在上挑時提筆。聽聽「已經」跟「還」隔了多久。把第二筆的停頓移到別處，原句可以不動。[教案與兩筆口述範例](pairs/weight.json)

## A quiet lesson with two sheets

Read the sentence once. Play the two neighbouring gestures. One reader can name a visible edge while another points to the moment the pressure changes. Try the same sentence with a different pause. Keep the original words, a description of the mark and a viewer's interpretation on separate lines. The person who brought the sentence decides what stays. Anyone may work silently or leave the page open.

The two paintings in each exercise are **references**. The small motion studies use hand-authored paths, a pressure curve and simulated bristle contact. They tell us nothing about the historical sequence in which an artist applied paint. The offline studio uses the same four exercises in both languages. On an empty editor, **Try these words** places the example in the input for revision. No existing text or drawing is replaced.

### Sources checked on 2026-12-29

These four teaching records are separate from the 48-work catalogue, the Skill's automatic selection and the 28-prompt baseline. Each study has two equally sized panels. They pair choices about marks across places without classifying entire cultures by a single technique. The catalogue facts and working translations are in [works.json](works.json). Width precedes height in the viewer. Artist years used for the cutoff come from the linked creator records. Museum attributions take precedence over simplified database fields.

| Work and museum record | Creator and evidence | Extent in cm | Digital image terms |
| --- | --- | --- | --- |
| [The Feast of Sada, 22v](https://www.metmuseum.org/art/collection/search/452111) · The Met, 1970.301.2 · [Q29385197](https://www.wikidata.org/wiki/Q29385197) | Painting attributed to [Sultan Muhammad](https://www.wikidata.org/wiki/Q6712884), d. c. 1555. The text is by Firdausi. The [object API](https://collectionapi.metmuseum.org/public/collection/v1/objects/452111) lists the author first. | Page 31.8 × 47. Painted area 23 × 24.1. | [Met Open Access · CC0](https://www.metmuseum.org/about-the-met/policies-and-documents/open-access) |
| [台北李春生紀念館（裏通）](https://www.tfam.museum/Collection/CollectionDetail.aspx?CID=3010) · 臺北市立美術館 · [Q63860278](https://www.wikidata.org/wiki/Q63860278) | [倪蔣懷](https://www.wikidata.org/wiki/Q7258074), 1894–1943. Watercolour on canvas, 1929. CID 3010 identifies the web record. | Canvas 58.5 × 43.4 | [北美館政府網站資料開放宣告](https://www.tfam.museum/Common/Page.aspx?m=4&ddlLang=zh-tw)要求註明來源，部分圖像另需同意。本教案僅連結館藏頁。 |
| [Two Elephants Fighting in a Courtyard Before Muhammad Shah](https://www.clevelandart.org/art/2005.1) · Cleveland Museum of Art, 2005.1 · [Q60480284](https://www.wikidata.org/wiki/Q60480284) | Attributed to [Nainsukh](https://www.wikidata.org/wiki/Q1252229), 1710–1778. John L. Severance Fund. | Overall 42 × 62.5 | [CMA Open Access · CC0](https://www.clevelandart.org/open-access) |
| [Don Chepito](https://www.nga.gov/artworks/163508-don-chepito) · National Gallery of Art, Washington, 2013.135.6 · [Q77005878](https://www.wikidata.org/wiki/Q77005878) | [José Guadalupe Posada](https://www.wikidata.org/wiki/Q732526), 1852–1913. Gift of Christopher and Beverly With in memory of Karl and Gerda With. | Sheet 22.86 × 25.4 | [NGA Open Access · CC0](https://www.nga.gov/artworks/free-images-and-open-access) |

The galleries fetch no images for these lessons. External links open without a referrer. A historical work's age alone does not grant reuse of a specific photograph. Check the original record for your jurisdiction and use. The Met's [catalogue API](https://metmuseum.github.io/) uses `v1.1/search` for paged search and `v1/objects/{id}` for individual records. A search hit is only an identity hint.

### 共筆 · Add a lesson

Use a small static file, review it in a pull request and keep it readable without a build service. The teaching texts are CC BY 4.0 and the code is MIT. Keep other people's stories, handwriting and class records off the public repository.

1. Copy [a pair](pairs/light.json) to `lessons/pairs/my-pair.json`. Use the filename stem as `id`. Give each language a title, a freely editable passage, one tentative reading and a hands-on paper exercise. No quiz, diagnostic judgment, direct imitation or request to upload anything.
2. Select two distinct work IDs and give equal space to each. For each side, write a verb, an observed detail with context and a movement someone can try. Reuse `gather`, `layer`, `brace` or `lift`, or contribute an original diagram and tests. Keep text literal and links out of prose fields.
3. For new works supply the museum permalink and credit, object and maker Q-items, date checked, supported death year through 1955, measured extent, source for the digital terms and uncertainty of attribution. A new museum needs a reviewed source rule. Changes to the core catalogue still use the project's Curatorial RFC.
4. In the source checkout, run `python3 -IS scripts/check_lessons.py --sync`, inspect the generated data, then run `python3 -IS scripts/check_lessons.py`. The optional `--online` checks public metadata and terms only. It does not validate a translation, infer legal status, or request scans. Use `python3 scripts/build_studio.py` and `python3 tests/browser_lessons.py` for both offline entry points.

Include both languages, the two source notes and a no-network test in the proposed change. A contribution can start as a local edit. No login is needed to use or teach the lesson.
