"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Award,
  BookMarked,
  CheckCircle2,
  Clock,
  Cpu,
  Layers,
  Lock,
  PlayCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { CategoryArtwork } from "@/components/CategoryArtwork";
import { AnimatedCounter, Reveal } from "@/components/Motion";
import { apiFetch, formatMoney } from "@/lib/api";

interface CourseSummary {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  category: string;
  level: string;
  estimatedHours: number;
  priceCents: number;
  currency: string;
  instructorName: string;
  lessonCount: number;
  enrolledCount: number;
  sequentialUnlock: boolean;
}

const PREVIEW_TABS = [
  {
    id: "gate",
    label: "01. Sequential Gate",
    badge: "PostgreSQL · FOR UPDATE",
    title: "Zero Client-Side Bypass",
    summary:
      "Every lesson unlock, prerequisite check, and attempt counter is verified inside a database transaction on the Express API.",
    rows: [
      { name: "1.1 ACID Transactions & Locking", state: "Completed", ok: true },
      { name: "1.2 Composite Indexing Strategy", state: "Unlocked", ok: true },
      { name: "2.1 Idempotent Webhooks & Retries", state: "Locked until 1.2", ok: false },
    ],
  },
  {
    id: "grader",
    label: "02. Python Grader",
    badge: "FastAPI · Pydantic v2",
    title: "Deterministic Scoring & Risk",
    summary:
      "Python scores MCQs deterministically, aggregates weighted rubrics with late penalties, and flags at-risk learners via transparent rules.",
    rows: [
      { name: "MCQ Single & Multi-Select Engine", state: "208 ms / 500 exams", ok: true },
      { name: "Rubric Criterion Bounds Check", state: "Late penalty safe", ok: true },
      { name: "At-Risk Cohort Indicator Rules", state: "Explainable reasons", ok: true },
    ],
  },
  {
    id: "cert",
    label: "03. Credential Proof",
    badge: "SHA-256 · Public Verify",
    title: "Tamper-Evident Certificates",
    summary:
      "Issued atomically only after 100% required lessons, passing assessments, and graded assignments clear threshold.",
    rows: [
      { name: "Required Lessons Verified", state: "100% Complete", ok: true },
      { name: "Assessment + Rubric Threshold", state: "93.5% Distinction", ok: true },
      { name: "Verification Code", state: "EDU-2026-ORION01", ok: true },
    ],
  },
] as const;

