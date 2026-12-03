import { numbersIn } from "./guard.js";
import { tokenize } from "./rank.js";

function stem(token) {
  if (token.length > 4 && token.endsWith("s")) return token.slice(0, -1);
  return token;
}

function stems(text) {
  return tokenize(text).map(stem);
}

function core(text) {
  return String(text).replace(/\s+/g, " ").replace(/[.!?,;:]+$/g, "").trim().toLowerCase();
}

function isFaq(passage) {
  const label = `${passage.chapter || ""} ${passage.section || ""}`;
  return /frequently asked/i.test(label) || /^\d+\.\d+\s+security and safety/i.test(passage.section || "");
}

export function splitUnits(text) {
  return String(text)
    .split(/\n+|(?<=[.!])\s+/)
    .map((part) => part.replace(/\*\*/g, "").replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 20);
}

function same(left, right) {
  if (left === right) return true;
  const short = left.length <= right.length ? left : right;
  const long = left.length <= right.length ? right : left;
  if (short.length >= 4 && long.startsWith(short)) return true;
  return left.length >= 5 && right.length >= 5 && left.slice(0, 4) === right.slice(0, 4);
}

function overlap(answer, sentence) {
  const wanted = stems(answer);
  if (!wanted.length) return 0;
  const bag = stems(sentence);
  const hit = wanted.filter((token) => bag.some((item) => same(item, token))).length;
  return hit / wanted.length;
}

function numberValues(text) {
  return numbersIn(text).map((value) => Number(value.replace(/,/g, ""))).filter((value) => !Number.isNaN(value));
}

function hasNumbers(sentence, answer) {
  const present = numberValues(sentence);
  return numberValues(answer).every((value) => present.some((item) => item === value));
}

function coversAmount(sentence, amount) {
  const text = sentence.replace(/,/g, "");
  const ranges = [];
  for (const match of text.matchAll(/from\s+(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)/gi)) {
    ranges.push({ min: Number(match[1]), max: Number(match[2]), above: false });
  }
  for (const match of text.matchAll(/(?:above|over|more than|greater than)\s+(\d+(?:\.\d+)?)/gi)) {
    ranges.push({ min: Number(match[1]), max: Infinity, above: true });
  }
  return ranges.some((range) => {
    if (amount < range.min || amount > range.max) return false;
    if (!range.above) return amount >= range.min && amount <= range.max;
    return amount > range.min && amount / range.min <= 20;
  });
}

function clauses(question) {
  const parts = String(question).split(/,?\s+and\s+/i).map((part) => part.trim());
  if (parts.length < 2) return [];
  return parts.filter((part) => stems(part).length >= 2);
}

function sharesTerm(question, text) {
  const wanted = stems(question).filter((token) => token.length >= 5);
  const bag = stems(text);
  return wanted.some((token) => bag.some((item) => same(item, token)));
}

function clauseScore(clause, unit) {
  const wanted = stems(clause).filter((token) => token.length >= 4);
  if (!wanted.length) return 0;
  const sentenceBag = stems(unit.sentence);
  const headingBag = stems(unit.passage.section || "");
  let score = 0;
  let weight = 0;
  for (const token of wanted) {
    weight += token.length;
    if (sentenceBag.some((item) => same(item, token))) score += token.length;
    else if (headingBag.some((item) => same(item, token))) score += token.length * 0.25;
  }
  return score / weight - (isFaq(unit.passage) ? 0.2 : 0);
}

function unitsFrom(passages) {
  const units = [];
  passages.forEach((passage, index) => {
    for (const sentence of splitUnits(passage.text)) {
      units.push({ index, passage, sentence });
    }
  });
  return units;
}

function already(text, sentence) {
  return core(text).includes(core(sentence).slice(0, 40));
}

function remapFaq(indexes, passages, answer) {
  const next = new Set(indexes);
  for (const index of indexes) {
    if (!isFaq(passages[index])) continue;
    const lines = splitUnits(passages[index].text).filter((line) => overlap(answer, line) >= 0.45);
    let replaced = false;
    for (const line of lines) {
      let best = -1;
      let bestScore = 0.45;
      passages.forEach((passage, other) => {
        if (other === index || isFaq(passage)) return;
        for (const sentence of splitUnits(passage.text)) {
          const score = overlap(line, `${passage.section} ${sentence}`);
          if (score > bestScore) {
            best = other;
            bestScore = score;
          }
        }
      });
      if (best >= 0) {
        next.add(best);
        replaced = true;
      }
    }
    if (replaced) next.delete(index);
  }
  return [...next];
}

