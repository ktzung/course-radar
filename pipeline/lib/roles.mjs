import { cleanText } from './util.mjs';

/** Ordered: the first match wins, so narrow/entry rules come before broad ones. */
const LEVELS = [
  ['intern', /\b(intern(?:ship)?|trainee|apprentice|co-?op|student\s+(?:worker|ambassador))\b/i],
  ['new_grad', /\b(new\s*grad(?:uate)?|entry[\s-]?level|recent\s+grad|graduate\s+(?:engineer|developer|program)|junior\s+graduate)\b/i],
  ['junior', /\b(junior|jr\.?|associate\s+(?:engineer|developer|analyst)|level\s*[1i]\b|\bi\b(?=\s+(?:engineer|developer)))/i],
  ['executive', /\b(cto|cio|cdo|cpo|cro|coo|cfo|chief\s+\w+\s+officer|president|co-?founder)\b/i],
  ['director', /\bdirector\b|\bhead\s+of\s+(?!staff\b)[a-z]+/i],
  ['manager', /\b(manager|mgr|engineering manager|em\b|team manager|group manager|practice manager)\b/i],
  ['principal', /\b(principal|distinguished|fellow)\b/i],
  ['staff', /\bstaff\b/i],
  ['lead', /\b(lead|tech\s*lead|tl\b|staff\s+engineer|captain)\b/i],
  ['senior', /\b(senior|sr\.?|experienced|level\s*[3iii]\b)/i],
  ['mid', /\b(mid[\s-]?(?:level|-senior)?|intermediate|\bii\b(?=\s+(?:engineer|developer)))\b/i],
];

const FAMILIES = [
  ['sales', /\b(sales|account executive|\bae\b|sdr|bdr|revenue|go-?to-?market|gtm|business development|partnership|account manager)\b/i],
  ['marketing', /\b(marketing|growth|seo|sem|brand|social media|campaign|content market|public relations|\bpr\b|community manager)\b/i],
  ['design', /\b(designer|design|ux|ui\b|user experience|illustrator|art director|visual (?:designer|artist)|prototyper)\b/i],
  ['product', /\b(product (?:manager|owner|lead|director)|head of product|\bpmm\b|product marketing|technical program manager)\b/i],
  ['content', /\b(writer|writing|editor|editorial|curriculum|instructional design|technical author|documentation)\b/i],
  ['legal', /\b(lawyer|legal|counsel|paralegal|compliance|privacy (?:officer|manager|analyst)|contract manager)\b/i],
  ['finance', /\b(accountant|accounting|finance|financial|\bfp&a\b|controller|tax|treasury|payroll|audit|procurement)\b/i],
  ['people', /\b(recruit|talent|people\s+(?:ops|partner|team)|human resources|\bhr\b|onboarding specialist|career (?:coach|manager)|compensation)\b/i],
  ['support', /\b(support|customer success|\bcsm\b|help ?desk|service desk|\btsc\b|\btss\b|customer (?:experience|engineer|representative)|troubleshoot)\b/i],
  ['engineering', /\b(engineer|engineering|developer|development|programmer|architect|\bsre\b|devops|\bplatform\b|frontend|front[- ]end|backend|back[- ]end|full[- ]?stack|mobile|\bqa\b|quality assurance|test(?:ing)? engineer|\bsecops\b|infosec|site reliability|technical staff|dev(?:elop(er)?)?\s?rel|software)\b/i],
  ['data', /\b(data|analytics|analyst|scientist|research(?:er| scientist)|machine learning|\bml\b|\bai\b|business intelligence|\bbi\b|\betl\b|\bettl\b|warehouse|forecast)\b/i],
  ['operations', /\b(operations|operator|administrator|executive assistant|office manager|logistics|facilities|\badmin\b)\b/i],
  ['project', /\b(project manager|program manager|scrum master|delivery manager|portfolio|\bpmo\b|coordinator)\b/i],
];

/**
 * Skill dictionary. `context: true` means the term is ambiguous in prose
 * ("go", "r", "ai") and only counts when it sits in a technical list or the title.
 */
const TECH_CONTEXT = /\b(software|stack|technolog|programming|language|framework|library|database|tool(?:s|ing)?|experience with|proficien|skills|required|prefer|git|api|cloud|engineering)\b/i;

