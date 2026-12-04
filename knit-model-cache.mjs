const revision = "fa62aeaf4ee8a66f77cdc2592983210451857aae";
const cacheName = "petlya-tiny-sd-q4";
export const modelRoot = `https://huggingface.co/cursedhelm/aderpy-deepdreamer-onnx/resolve/${revision}/tiny-sd-web-q4f16/`;

export const modelFiles = {
  vae_encoder: { name: "Кодировщик изображения", path: "vae_encoder/model.onnx", bytes: 68_426_361 },
  text_encoder: { name: "Кодировщик текста", path: "text_encoder/model.onnx", bytes: 69_631_480 },
  unet: { name: "Модель генерации", path: "unet/model.onnx", bytes: 465_548_639 },
  vae_decoder: { name: "Декодировщик изображения", path: "vae_decoder/model.onnx", bytes: 97_587_114 },
  tokenizer: { name: "Словарь модели", path: "tokenizer/tokenizer.json", bytes: 3_642_034 },
  tokenizerConfig: { name: "Настройки словаря", path: "tokenizer/tokenizer_config.json", bytes: 765 },
};
export const modelBytes = Object.values(modelFiles).reduce((total, { bytes }) => total + bytes, 0);

export function modelCacheSupported() {
  return typeof navigator.storage?.getDirectory === "function"
    && typeof globalThis.FileSystemFileHandle?.prototype.createWritable === "function";
}

async function absentIsNull(operation) {
  try {
    return await operation();
  } catch (error) {
    if (error.name === "NotFoundError") return null;
    throw error;
  }
}

export async function modelCacheDirectory(create = false) {
  if (!modelCacheSupported()) return null;
  const root = await navigator.storage.getDirectory();
  return absentIsNull(async () => {
    const cache = await root.getDirectoryHandle(cacheName, { create });
    return cache.getDirectoryHandle(revision, { create });
  });
}

const cacheFilename = (file) => file.path.replace("/", "-");

export async function cachedModelFile(directory, file) {
  return absentIsNull(async () => {
    const handle = await directory.getFileHandle(cacheFilename(file));
    const entry = await handle.getFile();
    return entry.size === file.bytes ? entry : null;
  });
}

export async function saveModelFile(directory, file, data) {
  const handle = await directory.getFileHandle(cacheFilename(file), { create: true });
  const stream = await handle.createWritable();
  const chunkSize = 4 * 1024 * 1024;
  try {
    for (let offset = 0; offset < data.byteLength; offset += chunkSize) {
      await stream.write(data.subarray(offset, offset + chunkSize));
    }
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
}

export async function cachedModelBytes() {
  const directory = await modelCacheDirectory();
  if (!directory) return 0;
  const entries = await Promise.all(Object.values(modelFiles).map((file) => cachedModelFile(directory, file)));
  return entries.reduce((total, entry) => total + (entry?.size ?? 0), 0);
}

export function withModelCacheLock(operation) {
  return navigator.locks ? navigator.locks.request(cacheName, operation) : operation();
}

export function removeCachedModel() {
  const remove = async () => {
    const root = await navigator.storage.getDirectory();
    await absentIsNull(() => root.removeEntry(cacheName, { recursive: true }));
    return true;
  };
  return navigator.locks
    ? navigator.locks.request(cacheName, { ifAvailable: true }, (lock) => lock ? remove() : false)
    : remove();
}
