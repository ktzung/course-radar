export type Season = 'spring' | 'summer' | 'fall' | 'winter' | 'unknown';

export interface Term {
  season: Season;
  year: number;
  label?: string;
}

export interface Material {
  type: string;
  label: string;
  url: string;
  verified?: boolean;
  httpStatus?: number | null;
  contentType?: string | null;
  checkedAt?: string | null;
}

export interface Evidence {
  termText?: string | null;
  titleText?: string | null;
  syllabusLink?: boolean;
  quote?: string | null;
  httpStatus?: number | null;
  finalUrl?: string;
  fetchedAt?: string;
  recencyBasis?: string;
  demo?: boolean;
}

export interface Course {
  id: string;
  university: string;
  universityDomain: string;
  country: string;
  region: string;
  rankBand: string | null;
  lists: string[];
  title: string;
  courseCode: string | null;
  url: string;
  canonicalUrl: string;
  term: Term | null;
  level: string;
  language: string;
  description: string | null;
  instructors: string[];
  credits: number | null;
  syllabusUrl: string | null;
  materials: Material[];
  topics: string[];
  status: string;
  recencyBasis: string;
  confidence: number;
  needsReview: boolean;
  evidence: Evidence;
  source: string;
  firstSeen: string;
  lastSeen: string;
  lastVerified: string;
  httpLastModified: string | null;
  updatedAt: string;
  isNew: boolean;
  isEnded: boolean;
  termLabel: string | null;
}

export interface Topic {
  id: string;
  label: string;
  labelEn: string;
  group: string;
  color: string;
  keywords: string[];
  queries: string[];
  weight: number;
}

export interface Facet {
  id?: string;
  label: string;
  color?: string;
  count: number;
}

export interface RunSummary {
  id?: number;
  startedAt?: string;
  finishedAt?: string;
  mode?: string;
  queries?: number;
  pages?: number;
  accepted?: number;
  rejected?: number;
  llmCalls?: number;
  errors?: number;
}

export interface Totals {
  courses: number;
  universities: number;
  countries: number;
  newThisWeek: number;
  withSyllabus: number;
  withMaterials: number;
  withVerifiedResources: number;
  verifiedResources: number;
  upcoming: number;
  needsReview: number;
  scannedUniversities: number;
  configuredUniversities: number;
}

export interface Meta {
  generatedAt: string;
  nextUpdateAt: string;
  timezone: string;
  windowDays: number;
  minTermYear: number;
  mode: 'demo' | 'live' | 'mixed' | 'empty';
  totals: Totals;
  facets: {
    byTopic: Facet[];
    byRegion: Facet[];
    byCountry: Facet[];
    byBand: Facet[];
    byLevel: Facet[];
    byTerm: Facet[];
    bySource: Facet[];
    timeline: { week: string; count: number }[];
  };
  lastRun: RunSummary | null;
  coverage: { scanned: number; configured: number; withCourses: number };
}

export interface CoverageRow {
  domain: string;
  name: string;
  country: string;
  region: string;
  rankBand: string | null;
  lists: string[];
  courses: number;
  lastScannedAt: string | null;
  topicsScanned: number;
}

export interface Dataset {
  courses: Course[];
  topics: Topic[];
  meta: Meta;
  coverage: CoverageRow[];
}

export type Page = 'overview' | 'courses' | 'coverage';
export type ViewMode = 'table' | 'cards';
export type SortKey = 'recent' | 'term' | 'university' | 'confidence' | 'title';

export interface Filters {
  q: string;
  topics: string[];
  regions: string[];
  countries: string[];
  bands: string[];
  levels: string[];
  terms: string[];
  onlyNew: boolean;
  onlySyllabus: boolean;
  onlyBookmarks: boolean;
}

export const EMPTY_FILTERS: Filters = {
  q: '',
  topics: [],
  regions: [],
  countries: [],
  bands: [],
  levels: [],
  terms: [],
  onlyNew: false,
  onlySyllabus: false,
  onlyBookmarks: false,
};
