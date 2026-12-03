import { tokenize } from "../src/rank.js";

export function fakeEmbed(texts) {
  return texts.map((text) => {
    const vector = new Array(48).fill(0);
    for (const token of tokenize(text)) {
      let hash = 0;
      for (const char of token) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
      vector[hash % vector.length] += 1;
    }
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
    return vector.map((value) => value / norm);
  });
}

export async function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve({ server, url: `http://127.0.0.1:${address.port}` });
    });
  });
}
