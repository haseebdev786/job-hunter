"use client";

type Preview = {
  job_id: string;
  to: string;
  subject: string;
  body: string;
  status?: string;
};

type EmailPreviewProps = {
  previews: Preview[];
};

function statusClass(status?: string) {
  if (status === "sent") return "bg-leaf/15 text-leaf";
  if (status === "failed") return "bg-ember/15 text-ember";
  return "bg-slate/10 text-slate";
}

export default function EmailPreview({ previews }: EmailPreviewProps) {
  return (
    <section className="panel h-full p-4">
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate">Email Preview</h3>
      <div className="space-y-3">
        {previews.length === 0 ? <p className="text-sm text-slate/70">No drafts yet.</p> : null}
        {previews.map((item) => (
          <article key={`${item.job_id}-${item.subject}`} className="rounded-lg border border-slate/10 bg-white/80 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs text-slate/70">To: {item.to || "-"}</p>
              <span className={`badge ${statusClass(item.status)}`}>{item.status || "preview"}</span>
            </div>
            <h4 className="text-sm font-semibold text-ink">{item.subject}</h4>
            <p className="mt-1 line-clamp-5 whitespace-pre-wrap text-xs text-slate">{item.body}</p>
            <span className="mt-2 inline-flex rounded-full bg-sea/10 px-2 py-1 text-[11px] font-semibold text-sea">PDF Attached</span>
          </article>
        ))}
      </div>
    </section>
  );
}