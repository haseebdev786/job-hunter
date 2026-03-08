"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  CheckCircle2,
  FileText,
  LoaderCircle,
  Mail,
  Plus,
  Sparkles,
  Upload,
  Workflow,
  XCircle,
} from "lucide-react";
import { Download } from "lucide-react";
import StepTrace from "@/components/StepTrace";
import EvidencePanel from "@/components/EvidencePanel";
import CVReviewPanel from "@/components/CVReviewPanel";
import EmailReviewPanel from "@/components/EmailReviewPanel";
import {
  approveAllEmails,
  chatEmail,
  chatWithAssistant,
  getRunEmailDrafts,
  disconnectGmail,
  enhanceCv,
  boostCvMatch,
  chatEnhanceCv,
  downloadEnhancedCv,
  getAuthStatus,
  getGmailAuthUrl,
  getProfile,
  getRun,
  getRuns,
  getRunSteps,
  startRun,
  subscribeToRun,
  uploadProfile,
  cvIntakeCreateRun,
  cvIntakeParse,
  cvIntakeSearchJobs,
  cvIntakeStartRun,
} from "@/lib/api";

type Step = {
  id?: number;
  timestamp?: string;
  agent: string;
  event_type: string;
  data?: Record<string, any>;
  status?: string;
};

type RunItem = {
  id: string;
  created_at?: string;
  status: string;
  summary?: Record<string, any>;
};

type NodeStatus = "idle" | "active" | "done" | "error";
type RightView = "trace" | "status" | "timeline" | "evidence" | "cv_review" | "email_review";
type CenterView = "chat" | "cv_review" | "email_review" | "enhance_cv";
type RunPhase = "idle" | "phase1" | "awaiting_job_selection" | "awaiting_cv_approval" | "phase2" | "awaiting_email_approval" | "phase3" | "done";

type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  text: string;
  ts: number;
};

type ExperienceLevel = "Entry" | "Mid" | "Senior" | "Lead";
type IntakeStep =
  | "role"
  | "location"
  | "work_mode"
  | "experience"
  | "max_applications"
  | "dry_run"
  | "resume"
  | "confirm";

type IntakeData = {
  jobTitle?: string;
  location?: string;
  remoteOnly?: boolean;
  experienceLevel?: ExperienceLevel;
  maxApplications?: number;
  dryRun?: boolean;
};

type IntakeState = {
  active: boolean;
  step: IntakeStep;
  data: IntakeData;
};

const EMPTY_STATUS: Record<string, NodeStatus> = {
  orchestrator: "idle",
  job_search: "idle",
  email_finder: "idle",
  resume_tailor: "idle",
  email_sender: "idle",
};

const HIDDEN_TRACE_EVENTS = new Set([
  "SEARCHING_ARBEITNOW",
  "SEARCHING_REMOTEOK",
  "SEARCHING_LINKEDIN_SKIPPED",
  "SOURCE_SUMMARY",
]);

function nodeClass(status: NodeStatus) {
  if (status === "done") return "border-leaf/40 bg-leaf/10 text-leaf";
  if (status === "error") return "border-ember/40 bg-ember/10 text-ember";
  if (status === "active") return "border-sea/50 bg-sea/10 text-sea";
  return "border-slate/20 bg-white text-slate";
}

function statusBadgeClass(status: NodeStatus) {
  if (status === "done") return "bg-leaf/15 text-leaf";
  if (status === "error") return "bg-ember/15 text-ember";
  if (status === "active") return "bg-sea/15 text-sea";
  return "bg-slate/15 text-slate";
}

function statusLabel(status: NodeStatus) {
  if (status === "active") return "running";
  return status;
}