export const SKILLS = [
  { id: 'python', label: 'Python', group: 'lang', re: /\bpython\b/i },
  { id: 'typescript', label: 'TypeScript', group: 'lang', re: /\btype\s*script\b/i },
  { id: 'javascript', label: 'JavaScript', group: 'lang', re: /\bjava\s*script\b/i },
  { id: 'java', label: 'Java', group: 'lang', re: /\bjava\b(?!script)/i, context: true },
  { id: 'golang', label: 'Go', group: 'lang', re: /\b(golang|Go)\b/, context: true },
  { id: 'rust', label: 'Rust', group: 'lang', re: /\brust\b(?!-)/i },
  { id: 'ruby', label: 'Ruby', group: 'lang', re: /\bruby\b/i },
  { id: 'php', label: 'PHP', group: 'lang', re: /\bphp\b/i },
  { id: 'kotlin', label: 'Kotlin', group: 'lang', re: /\bkotlin\b/i },
  { id: 'swift', label: 'Swift', group: 'lang', re: /\bswift\b(?!(ly|ness))/i, context: true },
  { id: 'csharp', label: 'C#', group: 'lang', re: /\bc#|\bsharp\b/i },
  { id: 'cpp', label: 'C++', group: 'lang', re: /\bc\+\+/i },
  { id: 'scala', label: 'Scala', group: 'lang', re: /\bscala\b/i },
  { id: 'elixir', label: 'Elixir', group: 'lang', re: /\belixir\b/i },
  { id: 'sql', label: 'SQL', group: 'lang', re: /\bsql\b/i },
  { id: 'shell', label: 'Bash/Shell', group: 'lang', re: /\b(bash|shell\s*script|zsh|powershell)\b/i },
  { id: 'solidity', label: 'Solidity', group: 'lang', re: /\bsolidity\b/i },
  { id: 'dart', label: 'Dart', group: 'lang', re: /\bdart\b/i, context: true },

  { id: 'react', label: 'React', group: 'frontend', re: /\breact(?:\.js|js|native)?\b/i },
  { id: 'vue', label: 'Vue', group: 'frontend', re: /\bvue(?:\.js)?\b/i },
  { id: 'angular', label: 'Angular', group: 'frontend', re: /\bangular(?:js)?\b/i },
  { id: 'svelte', label: 'Svelte', group: 'frontend', re: /\bsvelte(?:kit)?\b/i },
  { id: 'nextjs', label: 'Next.js', group: 'frontend', re: /\bnext\.?js\b/i },
  { id: 'htmlcss', label: 'HTML/CSS', group: 'frontend', re: /\b(html|css|sass|scss|tailwind)\b/i },
  { id: 'graphql', label: 'GraphQL', group: 'frontend', re: /\bgraph\s*sql\b/i },
  { id: 'flutter', label: 'Flutter', group: 'mobile', re: /\bflutter\b/i },
  { id: 'reactnative', label: 'React Native', group: 'mobile', re: /\breact\s*native\b/i },
  { id: 'ios', label: 'iOS', group: 'mobile', re: /\bios\b(?!phone)/i, context: true },
  { id: 'android', label: 'Android', group: 'mobile', re: /\bandroid\b/i },

  { id: 'nodejs', label: 'Node.js', group: 'backend', re: /\bnode(?:\.?js)?\b/i },
  { id: 'django', label: 'Django', group: 'backend', re: /\bdjango\b/i },
  { id: 'fastapi', label: 'FastAPI', group: 'backend', re: /\bfast\s*api\b/i },
  { id: 'flask', label: 'Flask', group: 'backend', re: /\bflask\b/i },
  { id: 'rails', label: 'Rails', group: 'backend', re: /\brails\b/i },
  { id: 'spring', label: 'Spring', group: 'backend', re: /\bspring(?:\s*boot)?\b/i, context: true },
  { id: 'restapi', label: 'REST API', group: 'backend', re: /\brest(?:ful)?\s+(?:api|apis|service|services|web\s+service|endpoint|microservice)/i },
  { id: 'grpc', label: 'gRPC', group: 'backend', re: /\bgrpc\b/i },
  { id: 'microservices', label: 'Microservices', group: 'backend', re: /\bmicro-?services?\b/i },

  { id: 'postgres', label: 'PostgreSQL', group: 'data', re: /\bpostgres(?:ql)?\b/i },
  { id: 'mysql', label: 'MySQL', group: 'data', re: /\bmy-?sql\b/i },
  { id: 'mongodb', label: 'MongoDB', group: 'data', re: /\bmongo(?:db)?\b/i },
  { id: 'redis', label: 'Redis', group: 'data', re: /\bredis\b/i },
  { id: 'kafka', label: 'Kafka', group: 'data', re: /\bkafka\b/i },
  { id: 'spark', label: 'Spark', group: 'data', re: /\b(?:apache\s+)?spark\b(?!-)/i, context: true },
  { id: 'airflow', label: 'Airflow', group: 'data', re: /\bairflow\b/i },
  { id: 'dbt', label: 'dbt', group: 'data', re: /\bdbt\b/i },
  { id: 'snowflake', label: 'Snowflake', group: 'data', re: /\bsnowflake\b/i },
  { id: 'bigquery', label: 'BigQuery', group: 'data', re: /\bbig[\s-]?query\b/i },
  { id: 'elastic', label: 'Elasticsearch', group: 'data', re: /\belastic(?:search|stack)?\b/i },
  { id: 'pandas', label: 'pandas', group: 'data', re: /\bpandas\b/i },
  { id: 'tableau', label: 'Tableau', group: 'data', re: /\btableau\b/i },

  { id: 'ml', label: 'Machine Learning', group: 'ai', re: /\bmachine\s+learning|\bml\b(?=\s*(?:engineer|model|ops|training|\|))/i },
  { id: 'dl', label: 'Deep Learning', group: 'ai', re: /\bdeep\s+learning|\bneural\s+(?:network|net)\b/i },
  { id: 'pytorch', label: 'PyTorch', group: 'ai', re: /\bpy\s*torch\b/i },
  { id: 'tensorflow', label: 'TensorFlow', group: 'ai', re: /\btensor\s*flow\b/i },
  { id: 'llm', label: 'LLM', group: 'ai', re: /\b(?:llm|large\s+language\s+model|generative\s+ai|genai)\b/i },
  { id: 'nlp', label: 'NLP', group: 'ai', re: /\bnlp\b|\bnatural\s+language\b/i },
  { id: 'mlops', label: 'MLOps', group: 'ai', re: /\bml\s*ops\b/i },

  { id: 'aws', label: 'AWS', group: 'infra', re: /\baws\b|\bamazon\s+web\s+services\b/i },
  { id: 'gcp', label: 'Google Cloud', group: 'infra', re: /\bgcp\b|google\s+cloud/i },
  { id: 'azure', label: 'Azure', group: 'infra', re: /\bazure\b/i },
  { id: 'docker', label: 'Docker', group: 'infra', re: /\bdocker\b/i },
  { id: 'kubernetes', label: 'Kubernetes', group: 'infra', re: /\bkubernetes|\bk8s\b/i },
  { id: 'terraform', label: 'Terraform', group: 'infra', re: /\bterraform\b/i },
  { id: 'ansible', label: 'Ansible', group: 'infra', re: /\bansible\b/i },
  { id: 'cicd', label: 'CI/CD', group: 'infra', re: /\bci\s*\/?\s*cd\b|continuous\s+(?:integration|delivery|deployment)/i },
  { id: 'linux', label: 'Linux', group: 'infra', re: /\blinux\b/i },
  { id: 'observability', label: 'Observability', group: 'infra', re: /\b(observability|prometheus|grafana|datadog|opentelemetry|sentry)\b/i },
  { id: 'serverless', label: 'Serverless', group: 'infra', re: /\bserverless|aws\s*lambda\b/i },

  { id: 'git', label: 'Git', group: 'practice', re: /\bgit\b(?!hub|lab)/i },
  { id: 'testing', label: 'Testing/TDD', group: 'practice', re: /\b(test(?:ing|s)?|tdd|unit\s*test|integration\s*test|playwright|selenium|jest|cypress)\b/i, context: true },
  { id: 'security', label: 'Security', group: 'practice', re: /\b(security|appsec|infosec|penetration\s*test|zero\s*trust|oauth|sso)\b/i, context: true },
  { id: 'agile', label: 'Agile/Scrum', group: 'practice', re: /\b(agile|scrum|kanban)\b/i },
  { id: 'a11y', label: 'Accessibility', group: 'practice', re: /\baccessib(?:ility|le)|\ba11y\b/i, context: true },
  { id: 'figma', label: 'Figma', group: 'design', re: /\bfigma\b/i },
  { id: 'blockchain', label: 'Blockchain', group: 'domain', re: /\b(blockchain|crypto|web3|defi|smart\s*contract)\b/i },
  { id: 'english', label: 'Giao tiếp tiếng Anh', group: 'soft', re: /\b(english|fluent\s+in\s+english|written\s+english)\b/i },
  { id: 'async', label: 'Làm việc async', group: 'soft', re: /\b(async|hronous|self-?directed|self-?managed|remote-?first|distributed\s+team)\b/i },
  { id: 'ownership', label: 'Ownership/viết tài liệu', group: 'soft', re: /\b(written\s+communication|documentation\s+skills|async\s+writing|noise\s+of\s+async|own(?:ership)?\s+end\s+to\s+end)\b/i },
];

const SCAN_CACHE = new WeakMap();

/** Global twin of a skill pattern, for iterating every occurrence in prose. */
function scanRe(skill) {
  let re = SCAN_CACHE.get(skill);
  if (!re) {
    re = new RegExp(skill.re.source, `${skill.re.flags.replace('g', '')}g`);
    SCAN_CACHE.set(skill, re);
  }
  return re;
}

function inTechnicalContext(window) {
  if (!TECH_CONTEXT.test(window)) return false;
  const hasNeighbour = SKILLS.some((skill) => !skill.context && skill.re.test(window));
  return hasNeighbour || /[,/|]/.test(window);
}

export function detectSeniority(title) {
  const text = cleanText(title);
  for (const [level, re] of LEVELS) if (re.test(text)) return level;
  return 'unknown';
}

export function detectFamily(title, department) {
  const text = `${cleanText(title)} ${cleanText(department)}`;
  for (const [family, re] of FAMILIES) if (re.test(text)) return family;
  return 'other';
}

/** Returns [{id,label,group,weight}] — title matches weigh 2, prose matches weigh 1. */
export function detectSkills(title, description) {
  const titleText = cleanText(title);
  const body = String(description || '');
  const out = new Map();

  for (const skill of SKILLS) {
    if (skill.re.test(titleText)) {
      out.set(skill.id, { id: skill.id, label: skill.label, group: skill.group, weight: 2 });
      continue;
    }
    if (!body || !skill.context) {
      if (body && skill.re.test(body)) out.set(skill.id, { id: skill.id, label: skill.label, group: skill.group, weight: 1 });
      continue;
    }
    for (const match of body.matchAll(scanRe(skill))) {
      const window = body.slice(Math.max(0, match.index - 90), match.index + match[0].length + 90);
      if (inTechnicalContext(window)) {
        out.set(skill.id, { id: skill.id, label: skill.label, group: skill.group, weight: 1 });
        break;
      }
    }
  }

  return [...out.values()];
}

const GEO_RULES = [
  ['vietnam', /\b(vietnam|việt nam|hanoi|hà nội|ho chi minh|hồ chí minh|saigon|sài gòn)\b/i],
  ['sea', /\b(asean|southeast asia|singapore|philippines|indonesia|malaysia|thailand|jakarta|manila|bangkok)\b/i],
  ['apac', /\b(apac|a\.p\.ac|asia[- ]pacific|india|australia|new zealand|japan|tokyo|korea|taiwan|bengaluru|bangalore|hyderabad)\b/i],
  ['global', /\b(anywhere|worldwide|work from anywhere|global(?:ly)?|any ?where in the world|no location restriction|remote[\s,-]*first|across the globe)\b/i],
  ['emea', /\b(emea|europe|middle east|africa|london|berlin|amsterdam|paris|spain|portugal|poland|romania|uk\b|united kingdom|germany|netherlands|france)\b/i],
  ['americas', /\b(namer|america|united states|\busa\b|\bus\b|canada|toronto|new york|san francisco|austin|north america|latin america|latam|brazil|mexico|argentina|colombia)\b/i],
];

const STRICT_LOCATIONS = [
  ['us_only', /\b(united states|usa|us only|only in the us|candidates must be based in the us|authorized to work in the us)\b/i],
  ['eu_only', /\b(european union|eu citizens?|based in the eu|europe only)\b/i],
];

/**
 * Where a posting actually accepts applicants.
 * `vnFit` is deliberately conservative: 'no' is only used for explicit single-country limits.
 */
export function detectGeo(posting, companyText) {
  const locationText = (posting.locations || []).join(' | ');
  const haystack = `${locationText} ${cleanText(posting.department)} ${companyText || ''}`;
  const scopes = [];
  const reasons = [];

  for (const [scope, re] of GEO_RULES) {
    re.lastIndex = 0;
    if (re.test(locationText)) {
      scopes.push(scope);
      reasons.push(`địa điểm tin đăng: ${locationText.slice(0, 140)}`);
    }
  }

  let strict = null;
  for (const [label, re] of STRICT_LOCATIONS) {
    re.lastIndex = 0;
    if (re.test(locationText)) strict = label;
  }

  if (!scopes.length && !strict) {
    for (const [scope, re] of GEO_RULES) {
      re.lastIndex = 0;
      if (re.test(haystack)) {
        scopes.push(scope);
        reasons.push('suy từ mô tả công ty (độ tin thấp hơn)');
        break;
      }
    }
  }

  const primary = scopes[0] || strict || 'unknown';
  let vnFit = 'unknown';
  if (scopes.includes('vietnam')) vnFit = 'yes';
  else if (scopes.includes('global')) vnFit = 'likely';
  else if (scopes.includes('apac') || scopes.includes('sea')) vnFit = 'possible';
  else if (scopes.includes('americas') || scopes.includes('emea') || strict) vnFit = 'unlikely';

  return { scopes, primary, vnFit, reasons, locationText };
}

const TIMEZONE_PATTERNS = [
  { id: 'overlap', label: 'Yêu cầu overlap múi giờ', re: /\b(time ?zone|overlap|time difference)\b[^.]{0,80}/i },
  { id: 'cet', label: 'Neo theo giờ châu Âu', re: /\b(cet|cest|gmt|utc[\s+-]*\d|central european)\b/i },
  { id: 'pt_et', label: 'Neo theo giờ Bắc Mỹ', re: /\b(pacific|eastern|mountain time|central time|mst|pst|\bet\b|\bpt\b)\b/i },
  { id: 'async', label: 'Async / tự chọn giờ', re: /\b(async|async-first|asynchronous|work from anywhere|flexible hours|no core hours|results-oriented)\b/i },
  { id: 'follow_sun', label: 'Theo mặt trời / ca trực', re: /\b(follow[\s-]the[\s-]sun|shift\s*(?:coverage|work)|on[\s-]call|follow the sun)\b/i },
];

export function detectTimezonePolicy(text) {
  const body = String(text || '');
  const found = [];
  for (const rule of TIMEZONE_PATTERNS) {
    rule.re.lastIndex = 0;
    const match = body.match(rule.re);
    if (match) found.push({ id: rule.id, label: rule.label, evidence: cleanText(match[0]).slice(0, 160) });
  }
  return found;
}

const CURRENCY_SIGNS = { $: 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR', 'CHF': 'CHF', 'CAD': 'CAD', 'AUD': 'AUD', 'SGD': 'SGD', 'USD': 'USD', 'EUR': 'EUR', 'GBP': 'GBP', 'INR': 'INR', 'US$': 'USD' };
const MONEY = '(?:[$€£₹]|US\\$|CAD|AUD|SGD|INR|EUR|GBP|USD)';
const SCALE = '(?:[kKmMlL](?:/yr)?)';
const PAY_WORDS = /\b(salary|salaries|compensation|comp\b|pay|OTE|annual|per year|yearly|hourly|\/hr|per hour|base|equity|bonus|range)\b/i;
const SALARY_RANGE = new RegExp(
  `(${MONEY})?\\s*([\\d][\\d.,]*)\\s*(${SCALE})?\\s*(?:[-–—~]|to)\\s*(${MONEY})?\\s*([\\d][\\d.,]*)\\s*(${SCALE})?\\s*(USD|EUR|GBP|INR|SGD|AUD|CAD)?`,
  'g',
);

function toNumber(raw) {
  if (!raw) return null;
  const value = Number(String(raw).replace(/[,\s._]/g, ''));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function applyMultiplier(value, suffix) {
  if (value == null) return null;
  const mark = String(suffix || '').toUpperCase();
  if (mark.startsWith('K')) return Math.round(value * 1000);
  if (mark.startsWith('M') || mark.startsWith('L')) return Math.round(value * 1_000_000);
  return Math.round(value);
}

/** Reads "$240K – $320K", "€70,000-90,000", "₹35,75,300 – ₹49,96,800", "80-100k". */
export function parseSalaryText(text) {
  const body = String(text || '');
  SALARY_RANGE.lastIndex = 0;
  for (const match of body.matchAll(SALARY_RANGE)) {
    const [, signA, numberA, scaleA, signB, numberB, scaleB, code] = match;
    const currency = CURRENCY_SIGNS[code] || CURRENCY_SIGNS[signA || signB || ''] || (code ? code.toUpperCase() : null) || null;
    // "80-100k" puts the scale on the far side only, so share it with the bare number.
    const sharedScale = scaleA || scaleB;
    const min = applyMultiplier(toNumber(numberA), scaleA || sharedScale);
    const max = applyMultiplier(toNumber(numberB), scaleB || sharedScale);
    if (!min || !max || max <= min) continue;

    const hasMark = Boolean(signA || signB || code);
    const hasScale = Boolean(scaleA || scaleB);
    const start = match.index || 0;
    const window = body.slice(Math.max(0, start - 80), start + match[0].length + 80);

    // Prose spans ("2 to 4", "2019 to 2021") must not pass: a real band carries a currency mark
    // or a k/M scale, and bare scaled numbers still need pay vocabulary nearby.
    if (!hasMark && !hasScale) continue;
    if (!hasMark && !PAY_WORDS.test(window)) continue;

    const hourly = /\/\s*(?:hr|hour)|per\s*hour|an\s*hour|hourly/i.test(window);
    if (hourly ? min < 5 || max > 5000 : min < 1000 || max > 40_000_000) continue;
    if (max / min > 30) continue;

    return { min, max, currency, period: hourly ? 'hour' : 'year', raw: cleanText(match[0]).slice(0, 80) };
  }
  return null;
}

export function pickSalary(posting) {
  const structured = posting.salary;
  if (structured && (structured.min || structured.max)) {
    return {
      min: structured.min ?? null,
      max: structured.max ?? null,
      currency: structured.currency || null,
      period: structured.period || 'year',
      raw: cleanText(structured.raw || '').slice(0, 80),
      source: 'structured',
    };
  }
  const declared = cleanText(structured?.raw || '');
  if (declared) {
    const parsed = parseSalaryText(declared);
    if (parsed) return { ...parsed, source: 'structured-text' };
  }
  for (const text of [posting.description, posting.title].filter(Boolean)) {
    const parsed = parseSalaryText(text);
    if (parsed) return { ...parsed, source: 'text' };
  }
  return null;
}

/** "5+ years of experience" → the signal students can actually act on when titles stay silent. */
export function detectExperience(text) {
  const body = String(text || '');
  const values = [];
  for (const match of body.matchAll(/\b(\d{1,2})\s*\+?\s*(?:years?|yrs?)\b/gi)) {
    const value = Number(match[1]);
    if (value >= 1 && value <= 30) values.push(value);
  }
  if (!values.length) return null;
  const min = Math.min(...values);
  const hint = min <= 1 ? 'new_grad' : min <= 3 ? 'junior' : min <= 5 ? 'mid' : min <= 8 ? 'senior' : 'staff';
  return { min, max: Math.max(...values), hint };
}

export const LEVEL_LABELS = {
  intern: 'Thực tập',
  new_grad: 'Mới tốt nghiệp',
  junior: 'Junior',
  mid: 'Mid-level',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  lead: 'Lead',
  manager: 'Manager',
  director: 'Director',
  executive: 'C-level',
  unknown: 'Chưa rõ',
};

export const FAMILY_LABELS = {
  engineering: 'Kỹ thuật phần mềm',
  data: 'Dữ liệu / AI',
  design: 'Thiết kế',
  product: 'Sản phẩm',
  sales: 'Kinh doanh',
  marketing: 'Marketing',
  support: 'Hỗ trợ khách hàng',
  content: 'Nội dung / Tài liệu',
  finance: 'Tài chính',
  legal: 'Pháp lý',
  people: 'Nhân sự',
  operations: 'Vận hành',
  project: 'Quản lý dự án',
  other: 'Khác',
};

export { LEVELS, FAMILIES };
