"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Plus,
  RefreshCw,
  Shield,
  Wrench,
} from "lucide-react";
import { ProgressRing } from "@/components/Motion";
import { useAuth } from "@/context/AuthContext";
import { API_BASE_URL, ApiClientError, apiFetch } from "@/lib/api";

type WorkspaceTab = "learning" | "authoring" | "analytics" | "grading" | "admin";

export default function DashboardPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, accessToken, isLoading } = useAuth();
  const [tab, setTab] = useState<WorkspaceTab>("learning");
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Course Builder State
  const [courseTitle, setCourseTitle] = useState("");
  const [courseSlug, setCourseSlug] = useState("");
  const [courseCategory, setCourseCategory] = useState("Backend & Data");
  const [courseLevel, setCourseLevel] = useState<"Beginner" | "Intermediate" | "Advanced">("Intermediate");
  const [coursePrice, setCoursePrice] = useState("0");
  const [courseDesc, setCourseDesc] = useState("");
  const [csvSample, setCsvSample] = useState(
    "id,type,prompt,options,correct_answers,points\nq1,single_choice,Which clause prevents TOCTOU races in Postgres?,FOR UPDATE|NOLOCK|OFFSET,FOR UPDATE,10"
  );
  const [csvPreviewCount, setCsvPreviewCount] = useState<number | null>(null);

  // Grading State
  const [selectedSubmissionId, setSelectedSubmissionId] = useState<string | null>(null);
  const [criterionScores, setCriterionScores] = useState<Record<string, number>>({});
  const [gradingFeedback, setGradingFeedback] = useState("");

  // Admin Incident Reconcile State
  const [reconcileEnrollmentId, setReconcileEnrollmentId] = useState("");

  useEffect(() => {
    if (!isLoading && !user) {
      router.replace("/login");
    } else if (user) {
      if (user.role === "assessor") setTab("grading");
      else if (user.role === "course_author") setTab("authoring");
      else if (user.role === "instructor") setTab("analytics");
      else if (user.role === "admin") setTab("admin");
      else setTab("learning");
    }
  }, [isLoading, user, router]);

  const enrollmentsQuery = useQuery({
    queryKey: ["my-enrollments", accessToken],
    queryFn: () =>
      apiFetch<{
        enrollments: Array<{
          id: string;
          courseId: string;
          courseSlug: string;
          courseTitle: string;
          category: string;
          level: string;
          status: string;
          progressPct: number;
          certificateCode: string | null;
        }>;
      }>("/enrollments/my", { token: accessToken }),
    enabled: Boolean(accessToken),
  });

  const certsQuery = useQuery({
    queryKey: ["my-certs", accessToken],
    queryFn: () =>
      apiFetch<{
        certificates: Array<{
          id: string;
          certificate_code: string;
          course_title: string;
          final_score_pct: number;
          issued_at: string;
        }>;
      }>("/certificates/my", { token: accessToken }),
    enabled: Boolean(accessToken),
  });

  const notificationsQuery = useQuery({
    queryKey: ["my-notifications", accessToken],
    queryFn: () =>
      apiFetch<{
        unreadCount: number;
        notifications: Array<{
          id: string;
          channel: string;
          event_type: string;
          title: string;
          body: string;
          is_read: boolean;
          created_at: string;
          metadata_json: { icsAttached?: boolean };
        }>;
      }>("/notifications/my", { token: accessToken }),
    enabled: Boolean(accessToken),
  });

  const isStaff = user && ["instructor", "course_author", "assessor", "admin"].includes(user.role);
  const canGrade = user && ["assessor", "instructor", "admin"].includes(user.role);
  const canAuthor = user && ["course_author", "instructor", "admin"].includes(user.role);
  const isAdmin = user?.role === "admin";

  const analyticsQuery = useQuery({
    queryKey: ["analytics-overview", accessToken],
    queryFn: () =>
      apiFetch<{
        source: string;
        total_enrollments: number;
        overall_completion_rate_pct: number;
        average_progress_pct: number;
        average_assessment_pct: number | null;
        at_risk_count: number;
        high_risk_count: number;
        courses: Array<{
          course_id: string;
          course_title: string;
          total_enrolled: number;
          completed_count: number;
          completion_rate_pct: number;
          avg_progress_pct: number;
        }>;
        score_distribution: Array<{ label: string; count: number }>;
        at_risk_learners: Array<{
          user_id: string;
          full_name: string;
          email: string;
          course_title: string;
          risk_level: string;
          risk_score: number;
          risk_reasons: string[];
          progress_pct: number;
        }>;
      }>("/analytics/overview", { token: accessToken }),
    enabled: Boolean(accessToken && isStaff),
  });

  const submissionsQuery = useQuery({
    queryKey: ["grading-submissions", accessToken],
    queryFn: () =>
      apiFetch<{
        submissions: Array<{
          id: string;
          assignmentTitle: string;
          courseTitle: string;
          learnerName: string;
          learnerEmail: string;
          submissionText: string;
          attachmentName: string | null;
          status: string;
          isLate: boolean;
          submittedAt: string;
          rubric: Array<{ id: string; title: string; max_points: number }>;
          grade: { scorePct: number; passed: boolean; feedback: string } | null;
        }>;
      }>("/assignments/submissions", { token: accessToken }),
    enabled: Boolean(accessToken && canGrade),
  });

  const adminQuery = useQuery({
    queryKey: ["admin-overview", accessToken],
    queryFn: () =>
      apiFetch<{
        kpis: {
          users: number;
          courses: number;
          enrollments: number;
          certificates: number;
          deadLetterJobs: number;
        };
        users: Array<{
          id: string;
          email: string;
          full_name: string;
          role: string;
          is_active: boolean;
        }>;
        jobs: Array<{
          id: string;
          job_type: string;
          idempotency_key: string;
          status: string;
          attempts: number;
          last_error: string | null;
        }>;
        auditLogs: Array<{
          id: string;
          actor_email: string | null;
          actor_role: string;
          action: string;
          resource_type: string;
          created_at: string;
        }>;
      }>("/admin/overview", { token: accessToken }),
    enabled: Boolean(accessToken && isAdmin),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/notifications/${id}/read`, { method: "PATCH", token: accessToken }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["my-notifications"] }),
  });

  const createCourseMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ course: { id: string; slug: string; title: string } }>("/courses", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({
          title: courseTitle,
          slug: courseSlug,
          category: courseCategory,
          level: courseLevel,
          priceCents: Math.round(Number(coursePrice || 0) * 100),
          description: courseDesc,
        }),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(`Draft course "${res.course.title}" created (${res.course.slug}).`);
      setCourseTitle("");
      setCourseSlug("");
      setCourseDesc("");
      queryClient.invalidateQueries({ queryKey: ["catalog"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to create course"),
  });

  const gradeMutation = useMutation({
    mutationFn: (submission: NonNullable<typeof submissionsQuery.data>["submissions"][number]) =>
      apiFetch(`/submissions/${submission.id}/grade`, {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({
          scores: submission.rubric.map((c) => ({
            criterion_id: c.id,
            awarded_points: Number(criterionScores[c.id] ?? 0),
            comment: "",
          })),
          feedback: gradingFeedback,
        }),
      }),
    onSuccess: () => {
      setSelectedSubmissionId(null);
      setGradingFeedback("");
      setErrorMsg(null);
      setNotice("Rubric evaluation saved and learner notified.");
      queryClient.invalidateQueries({ queryKey: ["grading-submissions"] });
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to submit grade"),
  });

  const retryJobMutation = useMutation({
    mutationFn: (jobId: string) =>
      apiFetch(`/admin/jobs/${jobId}/retry`, { method: "POST", token: accessToken }),
    onSuccess: () => {
      setNotice("Job re-queued and processed.");
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
    },
  });

  const updateUserRoleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) =>
      apiFetch(`/admin/users/${id}`, {
        method: "PATCH",
        token: accessToken,
        body: JSON.stringify({ role }),
      }),
    onSuccess: () => {
      setNotice("User role updated and recorded in audit log.");
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
    },
  });

  const reconcileMutation = useMutation({
    mutationFn: (enrollmentId: string) =>
      apiFetch<{ previousPct: number; recomputedPct: number }>(
        `/admin/incidents/reconcile-progress/${enrollmentId}`,
        { method: "POST", token: accessToken }
      ),
    onSuccess: (res) => {
      setErrorMsg(null);
      setNotice(`Progress reconciled: ${res.previousPct}% -> ${res.recomputedPct}%`);
      setReconcileEnrollmentId("");
    },
    onError: (err) => setErrorMsg(err instanceof ApiClientError ? err.message : "Reconciliation failed"),
  });

  const handleCsvPreview = async () => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ imported_count: number }>("/assessments/import-csv", {
        method: "POST",
        token: accessToken,
        body: JSON.stringify({ csvContent: csvSample }),
      });
      setCsvPreviewCount(res.imported_count);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiClientError
          ? err.message
          : "Start the Python FastAPI service on port 8000 to validate CSV imports."
      );
    }
  };

  if (isLoading || !user) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-10">
        <div className="surface-card h-64 animate-pulse rounded-2xl" />
      </div>
    );
  }

  const tabs: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode; visible: boolean }> = [
    { id: "learning", label: "My Learning", icon: <BookOpen className="h-4 w-4" />, visible: true },
    { id: "authoring", label: "Course Builder", icon: <Plus className="h-4 w-4" />, visible: Boolean(canAuthor) },
    { id: "analytics", label: "Cohort Analytics", icon: <BarChart3 className="h-4 w-4" />, visible: Boolean(isStaff) },
    { id: "grading", label: "Grading Queue", icon: <ClipboardList className="h-4 w-4" />, visible: Boolean(canGrade) },
    { id: "admin", label: "Admin & Incidents", icon: <Shield className="h-4 w-4" />, visible: Boolean(isAdmin) },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b pb-6 sm:flex-row sm:items-end sm:justify-between" style={{ borderColor: "var(--border-hairline)" }}>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--accent-primary)" }}>
            {user.department} · {user.role.replace("_", " ")}
          </p>
          <h1 className="font-editorial mt-1 text-3xl font-semibold">
            Welcome, {user.fullName}
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {tabs
            .filter((t) => t.visible)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-medium transition-colors"
                style={{
                  backgroundColor: tab === t.id ? "var(--accent-primary)" : "var(--bg-surface)",
                  color: tab === t.id ? "#ffffff" : "var(--text-primary)",
                  border: `1px solid ${tab === t.id ? "var(--accent-primary)" : "var(--border-hairline)"}`,
                }}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            ))}
        </div>
      </div>

      {notice && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm" style={{ backgroundColor: "var(--accent-primary-soft)", borderColor: "var(--accent-primary)", color: "var(--accent-primary)" }}>
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {errorMsg && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm" style={{ backgroundColor: "var(--danger-soft)", borderColor: "var(--danger)", color: "var(--danger)" }}>
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 1: LEARNER */}
      {tab === "learning" && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-8 space-y-6">
            <div className="surface-card rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <h2 className="font-editorial text-xl font-semibold">Enrolled Courses</h2>
                <Link href="/courses" className="text-xs font-medium underline" style={{ color: "var(--accent-primary)" }}>
                  Browse Catalog
                </Link>
              </div>
              <div className="mt-4 space-y-3">
                {(enrollmentsQuery.data?.enrollments || []).length === 0 ? (
                  <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    You have not enrolled in any courses yet. Visit the catalog to begin.
                  </p>
                ) : (
                  enrollmentsQuery.data?.enrollments.map((enr) => (
                    <div key={enr.id} className="surface-subtle rounded-xl p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <Link href={`/courses/${enr.courseSlug}`} className="font-semibold hover:underline">
                            {enr.courseTitle}
                          </Link>
                          <p className="text-xs mt-0.5" style={{ color: "var(--text-muted)" }}>
                            {enr.category} · {enr.level} · Status: {enr.status}
                          </p>
                        </div>
                        <Link href={`/courses/${enr.courseSlug}`} className="btn-outline rounded-lg px-3 py-1.5 text-xs font-medium">
                          Continue
                        </Link>
                      </div>
                      <div className="mt-3 flex items-center gap-3">
                        <div className="h-2 flex-1 overflow-hidden rounded-full" style={{ backgroundColor: "var(--border-hairline)" }}>
                          <div
                            className="h-full rounded-full"
                            style={{ width: `${enr.progressPct}%`, backgroundColor: "var(--accent-primary)" }}
                          />
                        </div>
                        <span className="font-code text-xs font-semibold">{enr.progressPct}%</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="surface-card rounded-2xl p-5 sm:p-6">
              <h2 className="font-editorial text-xl font-semibold">Earned Certificates</h2>
              <div className="mt-4 space-y-3">
                {(certsQuery.data?.certificates || []).length === 0 ? (
                  <p className="text-sm" style={{ color: "var(--text-secondary)" }}>
                    Complete all required lessons, assessments, and assignments to earn a certificate.
                  </p>
                ) : (
                  certsQuery.data?.certificates.map((cert) => (
                    <div key={cert.id} className="surface-subtle flex flex-wrap items-center justify-between gap-3 rounded-xl p-4">
                      <div className="flex items-center gap-3">
                        <Award className="h-5 w-5" style={{ color: "var(--accent-primary)" }} />
                        <div>
                          <p className="font-medium text-sm">{cert.course_title}</p>
                          <p className="font-code text-xs" style={{ color: "var(--text-muted)" }}>
                            {cert.certificate_code} · Score: {cert.final_score_pct}%
                          </p>
                        </div>
                      </div>
                      <Link
                        href={`/verify/${encodeURIComponent(cert.certificate_code)}`}
                        className="btn-outline rounded-lg px-3 py-1.5 text-xs font-medium"
                      >
                        View Credential
                      </Link>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          <aside className="min-w-0 lg:col-span-4">
            <div className="surface-card rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-editorial text-xl font-semibold">
                  <Bell className="h-4.5 w-4.5" />
                  Notifications
                </h2>
                <span className="font-code text-xs" style={{ color: "var(--accent-primary)" }}>
                  {notificationsQuery.data?.unreadCount ?? 0} unread
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {(notificationsQuery.data?.notifications || []).map((n) => (
                  <div key={n.id} className="surface-subtle rounded-xl p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-sm">{n.title}</p>
                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={() => markReadMutation.mutate(n.id)}
                          className="underline shrink-0"
                          style={{ color: "var(--accent-primary)" }}
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                    <p className="mt-1 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                      {n.body}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
                      <span className="font-code">{n.channel}</span>
                      {n.metadata_json?.icsAttached && (
                        <a
                          href={`${API_BASE_URL}/notifications/${n.id}/ics`}
                          className="inline-flex items-center gap-1 underline"
                          style={{ color: "var(--accent-primary)" }}
                        >
                          <Calendar className="h-3 w-3" />
                          Download .ics
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: AUTHORING */}
      {tab === "authoring" && canAuthor && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-7 surface-card rounded-2xl p-5 sm:p-6">
            <h2 className="font-editorial text-xl font-semibold">Create New Course Draft</h2>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              Creates an audited Version 1 course revision ready for topic, lesson, and assessment authoring.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createCourseMutation.mutate();
              }}
              className="mt-4 space-y-3.5"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium">Course Title</label>
                  <input
                    required
                    value={courseTitle}
                    onChange={(e) => {
                      setCourseTitle(e.target.value);
                      if (!courseSlug) {
                        setCourseSlug(
                          e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9]+/g, "-")
                            .replace(/(^-|-$)/g, "")
                        );
                      }
                    }}
                    placeholder="Event-Driven Microservices"
                    className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                    style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">URL Slug</label>
                  <input
                    required
                    value={courseSlug}
                    onChange={(e) => setCourseSlug(e.target.value)}
                    placeholder="event-driven-microservices"
                    className="mt-1 w-full rounded-lg border px-3 py-2 font-code text-sm"
                    style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs font-medium">Category</label>
                  <input
                    value={courseCategory}
                    onChange={(e) => setCourseCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                    style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Level</label>
                  <select
                    value={courseLevel}
                    onChange={(e) => setCourseLevel(e.target.value as "Beginner" | "Intermediate" | "Advanced")}
                    className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
                    style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                  >
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium">Price (USD)</label>
                  <input
                    type="number"
                    min="0"
                    value={coursePrice}
                    onChange={(e) => setCoursePrice(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-3 py-2 font-code text-sm"
                    style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium">Course Description</label>
                <textarea
                  required
                  rows={3}
                  value={courseDesc}
                  onChange={(e) => setCourseDesc(e.target.value)}
                  placeholder="Detailed curriculum objectives and prerequisite notes..."
                  className="mt-1 w-full rounded-lg border p-3 text-sm"
                  style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                />
              </div>
              <button
                type="submit"
                disabled={createCourseMutation.isPending}
                className="btn-primary rounded-lg px-5 py-2.5 text-sm font-medium"
              >
                {createCourseMutation.isPending ? "Creating..." : "Create Course Draft"}
              </button>
            </form>
          </div>

          <div className="min-w-0 lg:col-span-5 surface-card rounded-2xl p-5 sm:p-6">
            <h2 className="font-editorial text-xl font-semibold">CSV Question Bank Validator</h2>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              Validates pipe-separated options & answers via the Python FastAPI utility before publishing.
            </p>
            <textarea
              rows={5}
              value={csvSample}
              onChange={(e) => setCsvSample(e.target.value)}
              className="mt-3 w-full rounded-lg border p-3 font-code text-xs"
              style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <button type="button" onClick={handleCsvPreview} className="btn-outline rounded-lg px-4 py-2 text-xs font-medium">
                Validate via FastAPI
              </button>
              {csvPreviewCount !== null && (
                <span className="font-code text-xs font-semibold" style={{ color: "var(--accent-primary)" }}>
                  Validated {csvPreviewCount} question(s)
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: COHORT ANALYTICS */}
      {tab === "analytics" && isStaff && (
        <div className="mt-6 space-y-6 animate-fade-up">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="surface-card surface-card-interactive rounded-xl p-4">
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>Active Enrollments</p>
              <p className="mt-1 font-code text-2xl font-semibold">
                {analyticsQuery.data?.total_enrollments ?? 0}
              </p>
            </div>
            <div className="surface-card surface-card-interactive flex items-center justify-between rounded-xl p-4">
              <div>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>Completion Rate</p>
                <p className="mt-1 font-code text-2xl font-semibold" style={{ color: "var(--accent-primary)" }}>
                  {analyticsQuery.data?.overall_completion_rate_pct ?? 0}%
                </p>
              </div>
              <ProgressRing percentage={analyticsQuery.data?.overall_completion_rate_pct ?? 0} size={52} strokeWidth={5} />
            </div>
            <div className="surface-card surface-card-interactive flex items-center justify-between rounded-xl p-4">
              <div>
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>Average Progress</p>
                <p className="mt-1 font-code text-2xl font-semibold">
                  {analyticsQuery.data?.average_progress_pct ?? 0}%
                </p>
              </div>
              <ProgressRing percentage={analyticsQuery.data?.average_progress_pct ?? 0} size={52} strokeWidth={5} />
            </div>
            <div className="surface-card surface-card-interactive rounded-xl p-4">
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>At-Risk Learners</p>
              <p className="mt-1 font-code text-2xl font-semibold" style={{ color: "var(--accent-amber)" }}>
                {analyticsQuery.data?.at_risk_count ?? 0}
              </p>
            </div>
          </div>

          {(analyticsQuery.data?.score_distribution || []).length > 0 && (
            <div className="surface-card rounded-2xl p-5 sm:p-6">
              <h2 className="font-editorial text-xl font-semibold">Cohort Score Distribution</h2>
              <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {analyticsQuery.data?.score_distribution.map((bucket) => {
                  const maxCount = Math.max(
                    1,
                    ...(analyticsQuery.data?.score_distribution.map((b) => b.count) || [1])
                  );
                  const heightPct = Math.max(12, Math.round((bucket.count / maxCount) * 100));
                  return (
                    <div key={bucket.label} className="surface-subtle rounded-xl p-3 flex flex-col justify-end h-36">
                      <div className="flex-1 flex items-end pb-2">
                        <div
                          className="w-full rounded-lg transition-all duration-700"
                          style={{
                            height: `${heightPct}%`,
                            backgroundColor: "var(--accent-primary)",
                            opacity: bucket.count === 0 ? 0.25 : 0.9,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-code">{bucket.label}</span>
                        <span className="font-code font-semibold">{bucket.count}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="surface-card rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-editorial text-xl font-semibold">At-Risk Learner Indicators</h2>
              <span className="font-code text-xs" style={{ color: "var(--text-muted)" }}>
                Engine: {analyticsQuery.data?.source || "loading"}
              </span>
            </div>
            {/* Mobile stacked cards */}
            <div className="mt-4 space-y-3 md:hidden">
              {(analyticsQuery.data?.at_risk_learners || []).length === 0 ? (
                <p className="py-4 text-center text-xs" style={{ color: "var(--text-muted)" }}>
                  No learners currently flagged under deterministic risk thresholds.
                </p>
              ) : (
                analyticsQuery.data?.at_risk_learners.map((r) => (
                  <div key={`${r.user_id}-${r.course_title}-m`} className="surface-subtle rounded-xl p-3.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">{r.full_name}</span>
                      <span className="font-code uppercase font-semibold" style={{ color: "var(--accent-amber)" }}>
                        {r.risk_level} ({r.progress_pct}%)
                      </span>
                    </div>
                    <p style={{ color: "var(--text-secondary)" }}>{r.course_title}</p>
                    <p style={{ color: "var(--text-muted)" }}>{r.risk_reasons.join("; ")}</p>
                  </div>
                ))
              )}
            </div>
            {/* Desktop/Tablet Table */}
            <div className="mt-4 hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b" style={{ borderColor: "var(--border-hairline)", color: "var(--text-muted)" }}>
                    <th className="py-2 pr-4">Learner</th>
                    <th className="py-2 pr-4">Course</th>
                    <th className="py-2 pr-4">Progress</th>
                    <th className="py-2 pr-4">Risk</th>
                    <th className="py-2">Deterministic Reasons</th>
                  </tr>
                </thead>
                <tbody>
                  {(analyticsQuery.data?.at_risk_learners || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center" style={{ color: "var(--text-muted)" }}>
                        No learners currently flagged under deterministic risk thresholds.
                      </td>
                    </tr>
                  ) : (
                    analyticsQuery.data?.at_risk_learners.map((r) => (
                      <tr key={`${r.user_id}-${r.course_title}`} className="border-b" style={{ borderColor: "var(--border-hairline)" }}>
                        <td className="py-3 pr-4 font-medium">{r.full_name}</td>
                        <td className="py-3 pr-4">{r.course_title}</td>
                        <td className="py-3 pr-4 font-code">{r.progress_pct}%</td>
                        <td className="py-3 pr-4 font-code uppercase">{r.risk_level}</td>
                        <td className="py-3">{r.risk_reasons.join("; ")}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: ASSESSOR GRADING QUEUE */}
      {tab === "grading" && canGrade && (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-6 space-y-3">
            <h2 className="font-editorial text-xl font-semibold">Assignment Submissions</h2>
            {(submissionsQuery.data?.submissions || []).map((sub) => (
              <button
                key={sub.id}
                type="button"
                onClick={() => {
                  setSelectedSubmissionId(sub.id);
                  const defaults: Record<string, number> = {};
                  sub.rubric.forEach((c) => {
                    defaults[c.id] = Math.round(c.max_points * 0.85);
                  });
                  setCriterionScores(defaults);
                  setGradingFeedback(sub.grade?.feedback || "");
                }}
                className="surface-card w-full rounded-xl p-4 text-left transition-colors"
                style={{
                  borderColor:
                    selectedSubmissionId === sub.id ? "var(--accent-primary)" : "var(--border-hairline)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{sub.assignmentTitle}</span>
                  <span className="font-code text-xs uppercase" style={{ color: "var(--accent-amber)" }}>
                    {sub.status}
                  </span>
                </div>
                <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                  {sub.learnerName} ({sub.learnerEmail}) · {sub.courseTitle}
                </p>
                {sub.grade && (
                  <p className="mt-1.5 font-code text-xs" style={{ color: "var(--accent-primary)" }}>
                    Score: {sub.grade.scorePct}% ({sub.grade.passed ? "Passed" : "Below threshold"})
                  </p>
                )}
              </button>
            ))}
          </div>

          <div className="min-w-0 lg:col-span-6">
            {(() => {
              const selected = submissionsQuery.data?.submissions.find(
                (s) => s.id === selectedSubmissionId
              );
              if (!selected) {
                return (
                  <div className="surface-card rounded-2xl p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                    Select a submission from the queue to review and score its rubric.
                  </div>
                );
              }
              return (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    gradeMutation.mutate(selected);
                  }}
                  className="surface-card rounded-2xl p-5 sm:p-6 space-y-4"
                >
                  <div>
                    <h3 className="font-editorial text-xl font-semibold">{selected.assignmentTitle}</h3>
                    <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                      Submitted by {selected.learnerName} {selected.isLate ? "(LATE)" : ""}
                    </p>
                  </div>
                  <div className="surface-subtle rounded-xl p-3.5 text-sm leading-relaxed">
                    {selected.submissionText}
                  </div>
                  <div className="space-y-3">
                    {selected.rubric.map((c) => (
                      <div key={c.id} className="flex items-center justify-between gap-3">
                        <label className="text-sm font-medium">
                          {c.title}{" "}
                          <span className="font-code text-xs" style={{ color: "var(--text-muted)" }}>
                            (max {c.max_points})
                          </span>
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={c.max_points}
                          value={criterionScores[c.id] ?? 0}
                          onChange={(e) =>
                            setCriterionScores((prev) => ({
                              ...prev,
                              [c.id]: Number(e.target.value),
                            }))
                          }
                          className="w-24 rounded-lg border px-3 py-1.5 font-code text-sm"
                          style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                        />
                      </div>
                    ))}
                  </div>
                  <div>
                    <label className="block text-sm font-medium">Assessor Feedback</label>
                    <textarea
                      required
                      rows={3}
                      value={gradingFeedback}
                      onChange={(e) => setGradingFeedback(e.target.value)}
                      placeholder="Provide constructive criterion-level feedback..."
                      className="mt-1.5 w-full rounded-lg border p-3 text-sm"
                      style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={gradeMutation.isPending}
                    className="btn-primary w-full rounded-lg py-2.5 text-sm font-medium"
                  >
                    {gradeMutation.isPending ? "Aggregating Rubric..." : "Save Rubric Grade"}
                  </button>
                </form>
              );
            })()}
          </div>
        </div>
      )}

      {/* TAB 5: ADMIN & INCIDENT RECOVERY */}
      {tab === "admin" && isAdmin && adminQuery.data && (
        <div className="mt-6 space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {Object.entries(adminQuery.data.kpis).map(([k, v]) => (
              <div key={k} className="surface-card rounded-xl p-4">
                <p className="text-xs capitalize" style={{ color: "var(--text-muted)" }}>{k}</p>
                <p className="mt-1 font-code text-2xl font-semibold">{v}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="min-w-0 lg:col-span-7 surface-card rounded-2xl p-5">
              <h2 className="font-editorial text-xl font-semibold">User & Role Governance</h2>
              {/* Mobile stacked user cards */}
              <div className="mt-3 space-y-2.5 md:hidden">
                {adminQuery.data.users.map((u) => (
                  <div key={`${u.id}-m`} className="surface-subtle flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{u.full_name}</p>
                      <p className="font-code truncate" style={{ color: "var(--text-muted)" }}>{u.email}</p>
                    </div>
                    <select
                      aria-label={`Mobile role for ${u.email}`}
                      value={u.role}
                      onChange={(e) =>
                        updateUserRoleMutation.mutate({ id: u.id, role: e.target.value })
                      }
                      className="min-h-[36px] rounded border px-2 py-1 text-xs"
                      style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                    >
                      <option value="learner">learner</option>
                      <option value="instructor">instructor</option>
                      <option value="course_author">course_author</option>
                      <option value="assessor">assessor</option>
                      <option value="admin">admin</option>
                    </select>
                  </div>
                ))}
              </div>
              <div className="mt-3 hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b" style={{ borderColor: "var(--border-hairline)", color: "var(--text-muted)" }}>
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Email</th>
                      <th className="py-2">Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {adminQuery.data.users.map((u) => (
                      <tr key={u.id} className="border-b" style={{ borderColor: "var(--border-hairline)" }}>
                        <td className="py-2.5 pr-3 font-medium">{u.full_name}</td>
                        <td className="py-2.5 pr-3 font-code text-xs">{u.email}</td>
                        <td className="py-2.5">
                          <select
                            aria-label={`Role for ${u.email}`}
                            value={u.role}
                            onChange={(e) =>
                              updateUserRoleMutation.mutate({ id: u.id, role: e.target.value })
                            }
                            className="rounded border px-2 py-1 text-xs"
                            style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                          >
                            <option value="learner">learner</option>
                            <option value="instructor">instructor</option>
                            <option value="course_author">course_author</option>
                            <option value="assessor">assessor</option>
                            <option value="admin">admin</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="min-w-0 lg:col-span-5 space-y-6">
              <div className="surface-card rounded-2xl p-5">
                <h2 className="flex items-center gap-2 font-editorial text-xl font-semibold">
                  <Wrench className="h-4.5 w-4.5 shrink-0" />
                  Incident Progress Reconciliation
                </h2>
                <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
                  Recompute an enrollment&apos;s progress percentage atomically from verified lesson completions.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (reconcileEnrollmentId.trim()) {
                      reconcileMutation.mutate(reconcileEnrollmentId.trim());
                    }
                  }}
                  className="mt-3 flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    value={reconcileEnrollmentId}
                    onChange={(e) => setReconcileEnrollmentId(e.target.value)}
                    placeholder="Enrollment UUID"
                    className="min-h-[40px] flex-1 rounded-lg border px-3 py-2 font-code text-xs"
                    style={{ backgroundColor: "var(--bg-canvas)", borderColor: "var(--border-strong)" }}
                  />
                  <button type="submit" className="btn-outline min-h-[40px] rounded-lg px-3.5 py-2 text-xs font-medium">
                    Reconcile
                  </button>
                </form>
              </div>

              <div className="surface-card rounded-2xl p-5">
                <h2 className="font-editorial text-xl font-semibold">Background Jobs & Recovery</h2>
                <div className="mt-3 space-y-2.5 max-h-64 overflow-y-auto">
                  {adminQuery.data.jobs.map((job) => (
                    <div key={job.id} className="surface-subtle flex items-center justify-between gap-2 rounded-lg p-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-code font-medium truncate">{job.job_type}</p>
                        <p className="truncate" style={{ color: "var(--text-muted)" }}>
                          {job.status} · attempts: {job.attempts}
                        </p>
                      </div>
                      {["failed", "dead_letter"].includes(job.status) && (
                        <button
                          type="button"
                          onClick={() => retryJobMutation.mutate(job.id)}
                          className="btn-outline inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Retry
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
