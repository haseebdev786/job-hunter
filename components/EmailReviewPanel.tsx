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
    Mail,
    CheckCheck,
} from "lucide-react";
import {
    getRunEmailDrafts,
    approveEmail,
    rejectEmail,
    editEmail,
    chatEmail,
    approveAllEmails,
} from "@/lib/api";

interface EmailData {
    id: number;
    run_id: string;
    job_id: string;
    status: string;
    recipient: string;
    subject: string;
    body: string;
    original_subject: string;
    original_body: string;
    edited_subject: string;
    edited_body: string;
    company: string;
    job_title: string;
    attachment_path: string;
}

interface ChatMsg {
    role: "user" | "assistant";
    text: string;
}

export default function EmailReviewPanel({
    runId,
    onPhase3Started,
    onAllRejected,
}: {
    runId: string;
    onPhase3Started: () => void;
    onAllRejected: () => void;
}) {
    const [emails, setEmails] = useState<EmailData[]>([]);
    const [selectedIdx, setSelectedIdx] = useState(0);
    const [editing, setEditing] = useState(false);
    const [chatOpen, setChatOpen] = useState(false);
    const [chatInput, setChatInput] = useState("");
    const [chatMessages, setChatMessages] = useState<ChatMsg[]>([]);
    const [chatBusy, setChatBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [approving, setApproving] = useState(false);
    const [draftSubject, setDraftSubject] = useState("");
    const [draftBody, setDraftBody] = useState("");
    const chatBottomRef = useRef<HTMLDivElement>(null);

    const loadEmails = useCallback(async () => {
        try {
            const res = await getRunEmailDrafts(runId);
            setEmails(res.emails || []);
        } catch {
            /* ignore */
        } finally {
            setLoading(false);
        }
    }, [runId]);

    useEffect(() => {
        loadEmails();
    }, [loadEmails]);

    useEffect(() => {
        chatBottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [chatMessages]);

    const selected = emails[selectedIdx] ?? null;

    const startEditing = useCallback(() => {
        if (!selected) return;
        setDraftSubject(selected.subject || selected.original_subject || "");
        setDraftBody(selected.body || selected.original_body || "");
        setEditing(true);
    }, [selected]);

    const saveEdit = useCallback(async () => {
        if (!selected) return;
        try {
            await editEmail(runId, selected.job_id, draftSubject, draftBody);
            setEmails((prev) =>
                prev.map((e) =>
                    e.job_id === selected.job_id
                        ? {
                            ...e,
                            edited_subject: draftSubject,
                            edited_body: draftBody,
                            subject: draftSubject,
                            body: draftBody,
                        }
                        : e
                )
            );
            setEditing(false);
        } catch {
            /* ignore */
        }
    }, [runId, selected, draftSubject, draftBody]);

    const handleApprove = useCallback(
        async (jobId: string) => {
            try {
                await approveEmail(runId, jobId);
                setEmails((prev) =>
                    prev.map((e) => (e.job_id === jobId ? { ...e, status: "approved" } : e))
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
                await rejectEmail(runId, jobId);
                setEmails((prev) =>
                    prev.map((e) => (e.job_id === jobId ? { ...e, status: "rejected" } : e))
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
            const res = await approveAllEmails(runId);
            if (res.status === "done") {
                onAllRejected();
            } else {
                onPhase3Started();
            }
        } catch {
            /* ignore */
        } finally {
            setApproving(false);
        }
    }, [runId, onPhase3Started, onAllRejected]);

    const sendChatMsg = useCallback(async () => {
        if (!chatInput.trim() || !selected || chatBusy) return;
        const msg = chatInput.trim();
        setChatInput("");
        setChatMessages((prev) => [...prev, { role: "user", text: msg }]);
        setChatBusy(true);
        try {
            const curSubject = editing ? draftSubject : selected.subject;
            const curBody = editing ? draftBody : selected.body;
            const res = await chatEmail(
                runId,
                selected.job_id,
                msg,
                curSubject,
                curBody,
                selected.job_title,
                selected.company
            );
            setChatMessages((prev) => [...prev, { role: "assistant", text: res.reply || "Done." }]);
            if (res.subject || res.body) {
                const newSubject = res.subject || curSubject;
                const newBody = res.body || curBody;
                setEmails((prev) =>
                    prev.map((e) =>
                        e.job_id === selected.job_id
                            ? { ...e, subject: newSubject, body: newBody, edited_subject: newSubject, edited_body: newBody }
                            : e
                    )
                );
                if (editing) {
                    setDraftSubject(newSubject);
                    setDraftBody(newBody);
                }
            }
        } catch {
            setChatMessages((prev) => [...prev, { role: "assistant", text: "Error. Try again." }]);
        } finally {
            setChatBusy(false);
        }
    }, [chatInput, selected, chatBusy, editing, draftSubject, draftBody, runId]);

    const approvedCount = emails.filter((e) => e.status === "approved").length;
    const pendingCount = emails.filter((e) => e.status === "pending").length;
    const rejectedCount = emails.filter((e) => e.status === "rejected").length;

    if (loading) {
        return (
            <div className="flex h-full items-center justify-center text-slate">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading emails...
            </div>
        );
    }

    if (emails.length === 0) {
        return (
            <div className="flex h-full items-center justify-center text-slate">
                No email drafts found for this run.
            </div>
        );
    }

    return (
        <div className="flex h-full flex-col gap-3">
            {/* Header */}
            <div className="flex items-center justify-between rounded-xl border border-sea/20 bg-sea/5 px-4 py-2.5">
                <div className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-sea" />
                    <span className="text-sm font-bold text-sea">Email Review</span>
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
                    Approve All & Send
                </button>
            </div>

            <div className="flex min-h-0 flex-1 gap-3">
                {/* Email List (Left) */}
                <div className="flex w-48 shrink-0 flex-col gap-1 overflow-y-auto rounded-xl border border-white/70 bg-white/60 p-2">
                    {emails.map((em, idx) => (
                        <button
                            key={em.job_id}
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
                            <span className="truncate font-semibold text-ink">{em.company || "Company"}</span>
                            <span className="truncate text-[10px] text-slate/70">{em.recipient || "—"}</span>
                            <div className="mt-1 flex items-center gap-1">
                                <span
                                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase ${em.status === "approved"
                                            ? "bg-leaf/15 text-leaf"
                                            : em.status === "rejected"
                                                ? "bg-ember/15 text-ember"
                                                : "bg-amber-500/15 text-amber-600"
                                        }`}
                                >
                                    {em.status}
                                </span>
                            </div>
                        </button>
                    ))}
                </div>

                {/* Email Content (Center + Right) */}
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
                            onClick={editing ? () => setEditing(false) : startEditing}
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

                    {/* Email Content Display / Editor */}
                    <div className="flex-1 overflow-y-auto rounded-xl border border-white/70 bg-white/80 p-4">
                        {selected && (
                            <div className="space-y-3">
                                <div>
                                    <label className="text-[10px] font-bold uppercase text-slate/50">To</label>
                                    <p className="text-xs text-ink">{selected.recipient}</p>
                                </div>
                                <div>
                                    <label className="text-[10px] font-bold uppercase text-slate/50">Subject</label>
                                    {editing ? (
                                        <input
                                            value={draftSubject}
                                            onChange={(e) => setDraftSubject(e.target.value)}
                                            className="w-full rounded-lg border border-sea/20 bg-white px-2.5 py-1.5 text-xs text-ink focus:border-sea focus:outline-none"
                                        />
                                    ) : (
                                        <p className="text-xs font-semibold text-ink">{selected.subject}</p>
                                    )}
                                </div>
                                <div>
                                    <label className="text-[10px] font-bold uppercase text-slate/50">Body</label>
                                    {editing ? (
                                        <textarea
                                            value={draftBody}
                                            onChange={(e) => setDraftBody(e.target.value)}
                                            className="w-full rounded-lg border border-sea/20 bg-white p-2.5 text-xs leading-relaxed text-ink focus:border-sea focus:outline-none"
                                            rows={10}
                                        />
                                    ) : (
                                        <div className="whitespace-pre-wrap text-xs leading-relaxed text-slate">
                                            {selected.body}
                                        </div>
                                    )}
                                </div>
                                {selected.attachment_path && (
                                    <div className="flex items-center gap-1 text-[10px] text-slate/60">
                                        <span className="rounded bg-mist px-1.5 py-0.5">📎 CV attached</span>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* AI Chat Panel */}
                    {chatOpen && (
                        <div className="flex h-40 flex-col rounded-xl border border-purple-500/20 bg-purple-50/50">
                            <div className="flex-1 overflow-y-auto p-2">
                                {chatMessages.length === 0 && (
                                    <p className="text-center text-[10px] text-purple-400">
                                        Ask AI to modify this email. e.g. &quot;Make it shorter&quot; or &quot;Add AWS experience&quot;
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
                                    placeholder="Ask AI to change email..."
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
