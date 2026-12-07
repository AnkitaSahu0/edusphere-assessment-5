"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileText,
  Lock,
  PlayCircle,
  Upload,
} from "lucide-react";
import { ProgressRing } from "@/components/Motion";
import { useAuth } from "@/context/AuthContext";
import { API_ORIGIN, ApiClientError, apiFetch, formatMoney } from "@/lib/api";

interface CourseDetailResponse {
  course: {
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    description: string;
    category: string;
    level: string;
    estimatedHours: number;
    priceCents: number;
    currency: string;
    sequentialUnlock: boolean;
    passingGradePct: number;
    version: number;
    instructorName: string;
    authorName: string;
  };
  prerequisites: Array<{ id: string; slug: string; title: string }>;
  enrollment: {
    id: string;
    status: string;
    progressPct: number;
    enrolledAt: string;
    completedAt: string | null;
  } | null;
  topics: Array<{
    id: string;
    title: string;
    description: string;
    sortOrder: number;
    lessons: Array<{
      id: string;
      title: string;
      lessonType: string;
      durationMinutes: number;
      completed: boolean;
      unlocked: boolean;
    }>;
  }>;
  assessments: Array<{
    id: string;
    title: string;
    description: string;
    passingScorePct: number;
    attemptLimit: number;
    timeLimitMinutes: number;
    isRequired: boolean;
  }>;
  assignments: Array<{
    id: string;
    title: string;
    instructions: string;
    maxPoints: number;
    passingScorePct: number;
    dueAt: string | null;
    rubric: Array<{ id: string; title: string; max_points: number }>;
  }>;
}

type ActiveTab =
  | { kind: "lesson"; id: string }
  | { kind: "assessment"; id: string }
  | { kind: "assignment"; id: string }
  | { kind: "overview" };

