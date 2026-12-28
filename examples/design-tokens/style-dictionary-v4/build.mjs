import StyleDictionary from "style-dictionary";

const dictionary = new StyleDictionary({
  source: ["atelier.tokens.json"],
  usesDtcg: true,
  platforms: {
    css: {
      transformGroup: "css",
      buildPath: "build/",
      files: [{ destination: "atelier.css", format: "css/variables", options: { showFileHeader: false } }],
    },
  },
});
await dictionary.buildAllPlatforms();
