"use client";

import { useMemo } from "react";

type Step = {
  id?: number;
  timestamp?: string;
  agent: string;
  event_type: string;
  data?: Record<string, unknown>;
  status?: string;
};

type EvidencePanelProps = {
  activeRunId?: string;
  steps: Step[];
  jobs: Array<Record<string, unknown>>;
  emails: Array<Record<string, unknown>>;
  className?: string;
};

type EvidenceRow = {
  id: string;
  label: string;
  source: string;
  method?: string;
  value?: string;
  link?: string;
  status?: string;
  timestamp?: string;
};

function toText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function toList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => toText(item))
    .filter((item) => item.length > 0);
}

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function joinEvidence(parts: string[], separator = " | "): string | undefined {
  const clean = parts.map((part) => part.trim()).filter((part) => part.length > 0);
  return clean.length > 0 ? clean.join(separator) : undefined;
}

function parseTime(value?: string): number {
  if (!value) return 0;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

function statusFromStep(step: Step, fallback?: string): string | undefined {
  const status = toText(step.status).toLowerCase();
  return status || fallback;
}

function mergeRow(rowMap: Map<string, EvidenceRow>, row: EvidenceRow): void {
  const key = `${row.label.toLowerCase()}|${row.source.toLowerCase()}|${(row.method || "").toLowerCase()}`;
  const existing = rowMap.get(key);
  if (!existing) {
    rowMap.set(key, row);
    return;
  }

  const merged: EvidenceRow = { ...existing };
  if (!merged.value && row.value) merged.value = row.value;
  if (!merged.link && row.link) merged.link = row.link;
  if (!merged.method && row.method) merged.method = row.method;
  if (!merged.status && row.status) merged.status = row.status;
  if (merged.status === "running" && row.status && row.status !== "running") merged.status = row.status;

  const prevTime = parseTime(merged.timestamp);
  const nextTime = parseTime(row.timestamp);
  if (nextTime > prevTime) merged.timestamp = row.timestamp;

  rowMap.set(key, merged);
}

function badgeClass(status?: string): string {
  const normalized = toText(status).toLowerCase();
  if (normalized === "done" || normalized === "sent") return "border-leaf/25 bg-leaf/10 text-leaf";
  if (normalized === "error" || normalized === "failed") return "border-ember/25 bg-ember/10 text-ember";
  if (normalized === "preview") return "border-amber-300/50 bg-amber-50 text-amber-700";
  if (normalized === "running") return "border-sea/25 bg-sea/10 text-sea";
  return "border-slate/25 bg-slate/10 text-slate";
}

function formatTimestamp(value?: string): string {
  if (!value) return "";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString();
}

export default function EvidencePanel({
  activeRunId,
  steps,
  jobs,
  emails,
  className = "",
}: EvidencePanelProps) {
  const evidenceRows = useMemo(() => {
    const rowMap = new Map<string, EvidenceRow>();
    const jobLinksByKey = new Map<string, string>();

    for (let index = 0; index < jobs.length; index += 1) {
      const job = jobs[index];
      const title = toText(job.title);
      const company = toText(job.company);
      const source = toText(job.source) || "unknown_source";
      const applyUrl = toText(job.apply_url);
      const jobLabel = `${title || "Unknown role"} @ ${company || "Unknown company"}`;
      const jobKey = `${title.toLowerCase()}|${company.toLowerCase()}`;

      if (jobKey && applyUrl) jobLinksByKey.set(jobKey, applyUrl);

      if (!title && !company) continue;
      mergeRow(rowMap, {
        id: `job-record-${index}`,
        label: jobLabel,
        source,
        method: "job_search_result",
        value: applyUrl ? "posting_url: available" : "posting_url: missing",
        link: isHttpUrl(applyUrl) ? applyUrl : undefined,
        status: "done",
      });
    }

    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      const data = step.data || {};
      const event = toText(step.event_type).toUpperCase();
      const timestamp = toText(step.timestamp);
      const stepStatus = statusFromStep(step);

      if (event === "SOURCE_SUMMARY") {
        const providerReason = toText(data.provider_reason) || "provider_reason_missing";
        const sourceCounts = Object.entries(data)
          .filter(([key, value]) => key !== "provider_reason" && typeof value === "number" && value > 0)
          .map(([key, value]) => `${key}: ${value}`);

        mergeRow(rowMap, {
          id: `source-summary-${step.id || index}`,
          label: "Job source summary",
          source: sourceCounts.length > 0 ? sourceCounts.join(", ") : "No sources counted",
          method: providerReason,
          value: sourceCounts.length > 0 ? `source_buckets: ${sourceCounts.length}` : undefined,
          status: stepStatus || "done",
          timestamp,
        });
        continue;
      }

      if (event === "SEARCHING_LINKEDIN") {
        const queries = toList(data.queries);
        mergeRow(rowMap, {
          id: `searching-linkedin-${step.id || index}`,
          label: "Search queries",
          source: toText(data.source_mode) || "linkedin_only",
          method: "query_generation",
          value: joinEvidence(queries, ", "),
          status: stepStatus || "running",
          timestamp,
        });
        continue;
      }

      if (event === "BROADENING_SEARCH") {
        mergeRow(rowMap, {
          id: `broadening-search-${step.id || index}`,
          label: "Search broadened",
          source: toText(data.source_mode) || "linkedin_only",
          method: toText(data.reason) || "initial_results_low",
          value: joinEvidence([
            toText(data.query) ? `query: ${toText(data.query)}` : "",
            toText(data.initial_count) ? `initial_count: ${toText(data.initial_count)}` : "",
          ]),
          status: stepStatus || "running",
          timestamp,
        });
        continue;
      }

      if (event === "FALLBACK_SOURCES") {
        const fallbackSources = toList(data.sources);
        mergeRow(rowMap, {
          id: `fallback-sources-${step.id || index}`,
          label: "Fallback sources used",
          source: fallbackSources.join(", ") || "fallback",
          method: toText(data.reason) || "linkedin_empty",
          value: "Switched to fallback providers.",
          status: stepStatus || "running",
          timestamp,
        });
        continue;
      }

      if (event === "SEARCH_COMPLETE") {
        mergeRow(rowMap, {
          id: `search-complete-${step.id || index}`,
          label: "Search complete",
          source: toList(data.sources).join(", ") || "unknown_source",
          method: "result_selection",
          value: toText(data.count_selected) ? `selected_jobs: ${toText(data.count_selected)}` : undefined,
          status: stepStatus || "done",
          timestamp,
        });
        continue;
      }

      if (event === "JOB_FOUND") {
        const title = toText(data.title);
        const company = toText(data.company);
        const source = toText(data.source) || "unknown_source";
        const jobId = toText(data.job_id);
        const key = `${title.toLowerCase()}|${company.toLowerCase()}`;
        const applyUrl = toText(data.apply_url) || jobLinksByKey.get(key) || "";

        mergeRow(rowMap, {
          id: `job-found-${step.id || index}`,
          label: `${title || "Unknown role"} @ ${company || "Unknown company"}`,
          source,
          method: "job_search_result",
          value: joinEvidence([
            jobId ? `job_id: ${jobId}` : "",
            applyUrl ? "posting_url: available" : "posting_url: missing",
          ]),
          link: isHttpUrl(applyUrl) ? applyUrl : undefined,
          status: stepStatus || "running",
          timestamp,
        });
        continue;
      }

      if (event === "EMAIL_FOUND") {
        const company = toText(data.company);
        const providerReason = toText(data.provider_reason);
        const providerPath = toList(data.provider_path).join(" -> ");
        mergeRow(rowMap, {
          id: `email-found-${step.id || index}`,
          label: `HR email found${company ? `: ${company}` : ""}`,
          source: toText(data.source) || company || "unknown_source",
          method: providerReason || providerPath || "provider_unknown",
          value: joinEvidence([
            toText(data.email) ? `email: ${toText(data.email)}` : "",
            toText(data.confidence) ? `confidence: ${toText(data.confidence)}` : "",
            toText(data.domain) ? `domain: ${toText(data.domain)}` : "",
          ]),
          status: stepStatus || "done",
          timestamp,
        });
        continue;
      }

      if (event === "EMAIL_NOT_FOUND") {
        const company = toText(data.company);
        const domain = toText(data.domain);
        mergeRow(rowMap, {
          id: `email-not-found-${step.id || index}`,
          label: `Email not found${company ? `: ${company}` : ""}`,
          source: domain ? `domain: ${domain}` : company || "unknown_domain",
          method: toText(data.provider_reason) || toText(data.message) || "provider_failed",
          value: "email: not found",
          status: stepStatus || "error",
          timestamp,
        });
        continue;
      }

      if (event === "PROVIDER_SWITCH") {
        const company = toText(data.company);
        mergeRow(rowMap, {
          id: `provider-switch-${step.id || index}`,
          label: `Provider switch${company ? `: ${company}` : ""}`,
          source: toText(data.domain) ? `domain: ${toText(data.domain)}` : "email_finder",
          method: toText(data.message) || "switched provider chain",
          value: company ? `company: ${company}` : undefined,
          status: stepStatus || "running",
          timestamp,
        });
        continue;
      }

      if (event === "NO_JOBS_FOUND") {
        mergeRow(rowMap, {
          id: `no-jobs-found-${step.id || index}`,
          label: "No jobs found",
          source: toText(data.location) ? `location: ${toText(data.location)}` : "job_search",
          method: toText(data.provider_reason) || "provider_reported_empty",
          value: toText(data.message) || "No jobs returned for current filters.",
          status: stepStatus || "error",
          timestamp,
        });
        continue;
      }

      if (event === "RESUME_READY") {
        mergeRow(rowMap, {
          id: `resume-ready-${step.id || index}`,
          label: `Resume tailored${toText(data.job_id) ? ` (${toText(data.job_id)})` : ""}`,
          source: "resume_tailor",
          method: "pdf_generation",
          value: joinEvidence([
            toText(data.match_score) ? `match_score: ${toText(data.match_score)}` : "",
            toText(data.pdf_path) ? `pdf_path: ${toText(data.pdf_path)}` : "",
          ]),
          status: stepStatus || "done",
          timestamp,
        });
        continue;
      }

      if (event === "EMAIL_PREVIEW") {
        mergeRow(rowMap, {
          id: `email-preview-${step.id || index}`,
          label: "Email preview generated",
          source: toText(data.to) || "unknown_recipient",
          method: "draft_generation",
          value: joinEvidence([
            toText(data.subject) ? `subject: ${toText(data.subject)}` : "",
            toText(data.attachment) ? `attachment: ${toText(data.attachment)}` : "",
            toText(data.job_id) ? `job_id: ${toText(data.job_id)}` : "",
          ]),
          status: stepStatus || "preview",
          timestamp,
        });
        continue;
      }

      if (event === "EMAIL_SENT" || event === "EMAIL_FAILED" || event === "EMAIL_SKIPPED") {
        const company = toText(data.company);
        const reason = toText(data.reason);
        const recipient = toText(data.recipient) || toText(data.to);
        const fallbackStatus = event === "EMAIL_SENT" ? "sent" : "error";
        mergeRow(rowMap, {
          id: `email-delivery-${step.id || index}`,
          label: event === "EMAIL_SENT" ? "Email sent" : event === "EMAIL_FAILED" ? "Email failed" : "Email skipped",
          source: recipient || company || "email_sender",
          method: reason || event.toLowerCase(),
          value: joinEvidence([
            company ? `company: ${company}` : "",
            toText(data.job_id) ? `job_id: ${toText(data.job_id)}` : "",
          ]),
          status: stepStatus || fallbackStatus,
          timestamp,
        });
        continue;
      }

      const genericSource = toText(data.source);
      const genericMethod = toText(data.provider_reason);
      if (genericSource || genericMethod) {
        mergeRow(rowMap, {
          id: `generic-${step.id || index}`,
          label: `${step.agent} - ${step.event_type}`,
          source: genericSource || step.agent,
          method: genericMethod || undefined,
          value: toText(data.message) || undefined,
          status: stepStatus,
          timestamp,
        });
      }
    }

    for (let index = 0; index < emails.length; index += 1) {
      const email = emails[index];
      const status = toText(email.status).toLowerCase() || "preview";
      mergeRow(rowMap, {
        id: `email-record-${index}`,
        label: "Delivery record",
        source: toText(email.to) || toText(email.recipient) || "unknown_recipient",
        method: "email_delivery",
        value: joinEvidence([
          status ? `status: ${status}` : "",
          toText(email.subject) ? `subject: ${toText(email.subject)}` : "",
        ]),
        status,
      });
    }

    const rows = Array.from(rowMap.values());
    rows.sort((a, b) => {
      const timeDiff = parseTime(b.timestamp) - parseTime(a.timestamp);
      if (timeDiff !== 0) return timeDiff;
      return a.label.localeCompare(b.label);
    });
    return rows;
  }, [emails, jobs, steps]);

  return (
    <div className={`flex min-h-0 flex-1 flex-col rounded-xl border border-slate/10 bg-white/70 p-3 ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate">Evidence</p>
        <span className="text-[11px] font-medium text-slate/70">{evidenceRows.length} items</span>
      </div>

      <div className="mt-2 space-y-2 overflow-y-auto text-xs">
        {!activeRunId ? <p className="text-slate/70">No active run selected.</p> : null}
        {activeRunId && evidenceRows.length === 0 ? (
          <p className="text-slate/70">
            No evidence yet. Run start hone ke baad source, provider aur proof details yahan show hongi.
          </p>
        ) : null}

        {evidenceRows.map((row) => (
          <div key={row.id} className="rounded-md border border-slate/15 bg-white px-2 py-2">
            <div className="flex items-start justify-between gap-2">
              <p className="font-semibold text-ink">{row.label}</p>
              {row.status ? (
                <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${badgeClass(row.status)}`}>
                  {row.status}
                </span>
              ) : null}
            </div>

            <p className="mt-1 text-slate/85">
              <span className="font-semibold text-ink">Source:</span> {row.source}
            </p>

            {row.method ? (
              <p className="mt-1 text-slate/85">
                <span className="font-semibold text-ink">How:</span> {row.method}
              </p>
            ) : null}

            {row.value ? (
              <p className="mt-1 text-slate/85">
                <span className="font-semibold text-ink">Proof:</span> {row.value}
              </p>
            ) : null}

            {row.link ? (
              <a
                className="mt-1 inline-block text-[11px] font-semibold text-sea hover:text-ink"
                href={row.link}
                target="_blank"
                rel="noreferrer"
              >
                Open source link
              </a>
            ) : null}

            {row.timestamp ? <p className="mt-1 text-[11px] text-slate/60">{formatTimestamp(row.timestamp)}</p> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
