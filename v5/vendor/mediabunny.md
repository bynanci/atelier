# Local video muxer

`mediabunny.min.js` contains the MP4 and WebM output subset of **Mediabunny 1.66.8** by Vanilagy and contributors. These files are distributed under [MPL 2.0](https://www.mozilla.org/MPL/2.0/) (see `mediabunny-LICENSE.txt` in the toolkit). The exact corresponding TypeScript source is available in the `src/` directory of the [published 1.66.8 source package](https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz). There are no edits to upstream source. The following export list and build flags select the emitted subset. The rest of Atelier retains its own licence.

Both gallery pages load this local file only for a video export. The single-file build places it inside a function evaluated on that same action. PNG export and the Node.js runtime have no dependency on this module. The subset is 185,169 bytes. It includes capability probes and the optional local friction track. The bundle has no network loader. No extra build or runtime dependency is required by CI.

## Reproduce the vendored file

For maintainers, in an empty temporary directory with access to npm, using Node 24 and npm's public registry. Verify the integrity before bundling. The source tarball's SHA-512 SRI is `sha512-/1FZuI/nWLOxvDSNTyTh5dYaVenQvAzfBm3c+jkVCiaPeuR1rSoEKS5plM8l8cJxp2TLD3BhNNtYVp4lHkh4Og==`.

```sh
npm install --ignore-scripts --no-audit --no-fund --save-exact mediabunny@1.66.8 esbuild@0.27.4
node -p 'require("./package-lock.json").packages["node_modules/mediabunny"].integrity'
echo 'export { Output, StreamTarget, BufferTarget, EncodedPacket, EncodedVideoPacketSource, EncodedAudioPacketSource, canEncodeVideo, canEncodeAudio, Mp4OutputFormat, WebMOutputFormat } from "mediabunny";' > index.js
node_modules/.bin/esbuild index.js --bundle --minify --legal-comments=none \
  --target=es2020 --format=iife --global-name=AtelierMux --outfile=vendor.js
cat > mediabunny.min.js <<'NOTICE'
/*! Mediabunny 1.66.8 · Copyright (c) 2026-present, Vanilagy and contributors
 * MPL-2.0 · https://mozilla.org/MPL/2.0/ · see mediabunny-LICENSE.txt
 * Source: https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz (src/) */
NOTICE
cat vendor.js >> mediabunny.min.js
cp node_modules/mediabunny/LICENSE mediabunny-LICENSE.txt
sha256sum mediabunny.min.js
```

Expected SHA-256 `e167dccda77e4ec8c59b300d47e1ce86b05adea4899d93310be27357636da34e`. The hash and the absence of network calls are checked in `v5/tests/codec-profile.test.mjs`.
