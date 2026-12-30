// Host-side analysis. Use one independently collected, count-only report per creator.
"use strict";
const fs = require("node:fs");
const trial = require("./trial.js");

function check(ok) {
  if (!ok) throw Error("Invalid or duplicate study input");
}
function keys(value, names) {
  check(value && typeof value === "object" && !Array.isArray(value));
  check(Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k)));
}
function analyse(reports) {
  check(reports.length <= 6);
  const totals = trial.result([]).counts;
  for (const row of Object.values(totals)) row.pending = 0;
  for (const r of reports) {
    keys(r, ["schema", "counts"]);
    check(r.schema === trial.schema);
    keys(r.counts, trial.classes);
    for (const name of trial.classes) {
      const row = r.counts[name];
      keys(row, trial.outcomes);
      check(Object.values(row).every(n => Number.isInteger(n) && n >= 0 && n <= 3));
      check(Object.values(row).reduce((sum, n) => sum + n, 0) === 3);
      for (const k of trial.outcomes) totals[name][k] += row[k];
    }
  }
  const rows = {};
  for (const [name, counts] of Object.entries(totals)) {
    const eligible = reports.length * 3 - counts.pending;
    const status = eligible !== 18 ? "pending" : counts.matched * 10 >= 7 * eligible ? "met" : "below";
    rows[name] = { counts, eligible, stableRate: eligible ? counts.matched / eligible : null, status };
  }
  return { schema: trial.schema, creators: reports.length, classes: rows };
}

module.exports = { analyse };
if (require.main === module) {
  try {
    const paths = process.argv.slice(2);
    check(paths.length <= 6);
    const seen = new Set();
    const reports = paths.map(path => {
      const info = fs.statSync(path);
      const key = info.dev + "/" + info.ino;
      check(info.isFile() && info.size <= 4096 && !seen.has(key));
      seen.add(key);
      return JSON.parse(fs.readFileSync(path, "utf8"));
    });
    console.log(JSON.stringify(analyse(reports), null, 2));
  } catch {
    console.error("Expected up to six separate count-only files from this study.");
    process.exitCode = 1;
  }
}
