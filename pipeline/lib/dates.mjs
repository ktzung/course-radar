const SEASON_MONTH = { spring: 2, summer: 5, fall: 8, autumn: 8, winter: 0 };
const SEASON_LABEL = { spring: 'Spring', summer: 'Summer', fall: 'Fall', autumn: 'Autumn', winter: 'Winter' };

export const SEASONS = ['spring', 'summer', 'fall', 'winter', 'unknown'];

export function normalizeSeason(value) {
  if (!value) return 'unknown';
  const season = String(value).toLowerCase();
  if (season === 'autumn') return 'fall';
  return SEASONS.includes(season) ? season : 'unknown';
}

export function makeTerm(season, year, label) {
  const normalizedSeason = normalizeSeason(season);
  const normalizedYear = Number(year);
  if (!Number.isFinite(normalizedYear) || normalizedYear < 2000 || normalizedYear > 2100) return null;
  return {
    season: normalizedSeason,
    year: normalizedYear,
    label: label || `${SEASON_LABEL[normalizedSeason] || 'Term'} ${normalizedYear}`,
  };
}

export function termLabel(term) {
  if (!term?.year) return 'Không rõ học kỳ';
  if (!term.season || term.season === 'unknown') return `Năm học ${term.year}`;
  return `${SEASON_LABEL[term.season]} ${term.year}`;
}

export function termStart(term) {
  if (!term?.year) return null;
  const month = term.season && term.season !== 'unknown' ? SEASON_MONTH[term.season] : 8;
  return new Date(Date.UTC(term.year, month, 1));
}

export function termEnd(term) {
  const start = termStart(term);
  if (!start) return null;
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 5, 1));
}

export function termSortKey(term) {
  if (!term?.year) return 0;
  const order = { spring: 1, summer: 2, fall: 3, winter: 4, unknown: 2 };
  return term.year * 10 + (order[term.season] ?? 2);
}

function pushCandidate(list, season, year, raw, index, kind) {
  const term = makeTerm(season, year);
  if (!term) return;
  list.push({ ...term, raw: raw.trim(), index, kind });
}

export function parseTerms(text) {
  const value = String(text || '');
  const out = [];

  const reSeasonYear = /\b(spring|summer|fall|autumn|winter)\b[\s,.'’/_-]*(?:semester|term|quarter|session|module)?[\s,.'’/_-]*(20\d{2})\b/gi;
  for (const match of value.matchAll(reSeasonYear)) {
    pushCandidate(out, match[1], match[2], match[0], match.index, 'season-year');
  }

  const reYearSeason = /\b(20\d{2})\s*[\s,.'’/_-]*\s*(spring|summer|fall|autumn|winter)\b/gi;
  for (const match of value.matchAll(reYearSeason)) {
    pushCandidate(out, match[2], match[1], match[0], match.index, 'year-season');
  }

  const reShortYear = /\b(spring|summer|fall|autumn|winter)\s*['’]?\s*(\d{2})\b/gi;
  for (const match of value.matchAll(reShortYear)) {
    const short = Number(match[2]);
    if (short < 20 || short > 39) continue;
    pushCandidate(out, match[1], 2000 + short, match[0], match.index, 'season-short-year');
  }

  const reAcademicYear = /\b(20\d{2})\s*[-–]\s*(20\d{2})\b/g;
  for (const match of value.matchAll(reAcademicYear)) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    if (second !== first + 1) continue;
    pushCandidate(out, 'unknown', second, match[0], match.index, 'academic-year');
  }

  const reSemester = /\b(?:semester|term)\s*([12])\s*(?:,|of|in)?\s*(20\d{2})\b/gi;
  for (const match of value.matchAll(reSemester)) {
    pushCandidate(out, 'unknown', match[2], match[0], match.index, 'semester');
  }

  const reVietnamese = /học\s*kỳ\s*([123])[^\d]{0,12}(20\d{2})/gi;
  for (const match of value.matchAll(reVietnamese)) {
    pushCandidate(out, 'unknown', match[2], match[0], match.index, 'vi-semester');
  }

  return out;
}

export function parseTermFromUrl(rawUrl) {
  const url = String(rawUrl || '');
  const patterns = [
    { re: /(?:^|[/_-])(spring|summer|fall|autumn|winter)[-_]?(20\d{2})(?:[/_-]|$)/i, season: 1, year: 2 },
    { re: /(?:^|[/_-])(20\d{2})[-_](spring|summer|fall|autumn|winter)(?:[/_-]|$)/i, season: 2, year: 1 },
    { re: /(?:^|[/_-])(sp|su|fa|wi)[-_]?(\d{2})(?:[/_-]|$)/i, season: 1, year: 2, short: true },
    { re: /(?:^|[/_-])(\d{2})(sp|su|fa|wi)(?:[/_-]|$)/i, season: 2, year: 1, short: true },
  ];
  const aliases = { sp: 'spring', su: 'summer', fa: 'fall', wi: 'winter' };
  for (const { re, season, year, short } of patterns) {
    const match = url.match(re);
    if (!match) continue;
    let seasonValue = match[season].toLowerCase();
    seasonValue = aliases[seasonValue] || seasonValue;
    let yearValue = Number(match[year]);
    if (short) yearValue += yearValue < 70 ? 2000 : 1900;
    const term = makeTerm(seasonValue, yearValue);
    if (term) return { ...term, raw: match[0], kind: 'url' };
  }
  return null;
}

export function pickTerm(candidates, { title = '' } = {}) {
  if (!candidates.length) return null;
  const titleTerms = parseTerms(title);
  if (titleTerms.length) {
    return titleTerms.sort((a, b) => b.year - a.year)[0];
  }
  return [...candidates].sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    return a.index - b.index;
  })[0];
}

