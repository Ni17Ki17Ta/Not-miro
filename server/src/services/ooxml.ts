// Bound OOXML decompression before passing it to a document renderer.
export function checkOfficeArchive(data: ArrayBuffer | Uint8Array) {
  const view =
    data instanceof Uint8Array
      ? new DataView(data.buffer, data.byteOffset, data.byteLength)
      : new DataView(data);
  const end = view.byteLength;
  const fail = () => {
    throw new Error('Файл Office повреждён или имеет неподдерживаемую структуру');
  };
  let trailer = end - 22;
  const lower = Math.max(0, end - 65_557);
  for (; trailer >= lower; trailer--) {
    if (
      view.getUint32(trailer, true) === 0x06054b50 &&
      trailer + 22 + view.getUint16(trailer + 20, true) === end
    )
      break;
  }
  if (trailer < lower) return fail();
  const entries = view.getUint16(trailer + 10, true);
  let offset = view.getUint32(trailer + 16, true),
    size = 0;
  if (
    !entries ||
    entries > 2000 ||
    view.getUint16(trailer + 4, true) !== 0 ||
    view.getUint16(trailer + 6, true) !== 0 ||
    view.getUint16(trailer + 8, true) !== entries
  )
    return fail();
  for (let i = 0; i < entries; i++) {
    if (offset + 46 > trailer || view.getUint32(offset, true) !== 0x02014b50) return fail();
    if (view.getUint16(offset + 8, true) & 1) return fail();
    size += view.getUint32(offset + 24, true);
    if (size > 64 * 1024 * 1024) throw new Error('Распакованный документ слишком велик');
    offset +=
      46 +
      view.getUint16(offset + 28, true) +
      view.getUint16(offset + 30, true) +
      view.getUint16(offset + 32, true);
  }
  if (offset !== trailer) return fail();
}
