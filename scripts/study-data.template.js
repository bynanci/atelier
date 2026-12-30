// Generated from tactile_paint.py by scripts/sync_gallery_data.py.
// Only public, simulated studies. No hand marks or uploaded data enter this codec.
"use strict";
const AtelierStudies = (() => {
  const data = {
    /*STUDIES*/
  };

  function bytes(text, size) {
    const raw = atob(text);
    if (raw.length !== size) throw new Error("Damaged study data");
    return Array.from(raw, c => c.charCodeAt(0));
  }
  function unpack(item) {
    const packet = { ...item, wash: bytes(item.wash, 1024), motion: {} };
    for (const [name, points] of [["ghost", 16], ["broad", 72], ["fine", 32]]) {
      packet[name] = item[name].map(([x, y, encoded]) => {
        // Keep the first position absolute. Subsequent deltas are biased by
        // 128, with an unmodified coverage byte even across a dry break.
        const values = bytes(encoded, 3 * points - 2);
        const row = [x, y, values[0]];
        for (let i = 1; i < values.length; i += 3) {
          x += values[i] - 128;
          y += values[i + 1] - 128;
          row.push(x, y, values[i + 2]);
        }
        return row;
      });
      const m = bytes(item.motion[name], points * 5);
      const path = [];
      for (let i = 0; i < m.length; i += 5)
        path.push([m[i] | (m[i + 1] << 8), m[i + 2], m[i + 3], m[i + 4]]);
      packet.motion[name] = path;
    }
    return packet;
  }

  // Avoid materialising 48 brush paths to open a blank sheet. Replace each
  // getter on first use so replay and collection share the same packet.
  for (const [id, encoded] of Object.entries(data)) {
    Object.defineProperty(data, id, {
      enumerable: true, configurable: true,
      get() {
        const value = unpack(encoded);
        Object.defineProperty(data, id, { value, writable: true, enumerable: true, configurable: true });
        return value;
      },
    });
  }
  return data;
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierStudies;
