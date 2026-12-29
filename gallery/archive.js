// STORE-only .atelier profile. The CLI and the browser rebuild exactly
// the same bytes, including the two complete manifests and ZIP directories.
"use strict";
const AtelierArchive = (() => {
  const node = typeof module !== "undefined" && module.exports;
  const C = node ? require("./chronicle.js") : AtelierChronicle;
  const F = node ? require("./wetfield.js") : AtelierWetfield;
  const { crc32, fields } = node ? require("./recorder.js") : AtelierRecorder;
  const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const limit = 64 * 1024 * 1024, maxSessions = 32, metadata = "ro-crate-metadata.json";
  const types = {
    "chronicle.jsonl": "application/x-ndjson", "surface.json": "application/json", "still.png": "image/png",
    "still.jpg": "image/jpeg", "film.webm": "video/webm", "film.mp4": "video/mp4", "note.txt": "text/plain",
  };
  const encode = x => enc.encode(x), text = x => dec.decode(x);
  const check = ok => { if (!ok) throw Error("Invalid Atelier notebook"); };
  const index = i => String(i+1).padStart(3,"0");
  const ref = id => ({ "@id":id });
  const entity = (id,type,props) => ({ "@id":id, "@type":type, ...props });
  const fraction = s => s.replace(/(?:Z|[+-]\d\d:\d\d)$/, "");
  function timestamp(s) {
    check(typeof s === "string" &&
      /^[1-9]\d{3}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(s)
      && !s.endsWith("-00:00") && Number.isFinite(Date.parse(s)));
    const local = fraction(s);
    check(new Date(local+"Z").toISOString().slice(0,local.length) === local);
    return Date.parse(s);
  }
  async function validate(session) {
    const { start, end, files } = session;
    check(timestamp(start) <= timestamp(end) && files && Object.hasOwn(files, "chronicle.jsonl"));
    for (const [key, v] of Object.entries(files))
      check(Object.hasOwn(types,key) && v instanceof Uint8Array && v.length && v.length <= C.MAX_BYTES);
    const log = await C.deserialize(text(files["chronicle.jsonl"]));
    let surface = null;
    if (files["surface.json"]) {
      const raw = text(files["surface.json"]);
      check(raw.length <= 8192 && log.header.track !== "studio");
      const ms = JSON.parse(raw).duration_ms;
      surface = { duration:ms, events:await F.deserialize(raw, log.root, ms) };
    }
    for (const [name, magic] of [["still.png",[137,80,78,71,13,10,26,10]],["still.jpg",[255,216,255]],
                                 ["film.webm",[26,69,223,163]],["film.mp4",[102,116,121,112]]])
      if (files[name]) check(magic.every((v,i) => v === files[name][i + (name === "film.mp4" ? 4 : 0)]));
    if (files["note.txt"]) check(!text(files["note.txt"]).includes("\0"));
    return { log, surface };
  }
  async function manifest(map) {
    let out = "";
    for (const path of Object.keys(map).sort()) {
      const hash = await C.digest256(map[path]);
      out += Array.from(hash, b => b.toString(16).padStart(2,"0")).join("") + "  " + path + "\n";
    }
    return encode(out);
  }
  async function pack(sessions) {
    check(Array.isArray(sessions) && sessions.length && sessions.length <= maxSessions);
    const root = entity("./","Dataset", {
      name:"Atelier notebook", description:"Separate working sessions with original stroke times.",
      license:ref("#rights"), hasPart:[], mentions:[],
    });
    const graph = [
      entity(metadata,"CreativeWork",{ conformsTo:ref("https://w3id.org/ro/crate/1.2"), about:ref("./") }),
      root, entity("#rights","CreativeWork",{name:"Private copy. No new licence is granted."}),
      entity("#atelier","SoftwareApplication",{name:"Atelier"}),
    ];
    const payload = {};
    let prior = -Infinity, total = 0;
    for (const [i, session] of sessions.entries()) {
      await validate(session);
      const { start, end, files } = session;
      check(timestamp(start) >= prior);
      prior = timestamp(end);
      const id = "#session-"+index(i);
      const action = entity(id, "CreateAction", { name:"Session "+(i+1), startTime:start, endTime:end,
        instrument:ref("#atelier"), result:[] });
      root.mentions.push(ref(id));
      graph.push(action);
      for (const name of Object.keys(files).sort()) {
        const path = "data/"+index(i)+"/"+name, bytes = files[name];
        total += bytes.length;
        check(total < limit);
        payload[path] = bytes;
        root.hasPart.push(ref(path));
        action.result.push(ref(path));
        graph.push(entity(path,"File",{encodingFormat:types[name],contentSize:String(bytes.length)}));
      }
    }
    root.datePublished = sessions.at(-1).end.slice(0,10);
    const tag = {
      "bagit.txt":encode("BagIt-Version: 1.0\nTag-File-Character-Encoding: UTF-8\n"),
      [metadata]:encode(JSON.stringify({"@context":"https://w3id.org/ro/crate/1.2/context","@graph":graph})+"\n"),
      "bag-info.txt":encode(`Bagging-Date: ${root.datePublished}\nPayload-Oxum: ${total}.${Object.keys(payload).length}\n`),
      "manifest-sha256.txt":await manifest(payload),
    };
    tag["tagmanifest-sha256.txt"] = await manifest(tag);
    const entries = { ...tag, ...payload }, header=[], directory=[];
    let offset=0;
    for (const path of Object.keys(entries).sort()) {
      const bytes=entries[path], name=encode(path);
      const common=[20,0,0,0,33,[crc32(bytes)],[bytes.length],[bytes.length],name.length,0];
      directory.push(fields([0x02014b50], 788, ...common, 0, 0, 0, [0o100644<<16], [offset]), name);
      const local=fields([0x04034b50], ...common);
      header.push(local,name,bytes);
      offset+=local.length+name.length+bytes.length;
    }
    const n=directory.length/2, length=directory.reduce((a,v)=>a+v.length,0);
    check(offset+length+22<=limit);
    return new Blob([...header,...directory,fields([0x06054b50],0,0,n,n,[length],[offset],0)],{type:"application/zip"});
  }

  async function verify(bytes) {
    check(bytes instanceof Uint8Array && bytes.length>=22 && bytes.length<=limit);
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    const u32=i=>view.getUint32(i,true), u16=i=>view.getUint16(i,true);
    const end=bytes.length-22, count=u16(end+10), directory=u32(end+16);
    check(u32(end)===0x06054b50 && count>=6 && count<=229 && directory+u32(end+12)===end);
    const files=new Map();
    let cursor=0;
    for(let i=0;i<count;i++) {
      check(cursor+30<=directory && u32(cursor)===0x04034b50 && u16(cursor+6)===0 && u16(cursor+8)===0);
      const size=u32(cursor+18), n=u16(cursor+26), nameStart=cursor+30, start=nameStart+n;
      check(n<80 && size<=C.MAX_BYTES && start+size<=directory && !u16(cursor+28));
      const name=text(bytes.subarray(nameStart,start));
      check(!files.has(name) && /^(?:data\/\d{3}\/)?[a-z0-9.-]+$/.test(name));
      files.set(name,bytes.subarray(start,start+size));
      cursor=start+size;
    }
    check(cursor===directory && files.get(metadata)?.length <= 262144);
    const graph=JSON.parse(text(files.get(metadata)))["@graph"];
    check(Array.isArray(graph) && graph.length<=260);
    const sessions=graph.filter(s=>s["@type"]==="CreateAction").map((s,i)=>{
      const items={};
      for (const key of Object.keys(types)) {
        const data=files.get("data/"+index(i)+"/"+key);
        if (data) items[key]=data;
      }
      return { start:s.startTime,end:s.endTime,files:items };
    });
    const canonical = new Uint8Array(await (await pack(sessions)).arrayBuffer());
    check(bytes.length===canonical.length && bytes.every((b,i)=>b===canonical[i]));
    return sessions;
  }
  return { pack, verify, validate, limit, maxSessions, timestamp, encode };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtelierArchive;
