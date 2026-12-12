import { cleanText, hostOf, normalizeUrl, slugify } from './util.mjs';

const LIST_ITEM = /^\s*(?:\d+[.)]|[-*+])\s+(.*)$/;
const HEADING = /^(#{2,4})\s+(.+?)\s*$/;
const LINK = /\[([^\]]+)\]\(\s*(<?)([^)\s>]+)\2\s*(?:[^)]*)\)/g;

const ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
};

export function decodeEntities(value) {
  return String(value ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match) => {
    const key = match.toLowerCase();
    if (ENTITIES[key]) return ENTITIES[key];
    if (key.startsWith('&#x')) return String.fromCodePoint(parseInt(key.slice(3, -1), 16));
    if (key.startsWith('&#')) return String.fromCodePoint(parseInt(key.slice(2, -1), 10));
    return match;
  });
}

function splitDescription(text) {
  const index = text.search(/\s+[-–—:]\s+/);
  if (index < 0) return { name: text, description: '' };
  return { name: text.slice(0, index), description: text.slice(index).replace(/^\s+[-–—:]\s+/, '') };
}

/** Render inline markdown as display text and report the links it contained. */
export function plainMarkdown(value) {
  const links = [];
  const text = decodeEntities(String(value ?? ''))
    .replace(/!\[([^\]]*)\]\(\s*(https?:\/\/[^\s)]+)[^)]*\)/g, (_, alt) => alt)
    .replace(/\[([^\]]+)\]\(\s*(https?:\/\/[^\s)]+)[^)]*\)/g, (_, label, url) => {
      links.push(url);
      return label;
    })
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;]|$)/g, '$1$2');
  return { text: cleanText(text), links };
}

function toSectionId(heading) {
  const plain = decodeEntities(slugify(heading));
  return plain || 'section';
}

/**
 * Parse an awesome-list README into sections of link items.
 * Only list items whose first link is http(s) are kept.
 */
export function parseReadme(markdown) {
  const sections = [];
  const byId = new Map();
  let current = null;
  let lineNo = 0;

  // awesome-remote-job ships CRLF line endings; "." never matches \r, so normalise first.
  for (const rawLine of String(markdown).replace(/\r\n?/g, '\n').split('\n')) {
    lineNo += 1;
    const heading = rawLine.match(HEADING);
    if (heading) {
      const title = cleanText(decodeEntities(heading[2].replace(/\{[^}]*\}/g, '')));
      if (/^(table of contents|languages|license|contributing)$/i.test(title)) {
        current = null;
        continue;
      }
      let id = toSectionId(title);
      if (byId.has(id)) id = `${id}-${lineNo}`;
      current = { id, title, level: heading[1].length, items: [], sourceLines: [] };
      byId.set(id, current);
      sections.push(current);
      continue;
    }
    if (!current) continue;

    const item = rawLine.match(LIST_ITEM);
    if (!item) continue;

    let body = decodeEntities(item[1]);
    LINK.lastIndex = 0;
    const links = [...body.matchAll(LINK)].filter((match) => !match[3].startsWith('#'));
    if (!links.length) continue;

    const lead = body.slice(0, links[0].index);
    const afterLead = splitDescription(lead.trim());
    const rawName = cleanText(afterLead.name || links[0][1]).replace(/[:.,;]+$/, '');
    if (!rawName) continue;

    const rawUrl = cleanText(links[0][3]);
    const url = normalizeUrl(rawUrl);

    const trailing = plainMarkdown(body.slice(links[0].index + links[0][0].length)).text.replace(/^[-–—:,.\s]+/, '');
    const description = cleanText([plainMarkdown(afterLead.description).text, trailing].filter(Boolean).join(' — '));
    const extraLinks = [...links.slice(1).map((match) => match[3]), ...plainMarkdown(trailing).links]
      .map((value) => normalizeUrl(value))
      .filter(Boolean);

    current.items.push({
      name: rawName,
      url: url || rawUrl,
      domain: hostOf(url),
      description,
      extraLinks: [...new Set(extraLinks)],
      section: current.id,
      line: lineNo,
    });
    current.sourceLines.push(lineNo);
  }

  for (const section of sections) {
    if (!section.items.length) section.itemsFlagged = true;
  }

  return sections.filter((section) => section.items.length > 0);
}

export function indexSections(sections) {
  const out = new Map();
  for (const section of sections) out.set(section.id, section);
  return out;
}

/** Companies section of awesome-remote-job: name, careers URL, blurb. */
export function extractCompanies(sections) {
  const section = companiesSection(sections);
  if (!section) return [];
  return section.items
    .filter((item) => item.url && /^https?:/i.test(item.url))
    .map((item) => ({
      id: slugify(item.name),
      name: item.name,
      careersUrl: item.url,
      domain: item.domain,
      blurb: item.description,
      extraLinks: item.extraLinks || [],
      sourceLine: item.line,
    }));
}

/** List entries whose link cannot be parsed — evidence that the curated list itself is stale. */
export function invalidCompanies(sections) {
  const section = companiesSection(sections);
  if (!section) return [];
  return section.items
    .filter((item) => !item.url || !/^https?:/i.test(item.url))
    .map((item) => ({ name: item.name, url: item.url || null, sourceLine: item.line }));
}

function companiesSection(sections) {
  return sections.find((item) => /^companies-with-remote-dna/i.test(item.id))
    || sections.find((item) => /companies/i.test(item.id));
}

export function countItems(sections) {
  return sections.reduce((total, section) => total + section.items.length, 0);
}
