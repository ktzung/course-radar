import fs from 'node:fs';
import path from 'node:path';
import { ROOT, cleanText, truncate } from './util.mjs';
import { makeTerm, normalizeSeason, termLabel } from './dates.mjs';

const SYSTEM_PROMPT = fs.readFileSync(path.join(ROOT, 'prompts/extract-course.md'), 'utf8');

export function llmEnabled(cfg) {
  return Boolean(cfg.openaiKey);
}

function parseJsonContent(content) {
  const text = String(content || '').trim();
  const withoutFence = text.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(withoutFence);
  } catch {
    const start = withoutFence.indexOf('{');
    const end = withoutFence.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(withoutFence.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function enrichWithLLM({
  cfg,
  url,
  finalUrl,
  university,
  universityDomain,
  httpStatus,
  lastModified,
  pageText,
  heuristic,
  topics,
}) {
  if (!llmEnabled(cfg)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);

  try {
    const userPayload = JSON.stringify({
      url,
      finalUrl,
      university,
      universityDomain,
      httpStatus,
      lastModified,
      heuristic,
      allowedTopics: topics.map((topic) => topic.id),
      pageText: truncate(pageText, 11000),
    });

    const response = await fetch(`${cfg.openaiBaseUrl}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        authorization: `Bearer ${cfg.openaiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: cfg.openaiModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userPayload },
        ],
      }),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`LLM HTTP ${response.status}: ${truncate(body, 200)}`);
    }

    const payload = await response.json();
    const parsed = parseJsonContent(payload.choices?.[0]?.message?.content);
    if (!parsed || typeof parsed.isCourse !== 'boolean') {
      throw new Error('LLM trả về JSON không hợp lệ');
    }

    const term = parsed.term?.year
      ? makeTerm(parsed.term.season || 'unknown', parsed.term.year, parsed.term.label)
      : null;

    const allowed = new Set(topics.map((topic) => topic.id));
    const parsedTopics = Array.isArray(parsed.topics)
      ? parsed.topics.filter((topic) => allowed.has(topic)).slice(0, 3)
      : [];

    return {
      isCourse: parsed.isCourse,
      reason: parsed.reason || null,
      title: parsed.title ? cleanText(parsed.title) : null,
      courseCode: parsed.courseCode ? cleanText(parsed.courseCode) : null,
      term,
      level: ['intro', 'core', 'advanced', 'graduate', 'unknown'].includes(parsed.level)
        ? parsed.level
        : null,
      topics: parsedTopics,
      description: parsed.description ? cleanText(parsed.description).slice(0, 500) : null,
      instructors: Array.isArray(parsed.instructors)
        ? parsed.instructors.map(cleanText).filter(Boolean).slice(0, 5)
        : [],
      language: parsed.language ? String(parsed.language).slice(0, 5) : null,
      syllabusUrl: parsed.syllabusUrl || null,
      materials: Array.isArray(parsed.materials)
        ? parsed.materials
            .filter((item) => item && item.url)
            .slice(0, 10)
            .map((item) => ({
              type: String(item.type || 'other'),
              label: truncate(item.label || item.type || 'Tài liệu', 70),
              url: item.url,
            }))
        : [],
      quote: parsed.quote ? truncate(parsed.quote, 180) : null,
      confidence: Number.isFinite(Number(parsed.confidence))
        ? Math.min(0.9, Math.max(0, Number(parsed.confidence)))
        : 0.6,
      termLabel: term ? termLabel(term) : null,
      season: normalizeSeason(parsed.term?.season || 'unknown'),
    };
  } catch (error) {
    return { error: error.message };
  } finally {
    clearTimeout(timer);
  }
}
