"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { getAuthStatus, getGmailAuthUrl, startRun, uploadProfile } from "@/lib/api";

type Profile = {
  full_name?: string;
  skills?: string[];
};

const EXPERIENCE_LEVELS = ["Entry", "Mid", "Senior", "Lead"];
const EMPLOYMENT_OPTIONS = ["Full-time", "Part-time", "Contract"];

export default function SetupPage() {
  const router = useRouter();

  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [busy, setBusy] = useState(false);

  const [jobTitle, setJobTitle] = useState("Software Engineer");
  const [location, setLocation] = useState("Remote");
  const [remoteOnly, setRemoteOnly] = useState(true);
  const [experienceLevel, setExperienceLevel] = useState("Mid");
  const [employmentType, setEmploymentType] = useState<string[]>(["Full-time"]);
  const [maxApplications, setMaxApplications] = useState(10);
  const [dryRun, setDryRun] = useState(true);

  // Profile Links
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");

  useEffect(() => {
    getAuthStatus()
      .then((res) => setGmailConnected(Boolean(res.gmail_connected)))
      .catch(() => setGmailConnected(false));
  }, []);

  const preferencePayload = useMemo(
    () => ({
      job_title: jobTitle,
      location,
      remote_only: remoteOnly,
      experience_level: experienceLevel,
      employment_type: employmentType,
      max_applications: maxApplications,
      portfolio_url: portfolioUrl,
      github_url: githubUrl,
      linkedin_url: linkedinUrl,
    }),
    [jobTitle, location, remoteOnly, experienceLevel, employmentType, maxApplications, portfolioUrl, githubUrl, linkedinUrl]
  );

  const uploadAndParse = async () => {
    if (!resumeFile) {
      alert("Please select a PDF or DOCX resume first.");
      return null;
    }
    const form = new FormData();
    form.append("resume", resumeFile);
    form.append("preferences", JSON.stringify(preferencePayload));
    const parsed = await uploadProfile(form);
    setProfile(parsed.profile || null);
    return parsed.profile;
  };

  const handleConnectGmail = async () => {
    const res = await getGmailAuthUrl();
    if (res.auth_url) {
      window.location.href = res.auth_url;
    }
  };

  const handleStart = async () => {
    try {
      setBusy(true);
      let currentProfile = profile;
      if (!currentProfile) {
        currentProfile = await uploadAndParse();
      }
      if (!currentProfile) return;

      const run = await startRun(preferencePayload, dryRun);
      if (run.run_id) {
        router.push(`/run/${run.run_id}`);
      }
    } catch (err) {
      console.error(err);
      alert("Failed to start run. Check backend logs.");
    } finally {
      setBusy(false);
    }
  };

  const toggleEmployment = (value: string) => {
    setEmploymentType((prev) => {
      if (prev.includes(value)) {
        const next = prev.filter((item) => item !== value);
        return next.length ? next : ["Full-time"];
      }
      return [...prev, value];
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="panel p-6">
        <h2 className="text-xl font-black text-ink">Profile Setup</h2>
        <label
          className="mt-4 flex min-h-44 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-sea/50 bg-white/60 p-4 text-center"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const file = e.dataTransfer.files?.[0] || null;
            setResumeFile(file);
          }}
        >
          <input
            type="file"
            accept=".pdf,.docx"
            className="hidden"
            onChange={(e) => setResumeFile(e.target.files?.[0] || null)}
          />
          <p className="text-sm font-semibold text-slate">Drag and drop resume (PDF/DOCX), or click to browse</p>
          <p className="mt-1 text-xs text-slate/70">{resumeFile ? resumeFile.name : "No file selected"}</p>
        </label>

        <button
          className="mt-4 rounded-lg bg-sea px-4 py-2 text-sm font-semibold text-white hover:bg-ink disabled:opacity-60"
          onClick={uploadAndParse}
          disabled={busy || !resumeFile}
        >
          {busy ? "Parsing..." : "Parse Resume"}
        </button>

        <div className="mt-4 rounded-xl border border-slate/10 bg-white/80 p-3 text-sm">
          <p className="font-semibold text-ink">Parsed Preview</p>
          <p className="mt-1 text-slate">Name: {profile?.full_name || "-"}</p>
          <p className="text-slate">Skills: {(profile?.skills || []).slice(0, 6).join(", ") || "-"}</p>
        </div>

        <div className="mt-6 space-y-4 text-sm">
          <p className="font-semibold text-ink">Profile Links (Optional)</p>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate">Portfolio Website</span>
            <input placeholder="https://..." value={portfolioUrl} onChange={(e) => setPortfolioUrl(e.target.value)} className="w-full rounded-lg border border-slate/20 px-3 py-2" />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate">GitHub Profile</span>
            <input placeholder="https://github.com/..." value={githubUrl} onChange={(e) => setGithubUrl(e.target.value)} className="w-full rounded-lg border border-slate/20 px-3 py-2" />
          </label>
          <label className="block">
            <span className="mb-1 block font-semibold text-slate">LinkedIn Profile</span>
            <input placeholder="https://linkedin.com/in/..." value={linkedinUrl} onChange={(e) => setLinkedinUrl(e.target.value)} className="w-full rounded-lg border border-slate/20 px-3 py-2" />
          </label>
        </div>

        <div className="mt-4 flex items-center justify-between rounded-xl border border-slate/10 bg-white/80 p-3">
          <div>
            <p className="text-sm font-semibold text-ink">Gmail Connection</p>
            <span className={`badge ${gmailConnected ? "bg-leaf/15 text-leaf" : "bg-ember/15 text-ember"}`}>
              {gmailConnected ? "Connected" : "Not Connected"}
            </span>
          </div>
          <button onClick={handleConnectGmail} className="rounded-lg bg-ink px-3 py-2 text-xs font-semibold text-white">
            Connect Gmail
          </button>
        </div>
      </section>

      <section className="panel p-6">
        <h2 className="text-xl font-black text-ink">Job Preferences</h2>
        <div className="mt-4 space-y-4 text-sm">
          <label className="block">
            <span className="mb-1 block font-semibold text-slate">Job Title</span>
            <input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className="w-full rounded-lg border border-slate/20 px-3 py-2" />
          </label>

          <label className="block">
            <span className="mb-1 block font-semibold text-slate">Location</span>
            <input value={location} onChange={(e) => setLocation(e.target.value)} className="w-full rounded-lg border border-slate/20 px-3 py-2" />
          </label>

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={remoteOnly} onChange={(e) => setRemoteOnly(e.target.checked)} />
            <span className="font-semibold text-slate">Remote Only</span>
          </label>

          <label className="block">
            <span className="mb-1 block font-semibold text-slate">Experience Level</span>
            <select value={experienceLevel} onChange={(e) => setExperienceLevel(e.target.value)} className="w-full rounded-lg border border-slate/20 px-3 py-2">
              {EXPERIENCE_LEVELS.map((lvl) => (
                <option key={lvl}>{lvl}</option>
              ))}
            </select>
          </label>

          <fieldset>
            <legend className="mb-1 font-semibold text-slate">Employment Type</legend>
            <div className="flex gap-4">
              {EMPLOYMENT_OPTIONS.map((opt) => (
                <label key={opt} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={employmentType.includes(opt)}
                    onChange={() => toggleEmployment(opt)}
                  />
                  <span>{opt}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="mb-1 block font-semibold text-slate">Max Applications Per Run: {maxApplications}</span>
            <input
              type="range"
              min={5}
              max={20}
              value={maxApplications}
              onChange={(e) => setMaxApplications(Number(e.target.value))}
              className="w-full"
            />
          </label>

          <label className="flex items-center gap-2">
            <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
            <span className="font-semibold text-slate">Dry Run Mode (default ON)</span>
          </label>
        </div>

        <button
          onClick={handleStart}
          disabled={busy}
          className="mt-6 w-full rounded-xl bg-leaf px-4 py-3 text-sm font-bold text-white hover:bg-ink disabled:opacity-60"
        >
          {busy ? "Starting..." : "Start Job Hunt"}
        </button>
      </section>
    </div>
  );
}