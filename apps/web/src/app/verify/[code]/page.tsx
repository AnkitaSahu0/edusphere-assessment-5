"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Award, CheckCircle2, Printer } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface VerifiedCertificate {
  valid: boolean;
  certificate: {
    certificateCode: string;
    recipientName: string;
    courseTitle: string;
    finalScorePct: number;
    issuedAt: string;
    revokedAt: string | null;
    revocationReason: string | null;
    metadata: {
      gradeBand?: string;
      verificationDigest?: string;
    };
  };
}

export default function VerifyCertificatePage() {
  const params = useParams<{ code: string }>();
  const code = decodeURIComponent(params.code || "");

  const { data, isLoading, isError } = useQuery({
    queryKey: ["verify-cert", code],
    queryFn: () => apiFetch<VerifiedCertificate>(`/certificates/verify/${encodeURIComponent(code)}`),
    enabled: Boolean(code),
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14">
        <div className="surface-card h-72 animate-pulse rounded-2xl p-8" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14">
        <div className="surface-card rounded-2xl p-8 text-center">
          <AlertTriangle className="mx-auto h-10 w-10" style={{ color: "var(--danger)" }} />
          <h1 className="font-editorial mt-3 text-2xl font-semibold">Certificate Not Found</h1>
          <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
            No issued credential matched code <span className="font-code font-semibold">{code}</span>.
          </p>
          <Link href="/verify" className="btn-outline mt-5 inline-block rounded-lg px-4 py-2 text-sm">
            Try Another Code
          </Link>
        </div>
      </div>
    );
  }

  const { valid, certificate } = data;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-14">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 no-print">
        <Link href="/verify" className="text-sm font-medium hover:underline" style={{ color: "var(--text-secondary)" }}>
          ← Verify another code
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="btn-outline inline-flex min-h-[40px] items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium"
        >
          <Printer className="h-4 w-4" />
          Print Credential
        </button>
      </div>

      <article
        className="surface-card relative overflow-hidden rounded-2xl border-2 p-5 sm:p-10 md:p-12"
        style={{ borderColor: valid ? "var(--accent-primary)" : "var(--danger)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-5" style={{ borderColor: "var(--border-hairline)" }}>
          <div className="flex items-center gap-2.5">
            <Award className="h-6 w-6" style={{ color: valid ? "var(--accent-primary)" : "var(--danger)" }} />
            <span className="text-xs font-semibold uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>
              Orion LMS · Official Credential
            </span>
          </div>

          {valid ? (
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
              style={{ backgroundColor: "var(--accent-primary-soft)", color: "var(--accent-primary)" }}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Verified & Active
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
              style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Revoked
            </span>
          )}
        </div>

        <p className="mt-8 text-xs uppercase tracking-widest" style={{ color: "var(--text-muted)" }}>
          This certifies that
        </p>
        <h1 className="font-editorial mt-2 text-2xl font-semibold break-words sm:text-4xl">
          {certificate.recipientName}
        </h1>
        <p className="mt-3 text-sm sm:text-base" style={{ color: "var(--text-secondary)" }}>
          has successfully satisfied all sequential curriculum requirements, deterministic
          assessments, and rubric evaluations for
        </p>
        <h2 className="mt-2 text-lg font-semibold break-words sm:text-2xl" style={{ color: "var(--accent-primary)" }}>
          {certificate.courseTitle}
        </h2>

        {!valid && certificate.revocationReason && (
          <div className="mt-4 rounded-lg p-3 text-sm" style={{ backgroundColor: "var(--danger-soft)", color: "var(--danger)" }}>
            Revocation reason: {certificate.revocationReason}
          </div>
        )}

        <div className="mt-8 grid grid-cols-1 gap-4 border-t pt-6 sm:grid-cols-3" style={{ borderColor: "var(--border-hairline)" }}>
          <div>
            <p className="text-xs uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Final Score & Band
            </p>
            <p className="mt-1 font-code text-sm font-semibold">
              {certificate.finalScorePct.toFixed(1)}% ({certificate.metadata?.gradeBand || "Pass"})
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Issued Date
            </p>
            <p className="mt-1 text-sm font-medium">
              {new Date(certificate.issuedAt).toLocaleDateString("en-US", {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Certificate ID
            </p>
            <p className="mt-1 font-code text-sm font-semibold">{certificate.certificateCode}</p>
          </div>
        </div>

        {certificate.metadata?.verificationDigest && (
          <p className="mt-5 font-code text-[11px] break-all" style={{ color: "var(--text-muted)" }}>
            SHA-256 Digest: {certificate.metadata.verificationDigest}
          </p>
        )}
      </article>
    </div>
  );
}
