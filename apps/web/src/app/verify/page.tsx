"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Award, Search } from "lucide-react";

export default function VerifyIndexPage() {
  const router = useRouter();
  const [code, setCode] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (cleaned) {
      router.push(`/verify/${encodeURIComponent(cleaned)}`);
    }
  };

  return (
    <div className="mx-auto max-w-xl px-4 py-14 sm:px-6">
      <div className="surface-card rounded-2xl p-6 sm:p-8">
        <div className="flex items-center gap-3">
          <span
            className="flex h-11 w-11 items-center justify-center rounded-xl"
            style={{ backgroundColor: "var(--accent-primary-soft)", color: "var(--accent-primary)" }}
          >
            <Award className="h-5 w-5" />
          </span>
          <div>
            <h1 className="font-editorial text-2xl font-semibold">
              Credential Verification Portal
            </h1>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Public verification of EduSphere / Orion LMS certificates
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="cert-code-input" className="block text-sm font-medium">
              Certificate Verification Code
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: "var(--text-muted)" }} />
              <input
                id="cert-code-input"
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="EDU-2026-ORION01"
                className="w-full rounded-lg border py-2.5 pl-10 pr-3.5 font-code text-sm uppercase focus:outline-none focus:ring-2 focus:ring-emerald-700"
                style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
              />
            </div>
          </div>
          <button type="submit" className="btn-primary w-full rounded-lg py-2.5 text-sm font-medium">
            Verify Authenticity
          </button>
        </form>
      </div>
    </div>
  );
}