export default function CourseDetailPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, accessToken } = useAuth();
  const slug = params.slug;

  const [tab, setTab] = useState<ActiveTab>({ kind: "overview" });
  const [syllabusOpen, setSyllabusOpen] = useState(true);
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);

  const selectPlayerTab = (next: ActiveTab) => {
    setBannerError(null);
    setTab(next);
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setSyllabusOpen(false);
      setTimeout(() => {
        document.getElementById("player-pane")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [pendingPaymentSession, setPendingPaymentSession] = useState<{
    providerSessionId: string;
    amountCents: number;
    currency: string;
  } | null>(null);

  // Assessment Runner State
  const [activeAttemptId, setActiveAttemptId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string | string[]>>({});
  const [latestGradeResult, setLatestGradeResult] = useState<{
    scorePct: number;
    passed: boolean;
    breakdown: Array<{ question_id: string; is_correct: boolean; awarded_points: number; max_points: number }>;
  } | null>(null);

  // Assignment Submission State
  const [submissionText, setSubmissionText] = useState("");
  const [submissionFile, setSubmissionFile] = useState<File | null>(null);

  const courseQuery = useQuery({
    queryKey: ["course-detail", slug, Boolean(accessToken)],
    queryFn: () =>
      apiFetch<CourseDetailResponse>(`/courses/${encodeURIComponent(slug)}`, {
        token: accessToken,
      }),
  });

  const lessonPlayQuery = useQuery({
    queryKey: ["lesson-play", tab.kind === "lesson" ? tab.id : null, accessToken],
    queryFn: async () => {
      if (tab.kind !== "lesson" || !accessToken) return null;
      const play = await apiFetch<{
        lesson: {
          id: string;
          title: string;
          lessonType: string;
          contentMarkdown: string;
          durationMinutes: number;
          videoPlayback: { playbackPath: string; expiresAt: number } | null;
        };
      }>(`/lessons/${tab.id}/play`, { token: accessToken });

      let streamInfo: {
        provider: string;
        chapters: Array<{ startSec: number; title: string }>;
        expiresAt: number;
      } | null = null;
      if (play.lesson.videoPlayback) {
        const streamRes = await fetch(`${API_ORIGIN}${play.lesson.videoPlayback.playbackPath}`);
        if (streamRes.ok) {
          streamInfo = await streamRes.json();
        }
      }
      return { ...play.lesson, streamInfo };
    },
    enabled: tab.kind === "lesson" && Boolean(accessToken),
    retry: false,
  });

  const assessmentQuery = useQuery({
    queryKey: ["assessment-detail", tab.kind === "assessment" ? tab.id : null, accessToken],
    queryFn: () =>
      tab.kind === "assessment" && accessToken
        ? apiFetch<{
            assessment: {
              id: string;
              title: string;
              description: string;
              passingScorePct: number;
              attemptLimit: number;
              timeLimitMinutes: number;
              questions: Array<{
                id: string;
                type: "single_choice" | "multi_choice";
                prompt: string;
                options: string[];
                points: number;
              }>;
            };
            attempts: Array<{
              id: string;
              attemptNumber: number;
              status: string;
              scorePct: number;
              passed: boolean;
              submittedAt: string | null;
            }>;
          }>(`/assessments/${tab.id}`, { token: accessToken })
        : null,
    enabled: tab.kind === "assessment" && Boolean(accessToken),
  });

  const mySubmissionsQuery = useQuery({
    queryKey: ["my-submissions", accessToken],
    queryFn: () =>
      apiFetch<{
        submissions: Array<{
          submission_id: string;
          assignment_id: string;
          status: string;
          is_late: boolean;
          submitted_at: string;
          attachment_name: string | null;
          scorePct: number | null;
          passed: boolean | null;
          feedback: string | null;
        }>;
      }>("/assignments/my", { token: accessToken }),
    enabled: Boolean(accessToken),
  });

  const enrollMutation = useMutation({
    mutationFn: async (courseId: string) =>
      apiFetch<{
        requiresPayment: boolean;
        providerSessionId?: string;
        amountCents?: number;
        currency?: string;
      }>(`/courses/${courseId}/enroll`, {
        method: "POST",
        token: accessToken,
      }),
    onSuccess: (res) => {
      setBannerError(null);
      if (res.requiresPayment && res.providerSessionId) {
        setPendingPaymentSession({
          providerSessionId: res.providerSessionId,
          amountCents: res.amountCents || 0,
          currency: res.currency || "USD",
        });
      } else {
        setBannerSuccess("Enrollment activated! Select Lesson 1 to begin.");
        queryClient.invalidateQueries({ queryKey: ["course-detail", slug] });
      }
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Could not enroll");
    },
  });

  const confirmPaymentMutation = useMutation({
    mutationFn: async (providerSessionId: string) =>
      apiFetch("/payments/sandbox/confirm", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ providerSessionId }),
      }),
    onSuccess: () => {
      setPendingPaymentSession(null);
      setBannerError(null);
      setBannerSuccess("Sandbox payment verified! Course enrollment is now active.");
      queryClient.invalidateQueries({ queryKey: ["course-detail", slug] });
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Payment failed");
    },
  });

  const completeLessonMutation = useMutation({
    mutationFn: (lessonId: string) =>
      apiFetch<{ progressPct: number }>(`/lessons/${lessonId}/complete`, {
        method: "POST",
        token: accessToken,
      }),
    onSuccess: (res) => {
      setBannerError(null);
      setBannerSuccess(`Lesson marked complete. Course progress: ${res.progressPct}%`);
      queryClient.invalidateQueries({ queryKey: ["course-detail", slug] });
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Failed to complete lesson");
    },
  });

  const startAttemptMutation = useMutation({
    mutationFn: (assessmentId: string) =>
      apiFetch<{ attempt: { id: string } }>(`/assessments/${assessmentId}/attempts`, {
        method: "POST",
        token: accessToken,
      }),
    onSuccess: (res) => {
      setBannerError(null);
      setLatestGradeResult(null);
      setAnswers({});
      setActiveAttemptId(res.attempt.id);
      queryClient.invalidateQueries({ queryKey: ["assessment-detail"] });
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Cannot start attempt");
    },
  });

  const submitAttemptMutation = useMutation({
    mutationFn: (attemptId: string) =>
      apiFetch<{
        attempt: {
          scorePct: number;
          passed: boolean;
          breakdown: Array<{ question_id: string; is_correct: boolean; awarded_points: number; max_points: number }>;
        };
      }>(`/attempts/${attemptId}/submit`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ answers }),
      }),
    onSuccess: (res) => {
      setActiveAttemptId(null);
      setLatestGradeResult(res.attempt);
      queryClient.invalidateQueries({ queryKey: ["assessment-detail"] });
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Submission failed");
    },
  });

  const submitAssignmentMutation = useMutation({
    mutationFn: async (assignmentId: string) => {
      const form = new FormData();
      form.append("submissionText", submissionText);
      if (submissionFile) {
        form.append("file", submissionFile);
      }
      return apiFetch(`/assignments/${assignmentId}/submit`, {
        method: "POST",
        token: accessToken,
        headers: {
          "Idempotency-Key": `web-sub-${assignmentId}-${user?.id}-${Date.now()}`,
        },
        body: form,
      });
    },
    onSuccess: () => {
      setSubmissionText("");
      setSubmissionFile(null);
      setBannerError(null);
      setBannerSuccess("Assignment submitted for assessor rubric evaluation.");
      queryClient.invalidateQueries({ queryKey: ["my-submissions"] });
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Assignment upload failed");
    },
  });

  const claimCertMutation = useMutation({
    mutationFn: (courseId: string) =>
      apiFetch<{ certificate: { certificate_code: string } }>(`/courses/${courseId}/certificate`, {
        method: "POST",
        token: accessToken,
      }),
    onSuccess: (res) => {
      router.push(`/verify/${encodeURIComponent(res.certificate.certificate_code)}`);
    },
    onError: (err) => {
      setBannerError(err instanceof ApiClientError ? err.message : "Certificate eligibility not met");
    },
  });

  if (courseQuery.isLoading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10">
        <div className="surface-card h-80 animate-pulse rounded-2xl p-6" />
      </div>
    );
  }

  if (courseQuery.isError || !courseQuery.data) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-14 text-center">
        <h1 className="font-editorial text-2xl font-semibold">Course Unavailable</h1>
        <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
          This course could not be found or is not published.
        </p>
        <Link href="/courses" className="btn-outline mt-4 inline-block rounded-lg px-4 py-2 text-sm">
          Return to Catalog
        </Link>
      </div>
    );
  }

  const { course, prerequisites, enrollment, topics, assessments, assignments } = courseQuery.data;
  const activeEnrollment =
    enrollment && ["active", "completed"].includes(enrollment.status) ? enrollment : null;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Course Header */}
      <div className="surface-card rounded-2xl p-5 sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-md px-2.5 py-0.5 font-medium surface-subtle">
                {course.category}
              </span>
              <span className="rounded-md px-2.5 py-0.5 font-medium surface-subtle">
                {course.level} · v{course.version}
              </span>
              <span className="font-code" style={{ color: "var(--text-muted)" }}>
                {course.estimatedHours}h · Passing: {course.passingGradePct}%
              </span>
            </div>
            <h1 className="font-editorial mt-3 text-2xl font-semibold sm:text-4xl">
              {course.title}
            </h1>
            <p className="mt-2 text-sm sm:text-base" style={{ color: "var(--text-secondary)" }}>
              {course.subtitle}
            </p>
            <p className="mt-2 text-xs" style={{ color: "var(--text-muted)" }}>
              Instructor: {course.instructorName} · Author: {course.authorName}
            </p>
          </div>

          <div className="flex flex-col items-stretch gap-3 sm:min-w-[240px]">
            {activeEnrollment ? (
              <div className="surface-subtle rounded-xl p-4 animate-fade-scale">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                      Course Progress
                    </p>
                    <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                      Status: <span className="font-semibold capitalize">{activeEnrollment.status}</span>
                    </p>
                  </div>
                  <ProgressRing percentage={activeEnrollment.progressPct} size={62} strokeWidth={5} />
                </div>
                <button
                  type="button"
                  onClick={() => claimCertMutation.mutate(course.id)}
                  disabled={claimCertMutation.isPending}
                  className="btn-primary mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-semibold"
                >
                  <Award className="h-4 w-4" />
                  <span>{claimCertMutation.isPending ? "Verifying..." : "Claim Certificate"}</span>
                </button>
              </div>
            ) : user ? (
              <div className="surface-subtle rounded-xl p-4">
                <p className="font-code text-lg font-semibold">
                  {formatMoney(course.priceCents, course.currency)}
                </p>
                <button
                  type="button"
                  onClick={() => enrollMutation.mutate(course.id)}
                  disabled={enrollMutation.isPending}
                  className="btn-primary mt-2.5 w-full rounded-lg py-2.5 text-sm font-medium"
                >
                  {enrollMutation.isPending
                    ? "Processing..."
                    : course.priceCents > 0
                    ? "Proceed to Sandbox Checkout"
                    : "Enroll in Course"}
                </button>
              </div>
            ) : (
              <Link
                href="/login"
                className="btn-primary rounded-lg px-5 py-3 text-center text-sm font-medium"
              >
                Sign In to Enroll ({formatMoney(course.priceCents, course.currency)})
              </Link>
            )}
          </div>
        </div>

        {prerequisites.length > 0 && (
          <div className="mt-5 rounded-xl border p-3.5 text-xs sm:text-sm" style={{ borderColor: "var(--accent-amber)", backgroundColor: "var(--accent-amber-soft)" }}>
            <span className="font-semibold">Prerequisite Required:</span>{" "}
            {prerequisites.map((p, idx) => (
              <React.Fragment key={p.id}>
                {idx > 0 && ", "}
                <Link href={`/courses/${p.slug}`} className="underline font-medium">
                  {p.title}
                </Link>
              </React.Fragment>
            ))}
          </div>
        )}

        {pendingPaymentSession && (
          <div className="mt-5 rounded-xl border p-4" style={{ borderColor: "var(--accent-primary)", backgroundColor: "var(--accent-primary-soft)" }}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <CreditCard className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--accent-primary)" }} />
                <div>
                  <p className="text-sm font-semibold">Orion Pay Sandbox Checkout</p>
                  <p className="font-code text-xs" style={{ color: "var(--text-secondary)" }}>
                    Session: {pendingPaymentSession.providerSessionId} · Amount:{" "}
                    {formatMoney(pendingPaymentSession.amountCents, pendingPaymentSession.currency)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => confirmPaymentMutation.mutate(pendingPaymentSession.providerSessionId)}
                disabled={confirmPaymentMutation.isPending}
                className="btn-primary rounded-lg px-4 py-2 text-xs font-medium"
              >
                {confirmPaymentMutation.isPending ? "Confirming..." : "Complete Sandbox Payment"}
              </button>
            </div>
          </div>
        )}

        {bannerError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm"
            style={{ backgroundColor: "var(--danger-soft)", borderColor: "var(--danger)", color: "var(--danger)" }}
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{bannerError}</span>
          </div>
        )}
        {bannerSuccess && (
          <div
            className="mt-4 flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: "var(--accent-primary-soft)",
              borderColor: "var(--accent-primary)",
              color: "var(--accent-primary)",
            }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
        )}
      </div>

      {/* Main Syllabus + Player Grid */}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Mobile/Tablet Syllabus Drawer Toggle */}
        <div className="lg:hidden">
          <button
            type="button"
            onClick={() => setSyllabusOpen((prev) => !prev)}
            className="btn-outline flex min-h-[44px] w-full items-center justify-between rounded-xl px-4 py-2.5 text-sm font-semibold"
          >
            <span>{syllabusOpen ? "Hide Course Syllabus" : "Show Course Syllabus & Modules"}</span>
            <span className="font-code text-xs" style={{ color: "var(--accent-primary)" }}>
              {topics.reduce((acc, t) => acc + t.lessons.length, 0)} lessons
            </span>
          </button>
        </div>

        {/* Left Syllabus Rail */}
        <aside className={`min-w-0 lg:col-span-4 space-y-4 ${syllabusOpen ? "block" : "hidden lg:block"}`}>
          <div className="surface-card rounded-2xl p-4 sm:p-5">
            <button
              type="button"
              onClick={() => selectPlayerTab({ kind: "overview" })}
              className="w-full min-h-[44px] rounded-lg px-3 py-2 text-left text-sm font-semibold"
              style={{
                backgroundColor: tab.kind === "overview" ? "var(--accent-primary-soft)" : "var(--bg-subtle)",
                color: tab.kind === "overview" ? "var(--accent-primary)" : "var(--text-primary)",
              }}
            >
              Course Overview & Syllabus
            </button>

            <div className="mt-4 space-y-4">
              {topics.map((topic) => (
                <div key={topic.id}>
                  <p className="text-xs font-semibold uppercase tracking-wider px-1" style={{ color: "var(--text-muted)" }}>
                    {topic.title}
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {topic.lessons.map((lesson) => {
                      const isActive = tab.kind === "lesson" && tab.id === lesson.id;
                      const locked = Boolean(activeEnrollment) && !lesson.unlocked;
                      return (
                        <li key={lesson.id}>
                          <button
                            type="button"
                            onClick={() => selectPlayerTab({ kind: "lesson", id: lesson.id })}
                            className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors"
                            style={{
                              backgroundColor: isActive ? "var(--accent-primary-soft)" : "transparent",
                              color: isActive ? "var(--accent-primary)" : "var(--text-primary)",
                            }}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {lesson.completed ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "var(--accent-primary)" }} />
                              ) : locked ? (
                                <Lock className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
                              ) : lesson.lessonType === "video" ? (
                                <PlayCircle className="h-4 w-4 shrink-0" />
                              ) : (
                                <FileText className="h-4 w-4 shrink-0" />
                              )}
                              <span className="truncate">{lesson.title}</span>
                            </span>
                            <span className="font-code text-[11px] shrink-0" style={{ color: "var(--text-muted)" }}>
                              {lesson.durationMinutes}m
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}

              {assessments.length > 0 && (
                <div className="border-t pt-3" style={{ borderColor: "var(--border-hairline)" }}>
                  <p className="px-1 text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                    Assessments
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {assessments.map((a) => (
                      <li key={a.id}>
                        <button
                          type="button"
                          onClick={() => selectPlayerTab({ kind: "assessment", id: a.id })}
                          className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm"
                          style={{
                            backgroundColor:
                              tab.kind === "assessment" && tab.id === a.id
                                ? "var(--accent-primary-soft)"
                                : "transparent",
                          }}
                        >
                          <span className="flex items-center gap-2 min-w-0 truncate">
                            <ClipboardCheck className="h-4 w-4 shrink-0" style={{ color: "var(--accent-amber)" }} />
                            <span className="truncate">{a.title}</span>
                          </span>
                          <span className="font-code text-[11px] shrink-0" style={{ color: "var(--text-muted)" }}>
                            {a.passingScorePct}%
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {assignments.length > 0 && (
                <div className="border-t pt-3" style={{ borderColor: "var(--border-hairline)" }}>
                  <p className="px-1 text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                    Assignments
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {assignments.map((asg) => (
                      <li key={asg.id}>
                        <button
                          type="button"
                          onClick={() => selectPlayerTab({ kind: "assignment", id: asg.id })}
                          className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm"
                          style={{
                            backgroundColor:
                              tab.kind === "assignment" && tab.id === asg.id
                                ? "var(--accent-primary-soft)"
                                : "transparent",
                          }}
                        >
                          <span className="flex items-center gap-2 min-w-0 truncate">
                            <Upload className="h-4 w-4 shrink-0" style={{ color: "var(--accent-primary)" }} />
                            <span className="truncate">{asg.title}</span>
                          </span>
                          <span className="font-code text-[11px] shrink-0" style={{ color: "var(--text-muted)" }}>
                            {asg.maxPoints} pts
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Right Interactive Pane */}
        <section id="player-pane" className="min-w-0 lg:col-span-8">
          <div className="surface-card rounded-2xl p-5 sm:p-7">
            {tab.kind === "overview" && (
              <div>
                <h2 className="font-editorial text-2xl font-semibold">About This Course</h2>
                <p className="mt-3 text-sm leading-relaxed whitespace-pre-line" style={{ color: "var(--text-secondary)" }}>
                  {course.description}
                </p>
                <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="surface-subtle rounded-xl p-4">
                    <p className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
                      Progression Policy
                    </p>
                    <p className="mt-1 text-sm font-medium">
                      {course.sequentialUnlock
                        ? "Sequential unlock enabled — complete each unit in order."
                        : "Self-paced access across all modules."}
                    </p>
                  </div>
                  <div className="surface-subtle rounded-xl p-4">
                    <p className="text-xs font-semibold uppercase" style={{ color: "var(--text-muted)" }}>
                      Certificate Criteria
                    </p>
                    <p className="mt-1 text-sm font-medium">
                      100% required lessons + passing all required assessments & assignments.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {tab.kind === "lesson" && (
              <div>
                {!user ? (
                  <div className="py-8 text-center">
                    <Lock className="mx-auto h-8 w-8" style={{ color: "var(--text-muted)" }} />
                    <p className="mt-3 font-medium">Sign in and enroll to unlock lesson content.</p>
                    <Link href="/login" className="btn-primary mt-4 inline-block rounded-lg px-4 py-2 text-sm">
                      Sign In
                    </Link>
                  </div>
                ) : lessonPlayQuery.isLoading ? (
                  <div className="h-56 animate-pulse rounded-xl surface-subtle" />
                ) : lessonPlayQuery.isError ? (
                  <div className="rounded-xl border p-6" style={{ borderColor: "var(--accent-amber)", backgroundColor: "var(--accent-amber-soft)" }}>
                    <div className="flex items-start gap-3">
                      <Lock className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--accent-amber)" }} />
                      <div>
                        <h3 className="font-semibold">Lesson Locked by Server Gate</h3>
                        <p className="mt-1 text-sm">
                          {lessonPlayQuery.error instanceof ApiClientError
                            ? lessonPlayQuery.error.message
                            : "Enroll and complete preceding required lessons first."}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : lessonPlayQuery.data ? (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4" style={{ borderColor: "var(--border-hairline)" }}>
                      <div>
                        <span className="font-code text-xs uppercase" style={{ color: "var(--text-muted)" }}>
                          {lessonPlayQuery.data.lessonType} · {lessonPlayQuery.data.durationMinutes} min
                        </span>
                        <h2 className="font-editorial mt-1 text-2xl font-semibold">
                          {lessonPlayQuery.data.title}
                        </h2>
                      </div>
                      {activeEnrollment && (
                        <button
                          type="button"
                          onClick={() => completeLessonMutation.mutate(lessonPlayQuery.data!.id)}
                          disabled={completeLessonMutation.isPending}
                          className="btn-primary rounded-lg px-4 py-2 text-xs sm:text-sm font-medium"
                        >
                          {completeLessonMutation.isPending ? "Saving..." : "Mark Lesson Complete"}
                        </button>
                      )}
                    </div>

                    {lessonPlayQuery.data.videoPlayback && (
                      <div className="mt-5 rounded-xl border p-5 animate-fade-scale" style={{ backgroundColor: "#0f172a", color: "#f8fafc", borderColor: "#273248" }}>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                          <span className="inline-flex items-center gap-2 font-medium text-sky-400">
                            <span className="flex items-end gap-0.5 h-3.5" aria-hidden="true">
                              <span className="eq-bar w-1 h-full rounded-full bg-sky-400" style={{ animationDelay: "0ms" }} />
                              <span className="eq-bar w-1 h-full rounded-full bg-sky-400" style={{ animationDelay: "180ms" }} />
                              <span className="eq-bar w-1 h-full rounded-full bg-sky-400" style={{ animationDelay: "320ms" }} />
                            </span>
                            Orion Stream Sandbox (HMAC Signed)
                          </span>
                          <span className="font-code">
                            Expires: {new Date(lessonPlayQuery.data.videoPlayback.expiresAt * 1000).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="mt-3 text-base font-semibold">
                          {lessonPlayQuery.data.streamInfo?.chapters[activeChapterIdx]?.title || lessonPlayQuery.data.title}
                        </p>
                        {lessonPlayQuery.data.streamInfo && (
                          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
                            {lessonPlayQuery.data.streamInfo.chapters.map((ch, idx) => (
                              <button
                                key={ch.title}
                                type="button"
                                onClick={() => setActiveChapterIdx(idx)}
                                className="rounded-lg px-3 py-2.5 text-left text-xs transition-all"
                                style={{
                                  backgroundColor:
                                    activeChapterIdx === idx ? "rgba(56, 189, 248, 0.2)" : "rgba(30, 41, 59, 0.85)",
                                  border:
                                    activeChapterIdx === idx
                                      ? "1px solid rgba(56, 189, 248, 0.6)"
                                      : "1px solid transparent",
                                }}
                              >
                                <span className="font-code text-sky-400">{Math.floor(ch.startSec / 60)}:00</span>
                                <p className="mt-0.5 text-slate-100 font-medium">{ch.title}</p>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="mt-6 space-y-3 text-sm leading-relaxed whitespace-pre-line" style={{ color: "var(--text-secondary)" }}>
                      {lessonPlayQuery.data.contentMarkdown}
                    </div>
                  </div>
                ) : null}
              </div>
            )}

            {tab.kind === "assessment" && (
              <div>
                {!user ? (
                  <p className="text-sm">Sign in to view and take this assessment.</p>
                ) : assessmentQuery.isLoading ? (
                  <div className="h-56 animate-pulse rounded-xl surface-subtle" />
                ) : assessmentQuery.data ? (
                  <div>
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b pb-4" style={{ borderColor: "var(--border-hairline)" }}>
                      <div>
                        <h2 className="font-editorial text-2xl font-semibold">
                          {assessmentQuery.data.assessment.title}
                        </h2>
                        <p className="mt-1 text-sm" style={{ color: "var(--text-secondary)" }}>
                          {assessmentQuery.data.assessment.description}
                        </p>
                        <p className="mt-2 font-code text-xs" style={{ color: "var(--text-muted)" }}>
                          Passing: {assessmentQuery.data.assessment.passingScorePct}% · Attempts used:{" "}
                          {assessmentQuery.data.attempts.length}/{assessmentQuery.data.assessment.attemptLimit} · Time:{" "}
                          {assessmentQuery.data.assessment.timeLimitMinutes}m
                        </p>
                      </div>

                      {!activeAttemptId && (
                        <button
                          type="button"
                          onClick={() => startAttemptMutation.mutate(assessmentQuery.data!.assessment.id)}
                          disabled={startAttemptMutation.isPending}
                          className="btn-primary rounded-lg px-4 py-2 text-sm font-medium"
                        >
                          {startAttemptMutation.isPending ? "Starting..." : "Start Assessment Attempt"}
                        </button>
                      )}
                    </div>

                    {latestGradeResult && (
                      <div
                        className="mt-5 rounded-xl border p-4"
                        style={{
                          backgroundColor: latestGradeResult.passed
                            ? "var(--accent-primary-soft)"
                            : "var(--danger-soft)",
                          borderColor: latestGradeResult.passed ? "var(--accent-primary)" : "var(--danger)",
                        }}
                      >
                        <p className="font-semibold text-sm">
                          Graded Result: {latestGradeResult.scorePct}% —{" "}
                          {latestGradeResult.passed ? "PASSED" : "BELOW PASSING THRESHOLD"}
                        </p>
                      </div>
                    )}

                    {activeAttemptId && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          submitAttemptMutation.mutate(activeAttemptId);
                        }}
                        className="mt-6 space-y-5"
                      >
                        {assessmentQuery.data.assessment.questions.map((q, idx) => (
                          <div key={q.id} className="surface-subtle rounded-xl p-4">
                            <p className="text-sm font-semibold">
                              {idx + 1}. {q.prompt}{" "}
                              <span className="font-code text-xs" style={{ color: "var(--text-muted)" }}>
                                ({q.points} pts · {q.type === "multi_choice" ? "Select all that apply" : "Single choice"})
                              </span>
                            </p>
                            <div className="mt-3 space-y-2">
                              {q.options.map((opt) => {
                                if (q.type === "single_choice") {
                                  return (
                                    <label key={opt} className="flex items-center gap-2.5 text-sm cursor-pointer">
                                      <input
                                        type="radio"
                                        name={q.id}
                                        value={opt}
                                        checked={answers[q.id] === opt}
                                        onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                                      />
                                      <span>{opt}</span>
                                    </label>
                                  );
                                }
                                const current = Array.isArray(answers[q.id]) ? (answers[q.id] as string[]) : [];
                                const checked = current.includes(opt);
                                return (
                                  <label key={opt} className="flex items-center gap-2.5 text-sm cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => {
                                        const next = checked
                                          ? current.filter((x) => x !== opt)
                                          : [...current, opt];
                                        setAnswers((prev) => ({ ...prev, [q.id]: next }));
                                      }}
                                    />
                                    <span>{opt}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                        <button
                          type="submit"
                          disabled={submitAttemptMutation.isPending}
                          className="btn-primary rounded-lg px-5 py-2.5 text-sm font-medium"
                        >
                          {submitAttemptMutation.isPending ? "Grading via Python Engine..." : "Submit Attempt"}
                        </button>
                      </form>
                    )}

                    {assessmentQuery.data.attempts.length > 0 && (
                      <div className="mt-7">
                        <h3 className="text-sm font-semibold">Attempt History</h3>
                        {/* Mobile Cards */}
                        <div className="mt-2 space-y-2 sm:hidden">
                          {assessmentQuery.data.attempts.map((att) => (
                            <div key={att.id} className="surface-subtle flex items-center justify-between rounded-xl p-3 text-xs">
                              <div>
                                <p className="font-code font-semibold">Attempt #{att.attemptNumber}</p>
                                <p style={{ color: "var(--text-muted)" }}>{att.status} · {att.scorePct}%</p>
                              </div>
                              <div>
                                {att.status === "in_progress" ? (
                                  <button
                                    type="button"
                                    onClick={() => setActiveAttemptId(att.id)}
                                    className="underline font-medium"
                                    style={{ color: "var(--accent-primary)" }}
                                  >
                                    Resume
                                  </button>
                                ) : att.passed ? (
                                  <span className="font-semibold" style={{ color: "var(--accent-primary)" }}>Passed</span>
                                ) : (
                                  <span className="font-semibold" style={{ color: "var(--danger)" }}>Not Passed</span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                        {/* Desktop/Tablet Table */}
                        <div className="mt-2 hidden sm:block overflow-x-auto">
                          <table className="w-full text-left text-xs sm:text-sm">
                            <thead>
                              <tr className="border-b" style={{ borderColor: "var(--border-hairline)", color: "var(--text-muted)" }}>
                                <th className="py-2 pr-4">Attempt</th>
                                <th className="py-2 pr-4">Status</th>
                                <th className="py-2 pr-4">Score</th>
                                <th className="py-2">Outcome</th>
                              </tr>
                            </thead>
                            <tbody>
                              {assessmentQuery.data.attempts.map((att) => (
                                <tr key={att.id} className="border-b" style={{ borderColor: "var(--border-hairline)" }}>
                                  <td className="py-2.5 pr-4 font-code">#{att.attemptNumber}</td>
                                  <td className="py-2.5 pr-4">{att.status}</td>
                                  <td className="py-2.5 pr-4 font-code">{att.scorePct}%</td>
                                  <td className="py-2.5 font-medium">
                                    {att.status === "in_progress" ? (
                                      <button
                                        type="button"
                                        onClick={() => setActiveAttemptId(att.id)}
                                        className="underline"
                                        style={{ color: "var(--accent-primary)" }}
                                      >
                                        Resume
                                      </button>
                                    ) : att.passed ? (
                                      <span style={{ color: "var(--accent-primary)" }}>Passed</span>
                                    ) : (
                                      <span style={{ color: "var(--danger)" }}>Not Passed</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {tab.kind === "assignment" && (() => {
              const asg = assignments.find((a) => a.id === tab.id);
              if (!asg) return null;
              const existingSub = mySubmissionsQuery.data?.submissions.find(
                (s) => s.assignment_id === asg.id
              );

              return (
                <div>
                  <h2 className="font-editorial text-2xl font-semibold">{asg.title}</h2>
                  <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {asg.instructions}
                  </p>

                  <div className="mt-5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                      Grading Rubric ({asg.maxPoints} pts total · Pass: {asg.passingScorePct}%)
                    </h3>
                    <div className="mt-2 space-y-2">
                      {asg.rubric.map((crit) => (
                        <div key={crit.id} className="surface-subtle flex items-center justify-between rounded-lg px-3.5 py-2 text-sm">
                          <span>{crit.title}</span>
                          <span className="font-code text-xs font-semibold">{crit.max_points} pts</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {existingSub && (
                    <div className="mt-6 rounded-xl border p-4" style={{ borderColor: "var(--border-strong)" }}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold">Latest Submission ({existingSub.status})</span>
                        {existingSub.scorePct !== null && (
                          <span className="font-code text-sm font-semibold" style={{ color: existingSub.passed ? "var(--accent-primary)" : "var(--danger)" }}>
                            {existingSub.scorePct}% ({existingSub.passed ? "Passed" : "Needs Revision"})
                          </span>
                        )}
                      </div>
                      {existingSub.feedback && (
                        <p className="mt-2 text-sm" style={{ color: "var(--text-secondary)" }}>
                          Assessor Feedback: {existingSub.feedback}
                        </p>
                      )}
                    </div>
                  )}

                  {user && activeEnrollment && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        submitAssignmentMutation.mutate(asg.id);
                      }}
                      className="mt-6 space-y-4 border-t pt-5"
                      style={{ borderColor: "var(--border-hairline)" }}
                    >
                      <div>
                        <label htmlFor="asg-text" className="block text-sm font-medium">
                          Submission Response / Engineering Brief
                        </label>
                        <textarea
                          id="asg-text"
                          rows={4}
                          value={submissionText}
                          onChange={(e) => setSubmissionText(e.target.value)}
                          placeholder="Write your solution or summary notes..."
                          className="mt-1.5 w-full rounded-lg border p-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700"
                          style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                        />
                      </div>
                      <div>
                        <label htmlFor="asg-file" className="block text-sm font-medium">
                          Optional Attachment (PDF, DOCX, MD, TXT, ZIP up to 10MB)
                        </label>
                        <input
                          id="asg-file"
                          type="file"
                          onChange={(e) => setSubmissionFile(e.target.files?.[0] || null)}
                          className="mt-1.5 block w-full text-xs"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submitAssignmentMutation.isPending}
                        className="btn-primary rounded-lg px-5 py-2.5 text-sm font-medium"
                      >
                        {submitAssignmentMutation.isPending ? "Submitting..." : "Submit Assignment"}
                      </button>
                    </form>
                  )}
                </div>
              );
            })()}
          </div>
        </section>
      </div>
    </div>
  );
}
