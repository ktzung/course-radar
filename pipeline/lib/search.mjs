import { isAllowedHost, hostOf, isBlockedUrl, isProbablyLogin, sha1, truncate } from './util.mjs';

export function resolveProvider(cfg) {
  if (cfg.searchProvider === 'serper' || cfg.searchProvider === 'tavily') return cfg.searchProvider;
  if (cfg.serperKey) return 'serper';
  if (cfg.tavilyKey) return 'tavily';
  return null;
}

export async function searchWeb({ query, domain, cfg, cacheGet, cacheSet, limit = 20 }) {
  const provider = resolveProvider(cfg);
  if (!provider) {
    return { provider: null, results: [], error: 'missing-search-key', cached: false };
  }

  const hash = sha1(`${provider}|${query}|${domain}|${limit}`);
  const cached = cacheGet?.(hash, cfg.searchCacheDays);
  if (cached?.payload) {
    return { provider, results: cached.payload, cached: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    let payload;
    let results = [];

    if (provider === 'serper') {
      if (!cfg.serperKey) throw new Error('missing SERPER_API_KEY');
      const response = await fetch('https://google.serper.dev/search', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'X-API-KEY': cfg.serperKey,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          q: query,
          num: limit,
          tbs: 'qdr:y',
          gl: 'us',
          hl: 'en',
        }),
      });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(`serper-${response.status}: ${truncate(body, 160)}`);
      }
      payload = await response.json();
      results = (payload.organic || []).map((item) => ({
        title: item.title || '',
        url: item.link || '',
        snippet: item.snippet || '',
      }));
    } else {
      if (!cfg.tavilyKey) throw new Error('missing TAVILY_API_KEY');
      const response = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          api_key: cfg.tavilyKey,
          query,
          max_results: limit,
          search_depth: 'basic',
          include_domains: domain ? [domain] : undefined,
        }),
      });
      if (!response.ok) {
        const body = await response.text();
        throw new Error(`tavily-${response.status}: ${truncate(body, 160)}`);
      }
      payload = await response.json();
      results = (payload.results || []).map((item) => ({
        title: item.title || '',
        url: item.url || '',
        snippet: item.content || '',
      }));
    }

    const filtered = [];
    const seen = new Set();
    for (const result of results) {
      if (!result.url) continue;
      const host = hostOf(result.url);
      if (domain && !isAllowedHost(host, domain)) continue;
      if (isProbablyLogin(result.url) || isBlockedUrl(result.url)) continue;
      if (seen.has(result.url)) continue;
      seen.add(result.url);
      filtered.push(result);
      if (filtered.length >= limit) break;
    }

    cacheSet?.(hash, provider, query, filtered);
    return { provider, results: filtered, error: null, cached: false };
  } catch (error) {
    return { provider, results: [], error: error.message, cached: false };
  } finally {
    clearTimeout(timer);
  }
}
