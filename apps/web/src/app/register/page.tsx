"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, ShieldCheck, UserPlus } from "lucide-react";
import { z } from "zod";
import { useAuth } from "@/context/AuthContext";
import { ApiClientError } from "@/lib/api";

const registerSchema = z.object({
  fullName: z.string().min(2, "Full name must be at least 2 characters"),
  email: z.string().email("Enter a valid email address"),
  department: z.string().min(2, "Department or cohort is required"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(/[A-Z]/, "Include at least one uppercase letter")
    .regex(/[0-9]/, "Include at least one number"),
});

export default function RegisterPage() {
  const router = useRouter();
  const { register } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [department, setDepartment] = useState("Systems Engineering Cohort");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const parsed = registerSchema.safeParse({ fullName, email, department, password });
    if (!parsed.success) {
      setError(parsed.error.errors[0]?.message || "Check your registration details");
      return;
    }

    setSubmitting(true);
    try {
      await register(parsed.data);
      router.push("/dashboard");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Unable to register right now");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-16">
      <div className="surface-card grid overflow-hidden rounded-2xl md:grid-cols-12 animate-fade-scale">
        <div
          className="flex flex-col justify-between p-6 text-white md:col-span-5 sm:p-9 transition-colors duration-300"
          style={{ backgroundColor: "var(--banner-bg)" }}
        >
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Learner Enrollment</span>
            </div>
            <h2 className="font-editorial mt-5 text-2xl sm:text-3xl font-semibold leading-tight">
              Begin structured mastery with verified credentials.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/85">
              Track sequential lesson progress, take timed assessments, submit rubric-graded
              engineering work, and earn public certificates.
            </p>
          </div>

          <ul className="mt-8 space-y-2.5 text-xs text-white/90">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-sky-300 shrink-0" />
              <span>Self-registration creates a least-privilege Learner profile</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-sky-300 shrink-0" />
              <span>Instant calendar milestone (.ics) notifications</span>
            </li>
          </ul>
        </div>

        <div className="min-w-0 p-6 sm:p-10 md:col-span-7">
          <div className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--accent-primary-soft)", color: "var(--accent-primary)" }}
            >
              <UserPlus className="h-5 w-5" />
            </span>
            <div>
              <h1 className="font-editorial text-2xl font-semibold">Create Learner Account</h1>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Enroll in courses and earn verified credentials
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm"
              style={{
                backgroundColor: "var(--danger-soft)",
                borderColor: "var(--danger)",
                color: "var(--danger)",
              }}
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="reg-name" className="block text-sm font-medium">
                Full name
              </label>
              <input
                id="reg-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Aarav Mehta"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
              />
            </div>

            <div>
              <label htmlFor="reg-email" className="block text-sm font-medium">
                Email address
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="aarav@orionlms.org"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
              />
            </div>

            <div>
              <label htmlFor="reg-dept" className="block text-sm font-medium">
                Cohort / Department
              </label>
              <input
                id="reg-dept"
                type="text"
                required
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
              />
            </div>

            <div>
              <label htmlFor="reg-password" className="block text-sm font-medium">
                Password
              </label>
              <input
                id="reg-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars, 1 uppercase, 1 digit"
                className="mt-1.5 min-h-[44px] w-full rounded-xl border px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary min-h-[44px] w-full rounded-xl py-3 text-sm font-semibold"
            >
              {submitting ? "Creating account..." : "Create Learner Account"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm" style={{ color: "var(--text-secondary)" }}>
            Already have credentials?{" "}
            <Link href="/login" className="font-semibold underline" style={{ color: "var(--accent-primary)" }}>
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
