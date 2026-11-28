const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LH_SIG = 0x04034b50;
const textDecoder = new TextDecoder("utf-8");

export async function isZipFile(file: File): Promise<boolean> {
  if (file.name.toLowerCase().endsWith(".zip")) return true;
  if (file.size < 4) return false;
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

async function inflateRaw(compressed: Uint8Array): Promise<string> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("Ваш браузер не поддерживает распаковку ZIP. Загрузите CSV-файлы из архива.");
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(stream).text();
}

/**
 * Читает текстовые файлы (.csv/.json/.xml/.txt) из ZIP-архива в браузере без сторонних библиотек.
 * Использует Central Directory, поэтому корректно работает с data-descriptor архивами (Letterboxd).
 */
export async function readZipTextEntries(
  file: File,
  extensions = [".csv", ".json", ".xml", ".txt"]
): Promise<Record<string, string>> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("Повреждённый или неподдерживаемый ZIP-архив");
  }

  const entryCount = view.getUint16(eocdOffset + 10, true);
  let cdPos = view.getUint32(eocdOffset + 16, true);
  const out: Record<string, string> = {};

  for (let i = 0; i < entryCount; i++) {
    if (cdPos + 46 > bytes.length || view.getUint32(cdPos, true) !== CD_SIG) {
      break;
    }
    const method = view.getUint16(cdPos + 10, true);
    const compressedSize = view.getUint32(cdPos + 20, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localOffset = view.getUint32(cdPos + 42, true);

    const name = textDecoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    cdPos += 46 + nameLen + extraLen + commentLen;

    const lower = name.toLowerCase();
    if (name.endsWith("/") || !extensions.some((ext) => lower.endsWith(ext))) {
      continue;
    }
    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== LH_SIG) {
      continue;
    }
    const lhNameLen = view.getUint16(localOffset + 26, true);
    const lhExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) continue;

    const slice = bytes.subarray(dataStart, dataEnd);
    if (method === 0) {
      out[name] = textDecoder.decode(slice);
    } else if (method === 8) {
      out[name] = await inflateRaw(slice);
    }
  }

  return out;
}
