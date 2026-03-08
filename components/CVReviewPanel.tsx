"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import {
    CheckCircle2,
    XCircle,
    Edit3,
    MessageSquare,
    ChevronDown,
    ChevronUp,
    Send,
    Loader2,
    FileText,
    CheckCheck,
} from "lucide-react";
import {
    getRunCVs,
    approveCv,
    rejectCv,
    editCv,
    chatCv,
    approveAllCvs,
} from "@/lib/api";

interface CVData {
    id: number;
    run_id: string;
    job_id: string;
    status: string;
    content: Record<string, any>;
    original_content: Record<string, any>;
    edited_content: Record<string, any>;
    company: string;
    job_title: string;
    match_score: number;
    pdf_path: string;
}

interface ChatMsg {
    role: "user" | "assistant";
    text: string;
}

export default function CVReviewPanel({
    runId,
    onPhase2Started,
    onAllRejected,
}: {
    runId: string;
    onPhase2Started: () => void;
    onAllRejected: () => void;
}) {
    const [cvs, setCvs] = useState<CVData[]>([]);
    const [selectedIdx, setSelectedIdx] = useState(0);
    const [editing, setEditing] = useState(false);
    const [chatOpen, setChatOpen] = useState(false);
    const [chatInput, setChatInput] = useState("");
    const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
    const [chatBusy, setChatBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [approving, setApproving] = useState(false);
    const [editDraft, setEditDraft] = useState<Record<string, any>>({});
    const chatBottomRef = useRef<HTMLDivElement>(null);

    const loadCVs = useCallback(async () => {
        try {
            const res = await getRunCVs(runId);
            setCvs(res.cvs || []);
        } catch {
            /* ignore */
        } finally {
            setLoading(false);
        }
    }, [runId]);

    useEffect(() => {
        loadCVs();
    }, [loadCVs]);

    useEffect(() => {
        // Run may enter awaiting_cv_approval slightly before CV rows are committed.
        // Keep polling briefly so panel does not get stuck on an empty state.
        const poller = setInterval(() => {
            void loadCVs();
        }, 3000);
        return () => clearInterval(poller);
    }, [loadCVs]);

    useEffect(() => {
        chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [chatMessages]);

    const selected = cvs[selectedIdx] ?? null;

    const startEditing = useCallback(() => {
        if (!selected) return;
        setEditDraft(selected.content || selected.original_content || {});
        setEditing(true);
    }, [selected]);

    const stopEditing = useCallback(() => {
        setEditing(false);
    }, []);

    const saveEdit = useCallback(async () => {
        if (!selected) return;
        try {
            const res = await editCv(runId, selected.job_id, editDraft);
            setCvs((prev) =>
                prev.map((c) =>
                    c.job_id === selected.job_id
                        ? { ...c, edited_content: editDraft, content: editDraft }
                        : c
                )
            );
            setEditing(false);
        } catch {
            /* ignore */
        }
    }, [runId, selected, editDraft]);

    const handleApprove = useCallback(
        async (jobId: string) => {
            try {
                await approveCv(runId, jobId);
                setCvs((prev) =>
                    prev.map((c) => (c.job_id === jobId ? { ...c, status: "approved" } : c))
                );
            } catch {
                /* ignore */
            }
        },
        [runId]
    );

    const handleReject = useCallback(
        async (jobId: string) => {
            try {
                await rejectCv(runId, jobId);
                setCvs((prev) =>
                    prev.map((c) => (c.job_id === jobId ? { ...c, status: "rejected" } : c))
                );
            } catch {
                /* ignore */
            }
        },
        [runId]
    );

    const handleApproveAll = useCallback(async () => {
        setApproving(true);
        try {
            const res = await approveAllCvs(runId);
            if (res.status === "done") {
                onAllRejected();
            } else {
                onPhase2Started();
            }
        } catch {
            /* ignore */
        } finally {
            setApproving(false);
        }
    }, [runId, onPhase2Started, onAllRejected]);

    const sendChatMsg = useCallback(async () => {
        if (!chatInput.trim() || !selected || chatBusy) return;
        const msg = chatInput.trim();
        setChatInput("");
        setChatMessages((prev) => [...prev, { role: "user", text: msg }]);
        setChatBusy(true);
        try {
            const currentContent = editing ? editDraft : selected.content;
            const res = await chatCv(runId, selected.job_id, msg, currentContent, "");
            setChatMessages((prev) => [...prev, { role: "assistant", text: res.reply || "Done." }]);
            if (res.content) {
                setCvs((prev) =>
                    prev.map((c) =>
                        c.job_id === selected.job_id
                            ? { ...c, content: res.content, edited_content: res.content }
                            : c
                    )
                );
                if (editing) setEditDraft(res.content);
            }
        } catch {
            setChatMessages((prev) => [...prev, { role: "assistant", text: "Error. Try again." }]);
        } finally {
            setChatBusy(false);
        }
    }, [chatInput, selected, chatBusy, editing, editDraft, runId]);

    const approvedCount = cvs.filter((c) => c.status === "approved").length;
    const pendingCount = cvs.filter((c) => c.status === "pending").length;
    const rejectedCount = cvs.filter((c) => c.status === "rejected").length;

    if (loading) {
        return (
            <div className="flex h-full items-center justify-center text-slate">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading CVs...
            </div>
        );
    }

    if (cvs.length === 0) {
        return (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-slate">
                <p>No tailored CVs found for this run yet.</p>
                <button
                    onClick={() => {
                        setLoading(true);
                        void loadCVs();
                    }}
                    className="rounded-md border border-sea/30 bg-sea/5 px-3 py-1 text-xs font-semibold text-sea hover:bg-sea/10"
                >
                    Refresh CVs
                </button>
            </div>
        );
    }

    const content = editing ? editDraft : selected?.content || {};

    return (
        <div className="flex h-full flex-col gap-3">
            {/* Header */}
            <div className="flex items-center justify-between rounded-xl border border-sea/20 bg-sea/5 px-4 py-2.5">
                <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-sea" />
                    <span className="text-sm font-bold text-sea">CV Review</span>
                    <span className="ml-2 rounded-full bg-leaf/15 px-2 py-0.5 text-[10px] font-bold text-leaf">
                        {approvedCount} approved
                    </span>
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600">
                        {pendingCount} pending
                    </span>
                    {rejectedCount > 0 && (
                        <span className="rounded-full bg-ember/15 px-2 py-0.5 text-[10px] font-bold text-ember">
                            {rejectedCount} rejected
                        </span>
                    )}
                </div>
                <button
                    onClick={handleApproveAll}
                    disabled={approving}
                    className="flex items-center gap-1.5 rounded-lg bg-sea px-3 py-1.5 text-xs font-bold text-white transition hover:bg-sea/90 disabled:opacity-50"
                >
                    {approving ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                        <CheckCheck className="h-3 w-3" />
                    )}
                    Approve All & Continue
                </button>
            </div>

            <div className="flex min-h-0 flex-1 gap-3">
                {/* CV List (Left) */}
                <div className="flex w-48 shrink-0 flex-col gap-1 overflow-y-auto rounded-xl border border-white/70 bg-white/60 p-2">
                    {cvs.map((cv, idx) => (
                        <button
                            key={cv.job_id}
                            onClick={() => {
                                setSelectedIdx(idx);
                                setEditing(false);
                                setChatMessages([]);
                            }}
                            className={`flex flex-col rounded-lg border p-2 text-left text-xs transition ${idx === selectedIdx
                                    ? "border-sea/40 bg-sea/10"
                                    : "border-transparent hover:bg-mist"
                                }`}
                        >
                            <span className="truncate font-semibold text-ink">{cv.company || "Company"}</span>
                            <span className="truncate text-slate/70">{cv.job_title || "Role"}</span>
                            <div className="mt-1 flex items-center gap-1">
                                <span
                                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${cv.status === "approved"
                                            ? "bg-leaf/15 text-leaf"
                                            : cv.status === "rejected"
                                                ? "bg-ember/15 text-ember"
                                                : "bg-amber-500/15 text-amber-600"
                                        }`}
                                >
                                    {cv.status}
                                </span>
                                <span className="text-[9px] text-slate/50">{cv.match_score}%</span>
                            </div>
                        </button>
                    ))}
                </div>

                {/* CV Content (Center + Right) */}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    {/* Actions Bar */}
                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => handleApprove(selected?.job_id || "")}
                            disabled={!selected || selected.status === "approved"}
                            className="flex items-center gap-1 rounded-lg bg-leaf/15 px-3 py-1.5 text-xs font-bold text-leaf transition hover:bg-leaf/25 disabled:opacity-40"
                        >
                            <CheckCircle2 className="h-3 w-3" /> Approve
                        </button>
                        <button
                            onClick={() => handleReject(selected?.job_id || "")}
                            disabled={!selected || selected.status === "rejected"}
                            className="flex items-center gap-1 rounded-lg bg-ember/15 px-3 py-1.5 text-xs font-bold text-ember transition hover:bg-ember/25 disabled:opacity-40"
                        >
                            <XCircle className="h-3 w-3" /> Reject
                        </button>
                        <button
                            onClick={editing ? stopEditing : startEditing}
                            className="flex items-center gap-1 rounded-lg bg-sea/10 px-3 py-1.5 text-xs font-bold text-sea transition hover:bg-sea/20"
                        >
                            <Edit3 className="h-3 w-3" /> {editing ? "Cancel Edit" : "Edit"}
                        </button>
                        {editing && (
                            <button
                                onClick={saveEdit}
                                className="flex items-center gap-1 rounded-lg bg-sea px-3 py-1.5 text-xs font-bold text-white transition hover:bg-sea/90"
                            >
                                Save Changes
                            </button>
                        )}
                        <button
                            onClick={() => setChatOpen(!chatOpen)}
                            className="ml-auto flex items-center gap-1 rounded-lg bg-purple-500/10 px-3 py-1.5 text-xs font-bold text-purple-600 transition hover:bg-purple-500/20"
                        >
                            <MessageSquare className="h-3 w-3" />
                            {chatOpen ? "Hide AI Chat" : "AI Chat"}
                            {chatOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </button>
                    </div>

                    {/* CV Content Display / Editor */}
                    <div className="flex-1 overflow-y-auto rounded-xl border border-white/70 bg-white/80 p-4">
                        {selected && (
                            <div className="space-y-4">
                                <div>
                                    <h4 className="mb-1 text-xs font-bold uppercase text-sea">Professional Summary</h4>
                                    {editing ? (
                                        <textarea
                                            value={editDraft.tailored_summary || ""}
                                            onChange={(e) =>
                                                setEditDraft({ ...editDraft, tailored_summary: e.target.value })
                                            }
                                            className="w-full rounded-lg border border-sea/20 bg-white p-2 text-xs text-ink focus:border-sea focus:outline-none"
                                            rows={3}
                                        />
                                    ) : (
                                        <p className="text-xs leading-relaxed text-slate">{content.tailored_summary || "—"}</p>
                                    )}
                                </div>
                                <div>
                                    <h4 className="mb-1 text-xs font-bold uppercase text-sea">Skills</h4>
                                    {editing ? (
                                        <textarea
                                            value={(editDraft.skills_reordered || []).join(", ")}
                                            onChange={(e) =>
                                                setEditDraft({
                                                    ...editDraft,
                                                    skills_reordered: e.target.value.split(",").map((s: string) => s.trim()).filter(Boolean),
                                                })
                                            }
                                            className="w-full rounded-lg border border-sea/20 bg-white p-2 text-xs text-ink focus:border-sea focus:outline-none"
                                            rows={2}
                                        />
                                    ) : (
                                        <div className="flex flex-wrap gap-1">
                                            {(content.skills_reordered || []).map((skill: string, i: number) => (
                                                <span
                                                    key={i}
                                                    className="rounded-full bg-sea/10 px-2 py-0.5 text-[10px] font-semibold text-sea"
                                                >
                                                    {skill}
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <h4 className="mb-1 text-xs font-bold uppercase text-sea">Experience</h4>
                                    {editing ? (
                                        <div className="space-y-2">
                                            {Object.entries(editDraft.experience_bullets || {}).map(([company, bullets]) => (
                                                <div key={company}>
                                                    <label className="text-[10px] font-bold text-ink">{company}</label>
                                                    <textarea
                                                        value={(bullets as string[]).join("\n")}
                                                        onChange={(e) =>
                                                            setEditDraft({
                                                                ...editDraft,
                                                                experience_bullets: {
                                                                    ...editDraft.experience_bullets,
                                                                    [company]: e.target.value.split("\n").filter(Boolean),
                                                                },
                                                            })
                                                        }
                                                        className="mt-0.5 w-full rounded-lg border border-sea/20 bg-white p-2 text-xs text-ink focus:border-sea focus:outline-none"
                                                        rows={3}
                                                    />
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            {Object.entries(content.experience_bullets || {}).map(([company, bullets]) => (
                                                <div key={company}>
                                                    <span className="text-[10px] font-bold text-ink">{company}</span>
                                                    <ul className="mt-0.5 space-y-0.5 pl-3">
                                                        {(bullets as string[]).map((b: string, i: number) => (
                                                            <li key={i} className="list-disc text-xs text-slate">
                                                                {b}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <div>
                                    <h4 className="mb-1 text-xs font-bold uppercase text-sea">Keywords Matched</h4>
                                    <div className="flex flex-wrap gap-1">
                                        {(content.keywords_matched || []).map((kw: string, i: number) => (
                                            <span
                                                key={i}
                                                className="rounded-full bg-leaf/10 px-2 py-0.5 text-[10px] font-semibold text-leaf"
                                            >
                                                {kw}
                                            </span>
                                        ))}
                                    </div>
                                </div>
                                <div className="flex items-center gap-2">
                                    <span className="text-xs font-bold text-slate">Match Score:</span>
                                    <span
                                        className={`rounded-full px-2 py-0.5 text-xs font-bold ${(content.match_score || 0) >= 70
                                                ? "bg-leaf/15 text-leaf"
                                                : (content.match_score || 0) >= 40
                                                    ? "bg-amber-500/15 text-amber-600"
                                                    : "bg-ember/15 text-ember"
                                            }`}
                                    >
                                        {content.match_score || 0}%
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* AI Chat Panel */}
                    {chatOpen && (
                        <div className="flex h-40 flex-col rounded-xl border border-purple-500/20 bg-purple-50/50">
                            <div className="flex-1 overflow-y-auto p-2">
                                {chatMessages.length === 0 && (
                                    <p className="text-center text-[10px] text-purple-400">
                                        Ask AI to modify this CV. e.g. &quot;Add Docker skill&quot; or &quot;Rewrite summary&quot;
                                    </p>
                                )}
                                {chatMessages.map((msg, i) => (
                                    <div
                                        key={i}
                                        className={`mb-1 rounded-lg px-2 py-1 text-xs ${msg.role === "user"
                                                ? "ml-auto max-w-[80%] bg-sea/10 text-sea"
                                                : "mr-auto max-w-[80%] bg-purple-100 text-purple-800"
                                            }`}
                                    >
                                        {msg.text}
                                    </div>
                                ))}
                                <div ref={chatBottomRef} />
                            </div>
                            <div className="flex items-center gap-1 border-t border-purple-200/50 p-1.5">
                                <input
                                    value={chatInput}
                                    onChange={(e) => setChatInput(e.target.value)}
                                    onKeyDown={(e) => e.key === "Enter" && sendChatMsg()}
                                    placeholder="Ask AI to change CV..."
                                    className="flex-1 rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-xs text-ink placeholder:text-purple-300 focus:border-purple-400 focus:outline-none"
                                />
                                <button
                                    onClick={sendChatMsg}
                                    disabled={chatBusy || !chatInput.trim()}
                                    className="rounded-lg bg-purple-500 p-1.5 text-white transition hover:bg-purple-600 disabled:opacity-40"
                                >
                                    {chatBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
