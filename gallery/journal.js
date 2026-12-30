// Read the relationships in a passage. The narrator here is a viewer.
// Nothing in the reading establishes a fact about the author's private life.
"use strict";
const AtelierJournal = (() => {
  function read(model, language) {
    const say = (zh, en) => (language === "zh" ? zh : en);
    const quote = (text) => {
      const chars = Array.from(text);
      let excerpt = chars.slice(0, 72).join("");
      if (chars.length > 72 && /[—–]/.test(excerpt)) {
        excerpt = excerpt.split(/[—–]/)[0].trim() || excerpt;
      } else if (chars.length > 72 && /[a-z]/i.test(chars[71] + chars[72])) {
        excerpt = excerpt.replace(/\s+\S*$/, "");
      }
      return say("「" + excerpt + "」", "“" + excerpt + "”");
    };
    const { pieces, marks, raw, boundary: limit } = model;
    if (limit) {
      const at = quote(limit.raw);
      if (model.bare) {
        if (!raw.trim()) return say("紙上只有紙紋。", "Only the grain of the paper is here.");
        if (limit.type === "hand")
          return say("讀到" + at + "，我把第一筆留給你。", "At " + at + " I left the first mark to you.");
        return say("我在" + at + "停下來，紙上還沒有落墨。",
          "I paused at " + at + " and left the paper unmarked.");
      }
      if (limit.type === "hand")
        return say("讀到" + at + "，我把筆提起來。下一筆的位置和力道都留給你。",
          "At " + at + " I lifted the brush. Where the next stroke begins and how hard it presses are yours.");
      if (limit.type === "stop")
        return say("我畫到" + at + "就收筆，後面的話留在原文裡。",
          "I stopped at " + at + ". The words that follow stay in the passage.");
    }
    const bits = pieces.map((piece) => piece.raw);
    const first = quote(bits[0]),
      last = quote(bits.at(-1));
    const person =
      /外婆|外公|阿公|阿嬤|阿媽|阿爸|爺爺|奶奶|祖母|祖父|媽媽|爸爸|母親|父親|爸媽|妹妹|姐姐|姊姊|弟弟|哥哥|老師|朋友|女兒|兒子|伴侶|愛人|小孩|孩子|同事|鄰居|那個人|\b(?:grandma|grandpa|grandmother|grandfather|mum|mom|dad|mother|father|sister|brother|friend|neighbour|neighbor|child|son|daughter|teacher|partner)\b/i;
    const people = bits.find((s) => person.test(s));
    const kin = people?.match(person)[0];
    const negative =
      /不是|不像|沒有|並非|不想|不開|不再|不要|別畫|不需要|沒開|\b(?:no|not|never|isn't|didn't|don't|without|lights off)\b/i;
    const negIndex = bits.findIndex((s) => negative.test(s));
    const still = bits.findIndex((s) =>
      /依舊|一直|還是|仍然|還在|仍舊|還[有亮朝穿留抱放等剩說記掛沒坐站開響著]|照舊|\b(?:still|keeps?|remains?)\b/i.test(
        s,
      ),
    );
    const before =
      /後來|之後|以後|走後|結束|散了|散場|下班|開完|以前|當時|曾經|搬走|離開|搬家|離職|小時候|昨天|那天|關門|回來|不在了|\b(?:after|since|gone|finished|ended|left|over|used to|moved|yesterday|when I was)\b/i;
    const turn = bits.findIndex((s) =>
      /但是|可是|然而|卻|反而|一邊|同時|偏偏|反倒|仍然|雖然|明明|其實|好像又|又覺得|\b(?:but|yet|even though|and also|although|at the same time)\b/i.test(
        s,
      ),
    );
    const thought = bits.find((s) =>
      /我(?:看來|倒覺得|卻覺得|反而覺得|認為|覺得|以為|寧可|寧願|不認為|不在乎|在意|討厭|喜歡|害怕|只在乎|只記得|只看見)|對我來說|在我眼裡|\b(?:to me|I (?:think|thought|see|feel|prefer|remember|love|hate|notice|only see|only remember))\b/i.test(
        s,
      ),
    );
    const voiced = marks.find((m) => m.resonant && m.kind !== "sea");
    const shape = marks.find((m) => m.inside);
    const firstEcho = bits.find((s, i) => bits.indexOf(s) < i);
    const sea = marks.find((m) => m.kind === "sea");
    const shrink = marks.find((m) => m.low && m.kind === "cup");
    const feeling = bits.find(
      (s) =>
        /想念|思念|想家|寂寞|孤單|憤怒|擔心|平靜|喜悅|開心|悲傷|喜歡|討厭|快樂|害怕|緊張|恐懼|勇氣|失望|自由|疲累|焦慮|悲哀|心事|愛情|\b(?:longing|sadness|happiness|joy|anger|fear|grief|loneliness|love|anxiety|homesickness)\b/i.test(
          s,
        ) &&
        /是|像|變成|化作|\b(?:is|like|turns into|became)\b/i.test(s) &&
        !negative.test(s),
    );
    const specifics = bits.find((s) =>
      /只剩|只有|唯獨|尤其|特別是|只記得|最記得|偏偏|最清楚|唯一|一眼|只看見|\b(?:only|except|all I remember|all that is left|particularly)\b/i.test(
        s,
      ),
    );

    if (!/[\p{L}\p{N}\p{S}]/u.test(raw))
      return say(
        "我讀到的是一段停頓。讓眼睛在紙上多等一會兒，這段時間也算在畫裡。",
        "I read a pause. The time my eyes spend waiting on the sheet belongs in the piece.",
      );
    const r = model.relations?.at(-1);
    if (r) {
      const from = quote(bits[r.from]);
      const to = quote(bits[r.to]);
      if (r.type === "withdrawal")
        return say("讀到" + to + "，我把這一處留給紙本身。逐句回看時也留著這片空白。",
          "At " + to + " I left that space to the paper. It stays open even when I retrace the passage.");
      if (r.type === "ambivalence")
        return say("讀到" + from + "，我讓筆往前走。到了" + to +
          "，筆尖離開紙面，隔了一小段才向回走。兩段之間的白，我留著沒有接上。",
          "At " + from + " I let the brush travel out. At " + to +
          " I lifted it before turning back. A sliver of paper separates the two movements.");
      if (r.type === "tentative")
        return say("我把" + from + "的輪廓留在原處。讀到" + to +
          "，只在邊緣試了一點顏色，沒把那道弧接完。",
          "I held the outline of " + from + " still. At " + to +
          " I tried a little colour at the edge and lifted the brush short of closing the arc.");
      if (r.type === "coexistence") {
        const pair = r.from === r.to ? from : from + say("和", " and ") + to;
        return say("我把" + pair + "讀作同一個輪廓。兩種顏色在裡面相接，各自還看得清。",
          "I read " + pair + " as one outline. Both colours meet inside it and remain distinct.");
      }
      if (r.attribute !== "colour")
        return say("我從" + from + "讀到" + to + "。同一個形狀，跟著後一句換了" +
          (r.attribute === "direction" ? "方向。" : "位置。"),
          "Reading from " + from + " to " + to + ", I kept the shape and changed its " +
          (r.attribute === "direction" ? "direction." : "position."));
      // A denied colour has no earlier, positive layer to show.
      return say("我把" + from + "和" + to + "接起來讀。我沿用前一句的位置，" +
          (r.old ? "讓後來的顏色覆上同一個輪廓。" : "等讀到後一句才沾顏色。"),
        "I read " + from + " together with " + to + ". I kept the placement from the first phrase and " +
          (r.old ? "laid the later colour over the same outline." : "waited for the second to pick up the colour."));
    }
    const stopped = marks.find((m) => m.stop);
    if (stopped) {
      const at = quote(stopped.stop.raw);
      return say(
        "讀到" + at + "，我的眼睛還順著筆勢往前走，手卻先停了。那一小段距離，我想留給看畫的人。",
        "At " +
          at +
          " my hand stops while my eye keeps following the stroke. I would leave that small distance to the viewer.",
      );
    }
    if (marks.some(m => m.gestures?.some(g => g.hold && g.end === "flick")))
      return say("我的視線還停在墨色最厚的地方，筆尖已經往上走了。我想留住這一點時差。",
                 "My eye stays where the ink gathered as the tip moves up. I wanted to keep that small delay.");
    const pressure = marks.find(m => m.gestures?.some(g => g.weight));
    if (pressure) {
      const changing = pressure.gestures.find(g => g.weight === "light-heavy" || g.weight === "heavy-light");
      if (changing) return changing.weight === "light-heavy"
        ? say("筆尖先輕輕碰到紙，走了一段才把重量交給紙面。我把那一段遲疑留在起筆處。",
              "The tip barely touches down. I let its weight arrive a little later, leaving the hesitation at the start.")
        : say("我先讓筆毛在紙上攤開，走到中段才慢慢鬆手，讓紙色重新透進來。",
              "I let the hairs spread first. As the pressure eases, the paper begins to show through.");
      const heavy = pressure.gestures.findIndex(g => g.weight === "heavy");
      const light = pressure.gestures.findIndex(g => g.weight === "light");
      if (heavy >= 0 && light >= 0)
        return heavy < light
          ? say("我的目光先被濃墨接住，再沿著比較細的那筆，慢慢回到紙色。",
                "The darker ink catches my eye first. The thinner mark brings me back to the paper.")
          : say("我先看見紙色從墨裡透出來。後來那筆壓深了，視線在那裡停了一下。",
                "I see paper through the first touch. My eye rests a little longer on the later, darker mark.");
    }
    // A literal detail such as lights being off can precede the actual correction.
    const dispute = bits.findIndex((s) =>
      /不是|不像|並非|不等於|\b(?:not|isn't|wasn't|rather than)\b/i.test(s),
    );
    if (dispute >= 0) {
      const correction = bits
        .slice(dispute)
        .find((s) => /而是|只是|只想|只剩|就是|比較像|更像|\b(?:just|instead|rather|only)\b/i.test(s));
      if (correction) {
        const two =
          correction === bits[dispute]
            ? quote(correction)
            : quote(bits[dispute]) + say("和", " and ") + quote(correction);
        const trace = marks.some((m) => m.kind === "sound")
          ? say(
              "留下來的聲音，我用幾條錯開的細線畫。",
              "I let the sound that remains spill into a few lines, each slightly out of step.",
            )
          : marks.some((m) => m.kind === "pause")
            ? say(
                "我把線提早收住，讓這片空白保有你給它的意思。",
                "I lifted the line early, leaving the stillness as you described it.",
              )
            : say(
                "我把兩筆分開，讓後來的說法有自己的位置。",
                "I left a gap between two strokes so the later description has room of its own.",
              );
        return say(
          "我在" + two + "這裡停了一下。你把兩種讀法分得很仔細。" + trace,
          "I paused at " + two + ". You draw a careful distinction here. " + trace,
        );
      }
    }
    const boundary = bits.find((s) =>
      /(?:不要|別|不用|不必).*(?:跟我講|勸我|叫我|安慰我|鼓勵我)|\b(?:don't|do not|please stop) (?:tell me|cheer me up|try to comfort me)\b/i.test(
        s,
      ),
    );
    if (boundary && marks.some((m) => m.kind === "dry")) {
      const edge = quote(marks.find((m) => m.kind === "dry").raw);
      return say(
        "我先讀到" +
          edge +
          "。再看到" +
          quote(boundary) +
          "，也許讓筆在這裡停下來就夠了。側鋒留下的毛邊，我沒有回頭補齊。",
        "I first read " +
          edge +
          ". At " +
          quote(boundary) +
          " I thought perhaps the brush could stop here. I left the broken edge where it caught on the paper.",
      );
    }
    const veiled = marks.find((m) => m.veil);
    if (veiled) {
      const echoes = pieces.filter((p) =>
        p.parts.some((part) => part.kind === "trace" && part.colour === veiled.veil),
      );
      const repeat = echoes.length
        ? say(
            "後來的" + quote(echoes[0].raw) + "又落了 " + echoes.length + " 筆，像是那層顏色的回聲。",
            "Each return of " + quote(echoes[0].raw) + " leaves another stroke, an echo of the wash.",
          )
        : "";
      const rim =
        shape && shape.kind === "cup" && shape.inside.kind === "sea"
          ? say(
              "讀到" + quote(shape.raw) + "，我沿著器皿的邊緣走完一圈海岸。",
              "At " + quote(shape.raw) + " I traced a whole coastline along a rim. ",
            )
          : "";
      return (
        rim +
        say(
          "在" + quote(veiled.raw) + "裡，顏色有了背面。先落筆的形狀隔著水色，還能看見一小截。",
          "In " +
            quote(veiled.raw) +
            " the colour itself has a far side. A little of the shape still shows through. ",
        ) +
        repeat
      );
    }
    const snow = marks.find((m) => m.kind === "snow" && m.settled);
    if (
      snow &&
      /看不清|看不見|看不到|瞧不見|無法看|分不清|\b(?:can(?:not|'t)|could(?:n't| not)) (?:see|tell|make out)\b/i.test(
        raw,
      )
    ) {
      return say(
        "我在" +
          quote(snow.raw) +
          "裡注意到看不清的那一處。於是我讓雪光覆過一筆深色，只透出很短的一截。被遮住的部分，我讓它留在光裡。",
        "In " +
          quote(snow.raw) +
          " my eye stops where the view gives out. I laid snow across a dark stroke and let the glare hide most of its edge. I left what I could not see in the light.",
      );
    }
    const hesitant = marks.find((m) => m.hesitant);
    if (hesitant) {
      const fog = marks.find((m) => m.kind === "mist" && /霧|\b(?:mist|fog|foggy|haze)\b/i.test(m.raw));
      const gesture = say(
        "讀到" + quote(hesitant.raw) + "，我讓筆尖慢慢離開紙面。這筆沒有往回折，也沒有替下一步定方向。",
        "At " +
          quote(hesitant.raw) +
          " I lifted the brush slowly. The stroke stops short of turning back. Where the next one might go is open.",
      );
      return fog && fog.raw !== hesitant.raw
        ? say(
            "在" + quote(fog.raw) + "裡，水色把遠近暈在一起。",
            "In " + quote(fog.raw) + " the wash lets near and far run together. ",
          ) + gesture
        : gesture;
    }
    const weighted = marks.find((m) => m.weighted);
    if (weighted)
      return say(
        "讀到" +
          quote(weighted.raw) +
          "，我先想到的是手壓在紙上的力道。顏色在這一筆的下緣積起來，眼睛讀到那裡也慢了些。",
        "At " +
          quote(weighted.raw) +
          " I noticed the pressure of my hand on the paper. Colour gathers at the foot of a mark. My eye slows there too.",
      );
    const wall = marks.find((m) => m.kind === "wall");
    if (wall && people && (wall.raw === people || before.test(raw)))
      return say(
        "讀到" +
          quote(wall.raw) +
          "，我的視線沿著磚縫移動，彷彿指腹能摸到水泥凹下去的地方。想著" +
          kin +
          "，我在那裡多停了一會兒。",
        "Reading " +
          quote(wall.raw) +
          ", I follow the joints in the wall with my eyes, as if I could feel each one under my fingers. That is how a person comes into view for me here.",
      );
    if (model.dense && model.quiet && marks.some((m) => m.kind === "train")) {
      const crowd = bits.find((s) => /擠|密密麻麻|\b(?:packed|crowded)\b/i.test(s));
      const quiet = bits.find((s) => /安靜|寂靜|好空|很空|空蕩|\b(?:quiet|silent|empty|hollow)\b/i.test(s));
      if (crowd && quiet)
        return say(
          "讀到" +
            quote(crowd) +
            "，我把車窗一格挨一格地排。" +
            (quiet === crowd ? "同一句話裡也有空處。" : "再看" + quote(quiet) + "，眼睛往上移。") +
            "車窗上方的紙很寬，兩種距離都在這趟車上。",
          "At " +
            quote(crowd) +
            " I set the carriage windows close together. " +
            (quiet === crowd
              ? "The same words made me look up."
              : "Then " + quote(quiet) + " made me look up.") +
            " There is a long stretch of paper above them. Both distances belong to this ride.",
        );
    }
    const litFloor = marks.find((m) => m.kind === "floor" && m.sunlit);
    if (litFloor && bits.length > 1) {
      const other = bits.find((s) => s !== litFloor.raw);
      if (other)
        return say(
          "讀到" +
            quote(litFloor.raw) +
            "，我一格一格數著地板上的光。再看" +
            quote(other) +
            "，我把最靠近自己的幾道接縫拉開了些，讓眼睛多走一小段。",
          "At " +
            quote(litFloor.raw) +
            " I counted the boards crossed by the light. Reading " +
            quote(other) +
            " I let the nearest seams drift farther apart so the eye would take a little longer to cross.",
        );
    }
    if (still >= 0 && before.test(raw)) {
      const earlier = bits.slice(0, still + 1).find((s) => before.test(s));
      if (earlier && earlier !== bits[still])
        return say(
          "讀到" +
            quote(earlier) +
            "，我以為時間會跟著往前走。可是在" +
            quote(bits[still]) +
            "裡，有一件事還在持續。這一刻同時有兩種速度。",
          "At " +
            quote(earlier) +
            " I expected time to move on. In " +
            quote(bits[still]) +
            " something is still happening. The moment seems to move at two speeds.",
        );
    }
    if (voiced) {
      const echo = quote(voiced.raw);
      const edge = voiced.kind === "block" ? say("四個角", "four corners") : say("一圈邊界", "an outline");
      const start =
        kin && voiced.raw.includes(kin)
          ? say(
              "這裡寫到" + kin + "，我先聽見一個人，接著才看見形狀。",
              "Here a person reaches me first through sound, then through shape. ",
            )
          : "";
      const mist = marks.find((m) => m.wet && m.raw !== voiced.raw);
      return (
        start +
        say(
          echo +
            "讓一個轉眼就會消失的聲音有了" +
            edge +
            "。" +
            (mist ? "再讀" + quote(mist.raw) + "，那些邊緣就顯得格外分明。" : "眼睛可以在那裡多停一會兒。"),
          "In " +
            echo +
            " a sound that could disappear in an instant acquires " +
            edge +
            ". " +
            (mist
              ? "Against " + quote(mist.raw) + " those edges feel especially distinct."
              : "My eye can linger there."),
        )
      );
    }
    if (shape) {
      if (shape.kind === "cup" && shape.inside.kind === "sea")
        return say(
          "讀到" +
            quote(shape.raw) +
            "，我同時看見兩種尺度。一個可以拿在手裡的東西，決定了一片水域能有多大。這一次，眼睛沿著器皿的邊緣走完了岸線。",
          "I see two scales in " +
            quote(shape.raw) +
            ". Something I can hold in one hand sets the size of a body of water. My eye traces the whole shore along a rim.",
        );
      return say(
        "在" +
          quote(shape.raw) +
          "裡，我先看見外面的輪廓，才發現它裡頭另有一個空間。原本分開的兩樣東西，共用了一道邊。",
        "In " +
          quote(shape.raw) +
          " I notice the outline first, then another space inside it. Two things share one edge.",
      );
    }
    if (sea && shrink)
      return say(
        "讀到" + quote(shrink.raw) + "，視線得往水裡找。小小的器皿反過來讓我看見水有多深。",
        "In " +
          quote(shrink.raw) +
          " I have to look into the water. The small vessel gives the depth a measure.",
      );
    if (feeling) {
      if (marks.some((m) => m.kind === "whale" && m.raw === feeling))
        return say(
          "讀到" +
            quote(feeling) +
            "，這份感覺突然有了重量。" +
            (sea?.resonant
              ? "再讀到" + quote(sea.raw) + "，呼吸的反而是海。身體和容納它的地方，像是交換了一次呼吸。"
              : "這麼大的身體還能游動，重量也就有了去向。"),
          "The whale gives " +
            quote(feeling) +
            " a physical weight. " +
            (sea?.resonant
              ? "By " +
                quote(sea.raw) +
                " the sea itself draws breath. For a moment the body and its surroundings trade places."
              : "Even something this heavy can move."),
        );
      return say(
        "讀到" +
          quote(feeling) +
          "，我開始用眼睛衡量一種感受。它在這句話裡有了大小，也能和別的東西隔一段距離。",
        "At " +
          quote(feeling) +
          " I start to measure a feeling by eye. It has a size here, and can stand at a distance from other things.",
      );
    }
    if (thought && bits.length > 1) {
      const pos = bits.indexOf(thought);
      const next = bits[pos + 1];
      const view =
        next && /^(?:我(?:覺得|認為|以為|只記得)|在我眼裡|對我來說|to me|i think)$/i.test(thought)
          ? raw.slice(
              raw.indexOf(thought),
              raw.indexOf(next, raw.indexOf(thought) + thought.length) + next.length,
            )
          : thought;
      const other = bits.find((t) => !view.includes(t));
      if (
        other &&
        marks.some((m) => m.kind === "shoe" && m.raw === other) &&
        /轉向|朝向|面向|turns?|point/i.test(other)
      )
        return say(
          "讀到" +
            quote(view) +
            "，我又回頭看了一遍" +
            quote(other) +
            "。鞋尖轉動的那一點角度，原來也可以替人說話。",
          "After reading " +
            quote(view) +
            " I looked back at " +
            quote(other) +
            ". A small change in the angle of a shoe can speak for someone.",
        );
      if (other)
        return say(
          "我把" +
            quote(other) +
            "和" +
            quote(view) +
            "放在一起讀。後一句給了我一個觀看的位置，再回頭看，原先很小的細節也有了份量。",
          "I read " +
            quote(other) +
            " beside " +
            quote(view) +
            ". The second statement gives me a place to look from. When I look back even a small detail carries weight.",
        );
    }
    if (firstEcho) {
      const n = bits.filter((s) => s === firstEcho).length;
      const change = bits.at(-1) !== firstEcho;
      return say(
        quote(firstEcho) +
          "出現了 " +
          n +
          " 次。第一次我注意到它本身，後來我開始等它再來。" +
          (change ? "最後來的是" + last + "，節奏在這裡轉了一下。" : "每一次之間的空隙也變得聽得見。"),
        quote(firstEcho) +
          " appears " +
          n +
          " times. At first I notice it. Then I start waiting for it. " +
          (change
            ? "The arrival of " + last + " changes that rhythm."
            : "The interval in between becomes audible."),
      );
    }
    if (specifics && bits.length > 1)
      return say(
        "我的目光跟著這句話慢下來，停在" +
          quote(specifics) +
          "。這一處被單獨挑了出來，旁邊的事物也因此有了遠近。",
        "My eye slows at " +
          quote(specifics) +
          ". The words single out this detail, changing how near or far the rest feels.",
      );
    if (turn >= 0 && bits.length > 1)
      return say(
        "讀到" + first + "，再到" + last + "，目光換了一個方向。回頭再看，前一句依然在，兩種感覺可以同時留著。",
        "My attention turns between " +
          first +
          " and " +
          last +
          ". Looking back, the first impression is still there. Both can stay.",
      );
    if (
      people &&
      /窗|門口|家裡|家中|家的|房間|廚房|屋裡|椅|圍裙|衣服|拖鞋|背影|手上|\b(?:window|door|chair|kitchen|slippers|apron|sleeve)\b/i.test(
        people,
      )
    ) {
      return say(
        "寫到" +
          kin +
          "，這段話讓目光落在" +
          quote(people) +
          "。我可以順著這個細節想起一個人，連臉都不必先畫出來。",
        "A person comes into view by way of " +
          quote(people) +
          ". I can follow this detail towards someone before a face has even been drawn.",
      );
    }
    if (negIndex >= 0)
      return say(
        "讀到" +
          quote(bits[negIndex]) +
          "，我把目光停在這個界線上。知道什麼可以不出現，也改變了看這張畫的方式。",
        "I stop at the limit set by " +
          quote(bits[negIndex]) +
          ". Knowing what can stay out changes the way I look.",
      );
    if (marks.some((m) => m.upside))
      return say(
        "在" + quote(marks.find((m) => m.upside).raw) + "裡，熟悉的方向鬆動了。我的眼睛得重新找一次地面。",
        "The usual directions slip in " +
          quote(marks.find((m) => m.upside).raw) +
          ". My eye has to find the ground again.",
      );
    if (bits.length > 1)
      return say(
        "我先在" + first + "停了一下，讀到" + last + "才又回頭看。兩者之間那一跳，也值得留在畫裡。",
        "I pause at " +
          first +
          ". Once I reach " +
          last +
          " I look back again. The leap between them belongs in the painting too.",
      );
    if (marks.some((m) => m.wet || m.dry))
      return say(
        "讀到" + first + "，我先想到手指碰上去的感覺。眼睛也可以跟著觸感走。",
        "Reading " +
          first +
          ", I imagine how it would feel under my fingers. My eye can follow that sensation.",
      );
    if (marks.length === 1 && marks[0].kind === "trace")
      return say(
        "我試著把" + first + "慢慢念過一遍。先跟著聲音走，等它停下來，意思可以晚一點才到。",
        "I sound out " + first + " slowly. My attention follows its rhythm. Meaning can arrive later.",
      );
    return say(
      "整段話的目光都停在" + first + "。我想讓它單獨待一會兒，看看四周的空間會怎樣改變它的份量。",
      "The whole passage rests on " +
        first +
        ". I would let it stand for a while and notice how the surrounding space changes its weight.",
    );
  }
  function artistNote(model, language) {
    if (!model.link) return "";
    const { work, note } = model.link;
    let text = note[language];
    if (
      work.id === "bruegel-hunters-in-the-snow-1565" &&
      model.marks.some((m) => m.kind === "snow" && m.settled)
    ) {
      text +=
        language === "zh"
          ? "我從獵人肩頭借了那個斜度，只用它畫積雪的下緣。"
          : " I borrowed the slope of those shoulders for the lower edge of the snow.";
    }
    return text;
  }
  return { read, artistNote };
})();
if (typeof module !== "undefined") module.exports = AtelierJournal;
