import {
  modelRoot, modelFiles, modelCacheDirectory, cachedModelFile, saveModelFile, withModelCacheLock,
} from "./knit-model-cache.mjs?v=1";

const runtimeRoot = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.29.0/dist/";
const tokenizerUrl = "https://cdn.jsdelivr.net/npm/@huggingface/tokenizers@0.2.0/dist/tokenizers.mjs";
const imageSize = 384;
const latentSize = imageSize / 8;
const latentShape = [1, 4, latentSize, latentSize];
const latentScale = .18215;
const progress = (message) => self.postMessage({ message });

class GenerationError extends Error {}

async function fetchModelFile(path, init) {
  try {
    const response = await fetch(modelRoot + path, init);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  } catch (error) {
    throw new GenerationError("Не удалось загрузить модель. Проверьте интернет и повторите попытку.", { cause: error });
  }
}

async function downloadModelFile({ bytes, name, path }) {
  progress(`${name} · загрузка…`);
  const response = await fetchModelFile(path, { cache: "no-store" });
  let output;
  if (!response.body) {
    output = new Uint8Array(await response.arrayBuffer());
  } else {
    // The pinned sizes avoid allocating another full copy when joining download chunks.
    output = new Uint8Array(bytes);
    const reader = response.body.getReader();
    let offset = 0;
    let lastReported = -10;
    while (true) {
      const { done, value } = await reader.read().catch((error) => {
        throw new GenerationError("Загрузка модели прервалась. Попробуйте ещё раз.", { cause: error });
      });
      if (done) break;
      if (offset + value.byteLength > bytes) throw new GenerationError("Получен неожиданный файл модели.");
      output.set(value, offset);
      offset += value.byteLength;
      const percent = Math.floor(offset * 100 / bytes);
      if (percent >= lastReported + 10) {
        progress(`${name} · загрузка ${percent}%`);
        lastReported = percent;
      }
    }
    if (offset !== bytes) throw new GenerationError("Загрузка модели прервалась. Попробуйте ещё раз.");
  }
  if (output.byteLength !== bytes) throw new GenerationError("Размер файла модели отличается от ожидаемого.");
  return output;
}

async function modelLoader(save) {
  let directory;
  function cacheFailed(error) {
    const cacheWarning = error.name === "QuotaExceededError"
      ? "В хранилище браузера не хватило места для модели."
      : "Хранилище модели сейчас недоступно.";
    self.postMessage({ cacheWarning });
    save = false;
  }
  try {
    directory = await modelCacheDirectory(save);
    if (save && !directory) cacheFailed(new Error());
  } catch (error) {
    if (save) cacheFailed(error);
  }

  return async (key) => {
    const file = modelFiles[key];
    async function load() {
      if (directory) {
        try {
          const cached = await cachedModelFile(directory, file);
          if (cached) {
            progress(`${file.name} · из хранилища…`);
            return new Uint8Array(await cached.arrayBuffer());
          }
        } catch (error) {
          directory = null;
          if (save) cacheFailed(error);
        }
      }
      const data = await downloadModelFile(file);
      if (directory && save) {
        progress(`${file.name} · сохраняем на устройстве…`);
        try {
          await saveModelFile(directory, file, data);
        } catch (error) {
          cacheFailed(error);
        }
      }
      return data;
    }
    return directory ? withModelCacheLock(load) : load();
  };
}

async function openSession(ort, load, component) {
  const weights = await load(component);
  progress(`${modelFiles[component].name} · подготовка…`);
  return ort.InferenceSession.create(weights, {
    executionProviders: [{ name: "webgpu", preferredLayout: "NCHW" }],
    enableCpuMemArena: false,
  });
}

function tensor(ort, session, name, data, dims) {
  const type = session.inputMetadata.find((input) => input.name === name)?.type;
  switch (type) {
    case "float16": return new ort.Tensor(type, Float16Array.from(data), dims);
    case "float32": return new ort.Tensor(type, data instanceof Float32Array ? data : Float32Array.from(data), dims);
    case "int64": return new ort.Tensor(type, BigInt64Array.from(data, BigInt), dims);
    case "int32": return new ort.Tensor(type, Int32Array.from(data), dims);
    default: throw new Error(`Unexpected model input ${name}: ${type}`);
  }
}

