// Flat paintings in metres. The PNG is embedded once, at its original resolution.
// Both formats face +Z, with the origin at the foot of the sheet and Y up.
"use strict";
const AtelierPlate = (() => {
  const { fields, crc32 } =
    typeof module !== "undefined" && module.exports ? require("./recorder.js") : AtelierRecorder;
  const encode = (str) => new TextEncoder().encode(str);
  const valid = (ok) => {
    if (!ok) throw RangeError("Invalid sheet or physical dimensions");
  };
  const vector = (values) => {
    const bytes = new Uint8Array(values.length * 4),
      view = new DataView(bytes.buffer);
    values.forEach((value, i) => view.setFloat32(4 * i, value, true));
    return bytes;
  };

  function dimensions(widthCm, width, height) {
    valid(Number.isFinite(widthCm) && widthCm >= 1 && widthCm <= 500);
    valid([width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 16384));
    const heightCm = (widthCm * height) / width;
    valid(heightCm >= 0.01 && heightCm <= 1000);
    return { widthCm, heightCm };
  }
  function plate(png, widthCm) {
    valid(png instanceof Uint8Array && png.length >= 45 && png.length <= 64 * 1024 * 1024);
    const data = new DataView(png.buffer, png.byteOffset, png.byteLength);
    valid(
      data.getUint32(0) === 0x89504e47 &&
        data.getUint32(4) === 0x0d0a1a0a &&
        data.getUint32(12) === 0x49484452 &&
        data.getUint32(png.length - 8) === 0x49454e44,
    );
    const { heightCm } = dimensions(widthCm, data.getUint32(16), data.getUint32(20));
    return { x: widthCm / 200, y: heightCm / 100 };
  }

  function glb(png, widthCm) {
    const { x, y } = plate(png, widthCm);
    const parts = [
      vector([-x, 0, 0, x, 0, 0, x, y, 0, -x, y, 0]),
      vector([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      vector([0, 1, 1, 1, 1, 0, 0, 0]),
      fields(0, 1, 2, 0, 2, 3),
      png,
    ];
    let offset = 0;
    const bufferViews = parts.map((part, i) => {
      const view = { buffer: 0, byteOffset: offset, byteLength: part.length };
      offset += part.length;
      if (i < 4) view.target = i === 3 ? 34963 : 34962;
      return view;
    });
    const manifest = {
      asset: { version: "2.0", generator: "Atelier" },
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0 }],
      meshes: [
        { primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 4, type: "VEC3", min: [-x, 0, 0], max: [x, y, 0] },
        { bufferView: 1, componentType: 5126, count: 4, type: "VEC3" },
        { bufferView: 2, componentType: 5126, count: 4, type: "VEC2" },
        { bufferView: 3, componentType: 5123, count: 6, type: "SCALAR" },
      ],
      materials: [
        {
          doubleSided: true,
          pbrMetallicRoughness: {
            baseColorTexture: { index: 0 },
            metallicFactor: 0,
            roughnessFactor: 1,
          },
          extensions: { KHR_materials_unlit: {} },
        },
      ],
      extensionsUsed: ["KHR_materials_unlit"],
      textures: [{ source: 0, sampler: 0 }],
      samplers: [{ wrapS: 33071, wrapT: 33071 }],
      images: [{ bufferView: 4, mimeType: "image/png" }],
      bufferViews,
      buffers: [{ byteLength: offset }],
    };
    const json = encode(JSON.stringify(manifest));
    const spaces = new Uint8Array(-json.length & 3).fill(32),
      pad = new Uint8Array(-offset & 3);
    const textLength = json.length + spaces.length,
      binLength = offset + pad.length;
    const header = fields([0x46546c67], [2], [28 + textLength + binLength], [textLength], [0x4e4f534a]);
    return new Blob([header, json, spaces, fields([binLength], [0x004e4942]), ...parts, pad], {
      type: "model/gltf-binary",
    });
  }

  function usdz(png, widthCm) {
    const { x, y } = plate(png, widthCm);
    // USD texture coordinates start at bottom left. No absolute asset paths.
    const layer = `#usda 1.0
(
    defaultPrim = "Atelier"
    metersPerUnit = 1
    upAxis = "Y"
)

def Xform "Atelier" (
    kind = "component"
)
{
    def Mesh "Sheet" (
        prepend apiSchemas = ["MaterialBindingAPI"]
    )
    {
        uniform bool doubleSided = true
        float3[] extent = [(-${x}, 0, 0), (${x}, ${y}, 0)]
        int[] faceVertexCounts = [3, 3]
        int[] faceVertexIndices = [0, 1, 2, 0, 2, 3]
        point3f[] points = [(-${x}, 0, 0), (${x}, 0, 0), (${x}, ${y}, 0), (-${x}, ${y}, 0)]
        normal3f[] normals = [(0, 0, 1)] (
            interpolation = "constant"
        )
        texCoord2f[] primvars:st = [(0, 0), (1, 0), (1, 1), (0, 1)] (
            interpolation = "vertex"
        )
        uniform token subdivisionScheme = "none"
        rel material:binding = </Atelier/Paper>
    }
    def Material "Paper"
    {
        token outputs:surface.connect = </Atelier/Paper/Surface.outputs:surface>
        def Shader "Surface"
        {
            uniform token info:id = "UsdPreviewSurface"
            color3f inputs:diffuseColor.connect = </Atelier/Paper/Colour.outputs:rgb>
            float inputs:roughness = 1
            float inputs:metallic = 0
            token outputs:surface
        }
        def Shader "Colour"
        {
            uniform token info:id = "UsdUVTexture"
            asset inputs:file = @sheet.png@
            token inputs:sourceColorSpace = "sRGB"
            float2 inputs:st.connect = </Atelier/Paper/UV.outputs:result>
            token inputs:wrapS = "clamp"
            token inputs:wrapT = "clamp"
            float3 outputs:rgb
        }
        def Shader "UV"
        {
            uniform token info:id = "UsdPrimvarReader_float2"
            string inputs:varname = "st"
            float2 outputs:result
        }
    }
}
`;
    const files = [
      ["plate.usda", encode(layer)],
      ["sheet.png", png],
    ];
    const local = [],
      directory = [];
    let offset = 0;
    for (const [path, bytes] of files) {
      const name = encode(path);
      // USDZ requires each uncompressed data start at a 64-byte boundary.
      const n = -(offset + 30 + name.length + 4) & 63;
      const extra = fields(0x1986, n);
      const common = [20, 0, 0, 0, 33, [crc32(bytes)], [bytes.length], [bytes.length], name.length];
      local.push(fields([0x04034b50], ...common, n + 4), name, extra, new Uint8Array(n), bytes);
      directory.push(fields([0x02014b50], 20, ...common, 0, 0, 0, 0, [0], [offset]), name);
      offset += 30 + name.length + 4 + n + bytes.length;
    }
    const dirSize = directory.reduce((total, part) => total + part.length, 0);
    return new Blob([...local, ...directory, fields([0x06054b50], 0, 0, 2, 2, [dirSize], [offset], 0)], {
      type: "model/vnd.usdz+zip",
    });
  }
  return { dimensions, glb, usdz };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierPlate;
