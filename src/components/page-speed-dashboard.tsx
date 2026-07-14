"use client";

import type { CSSProperties, DragEvent, FormEvent, ReactNode } from "react";
import { useRef, useState } from "react";

import type {
  AnalyzeResponse,
  ApiErrorResponse,
  FieldMetric,
  LabMetricKey,
  MetricStatistics,
  PageSpeedStrategy,
} from "@/lib/page-speed-types";

const METRIC_CARDS: Array<{
  key: LabMetricKey;
  label: string;
  fullName: string;
  unit: "ms" | "score";
}> = [
  { key: "fcp", label: "FCP", fullName: "First Contentful Paint", unit: "ms" },
  { key: "lcp", label: "LCP", fullName: "Largest Contentful Paint", unit: "ms" },
  { key: "tbt", label: "TBT", fullName: "Total Blocking Time", unit: "ms" },
  { key: "cls", label: "CLS", fullName: "Cumulative Layout Shift", unit: "score" },
  { key: "speedIndex", label: "SI", fullName: "Speed Index", unit: "ms" },
  { key: "ttfb", label: "TTFB", fullName: "Server Response Time", unit: "ms" },
];

export function PageSpeedDashboard() {
  const [url, setUrl] = useState("");
  const [runs, setRuns] = useState(5);
  const [strategy, setStrategy] = useState<PageSpeedStrategy>("mobile");
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalyzeResponse | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = url.trim();

    if (!target) {
      setError("Paste or drop a public URL to begin.");
      return;
    }

    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setIsLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: target, runs, strategy }),
        signal: controller.signal,
      });
      const payload: unknown = await response.json();

      if (!response.ok) {
        const apiError = payload as ApiErrorResponse;
        throw new Error(apiError.error?.message ?? "The PageSpeed request failed.");
      }

      const batch = payload as AnalyzeResponse;
      setResult(batch);

      if (batch.successfulRuns === 0) {
        setError(batch.failures.at(0)?.message ?? "Every PageSpeed run failed.");
      }
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === "AbortError") return;
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The PageSpeed request could not be completed.",
      );
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setIsLoading(false);
      }
    }
  }

  function cancelBatch() {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setIsLoading(false);
    setError("The batch was cancelled.");
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    const uriList = event.dataTransfer
      .getData("text/uri-list")
      .split(/\r?\n/)
      .find((line) => line && !line.startsWith("#"));
    const droppedUrl = uriList ?? event.dataTransfer.getData("text/plain");
    if (droppedUrl.trim()) {
      setUrl(droppedUrl.trim());
      setError(null);
    }
  }

  return (
    <main className="app-shell">
      <header className="site-header">
        <a className="brand" href="#top" aria-label="PageSpeed Batch Test home">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <span>Pulse</span>
          <span className="brand-tag">PSI batch lab</span>
        </a>
        <a
          className="docs-link"
          href="https://developers.google.com/speed/docs/insights/v5/about"
          target="_blank"
          rel="noreferrer"
        >
          About the data <ArrowUpRightIcon />
        </a>
      </header>

      <section className="hero" id="top">
        <div className="eyebrow"><span /> Performance instrument 01</div>
        <h1>Measure the pattern,<br />not the lucky run.</h1>
        <p>
          Launch repeated Lighthouse tests through Google PageSpeed Insights and read the
          median, slow-side p75, and run-to-run spread in one report.
        </p>
      </section>

      <form className="test-console" onSubmit={handleSubmit}>
        <div
          className={`url-dropzone${isDragging ? " is-dragging" : ""}`}
          onDragEnter={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setIsDragging(false);
            }
          }}
          onDrop={handleDrop}
        >
          <label htmlFor="target-url">Public page URL</label>
          <div className="url-field-row">
            <span className="url-icon" aria-hidden="true"><LinkIcon /></span>
            <input
              id="target-url"
              name="url"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="https://your-site.com/page"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              aria-describedby="url-help"
              disabled={isLoading}
            />
            <span className="drop-hint">or drop a link</span>
          </div>
          <p id="url-help">Google must be able to reach the page without local network access.</p>
        </div>

        <div className="console-controls">
          <fieldset className="control-group strategy-control">
            <legend>Device profile</legend>
            <div className="segmented-control">
              {(["mobile", "desktop"] as const).map((option) => (
                <label key={option} className={strategy === option ? "is-selected" : ""}>
                  <input
                    type="radio"
                    name="strategy"
                    value={option}
                    checked={strategy === option}
                    onChange={() => setStrategy(option)}
                    disabled={isLoading}
                  />
                  {option === "mobile" ? <PhoneIcon /> : <DesktopIcon />}
                  <span>{capitalize(option)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="control-group runs-control">
            <label htmlFor="run-count">Number of runs</label>
            <div className="stepper">
              <button
                type="button"
                onClick={() => setRuns((current) => Math.max(1, current - 1))}
                disabled={isLoading || runs <= 1}
                aria-label="Decrease run count"
              >
                −
              </button>
              <input
                id="run-count"
                name="runs"
                type="number"
                min="1"
                max="10"
                step="1"
                value={runs}
                onChange={(event) => {
                  const next = Number(event.target.value);
                  if (Number.isInteger(next)) setRuns(Math.min(10, Math.max(1, next)));
                }}
                disabled={isLoading}
              />
              <span>runs</span>
              <button
                type="button"
                onClick={() => setRuns((current) => Math.min(10, current + 1))}
                disabled={isLoading || runs >= 10}
                aria-label="Increase run count"
              >
                +
              </button>
            </div>
            <p>1–10 concurrent requests. No key needed for light use.</p>
          </div>

          <div className="submit-wrap">
            {isLoading ? (
              <button className="run-button cancel-button" type="button" onClick={cancelBatch}>
                Cancel batch <span aria-hidden="true">■</span>
              </button>
            ) : (
              <button className="run-button" type="submit">
                Run batch <ArrowRightIcon />
              </button>
            )}
          </div>
        </div>
      </form>

      <div className="status-region" aria-live="polite">
        {error ? <ErrorNotice message={error} /> : null}
        {isLoading ? <BatchLoader runs={runs} strategy={strategy} /> : null}
      </div>

      {result?.summary ? <ResultsReport result={result} /> : null}

      <section className="method-note">
        <div className="method-index">Method / 01</div>
        <div>
          <h2>Two views of speed, kept separate.</h2>
          <p>
            The batch statistics are fresh Lighthouse lab simulations. CrUX field metrics,
            when available, describe the 75th percentile of real visits over the previous 28
            days. Repeating the API call improves your view of lab variability; it does not
            create new field samples.
          </p>
        </div>
        <div className="method-key">
          <span><i className="key-dot key-lab" /> Lab · this batch</span>
          <span><i className="key-dot key-field" /> Field · trailing 28 days</span>
        </div>
      </section>

      <footer>
        <span>PageSpeed Batch Test</span>
        <span>Built on Google PageSpeed Insights API v5</span>
      </footer>
    </main>
  );
}

function BatchLoader({ runs, strategy }: { runs: number; strategy: PageSpeedStrategy }) {
  return (
    <section className="batch-loader" aria-label="PageSpeed batch is running">
      <div className="loader-copy">
        <span className="loader-kicker">Live batch</span>
        <h2>Google is running {runs} {strategy} {runs === 1 ? "test" : "tests"}.</h2>
        <p>All requests are in flight. PageSpeed runs commonly take 20–60 seconds.</p>
      </div>
      <div className="run-pulses" aria-hidden="true">
        {Array.from({ length: runs }, (_, index) => (
          <span key={index} style={{ "--delay": `${index * 90}ms` } as CSSProperties}>
            {String(index + 1).padStart(2, "0")}
          </span>
        ))}
      </div>
    </section>
  );
}

function ErrorNotice({ message }: { message: string }) {
  return (
    <div className="error-notice" role="alert">
      <span aria-hidden="true">!</span>
      <div>
        <strong>Batch notice</strong>
        <p>{message}</p>
      </div>
    </div>
  );
}

function ResultsReport({ result }: { result: AnalyzeResponse }) {
  const summary = result.summary;
  if (!summary) return null;

  const score = Math.round(summary.score.median);
  const scoreClass = getScoreClass(score);
  const elapsed = formatDuration(result.totalDurationMs);

  return (
    <section className="results" aria-labelledby="results-heading">
      <div className="results-heading-row">
        <div>
          <div className="eyebrow"><span /> Completed batch</div>
          <h2 id="results-heading">Performance report</h2>
        </div>
        <div className="result-meta">
          <span>{result.strategy}</span>
          <span>{result.successfulRuns}/{result.requestedRuns} successful</span>
          <span>{elapsed} wall time</span>
        </div>
      </div>

      <div className="tested-url">
        <span>Tested</span>
        <a href={result.finalUrl ?? result.requestedUrl} target="_blank" rel="noreferrer">
          {result.finalUrl ?? result.requestedUrl} <ArrowUpRightIcon />
        </a>
      </div>

      <div className="overview-grid">
        <article className="score-panel">
          <div className="panel-label">Median Lighthouse score</div>
          <div
            className={`score-ring ${scoreClass}`}
            style={{ "--score-angle": `${score * 3.6}deg` } as CSSProperties}
          >
            <div>
              <strong>{score}</strong>
              <span>/ 100</span>
            </div>
          </div>
          <div className="score-stat-row">
            <span><small>Best</small>{formatNumber(summary.score.max, 0)}</span>
            <span><small>p75</small>{formatNumber(summary.score.p75, 0)}</span>
            <span><small>Worst</small>{formatNumber(summary.score.min, 0)}</span>
          </div>
          <div className={`variation-badge variation-${summary.variation}`}>
            <span /> {capitalize(summary.variation)} run variation · σ {formatNumber(summary.score.standardDeviation, 1)}
          </div>
        </article>

        <div className="metrics-grid">
          {METRIC_CARDS.map((metric) => (
            <MetricCard
              key={metric.key}
              label={metric.label}
              fullName={metric.fullName}
              unit={metric.unit}
              statistics={summary.metrics[metric.key]}
            />
          ))}
        </div>
      </div>

      <div className="detail-grid">
        <RunsPanel result={result} />
        <FieldPanel result={result} />
      </div>

      {result.opportunities.length > 0 ? (
        <OpportunitiesPanel opportunities={result.opportunities} />
      ) : null}

      {result.failedRuns > 0 ? (
        <div className="failed-runs-note">
          <strong>{result.failedRuns} {result.failedRuns === 1 ? "run" : "runs"} failed.</strong>
          {result.failures.map((failure) => (
            <span key={failure.id}>Run {failure.id}: {failure.message}</span>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function MetricCard({
  label,
  fullName,
  unit,
  statistics,
}: {
  label: string;
  fullName: string;
  unit: "ms" | "score";
  statistics: MetricStatistics | null;
}) {
  return (
    <article className="metric-card">
      <div className="metric-title"><span>{label}</span><small>Median</small></div>
      <strong>{statistics ? formatMetric(statistics.median, unit) : "—"}</strong>
      <p>{fullName}</p>
      <div className="metric-range">
        {statistics ? (
          <>
            <span>Range {formatMetric(statistics.min, unit)}–{formatMetric(statistics.max, unit)}</span>
            <span>p75 {formatMetric(statistics.p75, unit)}</span>
          </>
        ) : (
          <span>Not returned by Lighthouse</span>
        )}
      </div>
    </article>
  );
}

function RunsPanel({ result }: { result: AnalyzeResponse }) {
  const maxScore = Math.max(...result.runs.map((run) => run.score), 1);

  return (
    <article className="data-panel runs-panel">
      <div className="panel-heading">
        <div>
          <span className="panel-kicker">Lab distribution</span>
          <h3>Individual runs</h3>
        </div>
        <span className="panel-chip">Lighthouse</span>
      </div>
      <div className="run-chart" aria-label="Performance scores by run">
        {result.runs.map((run) => (
          <div className="run-bar-row" key={run.id}>
            <span>{String(run.id).padStart(2, "0")}</span>
            <div>
              <i
                className={getScoreClass(run.score)}
                style={{ width: `${(run.score / maxScore) * 100}%` }}
              />
            </div>
            <strong>{formatNumber(run.score, 0)}</strong>
            <small>{formatDuration(run.apiDurationMs)}</small>
          </div>
        ))}
      </div>
      <div className="run-table-wrap">
        <table>
          <thead>
            <tr><th>Run</th><th>Score</th><th>LCP</th><th>TBT</th><th>CLS</th></tr>
          </thead>
          <tbody>
            {result.runs.map((run) => (
              <tr key={run.id}>
                <td>{String(run.id).padStart(2, "0")}</td>
                <td><span className={`score-dot ${getScoreClass(run.score)}`} />{formatNumber(run.score, 0)}</td>
                <td>{formatNullableMetric(run.metrics.lcp, "ms")}</td>
                <td>{formatNullableMetric(run.metrics.tbt, "ms")}</td>
                <td>{formatNullableMetric(run.metrics.cls, "score")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

function FieldPanel({ result }: { result: AnalyzeResponse }) {
  const field = result.fieldData;

  return (
    <article className="data-panel field-panel">
      <div className="panel-heading">
        <div>
          <span className="panel-kicker">Real-user snapshot</span>
          <h3>CrUX field data</h3>
        </div>
        <span className="panel-chip panel-chip-field">28 days</span>
      </div>
      {field ? (
        <>
          <div className="field-source">
            <span>{field.source === "origin" ? "Origin fallback" : "Page-level data"}</span>
            <p title={field.sourceLabel}>{field.sourceLabel}</p>
          </div>
          <div className="field-metrics">
            {field.metrics.map((metric) => <FieldMetricRow key={metric.key} metric={metric} />)}
          </div>
          <p className="field-footnote">Values are real-user 75th percentiles, not averages of this batch.</p>
        </>
      ) : (
        <div className="empty-field">
          <span aria-hidden="true">∅</span>
          <h4>No sufficient field sample</h4>
          <p>Google does not have enough eligible real-user data for this page or origin yet.</p>
        </div>
      )}
    </article>
  );
}

function FieldMetricRow({ metric }: { metric: FieldMetric }) {
  const category = metric.category.toLowerCase();
  return (
    <div className="field-metric-row">
      <span className={`field-status field-${category}`} />
      <span>{metric.label}</span>
      <strong>{formatMetric(metric.value, metric.unit)}</strong>
      <small>{humanizeCategory(metric.category)}</small>
    </div>
  );
}

function OpportunitiesPanel({ opportunities }: { opportunities: AnalyzeResponse["opportunities"] }) {
  return (
    <article className="opportunities-panel">
      <div className="panel-heading">
        <div>
          <span className="panel-kicker">Priority queue</span>
          <h3>Largest median opportunities</h3>
        </div>
        <span className="panel-chip">Across successful runs</span>
      </div>
      <ol>
        {opportunities.map((opportunity, index) => (
          <li key={opportunity.id}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <div>
              <strong>{opportunity.title}</strong>
              <small>{opportunity.id}</small>
            </div>
            <div className="savings">
              <strong>~{formatMetric(opportunity.medianSavingsMs, "ms")}</strong>
              <small>
                {opportunity.medianSavingsBytes
                  ? `${formatBytes(opportunity.medianSavingsBytes)} median transfer potential`
                  : "median time potential"}
              </small>
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function humanizeCategory(value: string): string {
  if (value === "FAST") return "Good";
  if (value === "AVERAGE") return "Needs work";
  if (value === "SLOW") return "Poor";
  return "Unrated";
}

function formatNullableMetric(value: number | null, unit: "ms" | "score"): string {
  return value === null ? "—" : formatMetric(value, unit);
}

function formatMetric(value: number, unit: "ms" | "score"): string {
  if (unit === "score") return value.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  if (value >= 1_000) return `${(value / 1_000).toFixed(value >= 10_000 ? 1 : 2)} s`;
  return `${Math.round(value)} ms`;
}

function formatNumber(value: number, decimals: number): string {
  return value.toFixed(decimals);
}

function formatDuration(milliseconds: number): string {
  if (milliseconds < 1_000) return `${milliseconds} ms`;
  if (milliseconds < 60_000) return `${(milliseconds / 1_000).toFixed(1)} s`;
  const minutes = Math.floor(milliseconds / 60_000);
  const seconds = Math.round((milliseconds % 60_000) / 1_000);
  return `${minutes}m ${seconds}s`;
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  if (bytes >= 1_024) return `${Math.round(bytes / 1_024)} KB`;
  return `${Math.round(bytes)} B`;
}

function getScoreClass(score: number): "score-good" | "score-average" | "score-poor" {
  if (score >= 90) return "score-good";
  if (score >= 50) return "score-average";
  return "score-poor";
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      {children}
    </svg>
  );
}

function ArrowRightIcon() {
  return <Icon><path d="M5 12h14M14 7l5 5-5 5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></Icon>;
}

function ArrowUpRightIcon() {
  return <Icon><path d="M7 17 17 7M8 7h9v9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></Icon>;
}

function LinkIcon() {
  return <Icon><path d="M9.5 14.5 14.5 9M7.6 16.4l-1 1a3.5 3.5 0 0 1-5-5l3-3a3.5 3.5 0 0 1 5 0M16.4 7.6l1-1a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-5 0" transform="translate(.4 .4) scale(.92)" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></Icon>;
}

function PhoneIcon() {
  return <Icon><rect x="7.5" y="3" width="9" height="18" rx="2" stroke="currentColor" strokeWidth="1.6" /><path d="M10.5 6h3M11 18h2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></Icon>;
}

function DesktopIcon() {
  return <Icon><rect x="3" y="4" width="18" height="12" rx="2" stroke="currentColor" strokeWidth="1.6" /><path d="M8 20h8M12 16v4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></Icon>;
}