async function infer(session, feeds, outputName) {
  let output;
  try {
    output = (await session.run(feeds, [outputName]))[outputName];
    const values = await output.getData();
    const floats = output.type === "float16" && values instanceof Uint16Array
      ? new Float16Array(values.buffer, values.byteOffset, values.length) : values;
    return Float32Array.from(floats);
  } finally {
    output?.dispose();
    for (const input of Object.values(feeds)) input.dispose();
  }
}

function inputImage(pixels) {
  const original = new OffscreenCanvas(pixels.width, pixels.height);
  original.getContext("2d").putImageData(pixels, 0, 0);
  const resized = new OffscreenCanvas(imageSize, imageSize);
  const ctx = resized.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(original, 0, 0, imageSize, imageSize);
  const rgba = ctx.getImageData(0, 0, imageSize, imageSize).data;
  const area = imageSize * imageSize;
  const input = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    for (let channel = 0; channel < 3; channel++) {
      input[channel * area + i] = rgba[4 * i + channel] / 127.5 - 1;
    }
  }
  return input;
}

async function encodeImage(ort, load, pixels) {
  const session = await openSession(ort, load, "vae_encoder");
  try {
    progress("Читаем фактуру образца…");
    const feed = tensor(ort, session, "sample", inputImage(pixels), [1, 3, imageSize, imageSize]);
    const moments = await infer(session, { sample: feed }, "latent_parameters");
    // The first four channels hold the mean. Using it preserves the rendered outline.
    const latent = moments.subarray(0, 4 * latentSize * latentSize);
    return latent.map((value) => value * latentScale);
  } finally {
    await session.release();
  }
}

async function encodePrompts(ort, load, Tokenizer, subject) {
  const decoder = new TextDecoder();
  const model = JSON.parse(decoder.decode(await load("tokenizer")));
  const config = JSON.parse(decoder.decode(await load("tokenizerConfig")));
  const tokenizer = new Tokenizer(model, config);
  const eos = tokenizer.token_to_id(config.eos_token);
  const count = config.model_max_length;
  const session = await openSession(ort, load, "text_encoder");
  const prompts = [
    `product photography of a ${subject}, same stitch pattern and yarn colors, realistic wool fibers, soft natural light, neutral studio background`,
    "illustration, plastic, computer graphics, lettering, grid lines, watermark",
  ];
  try {
    const embeddings = [];
    for (const prompt of prompts) {
      const ids = Array.from(tokenizer.encode(prompt).ids).slice(0, count - 1);
      while (ids.length < count) ids.push(eos);
      const feed = tensor(ort, session, "input_ids", ids, [1, count]);
      embeddings.push(await infer(session, { input_ids: feed }, "last_hidden_state"));
    }
    return { count, embeddings };
  } finally {
    await session.release();
  }
}

function alphaSchedule() {
  // The Tiny SD training schedule uses 1000 scaled-linear betas.
  const start = Math.sqrt(.00085);
  const end = Math.sqrt(.012);
  const alphas = new Float32Array(1000);
  let product = 1;
  for (let i = 0; i < alphas.length; i++) {
    const beta = (start + (end - start) * i / (alphas.length - 1)) ** 2;
    product *= 1 - beta;
    alphas[i] = product;
  }
  return alphas;
}

function addNoise(latent, alpha) {
  const keep = Math.sqrt(alpha);
  const noise = Math.sqrt(1 - alpha);
  const random = crypto.getRandomValues(new Uint32Array(latent.length));
  const max = 2 ** 32;
  for (let i = 0; i < latent.length; i += 2) {
    const magnitude = noise * Math.sqrt(-2 * Math.log((random[i] + 1) / max));
    const angle = 2 * Math.PI * random[i + 1] / max;
    latent[i] = keep * latent[i] + magnitude * Math.cos(angle);
    latent[i + 1] = keep * latent[i + 1] + magnitude * Math.sin(angle);
  }
}