export default function HomePage() {
  const router = useRouter();
  const [certCode, setCertCode] = useState("");
  const [activePreview, setActivePreview] = useState<"gate" | "grader" | "cert">("gate");

  const { data, isLoading } = useQuery({
    queryKey: ["home-courses"],
    queryFn: () =>
      apiFetch<{ items: CourseSummary[]; pagination: { total: number } }>("/courses?limit=6"),
  });

  const courses = data?.items || [];
  const currentTab = PREVIEW_TABS.find((t) => t.id === activePreview) || PREVIEW_TABS[0];

  const handleVerifySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = certCode.trim().toUpperCase();
    if (trimmed) {
      router.push(`/verify/${encodeURIComponent(trimmed)}`);
    }
  };

  return (
    <div className="pb-12">
      {/* Bold Architectural Editorial Hero */}
      <section
        className="relative overflow-hidden border-b bg-architectural-grid"
        style={{ borderColor: "var(--border-hairline)", backgroundColor: "var(--bg-surface)" }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
          style={{
            background:
              "linear-gradient(90deg, var(--accent-primary) 0%, var(--accent-amber) 55%, var(--accent-primary) 100%)",
          }}
        />

        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:gap-10 sm:px-6 md:py-20 lg:grid-cols-12 lg:items-center lg:px-8">
          <div className="min-w-0 lg:col-span-7 animate-fade-up">
            <div
              className="inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] sm:text-xs font-semibold tracking-wide"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-canvas)",
                color: "var(--accent-primary)",
              }}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">ORION LMS · EDUSPHERE PLATFORM</span>
            </div>

            <h1 className="font-editorial mt-5 text-[1.85rem] leading-[1.15] font-semibold tracking-tight sm:text-4xl md:text-5xl lg:text-[3.5rem] lg:leading-[1.06]">
              Serious learning,{" "}
              <span
                className="italic underline decoration-2 underline-offset-4 sm:underline-offset-8"
                style={{ color: "var(--accent-primary)", textDecorationColor: "var(--accent-amber)" }}
              >
                verifiable mastery
              </span>
              , zero shortcuts.
            </h1>

            <p
              className="mt-5 max-w-2xl text-base leading-relaxed sm:text-lg"
              style={{ color: "var(--text-secondary)" }}
            >
              EduSphere brings structured course authoring, sequential topic gating, deterministic
              Python grading, assessor rubrics, and cryptographic credential verification into one
              responsive workspace.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <Link
                href="/courses"
                className="btn-primary inline-flex items-center gap-2 rounded-xl px-6 py-3.5 text-sm font-semibold"
              >
                <span>Explore Curriculum</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/login"
                className="btn-outline inline-flex items-center gap-2 rounded-xl px-6 py-3.5 text-sm font-medium"
              >
                <span>Sign In to Workspace</span>
              </Link>
              <Link
                href="/verify/EDU-2026-ORION01"
                className="inline-flex items-center gap-1.5 px-2 py-2 text-xs font-code font-semibold hover:underline"
                style={{ color: "var(--accent-amber)" }}
              >
                <Award className="h-4 w-4" />
                <span>Sample Credential →</span>
              </Link>
            </div>

            <div
              className="mt-10 grid grid-cols-2 gap-4 border-t pt-6 sm:grid-cols-4"
              style={{ borderColor: "var(--border-hairline)" }}
            >
              <div>
                <p className="font-code text-2xl font-bold">
                  <AnimatedCounter target={data?.pagination.total ?? 4} />
                </p>
                <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                  Published Courses
                </p>
              </div>
              <div>
                <p className="font-code text-2xl font-bold">
                  <AnimatedCounter target={5} />
                </p>
                <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                  RBAC Roles
                </p>
              </div>
              <div>
                <p className="font-code text-2xl font-bold" style={{ color: "var(--accent-primary)" }}>
                  <AnimatedCounter target={100} suffix="%" />
                </p>
                <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                  Server-Gated Rules
                </p>
              </div>
              <div>
                <p className="font-code text-2xl font-bold">15</p>
                <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                  Engineering Modules
                </p>
              </div>
            </div>
          </div>

          {/* Interactive Live System Switcher */}
          <div className="min-w-0 lg:col-span-5 animate-fade-scale" style={{ animationDelay: "120ms" }}>
            <div className="surface-card rounded-2xl p-4 sm:p-6">
              <div className="grid grid-cols-1 gap-1.5 rounded-xl p-1 surface-subtle min-[420px]:grid-cols-3">
                {PREVIEW_TABS.map((tab) => {
                  const active = tab.id === activePreview;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActivePreview(tab.id)}
                      className="rounded-lg px-2 py-2.5 text-[11px] font-semibold transition-all"
                      style={{
                        backgroundColor: active ? "var(--bg-surface)" : "transparent",
                        color: active ? "var(--accent-primary)" : "var(--text-secondary)",
                        boxShadow: active ? "0 1px 4px rgba(0,0,0,0.08)" : "none",
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div key={currentTab.id} className="mt-5 animate-fade-scale">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-editorial text-lg sm:text-xl font-semibold">{currentTab.title}</h2>
                  <span
                    className="rounded-md px-2 py-0.5 font-code text-[11px] font-semibold"
                    style={{
                      backgroundColor: "var(--accent-primary-soft)",
                      color: "var(--accent-primary)",
                    }}
                  >
                    {currentTab.badge}
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {currentTab.summary}
                </p>

                <ul className="mt-4 space-y-2.5">
                  {currentTab.rows.map((row) => (
                    <li
                      key={row.name}
                      className="surface-subtle flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs"
                    >
                      <span className="flex items-center gap-2 font-medium min-w-0">
                        {row.ok ? (
                          <CheckCircle2
                            className="h-4 w-4 shrink-0"
                            style={{ color: "var(--accent-primary)" }}
                          />
                        ) : (
                          <Lock
                            className="h-4 w-4 shrink-0"
                            style={{ color: "var(--accent-amber)" }}
                          />
                        )}
                        <span className="truncate">{row.name}</span>
                      </span>
                      <span
                        className="font-code text-[11px] shrink-0 font-semibold"
                        style={{
                          color: row.ok ? "var(--accent-primary)" : "var(--accent-amber)",
                        }}
                      >
                        {row.state}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Featured Courses Grid */}
      <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8">
        <Reveal>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p
                className="text-xs font-semibold uppercase tracking-widest"
                style={{ color: "var(--accent-primary)" }}
              >
                Curated Tracks
              </p>
              <h2 className="font-editorial mt-1 text-2xl font-semibold sm:text-4xl">
                Active Courses & Engineering Labs
              </h2>
            </div>
            <Link
              href="/courses"
              className="btn-outline inline-flex items-center gap-1.5 self-start rounded-xl px-4 py-2 text-xs sm:text-sm font-medium"
            >
              <span>Browse Full Catalog</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </Reveal>

        {isLoading ? (
          <div className="mt-7 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="surface-card h-72 animate-pulse rounded-xl" />
            ))}
          </div>
        ) : (
          <div className="mt-7 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((course, idx) => (
              <Reveal key={course.id} delayMs={idx * 75}>
                <Link
                  href={`/courses/${course.slug}`}
                  className="surface-card surface-card-interactive group flex h-full flex-col justify-between rounded-xl overflow-hidden"
                >
                  <div>
                    <CategoryArtwork category={course.category} level={course.level} />
                    <div className="p-5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium" style={{ color: "var(--text-muted)" }}>
                          {course.category}
                        </span>
                        <span
                          className="rounded-full px-2.5 py-0.5 font-code text-xs font-semibold"
                          style={{
                            backgroundColor:
                              course.priceCents > 0
                                ? "var(--accent-amber-soft)"
                                : "var(--accent-primary-soft)",
                            color:
                              course.priceCents > 0
                                ? "var(--accent-amber)"
                                : "var(--accent-primary)",
                          }}
                        >
                          {formatMoney(course.priceCents, course.currency)}
                        </span>
                      </div>

                      <h3 className="mt-2.5 text-lg font-semibold leading-snug group-hover:underline">
                        {course.title}
                      </h3>
                      <p
                        className="mt-2 line-clamp-2 text-sm leading-relaxed"
                        style={{ color: "var(--text-secondary)" }}
                      >
                        {course.subtitle}
                      </p>
                    </div>
                  </div>

                  <div
                    className="mx-5 mb-5 flex flex-wrap items-center justify-between gap-2 border-t pt-3.5 text-xs"
                    style={{ borderColor: "var(--border-hairline)", color: "var(--text-muted)" }}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5" />
                      {course.lessonCount} units
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5" />
                      {course.estimatedHours}h
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" />
                      {course.enrolledCount}
                    </span>
                    <span
                      className="inline-flex items-center gap-1 font-semibold transition-transform group-hover:translate-x-0.5"
                      style={{ color: "var(--accent-primary)" }}
                    >
                      Open <ArrowRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </Link>
              </Reveal>
            ))}
          </div>
        )}
      </section>

      {/* 4-Pillar Engineering Architecture */}
      <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
        <Reveal>
          <div className="surface-card rounded-2xl p-6 sm:p-10">
            <div className="max-w-2xl">
              <p
                className="text-xs font-semibold uppercase tracking-widest"
                style={{ color: "var(--accent-amber)" }}
              >
                Platform Architecture
              </p>
              <h2 className="font-editorial mt-1 text-2xl font-semibold sm:text-3xl">
                Built like real engineering infrastructure, not a static slide deck.
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {[
                {
                  step: "01",
                  icon: <BookMarked className="h-5 w-5" />,
                  title: "Versioned Syllabi",
                  desc: "Git-style course revisions and immutable assessment versions keep historical scores intact.",
                },
                {
                  step: "02",
                  icon: <PlayCircle className="h-5 w-5" />,
                  title: "Signed Media Gate",
                  desc: "Video playback issues short-lived HMAC URLs bound to active enrollment and unlock state.",
                },
                {
                  step: "03",
                  icon: <Cpu className="h-5 w-5" />,
                  title: "FastAPI Scoring",
                  desc: "Python validates CSV question banks, grades MCQs deterministically, and checks rubric bounds.",
                },
                {
                  step: "04",
                  icon: <Sparkles className="h-5 w-5" />,
                  title: "At-Risk Telemetry",
                  desc: "Transparent rules surface overdue submissions, failed attempts, and cohort completion trends.",
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="surface-subtle rounded-xl p-5 transition-transform duration-200 hover:-translate-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span style={{ color: "var(--accent-primary)" }}>{item.icon}</span>
                    <span className="font-code text-xs font-bold" style={{ color: "var(--text-muted)" }}>
                      {item.step}
                    </span>
                  </div>
                  <h3 className="mt-4 text-base font-semibold">{item.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Reveal>
      </section>

      {/* Bold Cobalt Credential Verification Band */}
      <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8">
        <Reveal>
          <div
            className="relative overflow-hidden rounded-2xl p-6 text-white sm:p-10 transition-colors duration-300"
            style={{ backgroundColor: "var(--banner-bg)" }}
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute -right-10 -top-10 h-64 w-64 opacity-15"
              viewBox="0 0 200 200"
              fill="none"
            >
              <circle cx="100" cy="100" r="90" stroke="#ffffff" strokeWidth="2" />
              <circle cx="100" cy="100" r="62" stroke="#ffffff" strokeWidth="2" />
              <circle cx="100" cy="100" r="34" stroke="#ffffff" strokeWidth="2" />
            </svg>

            <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-7">
                <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-medium">
                  <Award className="h-3.5 w-3.5" />
                  <span>Public Credential Verification</span>
                </div>
                <h2 className="font-editorial mt-3 text-2xl font-semibold sm:text-3xl">
                  Verify any EduSphere certificate in seconds.
                </h2>
                <p className="mt-2 max-w-xl text-sm text-white/85">
                  Every certificate includes a unique identifier, grade band, issue date, and
                  SHA-256 verification digest backed by live database status.
                </p>
              </div>

              <form onSubmit={handleVerifySubmit} className="lg:col-span-5">
                <label htmlFor="home-verify-code" className="block text-xs font-semibold uppercase tracking-wider text-white/85">
                  Certificate Code
                </label>
                <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      id="home-verify-code"
                      type="text"
                      value={certCode}
                      onChange={(e) => setCertCode(e.target.value)}
                      placeholder="e.g. EDU-2026-ORION01"
                      className="w-full rounded-xl bg-white py-3 pl-10 pr-3.5 font-code text-xs sm:text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-orange-400"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-xl bg-orange-500 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-orange-400"
                  >
                    Verify
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setCertCode("EDU-2026-ORION01")}
                  className="mt-2.5 text-xs text-white/85 underline hover:text-white"
                >
                  Fill sample code: EDU-2026-ORION01
                </button>
              </form>
            </div>
          </div>
        </Reveal>
      </section>
    </div>
  );
}
