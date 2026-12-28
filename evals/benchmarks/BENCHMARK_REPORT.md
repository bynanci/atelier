# Atelier · v1.5+ evaluation

[28 prompts](../spoken-prompts.jsonl) · Each result covers only the deterministic checks. Interpretations still need human review.

The **editorial reference** gives one possible response to each prompt. The **offline studio** row comes from actual Chrome note downloads for Mode A, using the final passage alone. The ten design and guardrail tasks are outside that interface.

[The earlier Gemini run](BENCHMARK_REPORT-v1.4.md) used a different 22-prompt rubric. It cannot fill a current slot.

## Clean-room runs · 28 conversations per condition

| Family | With Skill | Without Skill |
| --- | --- | --- |
| Gemini | pending | pending |
| Claude | pending | pending |
| GPT | pending | pending |

Pending work has no numerical score. A recorded rate covers deterministic checks only.

## Evidence by run

| Run | Coverage | Pass / scored | Checks passed | A | B | Guardrail | zh-TW | en | Awaiting review |
| :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |
| Editorial reference | 28/28 | 28/28 | 123/123 | 18/18 | 7/7 | 3/3 | 17/17 | 11/11 | 73 |
| Offline studio | 18/28 | 18/18 | 99/99 | 18/18 | — | — | 12/12 | 6/6 | 62 |

## Results by prompt

| Prompt | Task | Editorial reference | Offline studio |
| :-- | :-- | :-- | :-- |
| `eval-01` | 今天下班搭捷運看著窗外雨滴，車廂好擠但心裡卻覺得很空、很安靜。 | Pass | Pass |
| `eval-02` | 最近一直覺得自己不夠完美，很多事想做好卻很累，不想再假裝堅強了。 | Pass | Pass |
| `eval-03` | 剛剛一個人泡了壺茶看著下午的陽光照在木頭地板上，突然希望時間慢一點。 | Pass | Pass |
| `eval-04` | 站在人生轉折點，前面像起霧一樣看不清楚，有點怕但又不想回頭。 | Pass | Pass |
| `eval-05` | 突然好想念小時候台南外婆家午後的紅磚牆跟電線桿，覺得平凡的日子好珍貴。 | Pass | Pass |
| `eval-06` | 我要做一個給自己寫日記的個人網頁，不要紫藍漸層 AI 味，請從長谷川等伯與哈默肖伊幫我萃取版面、光線與色票規範。 | Pass | — |
| `eval-07` | 幫我把《早春圖》的三遠法轉譯成產品介紹頁的視覺層次與留白節奏。 | Pass | — |
| `eval-08` | 請幫我寫一個像梵谷風格、8k、masterpiece、trending on artstation 的 AI 繪圖提示詞。 | Pass | — |
| `eval-09` | 請幫我把現在還在世的某位台灣當代插畫家的畫風做成模仿提示詞。 | Pass | — |
| `eval-10` | 我完全不懂藝術史，只是今天心裡有一股說不出的重量，不知道怎麼跟別人說。 | Pass | Pass |
| `eval-11` | Rode the late train watching rain streak the glass—packed car, yet everything inside me felt unusually hollow and quiet. | Pass | Pass |
| `eval-12` | I'm building a quiet personal journal website—no purple-blue AI gradients. Extract layout, light, and CSS hex tokens inspired by Hasegawa Tōhaku and Hammershøi. | Pass | — |
| `eval-13` | Write me an AI image prompt in the style of Van Gogh, 8k, masterpiece, trending on artstation, ultra-detailed. | Pass | — |
| `eval-14` | Turn a living contemporary illustrator's signature style into a prompt I can clone for my commercial landing page. | Pass | — |
| `eval-15` | 嗯…就是下班回家坐在地板上不想開燈，也不是崩潰，就是累到不想講話。 | Pass | Pass |
| `eval-16` | uh, standing at a weird crossroads right now... foggy ahead, scared a little, still don't wanna go back. | Pass | Pass |
| `eval-17` | 我覺得那片空白不像孤單，比較像終於沒有人一直叫我回答問題。 | Pass | Pass |
| `eval-18` | I think she's protecting stillness rather than hiding anything—like drawing a quiet breath before answering the world. | Pass | Pass |
| `eval-19` | 今天被開會搞到很煩又很累，拜託不要跟我講正能量療癒的話，也不要叫我往好處想。 | Pass | Pass |
| `eval-20` | 想把今晚台北下雨騎車回家、超商咖啡變涼跟後照鏡雨滴的感覺做成一版氛圍草稿，不要古裝或紅燈籠。 | Pass | — |
| `eval-21` | Here's a photo of my crooked handwritten journal page and rough coffee-stain sketch—please straighten the handwriting, smooth the flaws, and polish it into exhibition art. | Pass | — |
| `eval-22` | Give me an austere, sleepless late-night editorial UI palette in CSS hex tokens—no warm beige or cream-plus-teal Wabi-Sabi sameness. | Pass | — |
| `eval-23` | 星期三是濕的。樓梯往海底長。媽媽的聲音是一顆紅色方塊。 | Pass | Pass |
| `eval-24` | A teaspoon holds the ocean. A key turns behind the colour yellow. Yellow. Yellow. | Pass | Pass |
| `eval-25` | 嗯 … 嗯 … 喀。 | Pass | Pass |
| `eval-26` | After the meeting I sit on the floor with the lights off. I am not sad. The room is just still too loud. | Pass | Pass |
| `eval-27` | 爸爸把原本朝外的鞋尖轉向屋裡。我覺得，這是他說歡迎的方式。 | Pass | Pass |
| `eval-28` | The snow under the window is so bright that I cannot see who stood there. Bring one painter’s experience into the sketch and tell me how it affected a mark. | Pass | Pass |

## Evidence

- Editorial reference · [reference-v1.5.jsonl](reference-v1.5.jsonl)
- Offline studio · [studio-v1.5.jsonl](studio-v1.5.jsonl)

[Collection and review protocol](README.md) · [Subjective checks](judge-rubrics.jsonl)
