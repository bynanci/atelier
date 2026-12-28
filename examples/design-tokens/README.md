# From a painting to design tokens

These three small projects start with the same nocturne. Its dark surface and light ink have a WCAG 2.1 contrast ratio of 12.20:1. Body text must reach **4.5:1**. The APCA-W3 `0.0.98G-4g` Lc value describes polarity and contrast for information only. Test actual text against its rendered background. The accent is intended for emphasis.

Run from the repository root. Node 24 is convenient for all three examples. Dependencies live in the copied example directories. No package manager is needed for Atelier itself.

```sh
tokens=examples/design-tokens
query=skills/atelier/scripts/query_canon.py
work=whistler-nocturne-battersea-1872
python3 "$query" --id "$work" --format dtcg > "$tokens/style-dictionary-v5/atelier.tokens.json"
python3 "$query" --id "$work" --format dtcg --dtcg-compat hex > "$tokens/style-dictionary-v4/atelier.tokens.json"
python3 "$query" --id "$work" --format tailwind > "$tokens/tailwind-v4/atelier.css"
```

## Style Dictionary

Both folders include the input and a `build.mjs`. Copy either folder intact to use it independently. From the root, run either command.

```sh
(cd examples/design-tokens/style-dictionary-v5 && npm install --no-save 'style-dictionary@^5.3.1' && node build.mjs)
(cd examples/design-tokens/style-dictionary-v4 && npm install --no-save style-dictionary@4 && node build.mjs)
```

Use `build/atelier.css`. Version 5.3.1+ reads the native DTCG 2025.10 `$value` colour objects through `color/oklch`. The small dimension transform serialises `{value, unit}` as CSS lengths, including in 5.3.1. This example consumes one resolved file. DTCG Resolver support is still a work in progress. Version 4 gets hexadecimal colour strings and dimensions such as `4rem` from `--dtcg-compat hex`.

## Tailwind v4

```sh
(cd examples/design-tokens/tailwind-v4 && npm install --no-save tailwindcss@4 @tailwindcss/cli@4 && npx tailwindcss -i app.css -o compiled.css)
```

`app.css` imports the generated `@theme` followed by a sibling `@supports not (color: oklch(0 0 0))` block. The latter sets the same five variables to hex on `:root`. The minimal source list keeps the example small. In an app, scan your own templates. Try `<article class="bg-atelier-surface text-atelier-ink px-atelier-ma-gutter">A view from the bridge</article>`.

[Import a palette into Figma Variables](figma-variables.md) · [DTCG Format 2025.10](https://www.designtokens.org/tr/2025.10/format/)

`python3 scripts/check_design_examples.py` compares all three inputs to fresh CLI output and checks the role names, colour space, dimensions and fallbacks. CI runs this without installing Node packages.
