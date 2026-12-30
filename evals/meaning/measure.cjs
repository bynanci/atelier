// Optional checkout path lets us measure the same fixtures against an older read-only tree.
"use strict";
const path = require("node:path");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const pairs = require("./pairs.json");
const sha = (file) => createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function describe(mark) {
  const suffix = [mark.ambivalence, ...["left", "right", "high", "low", "up", "down"].filter(k => mark[k])];
  return mark.kind + (mark.colour ? ":" + mark.colour : "") +
    (mark.second ? "+" + mark.second : "") + (mark.tentative ? "~" + mark.tentative : "") +
    suffix.filter(Boolean).map(key => "/" + key).join("");
}

function measure(root) {
  global.window = global;
  const base = path.resolve(root, "gallery");
  require(path.join(base, "canon-data.js"));
  require(path.join(base, "resonances.js"));
  const reading = require(path.join(base, "reading.js"));
  const observations = {};
  for (const [kind, zh, en, expected] of pairs) {
    const row = observations[kind] ??= { total: 0, matchingFinal: 0, matchingBoth: 0 };
    let both = true;
    for (const raw of [zh, en]) {
      const model = reading.compose(raw, ATELIER_CANON, ATELIER_NOTES);
      const ok = model.marks.map(describe).join(" ") === expected;
      row.total++;
      row.matchingFinal += Number(ok);
      both = both && ok;
    }
    row.matchingBoth += Number(both);
  }
  const inputs = ["reading.js", "meaning.js"].filter(f => fs.existsSync(path.join(base, f)));
  return {
    pairs: pairs.length, sha256: sha(require.resolve("./pairs.json")),
    code: Object.fromEntries(inputs.map(f => [f, sha(path.join(base, f))])),
    observations, creatorRecognition: "pending",
  };
}
if (require.main === module)
  console.log(JSON.stringify(measure(process.argv[2] || path.resolve(__dirname, "../..")), null, 2));
module.exports = { describe, measure };
