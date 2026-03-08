const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export const uploadProfile = (form: FormData) =>
  fetch(`${API}/api/profile`, { method: "POST", body: form }).then((r) => r.json());

export const startRun = (preferences: object, dryRun = true) =>
  fetch(`${API}/api/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preferences, dry_run: dryRun }),
  }).then((r) => r.json());

export const getGmailAuthUrl = () => fetch(`${API}/api/auth/gmail`).then((r) => r.json());

export const getAuthStatus = () => fetch(`${API}/api/auth/status`).then((r) => r.json());

export const disconnectGmail = () =>
  fetch(`${API}/api/auth/disconnect`, { method: "POST" }).then((r) => r.json());

export const getProfile = () => fetch(`${API}/api/profile`).then((r) => r.json());

export const getRuns = () => fetch(`${API}/api/runs`).then((r) => r.json());

export const getRun = (runId: string) => fetch(`${API}/api/run/${runId}`).then((r) => r.json());
export const getRunSteps = (runId: string, limit = 1000) =>
  fetch(`${API}/api/run/${runId}/steps?limit=${limit}`).then((r) => r.json());

export const chatWithAssistant = (message: string, history: Array<{ role: string; text: string }> = []) =>
  fetch(`${API}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, history }),
  }).then((r) => r.json());

export function subscribeToRun(
  runId: string,
  onStep: (step: any) => void,
  onComplete: (summary: any) => void
) {
  const es = new EventSource(`${API}/api/run/${runId}/stream`);
  es.addEventListener("step", (e) => onStep(JSON.parse((e as MessageEvent).data)));
  es.addEventListener("complete", (e) => {
    onComplete(JSON.parse((e as MessageEvent).data));
    es.close();
  });
  es.onerror = () => es.close();
  return () => es.close();
}

// ═══════════════════════════════════════════════
// CV APPROVAL APIs
// ═══════════════════════════════════════════════

export const getRunCVs = (runId: string) =>
  fetch(`${API}/api/run/${runId}/cvs`).then((r) => r.json());

export const approveCv = (runId: string, jobId: string) =>
  fetch(`${API}/api/run/${runId}/cv/${jobId}/approve`, { method: "PUT" }).then((r) => r.json());

export const rejectCv = (runId: string, jobId: string) =>
  fetch(`${API}/api/run/${runId}/cv/${jobId}/reject`, { method: "PUT" }).then((r) => r.json());

export const editCv = (runId: string, jobId: string, content: object) =>
  fetch(`${API}/api/run/${runId}/cv/${jobId}/edit`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
  }).then((r) => r.json());

export const chatCv = (runId: string, jobId: string, message: string, currentContent: object, jobDescription = "") =>
  fetch(`${API}/api/run/${runId}/cv/${jobId}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, current_content: currentContent, job_description: jobDescription }),
  }).then((r) => r.json());

export const approveAllCvs = (runId: string) =>
  fetch(`${API}/api/run/${runId}/cvs/approve-all`, { method: "POST" }).then((r) => r.json());

// ═══════════════════════════════════════════════
// EMAIL APPROVAL APIs
// ═══════════════════════════════════════════════

export const getRunEmailDrafts = (runId: string) =>
  fetch(`${API}/api/run/${runId}/emails/drafts`).then((r) => r.json());

export const approveEmail = (runId: string, jobId: string) =>
  fetch(`${API}/api/run/${runId}/email/${jobId}/approve`, { method: "PUT" }).then((r) => r.json());

export const rejectEmail = (runId: string, jobId: string) =>
  fetch(`${API}/api/run/${runId}/email/${jobId}/reject`, { method: "PUT" }).then((r) => r.json());

export const editEmail = (runId: string, jobId: string, subject: string, body: string) =>
  fetch(`${API}/api/run/${runId}/email/${jobId}/edit`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ subject, body }),
  }).then((r) => r.json());

export const chatEmail = (
  runId: string,
  jobId: string,
  message: string,
  currentSubject: string,
  currentBody: string,
  jobTitle = "",
  company = ""
) =>
  fetch(`${API}/api/run/${runId}/email/${jobId}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message,
      current_subject: currentSubject,
      current_body: currentBody,
      job_title: jobTitle,
      company,
    }),
  }).then((r) => r.json());

export const approveAllEmails = (runId: string) =>
  fetch(`${API}/api/run/${runId}/emails/approve-all`, { method: "POST" }).then((r) => r.json());

// ═══════════════════════════════════════════════
// STANDALONE ENHANCE CV (Multi-JD)
// ═══════════════════════════════════════════════

export const enhanceCv = (form: FormData) =>
  fetch(`${API}/api/enhance-cv`, { method: "POST", body: form }).then((r) => r.json());

export const boostCvMatch = (data: {
  profile: object;
  jd_text: string;
  current_enhanced: object;
  target_score?: number;
  cv_format: "ats" | "europe";
}) =>
  fetch(`${API}/api/enhance-cv/boost`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }).then((r) => r.json());

export const chatEnhanceCv = (message: string, currentContent: object, jobDescription = "") =>
  fetch(`${API}/api/enhance-cv/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, current_content: currentContent, job_description: jobDescription }),
  }).then((r) => r.json());

export const downloadEnhancedCv = async (enhancedCv: object, profile: object, template: number = 1) => {
  const res = await fetch(`${API}/api/enhance-cv/download`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enhanced_cv: enhancedCv, profile, template }),
  });
  if (!res.ok) throw new Error("Download failed");
  const blob = await res.blob();
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `enhanced_cv_${template === 2 ? "europe" : "ats"}_${Date.now()}.pdf`;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
};

export const cancelRun = (runId: string) =>
  fetch(`${API}/api/run/${runId}/cancel`, { method: "POST" }).then((r) => r.json());

export const cvIntakeParse = (formData: FormData) =>
  fetch(`${API}/api/cv-intake/parse`, {
    method: "POST",
    body: formData,
  }).then((r) => r.json());

export const cvIntakeCreateRun = (data: { profile: object; preferences: object; dry_run: boolean }) =>
  fetch(`${API}/api/cv-intake/create-run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }).then((r) => r.json());

export const cvIntakeSearchJobs = (data: { run_id: string; job_title: string; location: string; remote_only: boolean; skills: string[]; profile_data: object; max_results?: number }) =>
  fetch(`${API}/api/cv-intake/search-jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }).then((r) => r.json());

export const cvIntakeStartRun = (data: { run_id?: string; selected_jobs: object[]; profile: object; preferences: object; dry_run: boolean }) =>
  fetch(`${API}/api/cv-intake/start-run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  }).then((r) => r.json());
