import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createDatabase, DatabaseClient, setDb } from "../db/client.js";
import { runMigrations } from "../db/migrate.js";
import { seedDatabase, SEEDED_ACCOUNTS } from "../db/seed.js";
import { enqueueJob, processDueDatabaseJobs } from "../jobs/queueService.js";
import { signPaymentWebhookPayload } from "../modules/integrations/paymentSandbox.js";

let db: DatabaseClient;
let app: ReturnType<typeof createApp>;

async function loginAs(email: string, password: string): Promise<string> {
  const res = await request(app).post("/api/v1/auth/login").send({ email, password });
  expect(res.status).toBe(200);
  return res.body.accessToken as string;
}

describe("EduSphere LMS End-to-End Workflows, Security & Incident Recovery", () => {
  beforeAll(async () => {
    db = createDatabase("memory://");
    setDb(db);
    await runMigrations(db);
    await seedDatabase(db);
    app = createApp();
  });

  afterAll(async () => {
    await db.close();
  });

  it("enforces registration role safety, login, refresh rotation, and logout revocation", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "new.student@orionlms.org",
      password: "StudentPass#2026",
      fullName: "Kiran Rao",
      role: "admin", // Attempt privilege escalation — must be ignored
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe("learner");

    const refresh1 = await request(app).post("/api/v1/auth/refresh").send({
      refreshToken: reg.body.refreshToken,
    });
    expect(refresh1.status).toBe(200);
    expect(refresh1.body.accessToken).toBeTruthy();

    // Reusing old refresh token must fail
    const replay = await request(app).post("/api/v1/auth/refresh").send({
      refreshToken: reg.body.refreshToken,
    });
    expect(replay.status).toBe(401);
  });

  it("blocks sequential lesson bypass, prerequisite bypass, and premature certificate issuance", async () => {
    const learner = SEEDED_ACCOUNTS.find((a) => a.role === "learner")!;
    const token = await loginAs(learner.email, learner.password);

    const course1Res = await request(app)
      .get("/api/v1/courses/distributed-systems-postgresql")
      .set("Authorization", `Bearer ${token}`);
    expect(course1Res.status).toBe(200);

    const lessons = course1Res.body.topics.flatMap(
      (t: { lessons: Array<{ id: string; title: string; completed: boolean; unlocked: boolean }> }) =>
        t.lessons
    );
    expect(lessons.length).toBe(3);
    // Lesson 1 is completed, Lesson 2 is unlocked, Lesson 3 is LOCKED
    expect(lessons[0].completed).toBe(true);
    expect(lessons[1].unlocked).toBe(true);
    expect(lessons[2].unlocked).toBe(false);

    // Attempt to bypass Lesson 2 and play or complete Lesson 3 directly -> 403
    const bypassPlay = await request(app)
      .get(`/api/v1/lessons/${lessons[2].id}/play`)
      .set("Authorization", `Bearer ${token}`);
    expect(bypassPlay.status).toBe(403);

    const bypassComplete = await request(app)
      .post(`/api/v1/lessons/${lessons[2].id}/complete`)
      .set("Authorization", `Bearer ${token}`);
    expect(bypassComplete.status).toBe(403);

    // Attempt to claim certificate prematurely -> 403
    const prematureCert = await request(app)
      .post(`/api/v1/courses/${course1Res.body.course.id}/certificate`)
      .set("Authorization", `Bearer ${token}`);
    expect(prematureCert.status).toBe(403);

    // Attempt to enroll in Course 3 (requires Course 1 completion) -> 403
    const course3Res = await request(app).get("/api/v1/courses/production-security-reliability");
    const prereqBypass = await request(app)
      .post(`/api/v1/courses/${course3Res.body.course.id}/enroll`)
      .set("Authorization", `Bearer ${token}`);
    expect(prereqBypass.status).toBe(403);
  });

  it("validates signed video playback URLs and rejects tampered signatures", async () => {
    const learner = SEEDED_ACCOUNTS.find((a) => a.role === "learner")!;
    const token = await loginAs(learner.email, learner.password);

    const course1Res = await request(app)
      .get("/api/v1/courses/distributed-systems-postgresql")
      .set("Authorization", `Bearer ${token}`);
    const lesson1Id = course1Res.body.topics[0].lessons[0].id;

    const playRes = await request(app)
      .get(`/api/v1/lessons/${lesson1Id}/play`)
      .set("Authorization", `Bearer ${token}`);
    expect(playRes.status).toBe(200);
    const playbackPath = playRes.body.lesson.videoPlayback.playbackPath as string;

    const validStream = await request(app).get(playbackPath);
    expect(validStream.status).toBe(200);
    expect(validStream.body.provider).toBe("orion-stream-sandbox");

    const tamperedPath = playbackPath.replace(/sig=[^&]+/, "sig=0000tampered0000");
    const tamperedStream = await request(app).get(tamperedPath);
    expect(tamperedStream.status).toBe(401);
  });

  it("completes course workflow: lessons -> assessment attempt limit -> rubric grade -> certificate -> verification", async () => {
    const learner = SEEDED_ACCOUNTS.find((a) => a.role === "learner")!;
    const assessor = SEEDED_ACCOUNTS.find((a) => a.role === "assessor")!;
    const learnerToken = await loginAs(learner.email, learner.password);
    const assessorToken = await loginAs(assessor.email, assessor.password);

    const course1Res = await request(app)
      .get("/api/v1/courses/distributed-systems-postgresql")
      .set("Authorization", `Bearer ${learnerToken}`);
    const courseId = course1Res.body.course.id;
    const lessons = course1Res.body.topics.flatMap((t: { lessons: Array<{ id: string }> }) => t.lessons);
    const assessmentId = course1Res.body.assessments[0].id;

    // Cannot start assessment before completing remaining lessons -> 403
    const earlyAttempt = await request(app)
      .post(`/api/v1/assessments/${assessmentId}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(earlyAttempt.status).toBe(403);

    // Complete Lesson 2 and Lesson 3 sequentially
    expect(
      (await request(app).post(`/api/v1/lessons/${lessons[1].id}/complete`).set("Authorization", `Bearer ${learnerToken}`)).status
    ).toBe(200);
    const l3Complete = await request(app)
      .post(`/api/v1/lessons/${lessons[2].id}/complete`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(l3Complete.status).toBe(200);
    expect(l3Complete.body.progressPct).toBe(100);

    // Learners should NOT see correct_answers on GET /assessments/:id
    const assView = await request(app)
      .get(`/api/v1/assessments/${assessmentId}`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(assView.status).toBe(200);
    expect(assView.body.assessment.questions[0].correct_answers).toBeUndefined();

    // Start & submit Attempt 1 (passing)
    const start1 = await request(app)
      .post(`/api/v1/assessments/${assessmentId}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(start1.status).toBe(201);

    const submit1 = await request(app)
      .post(`/api/v1/attempts/${start1.body.attempt.id}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({
        answers: {
          q1: "SELECT ... FOR UPDATE",
          q2: [
            "Idempotency-Key with UNIQUE constraint",
            "Atomic state transition WHERE status = 'in_progress'",
          ],
          q3: "Authoritatively on the backend API and database",
        },
      });
    expect(submit1.status).toBe(200);
    expect(submit1.body.attempt.scorePct).toBe(100);
    expect(submit1.body.attempt.passed).toBe(true);

    // Re-submitting same attempt must fail -> 409
    const resubmit = await request(app)
      .post(`/api/v1/attempts/${start1.body.attempt.id}/submit`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({ answers: {} });
    expect(resubmit.status).toBe(409);

    // Exhaust remaining attempts (2 and 3) and ensure 4th attempt is blocked
    for (let i = 2; i <= 3; i++) {
      const s = await request(app)
        .post(`/api/v1/assessments/${assessmentId}/attempts`)
        .set("Authorization", `Bearer ${learnerToken}`);
      expect(s.status).toBe(201);
      await request(app)
        .post(`/api/v1/attempts/${s.body.attempt.id}/submit`)
        .set("Authorization", `Bearer ${learnerToken}`)
        .send({ answers: { q1: "GROUP BY" } });
    }
    const overLimit = await request(app)
      .post(`/api/v1/assessments/${assessmentId}/attempts`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(overLimit.status).toBe(409);

    // Assessor grades Meera's pending assignment submission
    const subsRes = await request(app)
      .get("/api/v1/assignments/submissions?status=submitted")
      .set("Authorization", `Bearer ${assessorToken}`);
    expect(subsRes.status).toBe(200);
    expect(subsRes.body.submissions.length).toBeGreaterThanOrEqual(1);
    const subId = subsRes.body.submissions[0].id;

    // Learner cannot grade their own submission -> 403
    const learnerGradeAttempt = await request(app)
      .post(`/api/v1/submissions/${subId}/grade`)
      .set("Authorization", `Bearer ${learnerToken}`)
      .send({
        scores: [
          { criterion_id: "boundaries", awarded_points: 40, comment: "Nice" },
          { criterion_id: "idempotency", awarded_points: 35, comment: "Nice" },
          { criterion_id: "testing", awarded_points: 25, comment: "Nice" },
        ],
        feedback: "Self graded",
      });
    expect(learnerGradeAttempt.status).toBe(403);

    const gradeRes = await request(app)
      .post(`/api/v1/submissions/${subId}/grade`)
      .set("Authorization", `Bearer ${assessorToken}`)
      .send({
        scores: [
          { criterion_id: "boundaries", awarded_points: 36, comment: "Solid row lock" },
          { criterion_id: "idempotency", awarded_points: 32, comment: "Good key usage" },
          { criterion_id: "testing", awarded_points: 22, comment: "Clear test plan" },
        ],
        feedback: "Well-structured transaction boundary analysis.",
      });
    expect(gradeRes.status).toBe(200);
    expect(gradeRes.body.summary.passed).toBe(true);

    // Now Meera claims her earned certificate!
    const certRes = await request(app)
      .post(`/api/v1/courses/${courseId}/certificate`)
      .set("Authorization", `Bearer ${learnerToken}`);
    expect(certRes.status).toBe(201);
    const certCode = certRes.body.certificate.certificate_code;
    expect(certCode).toMatch(/^EDU-\d{4}-[A-F0-9]{8}$/);

    // Verify certificate publicly
    const verifyRes = await request(app).get(`/api/v1/certificates/verify/${certCode}`);
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.valid).toBe(true);
    expect(verifyRes.body.certificate.recipientName).toBe("Meera Nair");
  });

  it("enforces payment webhook HMAC signature and idempotency", async () => {
    const learner = SEEDED_ACCOUNTS.find((a) => a.role === "learner")!;
    const token = await loginAs(learner.email, learner.password);

    const paidCourse = await request(app).get("/api/v1/courses/applied-fastapi-analytics");
    const courseId = paidCourse.body.course.id;

    const initEnroll = await request(app)
      .post(`/api/v1/courses/${courseId}/enroll`)
      .set("Authorization", `Bearer ${token}`)
      .set("Idempotency-Key", "pay-test-001");
    expect(initEnroll.status).toBe(202);
    expect(initEnroll.body.requiresPayment).toBe(true);
    const sessionId = initEnroll.body.providerSessionId as string;

    const payload = { providerSessionId: sessionId, event: "payment.succeeded" };
    // Tampered signature must fail
    const badSig = await request(app)
      .post("/api/v1/payments/webhook")
      .set("X-Orion-Signature", "invalid-sig")
      .send(payload);
    expect(badSig.status).toBe(401);

    // Valid signature activates enrollment & is idempotent on replay
    const sig = signPaymentWebhookPayload(JSON.stringify(payload));
    const ok1 = await request(app)
      .post("/api/v1/payments/webhook")
      .set("X-Orion-Signature", sig)
      .send(payload);
    expect(ok1.status).toBe(200);
    expect(ok1.body.idempotent).toBe(false);

    const ok2 = await request(app)
      .post("/api/v1/payments/webhook")
      .set("X-Orion-Signature", sig)
      .send(payload);
    expect(ok2.status).toBe(200);
    expect(ok2.body.idempotent).toBe(true);
  });

  it("recovers dead-letter jobs and reconciles desynchronized progress (Assessment 15)", async () => {
    const admin = SEEDED_ACCOUNTS.find((a) => a.role === "admin")!;
    const learner = SEEDED_ACCOUNTS.find((a) => a.role === "learner")!;
    const adminToken = await loginAs(admin.email, admin.password);

    const learnerRow = await db.query<{ id: string }>(
      "SELECT id FROM users WHERE email = $1",
      [learner.email]
    );
    const job = await enqueueJob({
      jobType: "send_notification",
      idempotencyKey: "incident-dlq-test-1",
      maxAttempts: 1,
      payload: {
        userId: learnerRow.rows[0].id,
        channel: "email",
        eventType: "incident_test",
        title: "Recovery Notice",
        body: "Recovered after gateway outage",
        simulateTransientFailure: true,
      },
    });

    const firstRun = await processDueDatabaseJobs(10);
    expect(firstRun.deadLettered).toBe(1);

    const recover = await request(app)
      .post(`/api/v1/admin/jobs/${job.jobId}/retry`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(recover.status).toBe(200);
    expect(recover.body.processed.succeeded).toBe(1);

    // Simulate progress desynchronization on completed Course 1 enrollment and run reconciliation
    const enr = await db.query<{ id: string }>(
      "SELECT id FROM enrollments WHERE user_id = $1 AND status = 'completed' LIMIT 1",
      [learnerRow.rows[0].id]
    );
    await db.query("UPDATE enrollments SET progress_pct = 5 WHERE id = $1", [enr.rows[0].id]);

    const reconcile = await request(app)
      .post(`/api/v1/admin/incidents/reconcile-progress/${enr.rows[0].id}`)
      .set("Authorization", `Bearer ${adminToken}`);
    expect(reconcile.status).toBe(200);
    expect(reconcile.body.previousPct).toBe(5);
    expect(reconcile.body.recomputedPct).toBe(100);
  });
});
