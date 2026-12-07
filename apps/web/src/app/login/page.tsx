"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { useAuth } from "@/context/AuthContext";
import { ApiClientError } from "@/lib/api";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.errors[0]?.message || "Check your credentials");
      return;
    }

    setSubmitting(true);
    try {
      await login(parsed.data.email, parsed.data.password);
      router.push("/dashboard");
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Unable to sign in right now. Verify the API server is running.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-16">
      <div className="surface-card grid overflow-hidden rounded-2xl md:grid-cols-12 animate-fade-scale">
        {/* Editorial Manifesto Panel */}
        <div
          className="flex flex-col justify-between p-7 text-white md:col-span-5 sm:p-9 transition-colors duration-300"
          style={{ backgroundColor: "var(--banner-bg)" }}
        >
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Orion LMS Identity</span>
            </div>
            <h2 className="font-editorial mt-5 text-3xl font-semibold leading-tight">
              Authenticated access across all 5 academic roles.
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/85">
              Your workspace adapts automatically to your organizational role — Learner,
              Instructor, Course Author, Assessor, or Administrator.
            </p>
          </div>

          <ul className="mt-8 space-y-2.5 text-xs text-white/90">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-sky-300 shrink-0" />
              <span>JWT access tokens with rotating revocable refresh tokens</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-sky-300 shrink-0" />
              <span>Server-enforced course ownership & sequential gates</span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-sky-300 shrink-0" />
              <span>Immutable audit logging for grades & certificates</span>
            </li>
          </ul>
        </div>

        {/* Sign In Form */}
        <div className="p-7 sm:p-10 md:col-span-7">
          <div className="flex items-center gap-3">
            <span
              className="flex h-10 w-10 items-center justify-center rounded-xl"
              style={{ backgroundColor: "var(--accent-primary-soft)", color: "var(--accent-primary)" }}
            >
              <LockKeyhole className="h-5 w-5" />
            </span>
            <div>
              <h1 className="font-editorial text-2xl font-semibold">Sign in to EduSphere</h1>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Enter your Orion LMS email and password
              </p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm animate-fade-scale"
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
              <label htmlFor="login-email" className="block text-sm font-medium">
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@orionlms.org"
                className="mt-1.5 w-full rounded-xl border px-3.5 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-strong)",
                }}
              />
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border py-3 pl-3.5 pr-11 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  style={{
                    backgroundColor: "var(--bg-canvas)",
                    borderColor: "var(--border-strong)",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1"
                  style={{ color: "var(--text-muted)" }}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full rounded-xl py-3 text-sm font-semibold"
            >
              {submitting ? "Authenticating..." : "Sign In"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm" style={{ color: "var(--text-secondary)" }}>
            New learner?{" "}
            <Link href="/register" className="font-semibold underline" style={{ color: "var(--accent-primary)" }}>
              Create a learner account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
