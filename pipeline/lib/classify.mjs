import { cleanText } from './util.mjs';

function phraseScore(text, keyword) {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  return regex.test(text) ? 1 : 0;
}

export function classifyTopics(text, { topics, max = 3 }) {
  const haystack = cleanText(text).toLowerCase();
  if (!haystack) return [];

  const scored = [];
  for (const topic of topics) {
    let score = 0;
    for (const keyword of topic.keywords || []) {
      const normalized = keyword.toLowerCase();
      if (phraseScore(haystack, normalized)) {
        score += normalized.split(' ').length >= 2 ? 3 : 2;
      }
    }
    if (score > 0) scored.push({ id: topic.id, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, max).map((item) => item.id);
}

export function topicScore(text, topic) {
  const haystack = cleanText(text).toLowerCase();
  return (topic.keywords || []).reduce(
    (sum, keyword) => sum + (phraseScore(haystack, keyword.toLowerCase()) ? 1 : 0),
    0,
  );
}

export function inferLevel({ title = '', code = '' }) {
  const text = `${title} ${code}`.toLowerCase();
  if (/\b(phd|doctoral|graduate seminar|research seminar)\b/.test(text)) return 'graduate';
  if (/\b(graduate|advanced topics|special topics|seminar in)\b/.test(text)) return 'graduate';

  const numeric = String(code).match(/(\d{2,4})/);
  if (numeric) {
    const value = Number(numeric[1]);
    if (value >= 5000) return 'graduate';
    if (value >= 500) return 'graduate';
    if (value >= 300) return 'advanced';
    if (value >= 200) return 'core';
    if (value >= 100) return 'intro';
  }

  if (/\b(introduction|intro to|fundamentals|principles|beginner|first course)\b/.test(text)) return 'intro';
  if (/\b(advanced|capstone|special topics)\b/.test(text)) return 'advanced';
  return 'unknown';
}
