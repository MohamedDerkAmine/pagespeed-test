export type PageSpeedStrategy = "mobile" | "desktop";

export type LabMetricKey = "fcp" | "lcp" | "speedIndex" | "tbt" | "cls" | "ttfb";

export type LabMetrics = Record<LabMetricKey, number | null>;

export type MetricStatistics = {
  median: number;
  p75: number;
  mean: number;
  min: number;
  max: number;
  standardDeviation: number;
};

export type BatchSummary = {
  score: MetricStatistics;
  metrics: Record<LabMetricKey, MetricStatistics | null>;
  variation: "low" | "moderate" | "high";
};

export type LighthouseRun = {
  id: number;
  score: number;
  metrics: LabMetrics;
  apiDurationMs: number;
  fetchedAt: string;
  finalUrl: string;
  lighthouseVersion: string;
  warnings: string[];
};

export type RunFailure = {
  id: number;
  message: string;
};

export type FieldMetric = {
  key: "fcp" | "lcp" | "inp" | "cls" | "ttfb";
  label: string;
  value: number;
  unit: "ms" | "score";
  category: string;
};

export type FieldData = {
  source: "page" | "origin";
  sourceLabel: string;
  overallCategory: string;
  metrics: FieldMetric[];
};

export type Opportunity = {
  id: string;
  title: string;
  medianSavingsMs: number;
  medianSavingsBytes: number | null;
};

export type AnalyzeResponse = {
  requestedUrl: string;
  finalUrl: string | null;
  strategy: PageSpeedStrategy;
  requestedRuns: number;
  successfulRuns: number;
  failedRuns: number;
  totalDurationMs: number;
  completedAt: string;
  summary: BatchSummary | null;
  runs: LighthouseRun[];
  failures: RunFailure[];
  fieldData: FieldData | null;
  opportunities: Opportunity[];
};

export type ApiErrorResponse = {
  error: {
    code: string;
    message: string;
  };
};
