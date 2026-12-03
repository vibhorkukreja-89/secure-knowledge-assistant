const STOP = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "is", "are",
  "be", "with", "by", "at", "from", "that", "this", "it", "as", "do", "does",
  "how", "what", "when", "where", "who", "which", "can", "i", "my", "our",
]);

export function tokenize(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter((token) => token && !STOP.has(token));
}

export function bm25Scores(query, documents) {
  const k1 = 1.2;
  const b = 0.75;
  const tokenized = documents.map((document) => tokenize(document));
  const averageLength =
    tokenized.reduce((sum, tokens) => sum + tokens.length, 0) / (tokenized.length || 1);
  const documentFrequency = new Map();
  for (const tokens of tokenized) {
    for (const term of new Set(tokens)) {
      documentFrequency.set(term, (documentFrequency.get(term) || 0) + 1);
    }
  }
  const queryTerms = tokenize(query);
  const total = tokenized.length;
  return tokenized.map((tokens) => {
    const frequency = new Map();
    for (const term of tokens) frequency.set(term, (frequency.get(term) || 0) + 1);
    let score = 0;
    for (const term of queryTerms) {
      const freq = frequency.get(term) || 0;
      if (!freq) continue;
      const docsWithTerm = documentFrequency.get(term) || 0;
      const idf = Math.log(1 + (total - docsWithTerm + 0.5) / (docsWithTerm + 0.5));
      const denominator = freq + k1 * (1 - b + b * (tokens.length / (averageLength || 1)));
      score += idf * ((freq * (k1 + 1)) / denominator);
    }
    return score;
  });
}

export function dot(left, right) {
  let score = 0;
  const length = Math.min(left.length, right.length);
  for (let i = 0; i < length; i += 1) score += left[i] * right[i];
  return score;
}

export function minMax(values) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  if (!Number.isFinite(max) || max === min) return values.map(() => 0);
  return values.map((value) => (value - min) / (max - min));
}

export function fuseScores(dense, lexical) {
  const lexicalNorm = minMax(lexical);
  return dense.map((score, index) => 0.65 * score + 0.35 * lexicalNorm[index]);
}
