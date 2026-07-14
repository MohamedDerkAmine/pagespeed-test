import type {
  AnalyzeResponse,
  BatchSummary,
  FieldData,
  FieldMetric,
  LabMetricKey,
  LabMetrics,
  LighthouseRun,
  MetricStatistics,
  Opportunity,
  PageSpeedStrategy,
  RunFailure,
} from "@/lib/page-speed-types";

const PAGE_SPEED_ENDPOINT =
  "https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed";
const MAX_RUNS = 10;
const REQUEST_TIMEOUT_MS = 120_000;

const LAB_AUDITS: Record<LabMetricKey, string> = {
  fcp: "first-contentful-paint",
  lcp: "largest-contentful-paint",
  speedIndex: "speed-index",
  tbt: "total-blocking-time",
  cls: "cumulative-layout-shift",
  ttfb: "server-response-time",
};

type PsiAudit = {
  title?: string;
  numericValue?: number;
  displayValue?: string;
  details?: {
    overallSavingsMs?: number;
    overallSavingsBytes?: number;
  };
};

type PsiLoadingMetric = {
  percentile?: number;
  category?: string;
};

type PsiLoadingExperience = {
  id?: string;
  initial_url?: string;
  overall_category?: string;
  origin_fallback?: boolean;
  metrics?: Record<string, PsiLoadingMetric>;
};

type PsiResponse = {
  id?: string;
  loadingExperience?: PsiLoadingExperience;
  originLoadingExperience?: PsiLoadingExperience;
  lighthouseResult?: {
    finalUrl?: string;
    lighthouseVersion?: string;
    fetchTime?: string;
    runWarnings?: string[];
    runtimeError?: { code?: string; message?: string };
    categories?: {
      performance?: { score?: number | null };
    };
    audits?: Record<string, PsiAudit>;
  };
};

type GoogleApiError = {
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
};

type InternalRun = {
  run: LighthouseRun;
  fieldData: FieldData | null;
  opportunities: InternalOpportunity[];
};

type InternalOpportunity = {
  id: string;
  title: string;
  savingsMs: number;
  savingsBytes: number | null;
};

type RunOutcome =
  | { ok: true; value: InternalRun }
  | { ok: false; failure: RunFailure };

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InputError";
  }
}

export function normalizeTargetUrl(value: unknown): string {
  if (typeof value !== "string") {
    throw new InputError("Enter a public http or https URL.");
  }

  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2_048) {
    throw new InputError("Enter a URL between 1 and 2,048 characters.");
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;

  try {
    parsed = new URL(withProtocol);
  } catch {
    throw new InputError("Enter a valid public URL, such as https://example.com.");
  }

  if (!(["http:", "https:"] as string[]).includes(parsed.protocol)) {
    throw new InputError("Only http and https URLs can be tested.");
  }

  if (parsed.username || parsed.password || isLocalHostname(parsed.hostname)) {
    throw new InputError("Enter a public URL without credentials or a local network address.");
  }

  parsed.hash = "";
  return parsed.toString();
}

export function validateRunCount(value: unknown): number {
  if (!Number.isInteger(value) || typeof value !== "number" || value < 1 || value > MAX_RUNS) {
    throw new InputError(`Runs must be a whole number between 1 and ${MAX_RUNS}.`);
  }

  return value;
}

export function validateStrategy(value: unknown): PageSpeedStrategy {
  if (value !== "mobile" && value !== "desktop") {
    throw new InputError("Strategy must be either mobile or desktop.");
  }

  return value;
}

export async function runPageSpeedBatch(input: {
  apiKey?: string;
  runs: number;
  strategy: PageSpeedStrategy;
  url: string;
}): Promise<AnalyzeResponse> {
  const batchStartedAt = performance.now();

  // Each promise handles its own error so one quota or Lighthouse failure does not
  // discard the other completed tests. Promise.all still starts every run together.
  const outcomes: RunOutcome[] = await Promise.all(
    Array.from({ length: input.runs }, (_, index) => {
      const id = index + 1;
      return runSingleTest({ ...input, id })
        .then((value): RunOutcome => ({ ok: true, value }))
        .catch((error: unknown): RunOutcome => ({
          ok: false,
          failure: { id, message: toPublicErrorMessage(error) },
        }));
    }),
  );

  const successful = outcomes.flatMap((outcome) => (outcome.ok ? [outcome.value] : []));
  const failures = outcomes.flatMap((outcome) => (outcome.ok ? [] : [outcome.failure]));
  const runs = successful.map(({ run }) => run);
  const fieldData = successful.find(({ fieldData: data }) => data !== null)?.fieldData ?? null;

  return {
    requestedUrl: input.url,
    finalUrl: runs.at(0)?.finalUrl ?? null,
    strategy: input.strategy,
    requestedRuns: input.runs,
    successfulRuns: runs.length,
    failedRuns: failures.length,
    totalDurationMs: Math.round(performance.now() - batchStartedAt),
    completedAt: new Date().toISOString(),
    summary: runs.length > 0 ? summarizeRuns(runs) : null,
    runs,
    failures,
    fieldData,
    opportunities: mergeOpportunities(successful),
  };
}

