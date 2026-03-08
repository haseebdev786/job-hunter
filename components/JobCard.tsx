"use client";

type JobCardProps = {
  job: {
    title: string;
    company: string;
    location?: string;
    source?: string;
    apply_url?: string;
    relevance_score?: number;
  };
};

function scoreClass(score: number) {
  if (score > 70) return "bg-leaf/15 text-leaf";
  if (score >= 40) return "bg-amber-100 text-amber-700";
  return "bg-ember/15 text-ember";
}

export default function JobCard({ job }: JobCardProps) {
  const score = Math.round(job.relevance_score || 0);
  return (
    <article className="rounded-xl border border-slate/10 bg-white/80 p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate">{job.company || "Unknown Company"}</p>
          <h4 className="text-base font-bold text-ink">{job.title || "Untitled Role"}</h4>
          <p className="text-sm text-slate/80">{job.location || "Remote"}</p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <span className="badge bg-sea/15 text-sea">{job.source || "source"}</span>
          <span className={`badge ${scoreClass(score)}`}>Match {score}</span>
        </div>
      </div>
      {job.apply_url ? (
        <a
          href={job.apply_url}
          target="_blank"
          rel="noreferrer"
          className="mt-3 inline-flex rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-white hover:bg-slate"
        >
          Apply
        </a>
      ) : null}
    </article>
  );
}