// Executed by Playwright in an isolated test page. The source hand is captured
// before undo, redo and repainting. Compare against an independently decoded PNG.
async ([originalHand, png]) => {
  const sheet = document.querySelector("#print");
  const { width, height } = sheet;
  const pixels = (canvas) => canvas.getContext("2d").getImageData(0, 0, width, height).data;
  const hand = pixels(originalHand);
  const now = pixels(document.querySelector("#marks"));
  if (hand.some((value, i) => value !== now[i])) throw new Error("Hand layer changed");
  const draw = (base, overlay, blur = false) => {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(base, 0, 0);
    if (blur) ctx.filter = "blur(2px)";
    if (overlay) ctx.drawImage(overlay, 0, 0);
    return pixels(canvas);
  };
  const image = new Image();
  image.src = "data:image/png;base64," + png;
  await image.decode();
  const expected = draw(sheet, originalHand);
  const observed = draw(image);

  // SSIM and the high-frequency residual both use a local 3x3 Gaussian window.
  // Restrict them to inked pixels so a mostly unchanged sheet cannot hide blur.
  const luma = (a, i) => a[i] * 0.2126 + a[i + 1] * 0.7152 + a[i + 2] * 0.0722;
  const c1 = (0.01 * 255) ** 2,
    c2 = (0.03 * 255) ** 2;
  function measure(actual) {
    let inkPixels = 0,
      outsideChanges = 0,
      insideChanges = 0,
      similarity = 0,
      residual = 0;
    for (let i = 0; i < actual.length; i += 4) {
      if (
        actual[i] !== expected[i] ||
        actual[i + 1] !== expected[i + 1] ||
        actual[i + 2] !== expected[i + 2] ||
        actual[i + 3] !== expected[i + 3]
      ) {
        if (hand[i + 3]) insideChanges++;
        else outsideChanges++;
      }
      if (!hand[i + 3]) continue;
      const x = (i / 4) % width,
        y = Math.floor(i / (4 * width));
      if (!x || !y || x === width - 1 || y === height - 1) continue;
      let u = 0,
        v = 0,
        xx = 0,
        yy = 0,
        xy = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const k = i + (dx + dy * width) * 4;
          const w = ((dx ? 1 : 2) * (dy ? 1 : 2)) / 16;
          const a = luma(expected, k),
            b = luma(actual, k);
          u += w * a;
          v += w * b;
          xx += w * a * a;
          yy += w * b * b;
          xy += w * a * b;
        }
      }
      inkPixels++;
      similarity +=
        ((2 * u * v + c1) * (2 * (xy - u * v) + c2)) / ((u * u + v * v + c1) * (xx - u * u + yy - v * v + c2));
      residual += Math.abs(luma(expected, i) - u - (luma(actual, i) - v));
    }
    return {
      inkPixels,
      insideChanges,
      outsideChanges,
      ssim: similarity / inkPixels,
      residual: residual / inkPixels,
    };
  }
  return { exported: measure(observed), blurredControl: measure(draw(sheet, originalHand, true)) };
};