async function runSingleTest(input: {
  apiKey?: string;
  id: number;
  strategy: PageSpeedStrategy;
  url: string;
}): Promise<InternalRun> {
  const params = new URLSearchParams({
    url: input.url,
    strategy: input.strategy,
    category: "performance",
    utm_source: "pagespeed-batchtest",
    utm_campaign: "batch-analysis",
  });

  if (input.apiKey) {
    params.set("key", input.apiKey);
  }
  const startedAt = performance.now();
  const response = await fetch(`${PAGE_SPEED_ENDPOINT}?${params.toString()}`, {
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const apiError = payload as GoogleApiError | null;
    if (!input.apiKey && (response.status === 403 || response.status === 429)) {
      throw new Error(
        "Google declined the anonymous quota. Try fewer runs, wait a little, or add an optional PageSpeed API key.",
      );
    }

    const message = apiError?.error?.message ?? `Google PageSpeed returned HTTP ${response.status}.`;
    throw new Error(message);
  }

  const data = payload as PsiResponse;
  const lighthouse = data.lighthouseResult;

  if (!lighthouse) {
    throw new Error("Google returned no Lighthouse result for this run.");
  }

  if (lighthouse.runtimeError?.message) {
    throw new Error(lighthouse.runtimeError.message);
  }

  const rawScore = lighthouse.categories?.performance?.score;
  if (typeof rawScore !== "number") {
    throw new Error("The Lighthouse performance score was unavailable.");
  }

  const audits = lighthouse.audits ?? {};
  const finalUrl = lighthouse.finalUrl ?? data.id ?? input.url;

  return {
    run: {
      id: input.id,
      score: round(rawScore * 100, 1),
      metrics: extractLabMetrics(audits),
      apiDurationMs: Math.round(performance.now() - startedAt),
      fetchedAt: lighthouse.fetchTime ?? new Date().toISOString(),
      finalUrl,
      lighthouseVersion: lighthouse.lighthouseVersion ?? "Unknown",
      warnings: lighthouse.runWarnings ?? [],
    },
    fieldData: extractFieldData(data.loadingExperience, data.originLoadingExperience),
    opportunities: extractOpportunities(audits),
  };
}

function extractLabMetrics(audits: Record<string, PsiAudit>): LabMetrics {
  return {
    fcp: numericAuditValue(audits[LAB_AUDITS.fcp]),
    lcp: numericAuditValue(audits[LAB_AUDITS.lcp]),
    speedIndex: numericAuditValue(audits[LAB_AUDITS.speedIndex]),
    tbt: numericAuditValue(audits[LAB_AUDITS.tbt]),
    cls: numericAuditValue(audits[LAB_AUDITS.cls]),
    ttfb: numericAuditValue(audits[LAB_AUDITS.ttfb]),
  };
}

function numericAuditValue(audit: PsiAudit | undefined): number | null {
  return typeof audit?.numericValue === "number" && Number.isFinite(audit.numericValue)
    ? audit.numericValue
    : null;
}

function summarizeRuns(runs: LighthouseRun[]): BatchSummary {
  const score = statistics(runs.map((run) => run.score));

  if (!score) {
    throw new Error("Unable to calculate batch statistics.");
  }

  const metrics: Record<LabMetricKey, MetricStatistics | null> = {
    fcp: statistics(runs.map((run) => run.metrics.fcp)),
    lcp: statistics(runs.map((run) => run.metrics.lcp)),
    speedIndex: statistics(runs.map((run) => run.metrics.speedIndex)),
    tbt: statistics(runs.map((run) => run.metrics.tbt)),
    cls: statistics(runs.map((run) => run.metrics.cls)),
    ttfb: statistics(runs.map((run) => run.metrics.ttfb)),
  };

  return {
    score,
    metrics,
    variation:
      score.standardDeviation <= 2 ? "low" : score.standardDeviation <= 5 ? "moderate" : "high",
  };
}

function statistics(values: Array<number | null>): MetricStatistics | null {
  const usable = values.filter((value): value is number => value !== null && Number.isFinite(value));
  if (usable.length === 0) return null;

  const sorted = usable.toSorted((a, b) => a - b);
  const mean = sorted.reduce((total, value) => total + value, 0) / sorted.length;
  const variance =
    sorted.reduce((total, value) => total + (value - mean) ** 2, 0) / sorted.length;

  return {
    median: quantile(sorted, 0.5),
    p75: quantile(sorted, 0.75),
    mean,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    standardDeviation: Math.sqrt(variance),
  };
}

function quantile(sorted: number[], percentile: number): number {
  if (sorted.length === 1) return sorted[0];

  const index = (sorted.length - 1) * percentile;
  const lowerIndex = Math.floor(index);
  const upperIndex = Math.ceil(index);
  const weight = index - lowerIndex;
  return sorted[lowerIndex] * (1 - weight) + sorted[upperIndex] * weight;
}

function extractFieldData(
  pageExperience: PsiLoadingExperience | undefined,
  originExperience: PsiLoadingExperience | undefined,
): FieldData | null {
  const pageMetrics = pageExperience?.metrics;
  const hasPageMetrics = pageMetrics && Object.keys(pageMetrics).length > 0;
  const useOrigin = !hasPageMetrics || pageExperience?.origin_fallback === true;
  const experience = useOrigin ? originExperience ?? pageExperience : pageExperience;

  if (!experience?.metrics || Object.keys(experience.metrics).length === 0) {
    return null;
  }

  const metricDefinitions: Array<{
    apiKeys: string[];
    key: FieldMetric["key"];
    label: string;
    unit: FieldMetric["unit"];
    transform?: (value: number) => number;
  }> = [
    { apiKeys: ["FIRST_CONTENTFUL_PAINT_MS"], key: "fcp", label: "FCP", unit: "ms" },
    { apiKeys: ["LARGEST_CONTENTFUL_PAINT_MS"], key: "lcp", label: "LCP", unit: "ms" },
    {
      apiKeys: ["INTERACTION_TO_NEXT_PAINT", "INTERACTION_TO_NEXT_PAINT_MS"],
      key: "inp",
      label: "INP",
      unit: "ms",
    },
    {
      apiKeys: ["CUMULATIVE_LAYOUT_SHIFT_SCORE"],
      key: "cls",
      label: "CLS",
      unit: "score",
      transform: (value) => value / 100,
    },
    {
      apiKeys: ["EXPERIMENTAL_TIME_TO_FIRST_BYTE", "TIME_TO_FIRST_BYTE_MS"],
      key: "ttfb",
      label: "TTFB",
      unit: "ms",
    },
  ];

  const metrics = metricDefinitions.flatMap((definition): FieldMetric[] => {
    const source = definition.apiKeys
      .map((key) => experience.metrics?.[key])
      .find((candidate) => typeof candidate?.percentile === "number");

    if (typeof source?.percentile !== "number") return [];

    return [
      {
        key: definition.key,
        label: definition.label,
        value: definition.transform
          ? definition.transform(source.percentile)
          : source.percentile,
        unit: definition.unit,
        category: source.category ?? "NONE",
      },
    ];
  });

  if (metrics.length === 0) return null;

  return {
    source: useOrigin ? "origin" : "page",
    sourceLabel: experience.id ?? experience.initial_url ?? "Tested URL",
    overallCategory: experience.overall_category ?? "NONE",
    metrics,
  };
}

function extractOpportunities(audits: Record<string, PsiAudit>): InternalOpportunity[] {
  return Object.entries(audits)
    .flatMap(([id, audit]): InternalOpportunity[] => {
      const savingsMs = audit.details?.overallSavingsMs;
      if (typeof savingsMs !== "number" || savingsMs <= 0) return [];

      const rawBytes = audit.details?.overallSavingsBytes;
      return [
        {
          id,
          title: audit.title ?? id,
          savingsMs,
          savingsBytes: typeof rawBytes === "number" && rawBytes > 0 ? rawBytes : null,
        },
      ];
    })
    .toSorted((a, b) => b.savingsMs - a.savingsMs)
    .slice(0, 10);
}

function mergeOpportunities(runs: InternalRun[]): Opportunity[] {
  const grouped = new Map<
    string,
    { title: string; savingsMs: number[]; savingsBytes: number[] }
  >();

  for (const { opportunities } of runs) {
    for (const opportunity of opportunities) {
      const current = grouped.get(opportunity.id) ?? {
        title: opportunity.title,
        savingsMs: [],
        savingsBytes: [],
      };
      current.savingsMs.push(opportunity.savingsMs);
      if (opportunity.savingsBytes !== null) current.savingsBytes.push(opportunity.savingsBytes);
      grouped.set(opportunity.id, current);
    }
  }

  return Array.from(grouped, ([id, values]) => ({
    id,
    title: values.title,
    medianSavingsMs: statistics(values.savingsMs)?.median ?? 0,
    medianSavingsBytes: statistics(values.savingsBytes)?.median ?? null,
  }))
    .toSorted((a, b) => b.medianSavingsMs - a.medianSavingsMs)
    .slice(0, 6);
}

function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (normalized === "localhost" || normalized === "::1" || normalized.endsWith(".local")) {
    return true;
  }

  if (/^127\./.test(normalized) || /^10\./.test(normalized) || /^192\.168\./.test(normalized)) {
    return true;
  }

  const private172 = normalized.match(/^172\.(\d{1,3})\./);
  return private172 ? Number(private172[1]) >= 16 && Number(private172[1]) <= 31 : false;
}

function toPublicErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "This PageSpeed run timed out after 120 seconds.";
  }

  if (error instanceof Error) {
    return error.message || "This PageSpeed run failed.";
  }

  return "This PageSpeed run failed.";
}

function round(value: number, precision: number): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}
