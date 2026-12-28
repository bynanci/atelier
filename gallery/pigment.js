"use strict";
const AtelierPigment = (() => {
  const clamp = (n, low, high) => Math.max(low, Math.min(n, high));
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  // Same 420–690 nm reflectance basis and inverse projection as tactile_paint.py.
  // Each band sums to one. K/S, rather than display RGB, is linear in pigment load.
  const basis = [
    [0, 0, 0, 0, 0.04, 0.28, 0.78, 1, 1, 1],
    [0, 0, 0.08, 0.44, 0.8, 0.72, 0.22, 0, 0, 0],
    [1, 1, 0.92, 0.56, 0.16, 0, 0, 0, 0, 0],
  ];
  const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  const dual = (() => {
    const [[a, b, c], [d, e, f], [g, h, i]] = basis.map((row) => basis.map((col) => dot(row, col)));
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    return [
      [e * i - f * h, c * h - b * i, b * f - c * e],
      [f * g - d * i, a * i - c * g, c * d - a * f],
      [d * h - e * g, b * g - a * h, a * e - b * d],
    ].map((row) => basis[0].map((_, k) => row.reduce((sum, v, j) => sum + (v / det) * basis[j][k], 0)));
  })();

  function absorption(hex) {
    const linear = rgb(hex).map((byte) => {
      const v = byte / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return basis[0].map((_, k) => {
      const r = clamp(
        linear.reduce((v, c, j) => v + c * basis[j][k], 0),
        0.004,
        0.996,
      );
      return (1 - r) ** 2 / (2 * r);
    });
  }

  function mix(a, b, weight = 0.5) {
    if (weight <= 0) return a.toUpperCase();
    if (weight >= 1) return b.toUpperCase();
    const other = absorption(b);
    const bands = absorption(a).map((ks, k) => {
      const load = ks * (1 - weight) + other[k] * weight;
      return 1 + load - Math.sqrt(load * load + 2 * load);
    });
    const channels = dual.map((row) => {
      const c = clamp(dot(row, bands), 0, 1);
      const encoded = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
      return Math.round(encoded * 255)
        .toString(16)
        .padStart(2, "0");
    });
    return "#" + channels.join("").toUpperCase();
  }
  return { kubelkaMunkMix: mix };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierPigment;
