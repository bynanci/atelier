// Collection only. No file chooser, attachment or download in the host-facing MCP app.
import type brush from "./brush.js"
type Controls = Parameters<NonNullable<Parameters<typeof brush.mount>[4]>>[0]
export default function AtelierTrace({ wrap, actions, button, add, tr, canvas, state, paint, seed }:Controls) {
  const input = add(wrap, "input");
  input.type = "file";
  input.accept = "image/png";
  input.hidden = true;
  const status = add(wrap, "small", "", "brush-hint");
  status.setAttribute("role", "status");
  const lock = button(actions, "", () => {
    if (state.original) {
      state.original.close();
      delete state.original;
      paint();
      sync();
    } else input.click();
  });
  const limits = tr(
    "Use a PNG up to 3888 × 1728 pixels and 16 MiB. No cropping or resizing.",
    "請選 3888 × 1728 像素、16 MiB 以內的 PNG。手稿不裁切、不縮放。",
  );
  lock.title = limits;
  function sync() {
    lock.textContent = state.original
      ? tr("Remove PNG", "移除手稿")
      : tr("Attach handwriting", "加入手稿 PNG");
    status.textContent = state.original
      ? tr(
          "Your PNG stays on top at its original resolution in the saved image.",
          "手稿鎖在最上層，存檔保留原始像素尺寸。",
        )
      : "";
  }
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file || lock.disabled) return;
    input.value = "";
    lock.disabled = true;
    try {
      if (file.size > 16 * 1024 * 1024) throw Error();
      const header = new DataView(await file.slice(0, 24).arrayBuffer());
      if (
        header.getUint32(0) !== 0x89504e47 ||
        header.getUint32(4) !== 0x0d0a1a0a ||
        header.getUint32(8) !== 13 ||
        header.getUint32(12) !== 0x49484452 ||
        header.getUint32(16) > 3888 ||
        header.getUint32(20) > 1728
      )
        throw Error();
      const original = await createImageBitmap(file);
      if (!wrap.isConnected || original.width > 3888 || original.height > 1728) {
        original.close();
        throw Error();
      }
      state.original = original;
      paint();
      sync();
    } catch {
      status.textContent = tr("Couldn’t read that image. ", "無法開啟手稿。") + limits;
    } finally {
      lock.disabled = false;
    }
  };
  button(actions, tr("Save PNG", "存為 PNG"), () => {
    const name = `atelier-${seed}-${state.step}.png`;
    canvas.toBlob((blob) => {
      if (!blob) {
        status.textContent = tr("Couldn’t save PNG.", "無法儲存 PNG。");
        return;
      }
      const a = document.createElement("a");
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }, "image/png");
  });
  sync();
}