function AgentStatusRow({ agent, state }: { agent: string; state: NodeStatus }) {
  return (
    <div className={`flex items-center justify-between rounded-md border px-2 py-1.5 text-xs ${nodeClass(state)}`}>
      <div className="flex items-center gap-2">
        {state === "active" ? <LoaderCircle className="h-3.5 w-3.5 animate-spin text-sea" /> : null}
        {state === "done" ? <CheckCircle2 className="h-3.5 w-3.5 text-leaf" /> : null}
        {state === "error" ? <XCircle className="h-3.5 w-3.5 text-ember" /> : null}
        {state === "idle" ? <span className="h-2 w-2 rounded-full bg-slate/40" /> : null}
        <span className="font-semibold uppercase">{agent}</span>
      </div>
      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${statusBadgeClass(state)}`}>
        {statusLabel(state)}
      </span>
    </div>
  );
}

function runBadge(status: string) {
  if (status === "done") return "bg-leaf/15 text-leaf";
  if (status === "failed") return "bg-ember/15 text-ember";
  if (status === "running") return "bg-sea/15 text-sea";
  if (status === "awaiting_job_selection") return "bg-blue-500/15 text-blue-600";
  if (status === "awaiting_cv_approval") return "bg-amber-500/15 text-amber-600";
  if (status === "awaiting_email_approval") return "bg-purple-500/15 text-purple-600";
  return "bg-slate/15 text-slate";
}

function rightTabClass(active: boolean) {
  if (active) return "bg-sea text-white border-sea";
  return "bg-white text-slate border-slate/20 hover:bg-slate/5";
}

function deriveStatuses(steps: Step[], runStatus: string) {
  const next = { ...EMPTY_STATUS };
  for (const step of steps) {
    const stepStatus = String(step.status || "").toLowerCase();
    if (step.agent in next) {
      const agentKey = step.agent as keyof typeof next;
      if (stepStatus === "error") {
        next[agentKey] = "error";
      } else if (stepStatus === "running" && next[agentKey] === "idle") {
        next[agentKey] = "active";
      }
    }

    if (step.agent === "orchestrator" && step.event_type === "RUN_STARTED") next.orchestrator = "active";
    if (step.agent === "orchestrator" && step.event_type === "RUN_FINISHED" && next.orchestrator !== "error") next.orchestrator = "done";
    if (step.agent === "orchestrator" && step.event_type === "RUN_CRASHED") next.orchestrator = "error";
    if (step.agent === "orchestrator" && step.event_type === "AGENT_START") {
      const key = String(step.data?.agent || "");
      if (key in next && next[key] !== "error") next[key] = "active";
    }
    if (step.agent === "orchestrator" && step.event_type === "AGENT_DONE") {
      const key = String(step.data?.agent || "");
      if (key in next && next[key] !== "error") next[key] = "done";
    }
    if (step.agent === "orchestrator" && step.event_type === "AGENT_ERROR") {
      const key = String(step.data?.agent || "");
      if (key in next) next[key] = "error";
    }
  }
  if (runStatus === "running" && next.orchestrator === "idle") next.orchestrator = "active";
  if (runStatus === "done" && next.orchestrator !== "error") next.orchestrator = "done";
  if (runStatus === "failed") next.orchestrator = "error";
  return next;
}

function normalizeLocation(rawValue: string | undefined) {
  const value = String(rawValue || "").trim();
  if (!value) return "";
  const compact = value.toLowerCase().replace(/[^a-z]/g, "");
  if (
    compact.includes("remote") ||
    ["remot", "remotw", "remte", "remoet", "rmote", "rremote", "romote", "remtoe"].includes(compact)
  ) {
    return "Remote";
  }
  if (compact === "anywhere" || compact === "global") return "Remote";
  return value;
}

function parsePrompt(prompt: string) {
  const lower = prompt.toLowerCase();
  const parsed: Partial<{
    maxApplications: number;
    remoteOnly: boolean;
    dryRun: boolean;
    jobTitle: string;
    location: string;
    experienceLevel: "Entry" | "Mid" | "Senior" | "Lead";
  }> = {};
  const countMatch = lower.match(/(?:max\s*)?(\d{1,2})\s*(jobs|applications|apply)/);
  if (countMatch) parsed.maxApplications = Math.max(1, Math.min(20, Number(countMatch[1])));
  if (/\bremote only\b|\bfully remote\b/.test(lower)) parsed.remoteOnly = true;
  if (/\bonsite\b|\bon-site\b|\bhybrid\b/.test(lower)) parsed.remoteOnly = false;
  const explicitLiveSend =
    /\bdry\s*run\s*(off|false)\b|\blive\s*send\b|\bsend\s+real\b|\breal\s+emails?\b/.test(lower);
  const explicitPreview =
    /\bdry\s*run\s*(on|true)\b|\bpreview\s*only\b|\bpreview\s*mode\b/.test(lower);
  const plainDryRunMention = /\bdry\s*run\b(?!\s*(off|false))/i.test(prompt);
  if (explicitLiveSend) parsed.dryRun = false;
  else if (explicitPreview || plainDryRunMention) parsed.dryRun = true;
  if (/\bentry\b/.test(lower)) parsed.experienceLevel = "Entry";
  if (/\bmid\b|\bintermediate\b/.test(lower)) parsed.experienceLevel = "Mid";
  if (/\bsenior\b/.test(lower)) parsed.experienceLevel = "Senior";
  if (/\blead\b|\bprincipal\b/.test(lower)) parsed.experienceLevel = "Lead";

  const roleMatch = prompt.match(/(?:job\s*title|role|position)\s*[:=-]\s*([^\n,;]+)/i);
  if (roleMatch?.[1]) parsed.jobTitle = roleMatch[1].trim();

  const locationMatch = prompt.match(/(?:location|loc)\s*[:=-]\s*([^\n,;]+)/i);
  if (locationMatch?.[1]) {
    parsed.location = normalizeLocation(locationMatch[1]);
  } else if (/\bremote\b|\bremotw\b|\bremot\b|\bremte\b/i.test(prompt)) {
    parsed.location = "Remote";
  }
  return parsed;
}

function shouldStartRunRequest(input: string) {
  const text = input.toLowerCase().trim();
  if (!text) return false;
  if (/^\/(run|start)\b/.test(text)) return true;
  const patterns = [
    /\b(start|run|begin|launch)\b.*\b(job|hunt|search|application|apply)\b/,
    /\b(job search|job hunt|start hunt|search jobs|find jobs|apply jobs)\b/,
    /\bjob\s*search\s*karo\b/,
    /\bjob\s*(me|mein)?\s*apply\s*karna\s*ha(i)?\b/,
    /\bsearch\s*job\b/,
    /\bjobs?\s*(dhoondo|dhondo|find|search)\b/,
  ];
  return patterns.some((p) => p.test(text));
}

function isAffirmative(text: string) {
  return /\b(yes|yup|haan|han|ha|okay|ok|sure|start|run|go)\b/i.test(text);
}

function isNegative(text: string) {
  return /\b(no|nahi|nahin|cancel|stop|na)\b/i.test(text);
}

function parseWorkMode(text: string): boolean | null {
  if (/\bremote\b/i.test(text)) return true;
  if (/\bonsite\b|\bon-site\b|\bhybrid\b/i.test(text)) return false;
  return null;
}

function parseExperienceLevel(text: string): ExperienceLevel | null {
  if (/\bentry\b/i.test(text)) return "Entry";
  if (/\bmid\b|\bintermediate\b/i.test(text)) return "Mid";
  if (/\bsenior\b/i.test(text)) return "Senior";
  if (/\blead\b|\bprincipal\b/i.test(text)) return "Lead";
  return null;
}

function parseMaxApplications(text: string): number | null {
  const match = text.match(/(\d{1,2})/);
  if (!match) return null;
  return Math.max(1, Math.min(20, Number(match[1])));
}

function buildIntakeCommand(data: IntakeData, defaults: {
  jobTitle: string;
  location: string;
  experienceLevel: ExperienceLevel;
  maxApplications: number;
  remoteOnly: boolean;
  dryRun: boolean;
}) {
  const jobTitle = data.jobTitle ?? defaults.jobTitle;
  const location = data.location ?? defaults.location;
  const experience = data.experienceLevel ?? defaults.experienceLevel;
  const maxApplications = data.maxApplications ?? defaults.maxApplications;
  const remoteOnly = data.remoteOnly ?? defaults.remoteOnly;
  const dryRun = data.dryRun ?? defaults.dryRun;

  return [
    "start job search",
    `role: ${jobTitle}`,
    `location: ${location}`,
    experience.toLowerCase(),
    `max ${maxApplications} jobs`,
    remoteOnly ? "remote only" : "onsite/hybrid",
    dryRun ? "dry run on" : "dry run off",
  ].join(", ");
}

function intakeSummary(data: IntakeData, defaults: {
  jobTitle: string;
  location: string;
  experienceLevel: ExperienceLevel;
  maxApplications: number;
  remoteOnly: boolean;
  dryRun: boolean;
}) {
  const jobTitle = data.jobTitle ?? defaults.jobTitle;
  const location = data.location ?? defaults.location;
  const experience = data.experienceLevel ?? defaults.experienceLevel;
  const maxApplications = data.maxApplications ?? defaults.maxApplications;
  const remoteOnly = data.remoteOnly ?? defaults.remoteOnly;
  const dryRun = data.dryRun ?? defaults.dryRun;
  return `${jobTitle} | ${location} | ${experience} | max ${maxApplications} | ${remoteOnly ? "remote only" : "onsite/hybrid"} | ${dryRun ? "dry run" : "live send"}`;
}

function buildChatReply(input: string) {
  const text = input.toLowerCase().trim().replace(/\s+/g, " ");

  if (/^(hi|hello|hey|salam|aoa|assalamualaikum)\b/.test(text)) {
    return [
      "Hi, I'm ready.",
      "You can chat normally, or start a guided job run.",
      "Upload your CV and I will search matching jobs for you.",
    ].join("\n");
  }

  if (
    /\b(kya|keya|what)\b.*\b(kar sakta|kar sakte|can you do)\b/.test(text) ||
    /\btum\b.*\bkar\b.*\bho\b/.test(text)
  ) {
    return [
      "I can help you with:",
      "1. Uploading and parsing your CV profile.",
      "2. Finding jobs based on your role and location.",
      "3. Finding company emails, tailoring resumes, and sending applications.",
      "4. Showing live trace, status, timeline, and evidence.",
    ].join("\n");
  }

  if (/\b(suggest|suggestion|recommend|help|guide|idea)\b/.test(text)) {
    return [
      "For best results, share:",
      "role, location, experience, max jobs, remote/onsite, and live or preview mode.",
      "Example: role: Python Backend Engineer, location: Remote, senior, max 12 jobs, remote only.",
    ].join("\n");
  }

  if (/\b(kaise|kese|kaisay|how to start|start kaise)\b/.test(text)) {
    return "Upload your CV first, then type: start job search role: Software Engineer, location: Remote, mid, max 10 jobs.";
  }

  return "Understood. We are in chat mode. Upload your CV and ask me to start job search when you're ready.";
}

function createBootMessage(): ChatMessage {
  return {
    id: `boot-${Date.now()}-${Math.random()}`,
    role: "assistant",
    text: "Upload your CV and I will search matching jobs for you. You can also chat in English at any time.",
    ts: Date.now(),
  };
}

function doneMessage(runId: string, summary?: Record<string, any>) {
  if (!summary) return `Run ${runId} completed.`;
  const mode = summary?.dry_run ? "Dry Run (preview only, no real sending)" : "Live Send";
  const summaryErrors = Array.isArray(summary?.errors) ? summary.errors : [];
  const lastError = summaryErrors.length > 0 ? String(summaryErrors[summaryErrors.length - 1]) : "";
  const base = `Run ${runId} completed. Mode: ${mode}. Jobs: ${summary.jobs_found ?? 0}, Emails Found: ${summary.emails_found ?? 0}, Resumes: ${summary.resumes_tailored ?? summary.cvs_tailored ?? 0}, Emails Processed: ${summary.emails_processed ?? 0}.`;
  if (lastError) return `${base} Reason: ${lastError}`;
  return base;
}

function trimText(value: unknown, max = 900) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (text.length <= max) return text;
  return `${text.slice(0, max)}...`;
}

function formatTailorPreview(data: Record<string, any>) {
  const company = String(data?.company || "this company");
  const title = String(data?.job_title || "this role");
  const summary = trimText(data?.tailored_summary, 420) || "No summary generated.";
  const skills = Array.isArray(data?.skills_reordered) ? data.skills_reordered.slice(0, 6) : [];
  const keywords = Array.isArray(data?.keywords_matched) ? data.keywords_matched.slice(0, 8) : [];
  const score = Number(data?.match_score || 0);

  return [
    `Tailored CV draft is ready for ${company} (${title}).`,
    `Match score: ${score.toFixed(0)}%`,
    `Summary: ${summary}`,
    skills.length ? `Top skills: ${skills.join(", ")}` : "",
    keywords.length ? `Matched keywords: ${keywords.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function formatEmailPreview(data: Record<string, any>) {
  const company = String(data?.company || "this company");
  const title = String(data?.title || data?.job_title || "this role");
  const subject = trimText(data?.subject, 220) || "(no subject)";
  const body = trimText(data?.body, 950) || "(empty body)";

  return [
    `Email draft is ready for ${company} (${title}).`,
    `Subject: ${subject}`,
    "",
    body,
    "",
    "Reply with changes (for example: `add one line about React projects` or `remove salary line`).",
    "If this looks good, reply `ok send` and I will send approved emails.",
  ].join("\n");
}

export default function HomePage() {
  const streamRef = useRef<(() => void) | null>(null);
  const chatBottomRef = useRef<HTMLDivElement>(null);
  const tabDockRef = useRef<HTMLDivElement>(null);
  const bootstrapFetchKeyRef = useRef<string>("");
  const announcedStepIdsRef = useRef<Set<number>>(new Set());
  const emailDraftFocusJobIdRef = useRef<string>("");
  const [initialRunId, setInitialRunId] = useState("");

  const [runs, setRuns] = useState<RunItem[]>([]);
  const [activeRunId, setActiveRunId] = useState<string>("");
  const [activeRunStatus, setActiveRunStatus] = useState("idle");
  const [runPhase, setRunPhase] = useState<RunPhase>("idle");
  const [centerView, setCenterView] = useState<CenterView>("chat");
  const [steps, setSteps] = useState<Step[]>([]);
  const [statuses, setStatuses] = useState<Record<string, NodeStatus>>(EMPTY_STATUS);
  const [jobs, setJobs] = useState<any[]>([]);
  const [emails, setEmails] = useState<any[]>([]);
  const [summary, setSummary] = useState<Record<string, any> | null>(null);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [profile, setProfile] = useState<Record<string, any> | null>(null);
  const [busy, setBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);

  // Enhance CV standalone state
  const [enhanceCvMode, setEnhanceCvMode] = useState(false);
  const [enhanceCvFile, setEnhanceCvFile] = useState<File | null>(null);
  const [enhanceCvJds, setEnhanceCvJds] = useState<string[]>([""]);
  const [enhanceCvStep, setEnhanceCvStep] = useState<"input" | "results" | "format" | "enhanced">("input");
  const [enhanceCvJdResults, setEnhanceCvJdResults] = useState<any[]>([]);
  const [enhanceCvActiveJdIdx, setEnhanceCvActiveJdIdx] = useState<number>(0);
  const [enhanceCvFormat, setEnhanceCvFormat] = useState<"ats" | "europe">("ats");
  const [enhanceCvResult, setEnhanceCvResult] = useState<Record<string, any> | null>(null);
  const [enhanceCvBusy, setEnhanceCvBusy] = useState(false);
  const [enhanceCvChatInput, setEnhanceCvChatInput] = useState("");
  const [enhanceCvChatMessages, setEnhanceCvChatMessages] = useState<Array<{ role: string; text: string }>>([]);
  const [enhanceCvChatBusy, setEnhanceCvChatBusy] = useState(false);
  const [enhanceCvProfile, setEnhanceCvProfile] = useState<Record<string, any> | null>(null);
  const [enhanceCvDownloading, setEnhanceCvDownloading] = useState(false);
  const [enhanceCvTemplate, setEnhanceCvTemplate] = useState(1);

  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [prompt, setPrompt] = useState("");
  const defaultJobTitle = "Software Engineer";
  const defaultLocation = "Remote";
  const defaultExperienceLevel: ExperienceLevel = "Mid";
  const defaultMaxApplications = 10;
  const defaultRemoteOnly = true;
  const defaultDryRun = true;

  const [messages, setMessages] = useState<ChatMessage[]>([createBootMessage()]);
  const [rightView, setRightView] = useState<RightView>("trace");
  const [hoverPreviewView, setHoverPreviewView] = useState<RightView | null>(null);
  const [hoverPreviewLeft, setHoverPreviewLeft] = useState<number | null>(null);
  const [panelAnimMode, setPanelAnimMode] = useState<"drop" | "merge">("drop");
  const [panelAnimSeed, setPanelAnimSeed] = useState(0);
  const previewHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gmailMenuHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [gmailMenuOpen, setGmailMenuOpen] = useState(false);
  const [gmailActionBusy, setGmailActionBusy] = useState(false);
  const [intake, setIntake] = useState<IntakeState>({
    active: false,
    step: "role",
    data: {},
  });

  // CV-First Intake State
  const [cvIntakeState, setCvIntakeState] = useState<{
    active: boolean;
    step: "idle" | "parsing" | "asking_location" | "asking_title" | "asking_mode" | "searching" | "showing_jobs" | "starting_run";
    data: any;
    jobs: any[];
    selectedJobIds: Set<string>;
    runId?: string;
  }>({
    active: false,
    step: "idle",
    data: {},
    jobs: [],
    selectedJobIds: new Set(),
    runId: undefined,
  });

  const runInProgress = activeRunStatus === "running";
  const awaitingApproval = runPhase === "awaiting_cv_approval" || runPhase === "awaiting_email_approval";

  const traceSteps = useMemo(
    () => steps.filter((s) => !HIDDEN_TRACE_EVENTS.has(s.event_type)),
    [steps]
  );
  const renderedTraceSteps = useMemo(() => {
    if (runInProgress) return traceSteps;
    return traceSteps.map((step) => {
      const status = String(step.status || "").toLowerCase();
      if (status === "done" || status === "error") return step;
      const event = String(step.event_type || "").toUpperCase();
      const isErrorEvent =
        event.includes("ERROR") ||
        event.includes("FAILED") ||
        event.includes("NO_JOBS_FOUND");
      return { ...step, status: isErrorEvent ? "error" : "done" };
    });
  }, [runInProgress, traceSteps]);

  const handoffSteps = useMemo(
    () =>
      traceSteps
        .filter((s) => s.agent === "orchestrator" && ["RUN_STARTED", "AGENT_START", "AGENT_DONE", "RUN_FINISHED", "AGENT_ERROR"].includes(s.event_type))
        .slice(-12),
    [traceSteps]
  );
  const emailStatusCounts = useMemo(() => {
    const counts = { sent: 0, failed: 0, preview: 0 };
    for (const item of emails) {
      const status = String(item?.status || "preview").toLowerCase();
      if (status === "sent") counts.sent += 1;
      else if (status === "failed") counts.failed += 1;
      else counts.preview += 1;
    }
    return counts;
  }, [emails]);

  const displayStatuses = useMemo(() => {
    const next = { ...statuses };
    const runEnded = activeRunStatus === "done" || activeRunStatus === "failed";
    const jobsCount = Number(summary?.jobs_found ?? jobs.length ?? 0);
    const emailsFound = Number(summary?.emails_found ?? 0);
    const processedCount = Number(summary?.emails_processed ?? emails.length ?? 0);
    const summaryErrors = Array.isArray(summary?.errors) ? summary.errors : [];

    if (runEnded) {
      if (next.email_finder !== "error" && emailsFound > 0) next.email_finder = "done";
      if (next.email_finder === "idle" && jobsCount > 0) next.email_finder = "done";

      if (next.resume_tailor !== "error") {
        const resumeCount = Number(summary?.resumes_tailored ?? summary?.cvs_tailored ?? 0);
        if (resumeCount > 0) next.resume_tailor = "done";
      }
      if (next.email_sender !== "error" && processedCount > 0) next.email_sender = "done";

      const hasAgentError = Object.entries(next).some(
        ([agent, status]) => agent !== "orchestrator" && status === "error"
      );

      if (activeRunStatus === "failed" || summaryErrors.length > 0 || hasAgentError) {
        next.orchestrator = "error";
      } else if (next.orchestrator !== "error") {
        next.orchestrator = "done";
      }
    }

    return next;
  }, [activeRunStatus, emails.length, jobs.length, statuses, summary]);

  const clearPreviewHideTimer = useCallback(() => {
    if (previewHideTimerRef.current) {
      clearTimeout(previewHideTimerRef.current);
      previewHideTimerRef.current = null;
    }
  }, []);

  const hidePreviewSoon = useCallback(() => {
    clearPreviewHideTimer();
    previewHideTimerRef.current = setTimeout(() => {
      setHoverPreviewView(null);
      setHoverPreviewLeft(null);
      previewHideTimerRef.current = null;
    }, 120);
  }, [clearPreviewHideTimer]);

  const openPreviewForTab = useCallback((view: RightView, target?: HTMLElement | null) => {
    clearPreviewHideTimer();
    if (view === rightView) {
      setHoverPreviewView(null);
      setHoverPreviewLeft(null);
      return;
    }

    if (target && tabDockRef.current) {
      const dockRect = tabDockRef.current.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const previewHalfWidth = 150;
      const relativeCenter = targetRect.left - dockRect.left + targetRect.width / 2;
      const boundedCenter = Math.min(
        Math.max(relativeCenter, previewHalfWidth + 6),
        dockRect.width - previewHalfWidth - 6
      );
      setHoverPreviewLeft(boundedCenter);
    } else {
      setHoverPreviewLeft(null);
    }

    setHoverPreviewView(view);
  }, [clearPreviewHideTimer, rightView]);

  const activateRightView = useCallback((view: RightView) => {
    clearPreviewHideTimer();
    if (view === rightView && hoverPreviewView !== view) {
      setHoverPreviewView(null);
      setHoverPreviewLeft(null);
      return;
    }
    const fromPreview = hoverPreviewView === view;
    setPanelAnimMode(fromPreview ? "merge" : "drop");
    setPanelAnimSeed((prev) => prev + 1);
    setHoverPreviewView(null);
    setHoverPreviewLeft(null);
    setRightView(view);
  }, [clearPreviewHideTimer, hoverPreviewView, rightView]);

  const addMessage = useCallback((role: "assistant" | "user", text: string) => {
    setMessages((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, role, text, ts: Date.now() }]);
  }, []);

  const clearGmailMenuHideTimer = useCallback(() => {
    if (gmailMenuHideTimerRef.current) {
      clearTimeout(gmailMenuHideTimerRef.current);
      gmailMenuHideTimerRef.current = null;
    }
  }, []);

  const hideGmailMenuSoon = useCallback(() => {
    clearGmailMenuHideTimer();
    gmailMenuHideTimerRef.current = setTimeout(() => {
      setGmailMenuOpen(false);
      gmailMenuHideTimerRef.current = null;
    }, 120);
  }, [clearGmailMenuHideTimer]);

  const openGmailMenu = useCallback(() => {
    clearGmailMenuHideTimer();
    if (gmailConnected) setGmailMenuOpen(true);
  }, [clearGmailMenuHideTimer, gmailConnected]);

  const handleGmailConnect = useCallback(async () => {
    if (gmailConnected) {
      setGmailMenuOpen(true);
      return;
    }
    try {
      const res = await getGmailAuthUrl();
      if (res?.auth_url) {
        window.location.href = res.auth_url;
        return;
      }
      addMessage("assistant", "Could not generate the Gmail auth URL. Please try again.");
    } catch {
      addMessage("assistant", "Could not start Gmail connect. Please try again.");
    }
  }, [addMessage, gmailConnected]);

  const handleGmailDisconnect = useCallback(async () => {
    if (!gmailConnected || gmailActionBusy) return;
    setGmailActionBusy(true);
    try {
      await disconnectGmail();
      setGmailConnected(false);
      setGmailMenuOpen(false);
      addMessage("assistant", "Gmail disconnected.");
    } catch {
      addMessage("assistant", "Gmail disconnect failed.");
    } finally {
      setGmailActionBusy(false);
    }
  }, [addMessage, gmailActionBusy, gmailConnected]);

  const closeStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current();
      streamRef.current = null;
    }
  }, []);

  const resetWorkspace = useCallback(() => {
    closeStream();
    clearPreviewHideTimer();
    clearGmailMenuHideTimer();
    announcedStepIdsRef.current = new Set();
    emailDraftFocusJobIdRef.current = "";
    setActiveRunId("");
    setActiveRunStatus("idle");
    setRunPhase("idle");
    setCenterView("chat");
    setSteps([]);
    setStatuses(EMPTY_STATUS);
    setJobs([]);
    setEmails([]);
    setSummary(null);
    setPrompt("");
    setResumeFile(null);
    setRightView("trace");
    setHoverPreviewView(null);
    setHoverPreviewLeft(null);
    setPanelAnimMode("drop");
    setPanelAnimSeed((prev) => prev + 1);
    setGmailMenuOpen(false);
    setMessages([createBootMessage()]);
    setIntake({ active: false, step: "role", data: {} });
    setCvIntakeState({ active: false, step: "idle", data: {}, jobs: [], selectedJobIds: new Set(), runId: undefined });
    setEnhanceCvMode(false);
    setEnhanceCvResult(null);
  }, [clearGmailMenuHideTimer, clearPreviewHideTimer, closeStream]);

  const refreshRuns = useCallback(async () => {
    try {
      const res = await getRuns();
      const list: RunItem[] = Array.isArray(res?.runs) ? res.runs : [];
      setRuns(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const announceProgressStep = useCallback((step: Step) => {
    const event = String(step.event_type || "").toUpperCase();
    const data = (step.data || {}) as Record<string, any>;
    const company = String(data.company || "the company");

    if (step.agent === "orchestrator" && event === "AGENT_START") {
      const agent = String(data.agent || "");
      if (agent === "email_finder") {
        addMessage("assistant", "Email finding has started. I will post live updates for each company.");
      } else if (agent === "resume_tailor") {
        addMessage("assistant", "Email finding is done. I am now tailoring CV content for selected jobs.");
      } else if (agent === "email_sender") {
        addMessage("assistant", "Sending has started. I will confirm each email status here.");
      }
      return;
    }

    if (step.agent === "orchestrator" && event === "AWAITING_EMAIL_APPROVAL") {
      addMessage(
        "assistant",
        "Email drafts are ready. Reply `ok send` to continue, or send edit instructions and I will update the draft in chat.",
      );
      return;
    }

    if (step.agent === "email_finder" && event === "FINDING_EMAIL") {
      addMessage("assistant", `Finding contact email for ${company}...`);
      return;
    }
    if (step.agent === "email_finder" && event === "EMAIL_TIMEOUT") {
      const attempt = Number(data.attempt || 1);
      const maxAttempts = Number(data.max_attempts || 2);
      addMessage("assistant", `Email search timed out for ${company} on attempt ${attempt}/${maxAttempts}.`);
      return;
    }
    if (step.agent === "email_finder" && event === "EMAIL_RETRYING") {
      const attempt = Number(data.attempt || 1);
      const nextAttempt = Number(data.next_attempt || attempt + 1);
      addMessage("assistant", `First attempt did not succeed for ${company}. Retrying now (${nextAttempt}/2).`);
      return;
    }
    if (step.agent === "email_finder" && event === "EMAIL_FOUND") {
      const email = String(data.email || "");
      const attempts = Number(data.attempts_used || 1);
      addMessage("assistant", `Email found for ${company}: ${email}. (attempt ${attempts})`);
      return;
    }
    if (step.agent === "email_finder" && event === "EMAIL_NOT_FOUND") {
      addMessage("assistant", `I could not find a verified email for ${company} after retry. Continuing with remaining jobs.`);
      return;
    }

    if (step.agent === "resume_tailor" && event === "TAILORING") {
      const jobId = String(data.job_id || "");
      addMessage("assistant", `Now tailoring CV content${jobId ? ` for job ${jobId}` : ""}...`);
      return;
    }
    if (step.agent === "resume_tailor" && event === "TAILOR_PREVIEW") {
      addMessage("assistant", formatTailorPreview(data));
      return;
    }

    if (step.agent === "email_sender" && event === "DRAFTING_EMAIL") {
      addMessage("assistant", `Drafting application email for ${company}...`);
      return;
    }
    if (step.agent === "email_sender" && event === "EMAIL_PREVIEW") {
      const focusJobId = String(data.job_id || "");
      if (focusJobId) emailDraftFocusJobIdRef.current = focusJobId;
      addMessage("assistant", formatEmailPreview(data));
      return;
    }
    if (step.agent === "email_sender" && event === "EMAIL_SENT") {
      const recipient = String(data.recipient || data.to || "");
      addMessage("assistant", recipient ? `Email sent to ${recipient}.` : "Email sent.");
      return;
    }
    if (step.agent === "email_sender" && event === "EMAIL_FAILED") {
      const recipient = String(data.recipient || data.to || "");
      addMessage("assistant", recipient ? `Email failed for ${recipient}.` : "One email failed to send.");
    }
  }, [addMessage]);

  const applyStep = useCallback((step: Step) => {
    const stepId = typeof step.id === "number" ? step.id : undefined;
    const shouldAnnounce = stepId ? !announcedStepIdsRef.current.has(stepId) : true;
    if (stepId) announcedStepIdsRef.current.add(stepId);

    setSteps((prev) => (step.id && prev.some((s) => s.id === step.id) ? prev : [...prev, step]));

    const stepStatus = String(step.status || "").toLowerCase();
    if (step.agent in EMPTY_STATUS && step.agent !== "orchestrator") {
      const agentKey = step.agent;
      if (stepStatus === "error") {
        setStatuses((prev) => ({ ...prev, [agentKey]: "error" }));
      } else if (stepStatus === "running") {
        setStatuses((prev) => (prev[agentKey] === "idle" ? { ...prev, [agentKey]: "active" } : prev));
      }
    }

    if (step.agent === "orchestrator" && step.event_type === "RUN_STARTED") {
      setActiveRunStatus("running");
      setRunPhase("phase1");
      setStatuses((prev) => ({ ...prev, orchestrator: "active" }));
    }
    if (step.agent === "orchestrator" && step.event_type === "RUN_FINISHED") {
      setActiveRunStatus("done");
      setRunPhase("done");
      setCenterView("chat");
      setStatuses((prev) => ({ ...prev, orchestrator: "done" }));
    }
    if (step.agent === "orchestrator" && step.event_type === "RUN_CRASHED") {
      setActiveRunStatus("failed");
      setCenterView("chat");
      setStatuses((prev) => ({ ...prev, orchestrator: "error" }));
    }
    // Phase transitions
    if (step.agent === "orchestrator" && step.event_type === "AWAITING_CV_APPROVAL") {
      setActiveRunStatus("awaiting_cv_approval");
      setRunPhase("awaiting_cv_approval");
      setCenterView("cv_review");
    }
    if (step.agent === "orchestrator" && step.event_type === "AWAITING_JOB_SELECTION") {
      setActiveRunStatus("awaiting_job_selection");
      setRunPhase("awaiting_job_selection");
      setCenterView("chat");
      setStatuses((prev) => ({ ...prev, orchestrator: "active", job_search: "done" }));
    }
    if (step.agent === "orchestrator" && step.event_type === "AWAITING_EMAIL_APPROVAL") {
      setActiveRunStatus("awaiting_email_approval");
      setRunPhase("awaiting_email_approval");
      setCenterView("email_review");
    }
    if (step.agent === "orchestrator" && step.event_type === "PHASE2_STARTED") {
      setActiveRunStatus("running");
      setRunPhase("phase2");
      setCenterView("chat");
    }
    if (step.agent === "orchestrator" && step.event_type === "PHASE3_STARTED") {
      setActiveRunStatus("running");
      setRunPhase("phase3");
      setCenterView("chat");
    }
    if (step.agent === "orchestrator" && step.event_type === "AGENT_START") {
      const key = String(step.data?.agent || "");
      setStatuses((prev) => ({ ...prev, [key]: "active" }));
    }
    if (step.agent === "orchestrator" && step.event_type === "AGENT_DONE") {
      const key = String(step.data?.agent || "");
      setStatuses((prev) => ({ ...prev, [key]: "done" }));
    }
    if (step.agent === "orchestrator" && step.event_type === "AGENT_ERROR") {
      const key = String(step.data?.agent || "");
      setStatuses((prev) => ({ ...prev, [key]: "error" }));
    }

    if (step.event_type === "JOB_FOUND") {
      setJobs((prev) => (prev.some((j) => j.title === step.data?.title && j.company === step.data?.company) ? prev : [...prev, { ...step.data, relevance_score: 0 }]));
    }
    if (step.event_type === "EMAIL_PREVIEW") {
      const focusJobId = String(step.data?.job_id || "");
      if (focusJobId) emailDraftFocusJobIdRef.current = focusJobId;
      setEmails((prev) => {
        const idx = prev.findIndex((e) => e.job_id === step.data?.job_id);
        if (idx < 0) return [...prev, step.data];
        const next = [...prev];
        next[idx] = { ...next[idx], ...step.data };
        return next;
      });
    }
    if (step.event_type === "EMAIL_SENT" || step.event_type === "EMAIL_FAILED") {
      const nextStatus = step.event_type === "EMAIL_SENT" ? "sent" : "failed";
      setEmails((prev) => prev.map((e) => (e.job_id === step.data?.job_id ? { ...e, status: nextStatus } : e)));
    }
    if (shouldAnnounce) {
      announceProgressStep(step);
    }
  }, [announceProgressStep]);

  const loadSession = useCallback(async (runId: string, announce: boolean) => {
    closeStream();
    setActiveRunId(runId);
    try {
      const [run, stepRes] = await Promise.all([getRun(runId), getRunSteps(runId)]);
      const loadedSteps: Step[] = Array.isArray(stepRes?.steps) ? stepRes.steps : [];
      announcedStepIdsRef.current = new Set(
        loadedSteps
          .map((s) => (typeof s.id === "number" ? s.id : undefined))
          .filter((id): id is number => typeof id === "number")
      );
      setSteps(loadedSteps);
      setActiveRunStatus(run.status || "idle");
      const phase = run.phase || "idle";
      setRunPhase(phase as RunPhase);
      setStatuses(deriveStatuses(loadedSteps, run.status || "idle"));
      setSummary(run.summary || null);
      setJobs(Array.isArray(run.jobs) ? run.jobs : []);
      setEmails(
        Array.isArray(run.emails)
          ? run.emails.map((e: any) => ({ job_id: e.job_id, to: e.recipient, subject: e.subject, body: e.body, status: e.status }))
          : []
      );
      emailDraftFocusJobIdRef.current = "";

      if (phase === "awaiting_email_approval") {
        try {
          const draftsRes = await getRunEmailDrafts(runId);
          const drafts = Array.isArray(draftsRes?.emails) ? draftsRes.emails : [];
          if (drafts.length > 0) {
            setEmails(
              drafts.map((e: any) => ({
                job_id: e.job_id,
                to: e.recipient,
                subject: e.subject,
                body: e.body,
                status: e.status || "pending",
                company: e.company,
                job_title: e.job_title,
              }))
            );
            const pending = drafts.find((e: any) => String(e.status || "").toLowerCase() === "pending");
            emailDraftFocusJobIdRef.current = String((pending || drafts[0])?.job_id || "");
          }
        } catch {
          // Keep existing behavior if drafts endpoint fails.
        }
      }
      if (phase === "awaiting_job_selection" && Array.isArray(run.jobs) && run.jobs.length > 0) {
        setCvIntakeState({
          active: true,
          step: "showing_jobs",
          data: {
            profile: run.user_profile || profile || {},
            jobTitle: run.preferences?.job_title || defaultJobTitle,
            location: run.preferences?.location || defaultLocation,
            remoteOnly: Boolean(run.preferences?.remote_only ?? defaultRemoteOnly),
            dryRun: Boolean(run.summary?.dry_run ?? defaultDryRun),
            skills: Array.isArray(run.user_profile?.skills) ? run.user_profile.skills : [],
          },
          jobs: run.jobs,
          selectedJobIds: new Set(),
          runId,
        });
      } else {
        setCvIntakeState((prev) => (
          prev.runId && prev.runId !== runId
            ? { active: false, step: "idle", data: {}, jobs: [], selectedJobIds: new Set(), runId: undefined }
            : prev
        ));
      }
      // Auto-show review panels based on phase
      if (phase === "awaiting_cv_approval") {
        setCenterView("cv_review");
      } else if (phase === "awaiting_email_approval") {
        setCenterView("email_review");
      } else {
        setCenterView("chat");
      }
      if (announce) addMessage("assistant", `Session loaded: ${runId}`);
      if (!["done", "failed"].includes(run.status)) {
        streamRef.current = subscribeToRun(
          runId,
          (step: Step) => applyStep(step),
          async (complete: any) => {
            let finalSummary = complete.summary || {};
            setActiveRunStatus(complete.status || "done");
            setStatuses((prev) => ({ ...prev, orchestrator: complete.status === "failed" ? "error" : "done" }));
            try {
              const detail = await getRun(runId);
              finalSummary = detail?.summary || finalSummary;
              setJobs(Array.isArray(detail.jobs) ? detail.jobs : []);
              setEmails(
                Array.isArray(detail.emails)
                  ? detail.emails.map((e: any) => ({ job_id: e.job_id, to: e.recipient, subject: e.subject, body: e.body, status: e.status }))
                  : []
              );
            } catch { }
            setSummary(finalSummary || null);
            addMessage("assistant", doneMessage(runId, finalSummary || {}));
            await refreshRuns();
            closeStream();
          }
        );
      }
    } catch {
      addMessage("assistant", `Session ${runId} load failed.`);
    }
  }, [
    addMessage,
    applyStep,
    closeStream,
    defaultJobTitle,
    defaultDryRun,
    defaultLocation,
    defaultRemoteOnly,
    profile,
    refreshRuns,
  ]);

  const startHuntFlow = useCallback(async (inputText?: string) => {
    if (busy || runInProgress) return;
    setBusy(true);
    try {
      const commandText = inputText ?? prompt;
      const parsed = parsePrompt(commandText);
      const finalJobTitle = parsed.jobTitle ?? defaultJobTitle;
      const finalLocation = parsed.location ?? defaultLocation;
      const finalExperience = parsed.experienceLevel ?? defaultExperienceLevel;
      const finalMax = parsed.maxApplications ?? defaultMaxApplications;
      const finalRemote = parsed.remoteOnly ?? defaultRemoteOnly;
      const finalDryRun = parsed.dryRun ?? defaultDryRun;
      addMessage("user", commandText.trim() || `Start ${finalJobTitle} run in ${finalLocation}`);

      if (!finalDryRun && !gmailConnected) {
        addMessage("assistant", "Live send is selected, but Gmail is not connected. Connect Gmail first or switch to Preview mode.");
        setBusy(false);
        return;
      }

      const prefs = {
        job_title: finalJobTitle,
        location: finalLocation,
        remote_only: finalRemote,
        experience_level: finalExperience,
        employment_type: ["Full-time"],
        max_applications: Math.max(1, Math.min(20, finalMax)),
        sources: ["linkedin"],
        source_mode: "linkedin_only",
        linkedin_only: true,
      };

      if (resumeFile) {
        const form = new FormData();
        form.append("resume", resumeFile);
        form.append("preferences", JSON.stringify(prefs));
        const parsedProfile = await uploadProfile(form);
        if (parsedProfile?.profile) setProfile(parsedProfile.profile);
      } else {
        const existing = await getProfile();
        if (!existing?.profile?.raw_text) {
          addMessage("assistant", "Resume context is missing. Please upload your CV first.");
          setBusy(false);
          return;
        }
        setProfile(existing.profile);
      }

      const run = await startRun(prefs, finalDryRun);
      if (!run?.run_id) {
        addMessage("assistant", `Run start failed${run?.detail ? `: ${run.detail}` : "."}`);
        setBusy(false);
        return;
      }
      const runId = String(run.run_id);
      setPrompt("");
      setSteps([]);
      setJobs([]);
      setEmails([]);
      setSummary(null);
      announcedStepIdsRef.current = new Set();
      emailDraftFocusJobIdRef.current = "";
      setActiveRunId(runId);
      setActiveRunStatus("running");
      setStatuses({ ...EMPTY_STATUS, orchestrator: "active" });
      addMessage("assistant", `Run started: ${runId}`);
      await refreshRuns();
      closeStream();
      streamRef.current = subscribeToRun(
        runId,
        (step: Step) => applyStep(step),
        async (complete: any) => {
          let finalSummary = complete.summary || {};
          setActiveRunStatus(complete.status || "done");
          setStatuses((prev) => ({ ...prev, orchestrator: complete.status === "failed" ? "error" : "done" }));
          try {
            const detail = await getRun(runId);
            finalSummary = detail?.summary || finalSummary;
            setJobs(Array.isArray(detail.jobs) ? detail.jobs : []);
            setEmails(Array.isArray(detail.emails) ? detail.emails.map((e: any) => ({ job_id: e.job_id, to: e.recipient, subject: e.subject, body: e.body, status: e.status })) : []);
          } catch { }
          setSummary(finalSummary || null);
          addMessage("assistant", doneMessage(runId, finalSummary || {}));
          await refreshRuns();
          closeStream();
        }
      );
    } catch (error) {
      addMessage("assistant", `Failed: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  }, [addMessage, applyStep, busy, closeStream, prompt, refreshRuns, resumeFile, runInProgress]);

  const startGuidedIntake = useCallback(() => {
    setIntake({
      active: true,
      step: "role",
      data: {},
    });
    addMessage("assistant", "1) Which role do you want to target?");
  }, [addMessage]);

  const handleIntakeAnswer = useCallback(async (text: string) => {
    const answer = text.trim();
    if (!answer) return;

    const baseData = { ...intake.data };
    const defaults = {
      jobTitle: defaultJobTitle,
      location: defaultLocation,
      experienceLevel: defaultExperienceLevel,
      maxApplications: defaultMaxApplications,
      remoteOnly: defaultRemoteOnly,
      dryRun: defaultDryRun,
    };

    if (intake.step === "role") {
      baseData.jobTitle = answer;
      setIntake({ active: true, step: "location", data: baseData });
      addMessage("assistant", "2) What location should I use? (Remote / city name)");
      return;
    }

    if (intake.step === "location") {
      baseData.location = normalizeLocation(answer) || answer;
      setIntake({ active: true, step: "work_mode", data: baseData });
      addMessage("assistant", "3) What work mode do you prefer? `remote`, `onsite`, or `hybrid`");
      return;
    }

    if (intake.step === "work_mode") {
      const parsedMode = parseWorkMode(answer);
      if (parsedMode === null) {
        addMessage("assistant", "Work mode was not clear. Please choose `remote`, `onsite`, or `hybrid`.");
        return;
      }
      baseData.remoteOnly = parsedMode;
      setIntake({ active: true, step: "experience", data: baseData });
      addMessage("assistant", "4) Experience level? `Entry`, `Mid`, `Senior`, or `Lead`");
      return;
    }

    if (intake.step === "experience") {
      const parsedExperience = parseExperienceLevel(answer);
      if (!parsedExperience) {
        addMessage("assistant", "I could not detect the experience level. Please choose `Entry`, `Mid`, `Senior`, or `Lead`.");
        return;
      }
      baseData.experienceLevel = parsedExperience;
      setIntake({ active: true, step: "max_applications", data: baseData });
      addMessage("assistant", "5) How many applications should I run? (1-20)");
      return;
    }

    if (intake.step === "max_applications") {
      const parsedMax = parseMaxApplications(answer);
      if (!parsedMax) {
        addMessage("assistant", "Please send a number between 1 and 20 for max applications.");
        return;
      }
      baseData.maxApplications = parsedMax;
      setIntake({ active: true, step: "dry_run", data: baseData });
      addMessage("assistant", "6) Should I send real emails? (`yes` = Live Send, `no` = Preview/Dry Run)");
      return;
    }

    if (intake.step === "dry_run") {
      if (isAffirmative(answer)) {
        baseData.dryRun = false;
      } else if (isNegative(answer)) {
        baseData.dryRun = true;
      } else {
        addMessage("assistant", "For this step, please reply with `yes` or `no`.");
        return;
      }

      setIntake({ active: true, step: "resume", data: baseData });
      const hasResumeContext = Boolean(resumeFile || profile?.raw_text);
      if (hasResumeContext) {
        addMessage("assistant", "7) A saved CV is available. Upload a new CV if needed, or click `Use Saved CV`.");
      } else {
        addMessage("assistant", "7) Click the upload box below and select your CV (PDF/DOCX).");
      }
      return;
    }

    if (intake.step === "resume") {
      const hasResumeContext = Boolean(resumeFile || profile?.raw_text);
      if (!hasResumeContext && answer.toLowerCase() !== "done") {
        addMessage("assistant", "No CV detected yet. Please use the upload box below.");
        return;
      }
      const summaryText = intakeSummary(baseData, defaults);
      setIntake({ active: true, step: "confirm", data: baseData });
      addMessage("assistant", `CV received. Configuration is ready:\n${summaryText}\nShould I start? (yes/no)`);
      return;
    }

    if (intake.step === "confirm") {
      if (isNegative(answer)) {
        setIntake({ active: false, step: "role", data: {} });
        addMessage("assistant", "Okay, cancelled. Start again anytime by typing `start job search`.");
        return;
      }
      if (!isAffirmative(answer)) {
        addMessage("assistant", "Please reply with `yes` or `no`.");
        return;
      }

      const commandText = buildIntakeCommand(baseData, defaults);
      setIntake({ active: false, step: "role", data: {} });
      await startHuntFlow(commandText);
    }
  }, [
    addMessage,
    defaultDryRun,
    defaultExperienceLevel,
    defaultJobTitle,
    defaultLocation,
    defaultMaxApplications,
    defaultRemoteOnly,
    intake.data,
    intake.step,
    profile?.raw_text,
    resumeFile,
    startHuntFlow,
  ]);

  const handleCvIntakeAnswer = useCallback(async (text: string) => {
    const answer = text.trim();
    if (!answer) return;

    if (cvIntakeState.step === "asking_location") {
      const loc = normalizeLocation(answer) || answer;
      const remote = /\bremote\b/i.test(loc) || /\bremote\b/i.test(answer) ? true : defaultRemoteOnly;

      setCvIntakeState(prev => ({
        ...prev,
        step: "asking_title",
        data: { ...prev.data, location: loc, remoteOnly: remote }
      }));

      const suggestedTitle = cvIntakeState.data.suggested_title || "Software Engineer";
      addMessage("assistant", `Got it. Should I search for **${suggestedTitle}** roles, or do you want a different title? (Reply with "yes" or type a new title)`);
      return;
    }

    if (cvIntakeState.step === "asking_title") {
      let finalTitle = cvIntakeState.data.suggested_title || "Software Engineer";
      if (!isAffirmative(answer)) {
        finalTitle = answer;
      }

      setCvIntakeState(prev => ({
        ...prev,
        step: "asking_mode",
        data: { ...prev.data, jobTitle: finalTitle }
      }));
      addMessage("assistant", "Great. Choose a mode: `Live Send` or `Preview (Dry Run)`.");
      return;
    }

    if (cvIntakeState.step === "asking_mode") {
      let intakeDryRun: boolean | null = null;
      if (/\b(live|real|send)\b/i.test(answer) || /^(yes|y|haan|han|ha)$/i.test(answer)) {
        intakeDryRun = false;
      } else if (/\b(preview|dry|test)\b/i.test(answer) || /^(no|n|nahi|nahin)$/i.test(answer)) {
        intakeDryRun = true;
      }
      if (intakeDryRun === null) {
        addMessage("assistant", "Mode was not clear. Please choose either `Live Send` or `Preview`.");
        return;
      }

      const finalTitle = cvIntakeState.data.jobTitle || cvIntakeState.data.suggested_title || "Software Engineer";

      setCvIntakeState(prev => ({
        ...prev,
        step: "searching",
        data: { ...prev.data, dryRun: intakeDryRun }
      }));

      addMessage("assistant", `Mode set: **${intakeDryRun ? "Preview (Dry Run)" : "Live Send"}**. I am now searching for **${finalTitle}** jobs in **${cvIntakeState.data.location}**. This can take about a minute.`);

      try {
        setChatBusy(true);
        const prefs = {
          job_title: finalTitle,
          location: cvIntakeState.data.location || defaultLocation,
          remote_only: Boolean(cvIntakeState.data.remoteOnly ?? defaultRemoteOnly),
          experience_level: defaultExperienceLevel,
          employment_type: ["Full-time"],
          max_applications: defaultMaxApplications,
          sources: ["linkedin"],
          source_mode: "linkedin_only",
          linkedin_only: true,
        };

        const createRunRes = await cvIntakeCreateRun({
          profile: cvIntakeState.data.profile || profile || {},
          preferences: prefs,
          dry_run: intakeDryRun,
        });
        const runId = String(createRunRes?.run_id || "");
        if (!runId) throw new Error("Unable to create CV intake run");

        announcedStepIdsRef.current = new Set();
        emailDraftFocusJobIdRef.current = "";
        setActiveRunId(runId);
        setActiveRunStatus("running");
        setRunPhase("phase1");
        setRightView("trace");
        setSteps([]);
        setJobs([]);
        setEmails([]);
        setSummary({
          dry_run: intakeDryRun,
          intake_stage: "job_search",
          jobs_found: 0,
          emails_found: 0,
          cvs_tailored: 0,
        });
        setStatuses({ ...EMPTY_STATUS, orchestrator: "active", job_search: "active" });
        await refreshRuns();
        closeStream();

        streamRef.current = subscribeToRun(
          runId,
          (step: Step) => applyStep(step),
          async (complete: any) => {
            let finalSummary = complete.summary || {};
            setActiveRunStatus(complete.status || "done");
            setStatuses((prev) => ({ ...prev, orchestrator: complete.status === "failed" ? "error" : "done" }));
            try {
              const detail = await getRun(runId);
              finalSummary = detail?.summary || finalSummary;
              setJobs(Array.isArray(detail.jobs) ? detail.jobs : []);
              setEmails(Array.isArray(detail.emails) ? detail.emails.map((e: any) => ({ job_id: e.job_id, to: e.recipient, subject: e.subject, body: e.body, status: e.status })) : []);
            } catch { }
            setSummary(finalSummary || null);
            addMessage("assistant", doneMessage(runId, finalSummary || {}));
            await refreshRuns();
            closeStream();
          }
        );

        const searchRes = await cvIntakeSearchJobs({
          run_id: runId,
          job_title: finalTitle,
          location: cvIntakeState.data.location,
          remote_only: cvIntakeState.data.remoteOnly,
          skills: cvIntakeState.data.skills || [],
          profile_data: cvIntakeState.data.profile,
          max_results: 15
        });

        if (searchRes.error || !searchRes.jobs || searchRes.jobs.length === 0) {
          addMessage("assistant", `Sorry, no matching jobs were found. Reason: ${searchRes.error || "No matches"}.`);
          setStatuses({ ...EMPTY_STATUS, orchestrator: "error", job_search: "error" });
          setActiveRunStatus(searchRes?.status || "failed");
          setCvIntakeState({ active: false, step: "idle", data: {}, jobs: [], selectedJobIds: new Set(), runId: undefined });
        } else {
          setJobs(searchRes.jobs);
          setStatuses((prev) => ({ ...prev, job_search: "done" }));
          setActiveRunStatus("awaiting_job_selection");
          setRunPhase("awaiting_job_selection");
          try {
            const detail = await getRun(runId);
            setSummary(detail.summary || null);
          } catch { }
          await refreshRuns();
          setCvIntakeState(prev => ({
            ...prev,
            step: "showing_jobs",
            jobs: searchRes.jobs,
            selectedJobIds: new Set(),
            runId,
          }));
          addMessage("assistant", `Great! I found top ${searchRes.jobs.length} jobs that match your CV (see the match score badges). Select jobs, then choose Preview (Dry Run) or Live Send.`);
        }
      } catch (err) {
        addMessage("assistant", `Error searching jobs: ${String(err)}`);
        setStatuses({ ...EMPTY_STATUS, orchestrator: "error", job_search: "error" });
        setActiveRunStatus("failed");
        setCvIntakeState({ active: false, step: "idle", data: {}, jobs: [], selectedJobIds: new Set(), runId: undefined });
      } finally {
        setChatBusy(false);
      }
      return;
    }

  }, [
    addMessage,
    applyStep,
    closeStream,
    cvIntakeState.step,
    cvIntakeState.data,
    defaultDryRun,
    defaultExperienceLevel,
    defaultLocation,
    defaultMaxApplications,
    defaultRemoteOnly,
    profile,
    refreshRuns,
  ]);

  const handleComposerSubmit = useCallback(async () => {
    const text = prompt.trim();
    if (!text) return;

    if (runPhase === "awaiting_cv_approval" && /^(ok|okay|yes|continue|next)$/i.test(text)) {
      setPrompt("");
      setCenterView("cv_review");
      addMessage("assistant", "CV Review is open. Approve or reject each CV, then click `Approve All & Continue`.");
      return;
    }
    if (runPhase === "awaiting_email_approval") {
      setPrompt("");
      addMessage("user", text);

      if (/^(open|show)\s+(email\s+)?(review|drafts?)$/i.test(text)) {
        setCenterView("email_review");
        addMessage("assistant", "Email Review is open. Approve/reject drafts there, or reply here with edits.");
        return;
      }

      const isSendConfirmation =
        /^(ok|okay|yes|continue|next|send|go)$/i.test(text) || /\bok\s*send\b/i.test(text);

      if (isSendConfirmation) {
        if (!activeRunId) {
          addMessage("assistant", "Run context is missing. Please reload this session and try again.");
          return;
        }
        setChatBusy(true);
        try {
          const res = await approveAllEmails(activeRunId);
          if (String(res?.status || "").toLowerCase() === "phase3_started") {
            setCenterView("chat");
            setActiveRunStatus("running");
            setRunPhase("phase3");
            addMessage("assistant", "Approved. Sending has started now. I will post live send updates here.");
          } else {
            addMessage("assistant", String(res?.message || "No approved emails were available to send."));
          }
          await refreshRuns();
        } catch (err) {
          addMessage("assistant", `Could not start sending from chat: ${String(err)}. You can use Email Review panel.`);
          setCenterView("email_review");
        } finally {
          setChatBusy(false);
        }
        return;
      }

      if (!activeRunId) {
        addMessage("assistant", "Run context is missing. Please reload this session.");
        return;
      }

      setChatBusy(true);
      try {
        const draftsRes = await getRunEmailDrafts(activeRunId);
        const drafts = Array.isArray(draftsRes?.emails) ? draftsRes.emails : [];
        if (!drafts.length) {
          addMessage("assistant", "No email drafts are available right now.");
          return;
        }

        const focusJobId = emailDraftFocusJobIdRef.current;
        const target =
          drafts.find((d: any) => String(d.status || "").toLowerCase() === "pending" && String(d.job_id) === focusJobId) ||
          drafts.find((d: any) => String(d.status || "").toLowerCase() === "pending") ||
          drafts.find((d: any) => String(d.job_id) === focusJobId) ||
          drafts[0];

        const targetJobId = String(target?.job_id || "");
        if (!targetJobId) {
          addMessage("assistant", "I could not identify the target draft. Please open Email Review.");
          return;
        }

        const currentSubject = String(target?.subject || target?.original_subject || "");
        const currentBody = String(target?.body || target?.original_body || "");
        const jobTitle = String(target?.job_title || "");
        const company = String(target?.company || "");

        const edited = await chatEmail(
          activeRunId,
          targetJobId,
          text,
          currentSubject,
          currentBody,
          jobTitle,
          company,
        );

        const nextSubject = String(edited?.subject || currentSubject);
        const nextBody = String(edited?.body || currentBody);
        emailDraftFocusJobIdRef.current = targetJobId;

        setEmails((prev) => {
          const idx = prev.findIndex((e) => String(e.job_id) === targetJobId);
          const nextEntry = {
            job_id: targetJobId,
            to: String(target?.recipient || target?.to || ""),
            subject: nextSubject,
            body: nextBody,
            status: String(target?.status || "pending"),
            company,
            job_title: jobTitle,
          };
          if (idx < 0) return [...prev, nextEntry];
          const cloned = [...prev];
          cloned[idx] = { ...cloned[idx], ...nextEntry };
          return cloned;
        });

        addMessage(
          "assistant",
          [
            String(edited?.reply || "Draft updated."),
            "",
            `Draft for ${company || "this company"} (${jobTitle || "role"}):`,
            `Subject: ${nextSubject || "(no subject)"}`,
            "",
            trimText(nextBody, 950) || "(empty body)",
            "",
            "If this is good, reply `ok send`.",
            "You can also send another edit instruction.",
          ].join("\n"),
        );
      } catch (err) {
        addMessage("assistant", `Could not update draft from chat: ${String(err)}.`);
      } finally {
        setChatBusy(false);
      }
      return;
    }

    if (runInProgress) {
      addMessage("assistant", "A run is currently in progress. You can send a new message after it completes.");
      return;
    }

    setPrompt("");

    if (intake.active) {
      addMessage("user", text);
      await handleIntakeAnswer(text);
      return;
    }

    if (cvIntakeState.active && cvIntakeState.step !== "showing_jobs") {
      addMessage("user", text);
      await handleCvIntakeAnswer(text);
      return;
    }

    addMessage("user", text);
    setChatBusy(true);
    try {
      const history = [
        ...messages.slice(-7).map((m) => ({ role: m.role, text: m.text })),
        { role: "user", text },
      ];
      const response = await chatWithAssistant(text, history);
      const reply = typeof response?.reply === "string" && response.reply.trim() ? response.reply.trim() : buildChatReply(text);
      addMessage("assistant", reply);

      const action = String(response?.action || "none").toLowerCase();

      if (action === "start_cv_intake") {
        if (busy) {
          addMessage("assistant", "A run is already in progress. Please wait for it to finish.");
          return;
        }
        addMessage("assistant", "For a new job hunt, please upload your CV first using the `+` button on the left of the input box. I will parse it and find matching jobs automatically.");
        return;
      }

      if (action === "start_job_intake") {
        if (busy) {
          addMessage("assistant", "A run is already in progress. Please wait for it to finish.");
          return;
        }
        startGuidedIntake();
      }
    } catch {
      if (shouldStartRunRequest(text)) {
        if (busy) {
          addMessage("assistant", "A run is already in progress. Please wait for it to finish.");
          return;
        }
        addMessage("assistant", "Great, let's start. I will collect details step by step.");
        startGuidedIntake();
        return;
      }
      addMessage("assistant", buildChatReply(text));
    } finally {
      setChatBusy(false);
    }
  }, [
    activeRunId,
    addMessage,
    busy,
    cvIntakeState.active,
    cvIntakeState.step,
    handleCvIntakeAnswer,
    handleIntakeAnswer,
    intake.active,
    messages,
    prompt,
    refreshRuns,
    runInProgress,
    runPhase,
    startGuidedIntake,
  ]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const runId = new URLSearchParams(window.location.search).get("run");
      if (runId) setInitialRunId(runId);
    }
  }, []);

  useEffect(() => {
    const bootstrapKey = initialRunId || "__default__";
    if (bootstrapFetchKeyRef.current === bootstrapKey) return;
    bootstrapFetchKeyRef.current = bootstrapKey;

    void (async () => {
      await refreshRuns();
      await getAuthStatus().then((res) => setGmailConnected(Boolean(res.gmail_connected))).catch(() => setGmailConnected(false));
      await getProfile().then((res) => setProfile(res.profile || null)).catch(() => setProfile(null));
      if (initialRunId) {
        await loadSession(initialRunId, false);
      }
    })();
  }, [initialRunId, loadSession, refreshRuns]);

  useEffect(() => {
    const tick = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
      void refreshRuns();
    };
    const timer = setInterval(tick, 30000);
    return () => clearInterval(timer);
  }, [refreshRuns]);

  useEffect(() => () => closeStream(), [closeStream]);

  useEffect(() => () => {
    if (previewHideTimerRef.current) {
      clearTimeout(previewHideTimerRef.current);
      previewHideTimerRef.current = null;
    }
    if (gmailMenuHideTimerRef.current) {
      clearTimeout(gmailMenuHideTimerRef.current);
      gmailMenuHideTimerRef.current = null;
    }
  }, []);

  return (
    <div className={`workspace-shell h-full min-h-0${centerView === "enhance_cv" ? " workspace-shell-wide" : ""}`}>
      <aside className="panel workspace-left h-full min-h-0 overflow-y-auto no-scrollbar p-4">
        <div className="mb-4 flex items-center gap-2">
          <span className="rounded-lg bg-ink p-2 text-white"><Workflow className="h-4 w-4" /></span>
          <div><p className="text-sm font-black text-ink">Agent Console</p><p className="text-xs text-slate">Sessions</p></div>
        </div>

        <div className="mt-2 flex min-h-0 flex-1 flex-col gap-3">
          {/* Actions Box */}
          <div className="rounded-xl border border-slate/10 bg-white/70 p-3">
            <div className="space-y-2">
              <button
                onClick={resetWorkspace}
                disabled={runInProgress}
                className="w-full rounded-md border border-slate/20 px-2 py-2 text-left text-xs font-semibold text-slate transition hover:bg-slate/5 disabled:cursor-not-allowed disabled:opacity-55"
              >
                New Chat
              </button>
              <button
                onClick={() => {
                  setEnhanceCvMode(true);
                  setCenterView("enhance_cv");
                  setEnhanceCvResult(null);
                  setEnhanceCvFile(null);
                  setEnhanceCvJds([""]);
                  setEnhanceCvStep("input");
                  setEnhanceCvJdResults([]);
                  setEnhanceCvChatMessages([]);
                }}
                disabled={runInProgress}
                className="flex w-full items-center gap-2 rounded-md border border-purple-300/40 bg-purple-50/60 px-2 py-2 text-left text-xs font-semibold text-purple-700 transition hover:bg-purple-100/60 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <Sparkles className="h-3.5 w-3.5" /> Enhance CV
              </button>
              <div
                className="relative"
                onMouseEnter={openGmailMenu}
                onMouseLeave={hideGmailMenuSoon}
              >
                <button
                  onClick={() => void handleGmailConnect()}
                  onFocus={openGmailMenu}
                  onBlur={hideGmailMenuSoon}
                  disabled={gmailActionBusy}
                  className={`w-full rounded-md border px-2 py-2 text-left text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-55 ${gmailConnected ? "border-leaf/30 bg-leaf/10 text-leaf hover:bg-leaf/15" : "border-slate/20 text-slate hover:bg-slate/5"}`}
                >
                  {gmailConnected ? "Gmail Connected" : "Connect Gmail"}
                </button>

                {gmailMenuOpen && gmailConnected ? (
                  <div
                    className="absolute left-0 right-0 top-full z-20 mt-1 rounded-lg border border-slate/20 bg-white/95 p-1 shadow-lg"
                    onMouseEnter={openGmailMenu}
                    onMouseLeave={hideGmailMenuSoon}
                  >
                    <button
                      onClick={() => void handleGmailDisconnect()}
                      disabled={gmailActionBusy}
                      className="w-full rounded-md border border-ember/25 bg-ember/10 px-2 py-1.5 text-left text-[11px] font-semibold text-ember transition hover:bg-ember/20 disabled:opacity-60"
                    >
                      {gmailActionBusy ? "Disconnecting..." : "Disconnect"}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          </div>

          {/* Sessions Box */}
          <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate/10 bg-white/70 p-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate">Session History</p>
              <button className="text-xs font-semibold text-sea" onClick={() => void refreshRuns()}>refresh</button>
            </div>
            <div className="space-y-2 overflow-y-auto no-scrollbar">
              {runs.length === 0 ? <p className="text-xs text-slate/70">No sessions yet.</p> : null}
              {runs.map((run) => (
                <button
                  key={run.id}
                  onClick={() => void loadSession(run.id, true)}
                  disabled={runInProgress && activeRunId !== run.id}
                  className={`w-full rounded-lg border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-55 ${activeRunId === run.id ? "border-sea/40 bg-sea/10" : "border-slate/20 bg-white"}`}
                >
                  <p className="truncate text-xs font-semibold text-ink">{run.id}</p>
                  <div className="mt-1 flex items-center justify-between"><p className="text-[11px] text-slate">{run.created_at ? new Date(run.created_at).toLocaleString() : "--"}</p><span className={`badge ${runBadge(run.status)}`}>{run.status}</span></div>
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      <section className="panel workspace-center flex h-full min-h-0 flex-col overflow-hidden p-4">
        {/* Center View Tabs (shown when approval or enhance mode) */}
        {(awaitingApproval || enhanceCvMode) && (
          <div className="mb-2 flex gap-1 rounded-xl border border-slate/10 bg-white/70 p-1.5">
            <button
              onClick={() => setCenterView("chat")}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${centerView === "chat" ? "bg-sea text-white" : "text-slate hover:bg-slate/5"}`}
            >
              Chat
            </button>
            {runPhase === "awaiting_cv_approval" && (
              <button
                onClick={() => setCenterView("cv_review")}
                className={`flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold transition ${centerView === "cv_review" ? "bg-sea text-white" : "text-amber-600 hover:bg-amber-50"}`}
              >
                <FileText className="h-3 w-3" /> CV Review
              </button>
            )}
            {runPhase === "awaiting_email_approval" && (
              <button
                onClick={() => setCenterView("email_review")}
                className={`flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold transition ${centerView === "email_review" ? "bg-sea text-white" : "text-purple-600 hover:bg-purple-50"}`}
              >
                <Mail className="h-3 w-3" /> Email Review
              </button>
            )}
            {enhanceCvMode && (
              <button
                onClick={() => setCenterView("enhance_cv")}
                className={`flex items-center gap-1 rounded-lg px-3 py-1 text-xs font-semibold transition ${centerView === "enhance_cv" ? "bg-purple-600 text-white" : "text-purple-600 hover:bg-purple-50"}`}
              >
                <Sparkles className="h-3 w-3" /> Enhance CV
              </button>
            )}
          </div>
        )}

        {/* Center Content: Chat */}
        {centerView === "chat" && (
          <div className="flex-1 overflow-y-auto no-scrollbar rounded-xl border border-slate/10 bg-gradient-to-b from-white/80 to-[#f4f8ff]/80 p-4 flex flex-col gap-1">
            <div className="space-y-4">
              {messages.map((msg) => (
                <div key={msg.id} className={`flex items-end gap-2.5 ${msg.role === "user" ? "flex-row-reverse" : "flex-row"}`}>
                  {/* Avatar */}
                  <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold shadow-sm ${msg.role === "assistant" ? "bg-gradient-to-br from-sea to-[#1a4a7a] text-white" : "bg-gradient-to-br from-purple-500 to-purple-700 text-white"}`}>
                    {msg.role === "assistant" ? "AI" : "U"}
                  </div>
                  {/* Bubble */}
                  <div className={`group relative max-w-[78%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-sm transition-all ${msg.role === "assistant"
                    ? "rounded-bl-md bg-white border border-slate/12 text-ink/90"
                    : "rounded-br-md bg-gradient-to-br from-sea to-[#1a4a7a] text-white"
                    }`}>
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                    <p suppressHydrationWarning className={`mt-1.5 text-[10px] ${msg.role === "assistant" ? "text-slate/50" : "text-white/50"}`}>
                      {new Date(msg.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </p>
                  </div>
                </div>
              ))}
              <div ref={chatBottomRef} />
            </div>

            {/* CV Intake Job Selection UI */}
            {cvIntakeState.active && cvIntakeState.step === "showing_jobs" && cvIntakeState.jobs.length > 0 && (
              <div className="rounded-xl border border-sea/20 bg-white p-3 shadow-sm animate-in slide-in-from-bottom-2 fade-in duration-300">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-sm font-bold text-ink">Matched Jobs ({cvIntakeState.jobs.length})</h4>
                  <div className="flex gap-2">
                    <button
                      onClick={() => {
                        const top3 = cvIntakeState.jobs.slice(0, 3).map((j: any, i: number) => j.id || j.link || `job-${i}`);
                        setCvIntakeState(prev => ({ ...prev, selectedJobIds: new Set(top3) }));
                      }}
                      className="rounded border border-sea/30 bg-sea/5 px-2 py-1 text-xs font-semibold text-sea transition hover:bg-sea/10"
                    >
                      Top 3 Auto-Select
                    </button>
                    <button
                      onClick={() => setCvIntakeState(prev => ({ ...prev, selectedJobIds: new Set() }))}
                      className="rounded border border-slate/20 bg-slate/5 px-2 py-1 text-xs font-medium text-slate transition hover:bg-slate/10"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="flex max-h-64 flex-col gap-2 overflow-y-auto no-scrollbar mb-3">
                  {cvIntakeState.jobs.map((job: any, idx: number) => {
                    const jobId = job.id || job.link || `job-${idx}`;
                    const isSelected = cvIntakeState.selectedJobIds.has(jobId);
                    const score = job.relevance_score || 0;
                    const scoreColor = score >= 80 ? "bg-green-100 text-green-700 border-green-200" : score >= 60 ? "bg-yellow-100 text-yellow-700 border-yellow-200" : "bg-red-100 text-red-700 border-red-200";

                    return (
                      <label key={idx} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-2 transition hover:bg-slate/5 ${isSelected ? "border-sea bg-sea/5" : "border-slate/15 bg-white"}`}>
                        <input
                          type="checkbox"
                          className="mt-1 h-4 w-4 rounded border-gray-300 text-sea focus:ring-sea cursor-pointer"
                          checked={isSelected}
                          onChange={(e) => {
                            const newSet = new Set(cvIntakeState.selectedJobIds);
                            if (e.target.checked) newSet.add(jobId);
                            else newSet.delete(jobId);
                            setCvIntakeState(prev => ({ ...prev, selectedJobIds: newSet }));
                          }}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between items-start gap-2">
                            <h5 className="truncate text-sm font-bold text-ink">{job.title || "Unknown Title"}</h5>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${scoreColor}`}>
                              {score}% Match
                            </span>
                          </div>
                          <p className="truncate text-xs text-slate">{job.company || "Unknown Company"} &bull; {job.location || "Remote"}</p>
                          {job.relevance_reason && (
                            <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate/70 italic">"{job.relevance_reason}"</p>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>

                <div className="mb-3 rounded-lg border border-slate/15 bg-slate/5 p-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate">Email Sending Mode</p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      onClick={() =>
                        setCvIntakeState((prev) => ({
                          ...prev,
                          data: { ...(prev.data || {}), dryRun: true },
                        }))
                      }
                      className={`rounded border px-2 py-1.5 text-xs font-semibold transition ${Boolean(cvIntakeState.data?.dryRun ?? defaultDryRun)
                        ? "border-sea bg-sea/10 text-sea"
                        : "border-slate/20 bg-white text-slate hover:bg-slate/10"
                        }`}
                    >
                      Preview (Dry Run)
                    </button>
                    <button
                      onClick={() =>
                        setCvIntakeState((prev) => ({
                          ...prev,
                          data: { ...(prev.data || {}), dryRun: false },
                        }))
                      }
                      className={`rounded border px-2 py-1.5 text-xs font-semibold transition ${!Boolean(cvIntakeState.data?.dryRun ?? defaultDryRun)
                        ? "border-leaf bg-leaf/10 text-leaf"
                        : "border-slate/20 bg-white text-slate hover:bg-slate/10"
                        }`}
                    >
                      Live Send
                    </button>
                  </div>
                  {!gmailConnected && !Boolean(cvIntakeState.data?.dryRun ?? defaultDryRun) ? (
                    <p className="mt-2 text-[11px] font-medium text-ember">
                      Gmail must be connected for Live Send.
                    </p>
                  ) : null}
                </div>

                <button
                  disabled={cvIntakeState.selectedJobIds.size === 0 || busy}
                  onClick={async () => {
                    const selectedJobsList = cvIntakeState.jobs.filter((j: any, i: number) => cvIntakeState.selectedJobIds.has(j.id || j.link || `job-${i}`));
                    if (selectedJobsList.length === 0) return;
                    const selectedDryRun = Boolean(cvIntakeState.data?.dryRun ?? defaultDryRun);
                    const intakeRunId = cvIntakeState.runId || activeRunId;
                    if (!intakeRunId) {
                      addMessage("assistant", "Run context is missing. Please restart the CV flow.");
                      return;
                    }
                    if (!selectedDryRun && !gmailConnected) {
                      addMessage("assistant", "For Live Send, connect Gmail first, or switch to Preview (Dry Run).");
                      return;
                    }

                    try {
                      setBusy(true);
                      addMessage("user", `Start applying to ${selectedJobsList.length} selected jobs (${selectedDryRun ? "preview" : "live send"})`);
                      const prefs = {
                        job_title: cvIntakeState.data.jobTitle,
                        location: cvIntakeState.data.location,
                        remote_only: cvIntakeState.data.remoteOnly,
                        experience_level: defaultExperienceLevel,
                        max_applications: selectedJobsList.length,
                        dry_run: selectedDryRun
                      };

                      const run = await cvIntakeStartRun({
                        run_id: intakeRunId,
                        selected_jobs: selectedJobsList,
                        profile: cvIntakeState.data.profile,
                        preferences: prefs,
                        dry_run: selectedDryRun
                      });

                      if (!run?.run_id) throw new Error("Run failed to start");

                      const runId = String(run.run_id);
                      setCvIntakeState({ active: false, step: "idle", data: {}, jobs: [], selectedJobIds: new Set(), runId: undefined });
                      announcedStepIdsRef.current = new Set(
                        steps
                          .map((s) => (typeof s.id === "number" ? s.id : undefined))
                          .filter((id): id is number => typeof id === "number")
                      );
                      emailDraftFocusJobIdRef.current = "";
                      setActiveRunId(runId);
                      setActiveRunStatus("running");
                      setRunPhase("phase1");
                      setStatuses((prev) => ({
                        ...prev,
                        orchestrator: "active",
                        job_search: "done",
                        email_finder: "idle",
                        resume_tailor: "idle",
                        email_sender: "idle",
                      }));
                      setRightView("trace");
                      setSummary((prev) => ({ ...(prev || {}), dry_run: selectedDryRun }));
                      addMessage("assistant", `Run resumed for selected jobs: ${runId}`);
                      await refreshRuns();
                      closeStream();

                      streamRef.current = subscribeToRun(
                        runId,
                        (step: Step) => applyStep(step),
                        async (complete: any) => {
                          let finalSummary = complete.summary || {};
                          setActiveRunStatus(complete.status || "done");
                          setStatuses((prev) => ({ ...prev, orchestrator: complete.status === "failed" ? "error" : "done" }));
                          try {
                            const detail = await getRun(runId);
                            finalSummary = detail?.summary || finalSummary;
                            setJobs(Array.isArray(detail.jobs) ? detail.jobs : []);
                            setEmails(
                              Array.isArray(detail.emails)
                                ? detail.emails.map((e: any) => ({ job_id: e.job_id, to: e.recipient, subject: e.subject, body: e.body, status: e.status }))
                                : []
                            );
                          } catch { }
                          setSummary(finalSummary || null);
                          addMessage("assistant", doneMessage(runId, finalSummary || {}));
                          await refreshRuns();
                          closeStream();
                        }
                      );

                    } catch (err) {
                      addMessage("assistant", `Run execution failed: ${String(err)}`);
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full flex justify-center items-center gap-2 rounded-lg bg-sea py-2 text-sm font-bold text-white shadow-md transition hover:bg-ink disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {busy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Workflow className="h-4 w-4" />}
                  {busy
                    ? "Starting Run..."
                    : `Start Applying (${cvIntakeState.selectedJobIds.size} Jobs) - ${Boolean(cvIntakeState.data?.dryRun ?? defaultDryRun) ? "Preview" : "Live"}`}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Center Content: CV Review Panel */}
        {centerView === "cv_review" && activeRunId && (
          <div className="flex-1 min-h-0 overflow-hidden rounded-xl border border-amber-200/40 bg-amber-50/30 p-3">
            <CVReviewPanel
              runId={activeRunId}
              onPhase2Started={async () => {
                addMessage("assistant", "CVs approved! Email drafting phase started...");
                setCenterView("chat");
                setRunPhase("phase2");
                setActiveRunStatus("running");
                await refreshRuns();
                closeStream();
                streamRef.current = subscribeToRun(
                  activeRunId,
                  (step: Step) => applyStep(step),
                  async (complete: any) => {
                    let finalSummary = complete.summary || {};
                    setActiveRunStatus(complete.status || "done");
                    try {
                      const detail = await getRun(activeRunId);
                      finalSummary = detail?.summary || finalSummary;
                      setJobs(Array.isArray(detail.jobs) ? detail.jobs : []);
                      setEmails(
                        Array.isArray(detail.emails)
                          ? detail.emails.map((e: any) => ({ job_id: e.job_id, to: e.recipient, subject: e.subject, body: e.body, status: e.status }))
                          : []
                      );
                    } catch { }
                    setSummary(finalSummary || null);
                    await refreshRuns();
                    closeStream();
                  }
                );
              }}
              onAllRejected={() => {
                addMessage("assistant", "All CVs rejected. Pipeline complete.");
                setCenterView("chat");
                setRunPhase("done");
                setActiveRunStatus("done");
                void refreshRuns();
              }}
            />
          </div>
        )}

        {/* Center Content: Email Review Panel */}
        {centerView === "email_review" && activeRunId && (
          <div className="flex-1 min-h-0 overflow-hidden rounded-xl border border-purple-200/40 bg-purple-50/30 p-3">
            <EmailReviewPanel
              runId={activeRunId}
              onPhase3Started={async () => {
                addMessage("assistant", "Emails approved! Sending phase started...");
                setCenterView("chat");
                setRunPhase("phase3");
                setActiveRunStatus("running");
                await refreshRuns();
                closeStream();
                streamRef.current = subscribeToRun(
                  activeRunId,
                  (step: Step) => applyStep(step),
                  async (complete: any) => {
                    let finalSummary = complete.summary || {};
                    setActiveRunStatus(complete.status || "done");
                    setStatuses((prev) => ({ ...prev, orchestrator: complete.status === "failed" ? "error" : "done" }));
                    try {
                      const detail = await getRun(activeRunId);
                      finalSummary = detail?.summary || finalSummary;
                      setJobs(Array.isArray(detail.jobs) ? detail.jobs : []);
                      setEmails(
                        Array.isArray(detail.emails)
                          ? detail.emails.map((e: any) => ({ job_id: e.job_id, to: e.recipient, subject: e.subject, body: e.body, status: e.status }))
                          : []
                      );
                    } catch { }
                    setSummary(finalSummary || null);
                    addMessage("assistant", doneMessage(activeRunId, finalSummary || {}));
                    await refreshRuns();
                    closeStream();
                  }
                );
              }}
              onAllRejected={() => {
                addMessage("assistant", "All emails rejected. Pipeline complete.");
                setCenterView("chat");
                setRunPhase("done");
                setActiveRunStatus("done");
                void refreshRuns();
              }}
            />
          </div>
        )}

        {/* Center Content: Enhance CV */}
        {centerView === "enhance_cv" && (
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar rounded-xl border border-purple-200/40 bg-purple-50/30 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-purple-600" />
              <span className="text-sm font-bold text-purple-800">Enhance CV for Job Descriptions</span>
              {enhanceCvStep !== "input" && (
                <button
                  onClick={() => {
                    setEnhanceCvStep("input");
                    setEnhanceCvResult(null);
                    setEnhanceCvJdResults([]);
                    setEnhanceCvChatMessages([]);
                    setEnhanceCvProfile(null);
                  }}
                  className="ml-auto rounded-lg border border-purple-200 px-2 py-1 text-[10px] font-semibold text-purple-600 hover:bg-purple-100 transition"
                >
                  ← Start Over
                </button>
              )}
            </div>

            {/* ── STEP 1: Upload CV + Multiple JDs ── */}
            {enhanceCvStep === "input" && (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-purple-700">Upload your CV (PDF/DOCX)</label>
                  <label className="mt-1 flex cursor-pointer items-center justify-center rounded-xl border-2 border-dashed border-purple-300 bg-white/60 p-4 text-sm text-purple-500 transition hover:border-purple-400 hover:bg-purple-50">
                    <Upload className="mr-2 h-4 w-4" />
                    {enhanceCvFile ? enhanceCvFile.name : "Click to select CV"}
                    <input type="file" accept=".pdf,.docx" className="hidden" onChange={(e) => setEnhanceCvFile(e.target.files?.[0] || null)} />
                  </label>
                </div>

                {enhanceCvJds.map((jd, idx) => (
                  <div key={idx}>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-purple-700">Job Description {enhanceCvJds.length > 1 ? `#${idx + 1}` : ""}</label>
                      {enhanceCvJds.length > 1 && (
                        <button
                          onClick={() => setEnhanceCvJds(prev => prev.filter((_, i) => i !== idx))}
                          className="text-[10px] font-semibold text-ember hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <textarea
                      value={jd}
                      onChange={(e) => {
                        const updated = [...enhanceCvJds];
                        updated[idx] = e.target.value;
                        setEnhanceCvJds(updated);
                      }}
                      placeholder={`Paste job description${enhanceCvJds.length > 1 ? ` #${idx + 1}` : ""} here...`}
                      rows={4}
                      className="mt-1 w-full rounded-xl border border-purple-200 bg-white p-3 text-xs text-ink placeholder:text-purple-300 focus:border-purple-400 focus:outline-none"
                    />
                  </div>
                ))}

                <button
                  onClick={() => setEnhanceCvJds(prev => [...prev, ""])}
                  className="flex items-center gap-1 rounded-lg border border-dashed border-purple-300 px-3 py-1.5 text-xs font-semibold text-purple-600 transition hover:bg-purple-50"
                >
                  <Plus className="h-3 w-3" /> Add Another JD
                </button>

                <button
                  disabled={!enhanceCvFile || !enhanceCvJds.some(j => j.trim()) || enhanceCvBusy}
                  onClick={async () => {
                    if (!enhanceCvFile || !enhanceCvJds.some(j => j.trim())) return;
                    setEnhanceCvBusy(true);
                    try {
                      const form = new FormData();
                      form.append("resume", enhanceCvFile);
                      const validJds = enhanceCvJds.filter(j => j.trim());
                      form.append("jd_texts", JSON.stringify(validJds));
                      const res = await enhanceCv(form);
                      setEnhanceCvProfile(res.profile || null);
                      setEnhanceCvJdResults(res.jd_results || []);
                      setEnhanceCvStep("results");
                    } catch { /* ignore */ }
                    finally { setEnhanceCvBusy(false); }
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-purple-600 py-2.5 text-sm font-bold text-white transition hover:bg-purple-700 disabled:opacity-50"
                >
                  {enhanceCvBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {enhanceCvBusy ? "Analyzing Match..." : "Analyze Match"}
                </button>
              </div>
            )}

            {/* ── STEP 2: Match Results per JD ── */}
            {enhanceCvStep === "results" && enhanceCvJdResults.length > 0 && (
              <div className="space-y-3">
                <p className="text-xs text-purple-700 font-medium">Your CV match scores against each job description:</p>
                {enhanceCvJdResults.map((result: any, idx: number) => {
                  const score = result.match_score || 0;
                  const scoreColor = score >= 80 ? "bg-green-100 text-green-700 border-green-300" : score >= 60 ? "bg-yellow-100 text-yellow-700 border-yellow-300" : "bg-red-100 text-red-700 border-red-300";
                  const barColor = score >= 80 ? "bg-green-500" : score >= 60 ? "bg-yellow-500" : "bg-red-500";
                  return (
                    <div key={idx} className="rounded-xl border border-purple-200 bg-white p-3">
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-ink">Job Description #{idx + 1}</p>
                          <p className="text-[10px] text-slate truncate">{result.jd_snippet}</p>
                        </div>
                        <span className={`shrink-0 rounded-full border px-3 py-1 text-sm font-bold ${scoreColor}`}>
                          {score}%
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-gray-100 mb-3">
                        <div className={`h-2 rounded-full transition-all ${barColor}`} style={{ width: `${Math.min(score, 100)}%` }} />
                      </div>
                      <button
                        onClick={() => {
                          setEnhanceCvActiveJdIdx(idx);
                          setEnhanceCvStep("format");
                        }}
                        className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-purple-600 to-purple-700 py-2 text-xs font-bold text-white transition hover:from-purple-700 hover:to-purple-800"
                      >
                        <Sparkles className="h-3.5 w-3.5" /> Boost to 95% Match →
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ── STEP 3: Format Selection ── */}
            {enhanceCvStep === "format" && (
              <div className="space-y-3">
                <p className="text-xs text-purple-700 font-medium">Choose CV format for JD #{enhanceCvActiveJdIdx + 1}:</p>

                <div className="grid grid-cols-2 gap-3">
                  {/* ATS-Friendly */}
                  <button
                    onClick={() => setEnhanceCvFormat("ats")}
                    className={`relative rounded-xl border-2 p-3 text-left transition ${enhanceCvFormat === "ats" ? "border-purple-600 bg-purple-50 shadow-md" : "border-slate/20 bg-white hover:border-purple-300"}`}
                  >
                    <div className="mb-2 h-20 rounded-lg bg-white border border-slate/15 p-2 overflow-hidden">
                      <div className="h-2 w-14 rounded-sm bg-gray-800 mb-1.5" />
                      <div className="h-0.5 w-20 bg-gray-300 mb-2" />
                      <div className="h-[1px] w-full bg-gray-800 mb-1.5" />
                      <div className="h-0.5 w-full bg-gray-200 mb-0.5" />
                      <div className="h-0.5 w-16 bg-gray-200 mb-0.5" />
                      <div className="h-0.5 w-full bg-gray-200 mb-0.5" />
                      <div className="h-0.5 w-12 bg-gray-200" />
                    </div>
                    <p className="text-xs font-bold text-ink">ATS-Friendly</p>
                    <p className="text-[10px] text-slate leading-snug mt-0.5">Clean, single-column, keyword-optimized. Best for online applications.</p>
                    {enhanceCvFormat === "ats" && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-purple-600 text-[10px] text-white">✓</span>}
                  </button>

                  {/* Europe CV */}
                  <button
                    onClick={() => setEnhanceCvFormat("europe")}
                    className={`relative rounded-xl border-2 p-3 text-left transition ${enhanceCvFormat === "europe" ? "border-purple-600 bg-purple-50 shadow-md" : "border-slate/20 bg-white hover:border-purple-300"}`}
                  >
                    <div className="mb-2 h-20 rounded-lg bg-white border border-slate/15 overflow-hidden">
                      <div className="h-5 w-full bg-[#1B4F72] flex items-center px-2">
                        <div className="h-1.5 w-12 rounded bg-white/80" />
                      </div>
                      <div className="p-1.5">
                        <div className="flex gap-1 mb-1">
                          <div className="h-0.5 w-8 bg-[#1B4F72]" />
                          <div className="h-0.5 w-12 bg-gray-300" />
                        </div>
                        <div className="h-0.5 w-full bg-gray-200 mb-0.5" />
                        <div className="h-0.5 w-14 bg-gray-200 mb-0.5" />
                        <div className="h-0.5 w-full bg-gray-200" />
                      </div>
                    </div>
                    <p className="text-xs font-bold text-ink">Europe CV (Europass)</p>
                    <p className="text-[10px] text-slate leading-snug mt-0.5">Structured format with personal details, languages. Best for EU jobs.</p>
                    {enhanceCvFormat === "europe" && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-purple-600 text-[10px] text-white">✓</span>}
                  </button>
                </div>

                <button
                  disabled={enhanceCvBusy}
                  onClick={async () => {
                    const activeResult = enhanceCvJdResults[enhanceCvActiveJdIdx];
                    if (!activeResult || !enhanceCvProfile) return;
                    setEnhanceCvBusy(true);
                    try {
                      const res = await boostCvMatch({
                        profile: enhanceCvProfile,
                        jd_text: activeResult.jd_full,
                        current_enhanced: activeResult.enhanced_cv || {},
                        target_score: 95,
                        cv_format: enhanceCvFormat,
                      });
                      setEnhanceCvResult(res.enhanced_cv || null);
                      setEnhanceCvTemplate(enhanceCvFormat === "europe" ? 2 : 1);
                      setEnhanceCvStep("enhanced");
                    } catch { /* ignore */ }
                    finally { setEnhanceCvBusy(false); }
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-purple-600 to-purple-700 py-2.5 text-sm font-bold text-white transition hover:from-purple-700 hover:to-purple-800 disabled:opacity-50"
                >
                  {enhanceCvBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  {enhanceCvBusy ? "Boosting to 95%..." : `Generate ${enhanceCvFormat === "europe" ? "Europe" : "ATS"} CV (95% Match)`}
                </button>
              </div>
            )}

            {/* ── STEP 4: Enhanced Result + Download ── */}
            {enhanceCvStep === "enhanced" && enhanceCvResult && (
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-green-200 bg-green-50 px-3 py-2">
                  <span className="text-xs font-bold text-green-700">Match Score</span>
                  <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-bold text-green-700">{enhanceCvResult.match_score || 0}%</span>
                </div>

                <div className="rounded-xl border border-purple-200 bg-white p-3">
                  <h4 className="mb-1 text-xs font-bold uppercase text-purple-600">Tailored Summary</h4>
                  <p className="text-xs leading-relaxed text-slate">{enhanceCvResult.tailored_summary || "—"}</p>
                </div>

                <div className="rounded-xl border border-purple-200 bg-white p-3">
                  <h4 className="mb-1 text-xs font-bold uppercase text-purple-600">Skills</h4>
                  <div className="flex flex-wrap gap-1">
                    {(enhanceCvResult.skills_reordered || []).map((s: string, i: number) => (
                      <span key={i} className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-semibold text-purple-700">{s}</span>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-purple-200 bg-white p-3">
                  <h4 className="mb-1 text-xs font-bold uppercase text-purple-600">Experience</h4>
                  {(enhanceCvResult.experience_detailed || []).map((exp: any, i: number) => (
                    <div key={i} className="mb-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold text-ink">{exp.title ? `${exp.title} — ${exp.company}` : exp.company}</span>
                        {exp.duration && <span className="text-[9px] text-slate">{exp.duration}</span>}
                      </div>
                      <ul className="mt-0.5 space-y-0.5 pl-3">
                        {(exp.bullets || []).map((b: string, j: number) => <li key={j} className="list-disc text-xs text-slate">{b}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>

                {(enhanceCvResult.education || []).length > 0 && (
                  <div className="rounded-xl border border-purple-200 bg-white p-3">
                    <h4 className="mb-1 text-xs font-bold uppercase text-purple-600">Education</h4>
                    {(enhanceCvResult.education || []).map((edu: any, i: number) => (
                      <div key={i} className="mb-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold text-ink">{edu.degree} — {edu.institution}</span>
                          {edu.duration && <span className="text-[9px] text-slate">{edu.duration}</span>}
                        </div>
                        {edu.details && <p className="text-[10px] text-slate pl-1">{edu.details}</p>}
                      </div>
                    ))}
                  </div>
                )}

                {(enhanceCvResult.projects || []).length > 0 && (
                  <div className="rounded-xl border border-purple-200 bg-white p-3">
                    <h4 className="mb-1 text-xs font-bold uppercase text-purple-600">Projects</h4>
                    {(enhanceCvResult.projects || []).map((p: any, i: number) => (
                      <div key={i} className="mb-1.5">
                        <span className="text-[10px] font-bold text-ink">{p.name}</span>
                        {p.description && <p className="text-[10px] text-slate pl-1">{p.description}</p>}
                      </div>
                    ))}
                  </div>
                )}

                {(enhanceCvResult.keywords_matched || []).length > 0 && (
                  <div className="rounded-xl border border-purple-200 bg-white p-3">
                    <h4 className="mb-1 text-xs font-bold uppercase text-purple-600">Keywords Matched</h4>
                    <div className="flex flex-wrap gap-1">
                      {(enhanceCvResult.keywords_matched || []).map((k: string, i: number) => (
                        <span key={i} className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-700">{k}</span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Chat for follow-up edits */}
                <div className="rounded-xl border border-purple-200 bg-purple-50/50 p-2">
                  <div className="max-h-32 overflow-y-auto space-y-1 mb-2">
                    {enhanceCvChatMessages.length === 0 && (
                      <p className="text-center text-[10px] text-purple-400">Ask AI to modify the enhanced CV</p>
                    )}
                    {enhanceCvChatMessages.map((m, i) => (
                      <div key={i} className={`rounded-lg px-2 py-1 text-xs ${m.role === "user" ? "ml-auto max-w-[80%] bg-purple-100 text-purple-800" : "mr-auto max-w-[80%] bg-white text-ink"}`}>
                        {m.text}
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-1">
                    <input
                      value={enhanceCvChatInput}
                      onChange={(e) => setEnhanceCvChatInput(e.target.value)}
                      onKeyDown={async (e) => {
                        if (e.key === "Enter" && enhanceCvChatInput.trim() && !enhanceCvChatBusy) {
                          const msg = enhanceCvChatInput.trim();
                          setEnhanceCvChatInput("");
                          setEnhanceCvChatMessages(prev => [...prev, { role: "user", text: msg }]);
                          setEnhanceCvChatBusy(true);
                          try {
                            const activeJd = enhanceCvJdResults[enhanceCvActiveJdIdx]?.jd_full || "";
                            const res = await chatEnhanceCv(msg, enhanceCvResult || {}, activeJd);
                            setEnhanceCvChatMessages(prev => [...prev, { role: "assistant", text: res.reply || "Done." }]);
                            if (res.content) setEnhanceCvResult(res.content);
                          } catch { setEnhanceCvChatMessages(prev => [...prev, { role: "assistant", text: "Error." }]); }
                          finally { setEnhanceCvChatBusy(false); }
                        }
                      }}
                      placeholder="Ask AI to modify CV..."
                      className="flex-1 rounded-lg border border-purple-200 bg-white px-2 py-1.5 text-xs text-ink placeholder:text-purple-300 focus:border-purple-400 focus:outline-none"
                    />
                    <button
                      disabled={enhanceCvChatBusy || !enhanceCvChatInput.trim()}
                      onClick={async () => {
                        if (!enhanceCvChatInput.trim() || enhanceCvChatBusy) return;
                        const msg = enhanceCvChatInput.trim();
                        setEnhanceCvChatInput("");
                        setEnhanceCvChatMessages(prev => [...prev, { role: "user", text: msg }]);
                        setEnhanceCvChatBusy(true);
                        try {
                          const activeJd = enhanceCvJdResults[enhanceCvActiveJdIdx]?.jd_full || "";
                          const res = await chatEnhanceCv(msg, enhanceCvResult || {}, activeJd);
                          setEnhanceCvChatMessages(prev => [...prev, { role: "assistant", text: res.reply || "Done." }]);
                          if (res.content) setEnhanceCvResult(res.content);
                        } catch { setEnhanceCvChatMessages(prev => [...prev, { role: "assistant", text: "Error." }]); }
                        finally { setEnhanceCvChatBusy(false); }
                      }}
                      className="rounded-lg bg-purple-500 px-2 py-1.5 text-white disabled:opacity-40"
                    >
                      {enhanceCvChatBusy ? <LoaderCircle className="h-3 w-3 animate-spin" /> : <ArrowUp className="h-3 w-3" />}
                    </button>
                  </div>
                </div>

                {/* Download */}
                <button
                  disabled={enhanceCvDownloading}
                  onClick={async () => {
                    if (!enhanceCvResult) return;
                    setEnhanceCvDownloading(true);
                    try {
                      await downloadEnhancedCv(enhanceCvResult, enhanceCvProfile || {}, enhanceCvTemplate);
                    } catch (err) {
                      console.error("Download failed:", err);
                    } finally {
                      setEnhanceCvDownloading(false);
                    }
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-green-500 to-emerald-600 py-3 text-sm font-bold text-white shadow-lg shadow-green-500/20 transition hover:from-green-600 hover:to-emerald-700 disabled:opacity-50"
                >
                  {enhanceCvDownloading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  {enhanceCvDownloading ? "Generating PDF..." : `Download ${enhanceCvFormat === "europe" ? "Europe" : "ATS"} CV (PDF)`}
                </button>
              </div>
            )}
          </div>
        )}

        {centerView !== "enhance_cv" && (
          <div className="mt-3 rounded-xl border border-slate/10 bg-white/80 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">Command</p>
              <span className="text-[11px] text-slate/65">
                {runInProgress ? "locked until run complete" : intake.active ? `guided intake: ${intake.step}` : "chat + guided run"}
              </span>
            </div>
            <div className="rounded-2xl border border-slate/15 bg-gradient-to-r from-[#edf4ff] to-[#e9f1ff] p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]">
              <div className="flex items-center gap-2">
                <label className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-slate/15 bg-white text-sea transition hover:bg-sea/10 disabled:cursor-not-allowed disabled:opacity-55">
                  <Plus className="h-4 w-4" />
                  <input
                    type="file"
                    accept=".pdf,.docx"
                    className="hidden"
                    disabled={runInProgress || cvIntakeState.active}
                    onChange={async (e) => {
                      const file = e.target.files?.[0] || null;
                      setResumeFile(file);
                      if (file && !intake.active) {
                        // Start Smart CV-First Flow
                        setCvIntakeState(prev => ({ ...prev, active: true, step: "parsing", runId: undefined }));
                        addMessage("assistant", `Uploading CV "${file.name}". Parsing now... please wait.`);
                        setChatBusy(true);

                        try {
                          const form = new FormData();
                          form.append("resume", file);
                          const res = await cvIntakeParse(form);

                          if (res.error) {
                            addMessage("assistant", `CV parse failed: ${res.error}`);
                            setCvIntakeState({ active: false, step: "idle", data: {}, jobs: [], selectedJobIds: new Set(), runId: undefined });
                            return;
                          }

                          // Parse success -> Move to location question
                          setCvIntakeState(prev => ({
                            ...prev,
                            step: "asking_location",
                            data: {
                              profile: res.profile,
                              suggested_title: res.suggested_job_title,
                              skills: res.profile?.skills || [],
                              dryRun: defaultDryRun,
                            },
                            runId: undefined,
                          }));
                          addMessage("assistant", "CV parsed successfully. What location should I use? (Remote / city name)");

                        } catch (err) {
                          addMessage("assistant", `API error parsing CV: ${String(err)}`);
                          setCvIntakeState({ active: false, step: "idle", data: {}, jobs: [], selectedJobIds: new Set(), runId: undefined });
                        } finally {
                          setChatBusy(false);
                        }
                      }
                    }}
                  />
                </label>

                {runInProgress ? (
                  <div className="flex h-10 min-w-0 flex-1 items-center gap-2 px-2">
                    <span className="text-sm font-semibold text-slate/70">Run in progress... please wait</span>
                    <button
                      onClick={async () => {
                        if (confirm("Are you sure you want to cancel the current run?")) {
                          await fetch(`/api/run/${activeRunId}/cancel`, { method: "POST" });
                          addMessage("assistant", "Run cancelled. You can now start a new one.");
                          resetWorkspace();
                          refreshRuns();
                        }
                      }}
                      className="ml-auto rounded-lg bg-ember/10 px-3 py-1 text-xs font-semibold text-ember hover:bg-ember/20 transition"
                    >
                      Cancel Run
                    </button>
                  </div>
                ) : intake.active && intake.step === "resume" ? (
                  <div className="flex h-10 min-w-0 flex-1 gap-2">
                    <label className="flex flex-1 cursor-pointer items-center justify-center rounded-lg border border-dashed border-sea bg-sea/5 text-sm font-semibold text-sea transition hover:bg-sea/10">
                      <span className="truncate px-4">
                        {resumeFile ? resumeFile.name : "Click to select CV (PDF/DOCX)"}
                      </span>
                      <input
                        type="file"
                        accept=".pdf,.docx"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          setResumeFile(file);
                          if (file) {
                            // Auto-advance
                            const baseData = { ...intake.data };
                            const defaults = {
                              jobTitle: defaultJobTitle,
                              location: defaultLocation,
                              experienceLevel: defaultExperienceLevel,
                              maxApplications: defaultMaxApplications,
                              remoteOnly: defaultRemoteOnly,
                              dryRun: defaultDryRun,
                            };
                            const summaryText = intakeSummary(baseData, defaults);
                            setIntake({ active: true, step: "confirm", data: baseData });
                            addMessage("assistant", `CV (${file.name}) received! Configuration is ready:\n${summaryText}\nShould I start? (yes/no)`);
                          }
                        }}
                      />
                    </label>
                    {(resumeFile || profile?.raw_text) && (
                      <button
                        onClick={() => handleIntakeAnswer("done")}
                        className="rounded-lg bg-sea px-4 text-sm font-semibold text-white hover:bg-ink transition"
                      >
                        Use Saved CV
                      </button>
                    )}
                  </div>
                ) : (
                  <input
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    disabled={runInProgress}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleComposerSubmit();
                      }
                    }}
                    placeholder={
                      runInProgress
                        ? "Run in progress... please wait for completion"
                        : intake.active
                          ? "Answer the current question..."
                          : "Type a message..."
                    }
                    className="h-10 min-w-0 flex-1 bg-transparent px-1 text-base text-ink placeholder:text-slate/65 disabled:cursor-not-allowed disabled:text-slate/65 focus:outline-none"
                  />
                )}

                {!runInProgress && (
                  <button
                    onClick={() => void handleComposerSubmit()}
                    disabled={busy || chatBusy}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-sea text-white shadow-sm shadow-sea/20 hover:bg-ink disabled:opacity-60"
                    aria-label="Start hunt"
                  >
                    {busy || chatBusy ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
                  </button>
                )}
              </div>
            </div>

          </div>
        )}
      </section>

      {centerView !== "enhance_cv" && (
        <aside className="panel workspace-right relative flex h-full min-h-0 flex-col overflow-hidden p-4">
          <div ref={tabDockRef} className="relative rounded-xl border border-slate/10 bg-white/70 p-2">
            <div className="grid grid-cols-4 gap-1">
              <button
                onClick={() => activateRightView("trace")}
                onMouseEnter={(e) => openPreviewForTab("trace", e.currentTarget)}
                onMouseLeave={hidePreviewSoon}
                onFocus={(e) => openPreviewForTab("trace", e.currentTarget)}
                onBlur={hidePreviewSoon}
                className={`w-full min-w-0 rounded-md border px-1.5 py-1 text-[11px] font-semibold leading-none ${rightTabClass(rightView === "trace")}`}
              >
                Trace
              </button>
              <button
                onClick={() => activateRightView("status")}
                onMouseEnter={(e) => openPreviewForTab("status", e.currentTarget)}
                onMouseLeave={hidePreviewSoon}
                onFocus={(e) => openPreviewForTab("status", e.currentTarget)}
                onBlur={hidePreviewSoon}
                className={`w-full min-w-0 rounded-md border px-1.5 py-1 text-[11px] font-semibold leading-none ${rightTabClass(rightView === "status")}`}
              >
                Status
              </button>
              <button
                onClick={() => activateRightView("timeline")}
                onMouseEnter={(e) => openPreviewForTab("timeline", e.currentTarget)}
                onMouseLeave={hidePreviewSoon}
                onFocus={(e) => openPreviewForTab("timeline", e.currentTarget)}
                onBlur={hidePreviewSoon}
                className={`w-full min-w-0 rounded-md border px-1.5 py-1 text-[11px] font-semibold leading-none ${rightTabClass(rightView === "timeline")}`}
              >
                Timeline
              </button>
              <button
                onClick={() => activateRightView("evidence")}
                onMouseEnter={(e) => openPreviewForTab("evidence", e.currentTarget)}
                onMouseLeave={hidePreviewSoon}
                onFocus={(e) => openPreviewForTab("evidence", e.currentTarget)}
                onBlur={hidePreviewSoon}
                className={`w-full min-w-0 rounded-md border px-1.5 py-1 text-[11px] font-semibold leading-none ${rightTabClass(rightView === "evidence")}`}
              >
                Evidence
              </button>
            </div>
            {hoverPreviewView && hoverPreviewView !== rightView ? (
              <div
                className="pointer-events-none absolute top-full z-20 mt-[5px]"
                style={{
                  left: hoverPreviewLeft !== null ? `${hoverPreviewLeft}px` : "50%",
                  transform: "translateX(-50%)",
                }}
              >
                <div
                  className="preview-popover pointer-events-auto h-[300px] w-[300px] rounded-xl border border-slate/20 bg-white/95 p-2 shadow-[0_18px_48px_rgba(15,23,42,0.25)] backdrop-blur-[2px]"
                  onMouseEnter={clearPreviewHideTimer}
                  onMouseLeave={hidePreviewSoon}
                >
                  {hoverPreviewView === "trace" ? (
                    activeRunId ? (
                      <StepTrace
                        steps={renderedTraceSteps}
                        title={runInProgress ? "Trace Preview (running)" : "Trace Preview"}
                        className="h-full"
                        showPayload
                        autoScroll={runInProgress}
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center rounded-xl border border-slate/10 bg-white/80 p-3 text-sm text-slate/70">
                        No active run selected.
                      </div>
                    )
                  ) : null}

                  {hoverPreviewView === "status" ? (
                    <div className="flex h-full flex-col rounded-xl border border-slate/10 bg-white/80 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate">Status Preview</p>
                      <div className="mt-2 space-y-2 overflow-y-auto no-scrollbar">
                        {Object.entries(displayStatuses).map(([agent, state]) => (
                          <AgentStatusRow key={agent} agent={agent} state={state} />
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {hoverPreviewView === "timeline" ? (
                    <div className="flex h-full flex-col rounded-xl border border-slate/10 bg-white/80 p-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate">Timeline Preview</p>
                      <div className="mt-2 space-y-1 overflow-y-auto no-scrollbar text-xs">
                        {!activeRunId ? <p className="text-slate/70">No active run selected.</p> : null}
                        {activeRunId && handoffSteps.length === 0 ? <p className="text-slate/70">No handoff yet.</p> : null}
                        {handoffSteps.map((step, idx) => (
                          <div key={`${step.id || idx}-${step.event_type}`} className="rounded-md border border-slate/15 bg-white px-2 py-1">
                            <p className="font-semibold text-ink">[{step.timestamp ? new Date(step.timestamp).toLocaleTimeString() : "--"}] {step.event_type}</p>
                            <p className="text-slate/80">{step.data?.agent ? `agent: ${step.data.agent}` : "-"}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {hoverPreviewView === "evidence" ? (
                    <EvidencePanel
                      activeRunId={activeRunId}
                      steps={steps}
                      jobs={jobs}
                      emails={emails}
                      className="h-full"
                    />
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <div
            key={`${rightView}-${panelAnimSeed}`}
            className={`mt-3 min-h-0 overflow-y-auto no-scrollbar ${panelAnimMode === "merge" ? "right-panel-merge" : "right-panel-enter"}`}
            style={{ flex: "1 1 75%", maxHeight: "75%" }}
          >
            {rightView === "trace" ? (
              activeRunId ? (
                <StepTrace
                  steps={renderedTraceSteps}
                  title={runInProgress ? "Live Agent Trace (running)" : "Agent Trace (session)"}
                  className="h-full"
                  showPayload
                  autoScroll={runInProgress}
                />
              ) : (
                <div className="flex h-full items-center justify-center rounded-xl border border-slate/10 bg-white/70 p-3 text-sm text-slate/70">
                  No active run selected. Choose a run from Session History or start a new one.
                </div>
              )
            ) : null}

            {rightView === "status" ? (
              <div className="flex h-full flex-col rounded-xl border border-slate/10 bg-white/70 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate">Agent Status</p>
                <div className="mt-2 space-y-2 overflow-y-auto no-scrollbar">
                  {Object.entries(displayStatuses).map(([agent, state]) => (
                    <AgentStatusRow key={agent} agent={agent} state={state} />
                  ))}
                </div>
              </div>
            ) : null}

            {rightView === "timeline" ? (
              <div className="flex h-full flex-col rounded-xl border border-slate/10 bg-white/70 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate">Orchestrator Timeline</p>
                <div className="mt-2 space-y-1 overflow-y-auto no-scrollbar text-xs">
                  {!activeRunId ? <p className="text-slate/70">No active run selected.</p> : null}
                  {activeRunId && handoffSteps.length === 0 ? <p className="text-slate/70">No handoff yet.</p> : null}
                  {handoffSteps.map((step, idx) => (
                    <div key={`${step.id || idx}-${step.event_type}`} className="rounded-md border border-slate/15 bg-white px-2 py-1">
                      <p className="font-semibold text-ink">[{step.timestamp ? new Date(step.timestamp).toLocaleTimeString() : "--"}] {step.event_type}</p>
                      <p className="text-slate/80">{step.data?.agent ? `agent: ${step.data.agent}` : "-"}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {rightView === "evidence" ? (
              <EvidencePanel
                activeRunId={activeRunId}
                steps={steps}
                jobs={jobs}
                emails={emails}
                className="h-full"
              />
            ) : null}
          </div>

          <div
            className="mt-3 overflow-y-auto no-scrollbar rounded-xl border border-slate/10 bg-white/70 p-3 text-xs text-slate"
            style={{ flex: "0 0 25%", maxHeight: "25%" }}
          >
            <p className="font-semibold text-ink">Summary</p>
            {Array.isArray(summary?.errors) && summary.errors.length > 0 ? (
              <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                Last error: {String(summary.errors[summary.errors.length - 1])}
              </div>
            ) : null}
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <div className="col-span-2 flex items-center justify-between rounded-md border border-slate/15 bg-white/70 px-2 py-1">
                <span className="text-[11px] uppercase tracking-wide text-slate/70">Mode</span>
                <span className="text-sm font-semibold text-ink">{summary?.dry_run ? "Dry Run (Preview)" : "Live Send"}</span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-slate/15 bg-white/70 px-2 py-1">
                <span className="text-[11px] uppercase tracking-wide text-slate/70">Jobs</span>
                <span className="text-sm font-semibold text-ink">{summary?.jobs_found ?? jobs.length}</span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-slate/15 bg-white/70 px-2 py-1">
                <span className="text-[11px] uppercase tracking-wide text-slate/70">Emails</span>
                <span className="text-sm font-semibold text-ink">{summary?.emails_found ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-slate/15 bg-white/70 px-2 py-1">
                <span className="text-[11px] uppercase tracking-wide text-slate/70">Resumes</span>
                <span className="text-sm font-semibold text-ink">{summary?.resumes_tailored ?? summary?.cvs_tailored ?? 0}</span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-slate/15 bg-white/70 px-2 py-1">
                <span className="text-[11px] uppercase tracking-wide text-slate/70">Processed</span>
                <span className="text-sm font-semibold text-ink">{summary?.emails_processed ?? emails.length}</span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-slate/15 bg-white/70 px-2 py-1">
                <span className="text-[11px] uppercase tracking-wide text-slate/70">Sent</span>
                <span className="text-sm font-semibold text-ink">{emailStatusCounts.sent}</span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-slate/15 bg-white/70 px-2 py-1">
                <span className="text-[11px] uppercase tracking-wide text-slate/70">Preview</span>
                <span className="text-sm font-semibold text-ink">{emailStatusCounts.preview}</span>
              </div>
              <div className="col-span-2 flex items-center justify-between rounded-md border border-slate/15 bg-white/70 px-2 py-1">
                <span className="text-[11px] uppercase tracking-wide text-slate/70">Failed</span>
                <span className="text-sm font-semibold text-ink">{emailStatusCounts.failed}</span>
              </div>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
