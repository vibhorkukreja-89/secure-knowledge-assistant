import { env, pipeline } from "@huggingface/transformers";

env.cacheDir = process.env.MODEL_CACHE || ".cache/models";
env.allowLocalModels = false;

let extractorPromise;

function extractor() {
  if (!extractorPromise) {
    extractorPromise = pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2");
  }
  return extractorPromise;
}

export async function embedTexts(texts) {
  const model = await extractor();
  const vectors = [];
  for (const text of texts) {
    const output = await model(text, { pooling: "mean", normalize: true });
    vectors.push(Array.from(output.data));
  }
  return vectors;
}