export function evaluateRecency({
  term,
  lastModified,
  dateModified,
  urlTerm,
  url = '',
  pageText = '',
  now = new Date(),
  windowDays = 730,
  futureDays = 180,
  minTermYear = now.getUTCFullYear() - 2,
}) {
  const cutoff = new Date(Date.UTC(minTermYear, 0, 1));
  const future = new Date(now.getTime() + futureDays * 86400000);
  const windowLabel = `từ ${minTermYear}`;

  if (term?.year) {
    const start = termStart(term);
    if (start >= cutoff && start <= future) {
      return { recent: true, basis: 'term', start: start.toISOString(), detail: termLabel(term) };
    }
    return {
      recent: false,
      basis: 'term',
      start: start.toISOString(),
      detail: `${termLabel(term)} nằm ngoài cửa sổ ${windowLabel}`,
    };
  }

  const parsedModified = dateModified ? new Date(dateModified) : null;
  if (parsedModified && !Number.isNaN(parsedModified.getTime()) && parsedModified >= cutoff && parsedModified <= future) {
    return { recent: true, basis: 'dateModified', start: parsedModified.toISOString(), detail: dateModified };
  }

  const parsedHttp = lastModified ? new Date(lastModified) : null;
  if (parsedHttp && !Number.isNaN(parsedHttp.getTime()) && parsedHttp >= cutoff && parsedHttp <= future) {
    return { recent: true, basis: 'lastModified', start: parsedHttp.toISOString(), detail: lastModified };
  }

  if (urlTerm?.year) {
    const start = termStart(urlTerm);
    if (start >= cutoff && start <= future) {
      return { recent: true, basis: 'url-term', start: start.toISOString(), detail: urlTerm.label };
    }
  }

  const currentYear = now.getUTCFullYear();
  const urlYearMatch = String(url).match(/\b(20\d{2})\b/);
  const urlYear = urlYearMatch ? Number(urlYearMatch[1]) : null;
  const mentionedYear = [...pageText.matchAll(/\b(20\d{2})\b/g)]
    .map((match) => Number(match[1]))
    .find((year) => year >= minTermYear && year <= currentYear + 1);
  if (urlYear && urlYear >= minTermYear && urlYear <= currentYear + 1 && mentionedYear) {
    return { recent: true, basis: 'url-year', start: null, detail: `URL và nội dung cùng nhắc ${urlYear}` };
  }

  return {
    recent: false,
    basis: 'none',
    start: null,
    detail: windowDays ? `không có bằng chứng thời gian ${windowLabel}` : 'không có bằng chứng thời gian',
  };
}

export function isRecentTerm(term, now = new Date(), windowDays = 730, futureDays = 180, minTermYear) {
  return evaluateRecency({ term, now, windowDays, futureDays, minTermYear }).recent;
}

export function nextSundayMorning(now = new Date()) {
  const targetHourUtc = 23;
  const candidate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), targetHourUtc, 0, 0));
  const day = candidate.getUTCDay();
  let delta = (6 - day + 7) % 7;
  if (delta === 0 && candidate <= now) delta = 7;
  candidate.setUTCDate(candidate.getUTCDate() + delta);
  return candidate;
}

export function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

export function searchTermStrings(now = new Date(), minTermYear = now.getUTCFullYear() - 2) {
  const year = now.getUTCFullYear();
  const terms = [];
  for (let termYear = minTermYear; termYear <= year + 1; termYear += 1) {
    terms.push(`Spring ${termYear}`);
    if (termYear <= year) terms.push(`Fall ${termYear}`);
  }
  return [...new Set(terms)].sort((a, b) => {
    const aKey = termSortKey(parseTerms(a)[0]);
    const bKey = termSortKey(parseTerms(b)[0]);
    return bKey - aKey;
  });
}

export function pickTermPair(terms, seed = 0) {
  if (!terms.length) return [];
  const start = ((Math.trunc(seed) % terms.length) + terms.length) % terms.length;
  if (terms.length === 1) return [terms[0]];
  return [terms[start], terms[(start + 1) % terms.length]];
}