function rejectsAmount(sentence, question) {
  const amounts = numberValues(question);
  if (!amounts.length) return false;
  const text = sentence.replace(/,/g, "");
  let saw = false;
  let covers = false;
  for (const match of text.matchAll(/from\s+(\d+(?:\.\d+)?)\s+to\s+(\d+(?:\.\d+)?)/gi)) {
    saw = true;
    const min = Number(match[1]);
    const max = Number(match[2]);
    if (amounts.some((amount) => amount >= min && amount <= max)) covers = true;
  }
  for (const match of text.matchAll(/\b(above|over|more than|greater than|under|below|less than)\s+(\d+(?:\.\d+)?)/gi)) {
    saw = true;
    const bound = Number(match[2]);
    const above = /above|over|more than|greater than/.test(match[1]);
    const hit = amounts.some((amount) => (
      above ? amount > bound && amount / bound <= 20 : amount < bound && bound / amount <= 20
    ));
    if (hit) covers = true;
  }
  return saw && !covers;
}

// The local model often stops after the first clause. Put back the rest of the
// source sentence, a same-section figure, a threshold that covers the asked
// amount, and the other half of a two-part question.
export function completeAnswer(answer, question, passages, sourceNumbers = []) {
  const original = String(answer || "").trim();
  const cited = (sourceNumbers || [])
    .map((number) => number - 1)
    .filter((index) => passages[index]);
  if (!original || core(original) === "i don't know") {
    return { answer: original, indexes: cited };
  }

  const units = unitsFrom(passages);
  let text = original;
  const used = new Set(cited);
  const citedUnits = () => units.filter((unit) => used.has(unit.index));

  const prefix = citedUnits()
    .filter((unit) => core(unit.sentence).startsWith(core(text)) && unit.sentence.length > text.length + 8)
    .sort((left, right) => right.sentence.length - left.sentence.length)[0];
  if (prefix) {
    text = prefix.sentence;
    used.add(prefix.index);
  }

  const richer = citedUnits()
    .filter((unit) => overlap(text, `${unit.passage.section} ${unit.sentence}`) >= 0.6 && hasNumbers(unit.sentence, text))
    .filter((unit) => numberValues(unit.sentence).length > numberValues(text).length)
    .sort((left, right) => (isFaq(left.passage) - isFaq(right.passage)) || (right.sentence.length - left.sentence.length))[0];
  if (richer && !already(text, richer.sentence)) {
    text = richer.sentence;
    used.add(richer.index);
  }

  if (/as explained in|see section|refer to section/i.test(text)) {
    const specific = units
      .filter((unit) => !/as explained in|see section|refer to section/i.test(unit.sentence))
      .map((unit) => ({ unit, score: overlap(text, `${unit.passage.section} ${unit.sentence}`) }))
      .filter((item) => item.score >= 0.45 && numberValues(item.unit.sentence).some((value) => !numberValues(text).includes(value)))
      .sort((left, right) => right.score - left.score)[0];
    if (specific) {
      text = specific.unit.sentence;
      used.add(specific.unit.index);
    }
  }

  for (const index of [...used]) {
    const sentences = splitUnits(passages[index].text);
    if (sentences.length > 4) continue;
    const anchor = sentences.findIndex((sentence) => already(text, sentence) || core(sentence).startsWith(core(original).slice(0, 40)));
    if (anchor === -1 || !sentences[anchor + 1]) continue;
    const follow = sentences[anchor + 1];
    if (!numberValues(follow).length || already(text, follow) || rejectsAmount(follow, question)) continue;
    text = `${text} ${follow}`;
  }

  for (const amount of numberValues(question)) {
    for (const unit of units) {
      const label = `${unit.passage.section} ${unit.sentence}`;
      if (!coversAmount(unit.sentence, amount) || already(text, unit.sentence)) continue;
      if (!used.has(unit.index) && !sharesTerm(question, label)) continue;
      text = `${text} ${unit.sentence}`;
      used.add(unit.index);
    }
  }

  for (const clause of clauses(question)) {
    const ranked = units
      .map((unit) => ({ unit, score: clauseScore(clause, unit) }))
      .filter((item) => item.score >= 0.55)
      .filter((item) => used.has(item.unit.index) || sharesTerm(question, `${item.unit.passage.section} ${item.unit.sentence}`))
      .sort((left, right) => right.score - left.score)[0];
    if (!ranked || already(text, ranked.unit.sentence)) continue;
    text = `${text} ${ranked.unit.sentence}`;
    used.add(ranked.unit.index);
  }

  return {
    answer: text.replace(/\s+/g, " ").trim(),
    indexes: remapFaq([...used], passages, text),
  };
}
