import StyleDictionary from "style-dictionary";

// v5.3.1 reads DTCG colour objects natively. Its size/rem still expects a string.
StyleDictionary.registerTransform({
  name: "atelier/dimension",
  type: "value",
  filter: (token) => token.$type === "dimension",
  transform: ({ $value }) => String($value.value) + $value.unit,
});

const dictionary = new StyleDictionary({
  source: ["atelier.tokens.json"],
  usesDtcg: true,
  platforms: {
    css: {
      transforms: ["name/kebab", "color/oklch", "atelier/dimension"],
      buildPath: "build/",
      files: [{ destination: "atelier.css", format: "css/variables", options: { showFileHeader: false } }],
    },
  },
});
await dictionary.buildAllPlatforms();
