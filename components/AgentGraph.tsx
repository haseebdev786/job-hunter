"use client";

import { motion } from "framer-motion";
import { CheckCircle2, XCircle } from "lucide-react";

type NodeStatus = "idle" | "active" | "done" | "error";

type AgentGraphProps = {
  statuses: Record<string, NodeStatus>;
};

const NODES = [
  { id: "orchestrator", label: "Orchestrator", x: "50%", y: "10%" },
  { id: "job_search", label: "Job Search", x: "15%", y: "60%" },
  { id: "email_finder", label: "Email Finder", x: "37%", y: "60%" },
  { id: "resume_tailor", label: "Resume Tailor", x: "62%", y: "60%" },
  { id: "email_sender", label: "Email Sender", x: "85%", y: "60%" },
];

function statusClasses(status: NodeStatus) {
  if (status === "active") return "border-sea bg-sea/15 text-sea";
  if (status === "done") return "border-leaf bg-leaf/15 text-leaf";
  if (status === "error") return "border-ember bg-ember/15 text-ember";
  return "border-slate/30 bg-white text-slate";
}

export default function AgentGraph({ statuses }: AgentGraphProps) {
  return (
    <section className="panel relative h-72 w-full overflow-hidden p-4">
      <div className="absolute left-1/2 top-[24%] h-10 w-[70%] -translate-x-1/2 border-t border-dashed border-slate/30" />
      {NODES.slice(1).map((node, index) => {
        const isActive = statuses[node.id] === "active";
        return (
          <motion.div
            key={`${node.id}-arrow`}
            className="absolute top-[38%] h-0.5 bg-sea/40"
            style={{
              left: `${15 + index * 22}%`,
              width: "20%",
            }}
            animate={isActive ? { opacity: [0.2, 1, 0.2], scaleX: [0.9, 1, 0.9] } : { opacity: 0.2 }}
            transition={{ duration: 1.2, repeat: Infinity }}
          />
        );
      })}

      {NODES.map((node) => {
        const status = statuses[node.id] || "idle";
        const active = status === "active";
        return (
          <motion.div
            key={node.id}
            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-xl border px-4 py-3 text-sm font-semibold ${statusClasses(status)}`}
            style={{ left: node.x, top: node.y }}
            animate={active ? { boxShadow: ["0 0 0px #2B6CB0", "0 0 20px #2B6CB0", "0 0 0px #2B6CB0"] } : {}}
            transition={{ duration: 1.4, repeat: Infinity }}
          >
            <div className="flex items-center gap-2">
              {status === "done" && <CheckCircle2 className="h-4 w-4" />}
              {status === "error" && <XCircle className="h-4 w-4" />}
              <span>{node.label}</span>
            </div>
          </motion.div>
        );
      })}
    </section>
  );
}