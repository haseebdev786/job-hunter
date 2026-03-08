"use client";

import { useEffect, useRef } from "react";
import { CheckCircle2, LoaderCircle, XCircle } from "lucide-react";

type Step = {
  id?: number;
  timestamp?: string;
  agent: string;
  event_type: string;
  data?: Record<string, unknown>;
  status?: string;
};

type StepTraceProps = {
  steps: Step[];
  title?: string;
  className?: string;
  showPayload?: boolean;
  autoScroll?: boolean;
};

function colorForAgent(agent: string) {
  if (agent === "job_search") return "text-sea";
  if (agent === "email_finder") return "text-indigo-600";
  if (agent === "resume_tailor") return "text-amber-700";
  if (agent === "email_sender") return "text-leaf";
  return "text-slate";
}

function StatusIcon({ status }: { status?: string }) {
  if (status === "done") return <CheckCircle2 className="h-4 w-4 text-leaf" />;
  if (status === "error") return <XCircle className="h-4 w-4 text-ember" />;
  return <LoaderCircle className="h-4 w-4 animate-spin text-sea" />;
}

function summarizeData(data?: Record<string, unknown>) {
  if (!data) return "";
  const keys = [
    "message",
    "agent",
    "query",
    "company",
    "title",
    "source",
    "count",
    "count_selected",
    "email",
    "to",
    "provider_reason",
  ];

  const parts: string[] = [];
  for (const key of keys) {
    const value = data[key];
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      parts.push(`${key}: ${value.join(", ")}`);
      continue;
    }
    parts.push(`${key}: ${String(value)}`);
  }
  return parts.join(" | ");
}

export default function StepTrace({
  steps,
  title = "Live Step Trace",
  className = "h-80",
  showPayload = false,
  autoScroll = true,
}: StepTraceProps) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (autoScroll) {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [steps, autoScroll]);

  return (
    <section className={`panel overflow-y-auto p-4 ${className}`}>
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate">{title}</h3>
      <div className="space-y-2 text-sm">
        {steps.map((step, idx) => {
          const ts = step.timestamp ? new Date(step.timestamp).toLocaleTimeString() : "--:--:--";
          const summary = summarizeData(step.data);
          const displaySummary = summary.length > 280 ? `${summary.slice(0, 280)}...` : summary;
          return (
            <div key={`${step.id || idx}-${step.event_type}`} className="flex items-start gap-2 rounded-lg border border-slate/10 bg-white/70 px-3 py-2">
              <StatusIcon status={step.status} />
              <p className="leading-5 text-slate">
                <span className="font-mono text-xs text-slate/70">[{ts}]</span>{" "}
                <span className={`font-semibold uppercase ${colorForAgent(step.agent)}`}>{step.agent}</span>{" "}
                <span className="font-medium">- {step.event_type}</span>
                {showPayload && displaySummary ? (
                  <span className="mt-1 block text-xs text-slate/80">{displaySummary}</span>
                ) : null}
                {!showPayload && typeof step.data?.message === "string" && step.data.message.trim().length > 0 ? (
                  <span className="font-medium"> | {step.data.message}</span>
                ) : null}
                {showPayload && summary.length > 280 ? (
                  <span className="mt-1 block text-[11px] text-slate/60">payload truncated</span>
                ) : null}
              </p>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
    </section>
  );
}