async function denoise(ort, load, latent, { count, embeddings }) {
  const session = await openSession(ort, load, "unet");
  const alphas = alphaSchedule();
  const timesteps = [375, 325, 275, 225, 175, 125, 75, 25];
  addNoise(latent, alphas[timesteps[0]]);
  try {
    for (const [index, step] of timesteps.entries()) {
      progress(`Генерация эскиза · шаг ${index + 1} из ${timesteps.length}`);
      const outputs = [];
      for (const embedding of embeddings) {
        const feeds = {
          sample: tensor(ort, session, "sample", latent, latentShape),
          timestep: tensor(ort, session, "timestep", [step], []),
          encoder_hidden_states: tensor(ort, session, "encoder_hidden_states", embedding, [1, count, 768]),
        };
        outputs.push(await infer(session, feeds, "out_sample"));
      }
      const [positive, negative] = outputs;
      // DDIM update for epsilon prediction. Run the two prompts sequentially for peak memory.
      const alpha = alphas[step];
      const previous = alphas[timesteps[index + 1]] ?? 1;
      const originalScale = Math.sqrt(previous / alpha);
      const noiseScale = Math.sqrt(1 - previous) - originalScale * Math.sqrt(1 - alpha);
      for (let i = 0; i < latent.length; i++) {
        const noise = negative[i] + 4 * (positive[i] - negative[i]);
        latent[i] = originalScale * latent[i] + noiseScale * noise;
      }
    }
    return latent;
  } finally {
    await session.release();
  }
}

async function decodeImage(ort, load, latent) {
  const session = await openSession(ort, load, "vae_decoder");
  try {
    progress("Собираем изображение…");
    const feed = tensor(ort, session, "latent_sample", latent.map((value) => value / latentScale), latentShape);
    const output = await infer(session, { latent_sample: feed }, "sample");
    const canvas = new OffscreenCanvas(imageSize, imageSize);
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(imageSize, imageSize);
    const area = imageSize * imageSize;
    if (output.length !== 3 * area || !output.every(Number.isFinite)) throw new Error("Invalid image from decoder");
    for (let i = 0; i < area; i++) {
      for (let channel = 0; channel < 3; channel++) {
        image.data[4 * i + channel] = (output[channel * area + i] + 1) * 127.5;
      }
      image.data[4 * i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    return canvas.convertToBlob({ type: "image/png" });
  } finally {
    await session.release();
  }
}

self.onmessage = async ({ data: { pixels, subject, saveModel } }) => {
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter?.features.has("shader-f16") || typeof OffscreenCanvas !== "function") {
      throw new GenerationError("Этот браузер или графический процессор не поддерживает локальную модель. Предпросмотр вязки доступен.");
    }
    let ort, Tokenizer;
    try {
      [ort, { Tokenizer }] = await Promise.all([import(runtimeRoot + "ort.webgpu.bundle.min.mjs"), import(tokenizerUrl)]);
    } catch (error) {
      throw new GenerationError("Не удалось загрузить компоненты генерации. Проверьте интернет и повторите попытку.", { cause: error });
    }
    ort.env.wasm.wasmPaths = runtimeRoot;
    ort.env.wasm.numThreads = 1;
    ort.env.webgpu.adapter = adapter;
    const load = await modelLoader(saveModel);
    const latent = await encodeImage(ort, load, pixels);
    const prompts = await encodePrompts(ort, load, Tokenizer, subject);
    const refined = await denoise(ort, load, latent, prompts);
    const blob = await decodeImage(ort, load, refined);
    self.postMessage({ done: true, message: "Эскиз готов.", blob });
  } catch (error) {
    const message = error instanceof GenerationError ? error.message
      : "Не удалось создать ИИ-эскиз на этом устройстве. Предпросмотр вязки доступен.";
    self.postMessage({ done: true, message, error: String(error.cause ?? error) });
  }
};
