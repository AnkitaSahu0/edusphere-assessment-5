import { Router } from "express";
import { getDb } from "../../db/client.js";
import { authenticateToken } from "../../middleware/auth.js";
import { notFound } from "../../utils/httpErrors.js";

export const notificationRouter = Router();

notificationRouter.get("/notifications/my", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const rows = await db.query<{
      id: string;
      channel: string;
      event_type: string;
      title: string;
      body: string;
      metadata_json: Record<string, unknown>;
      is_read: boolean;
      dispatched_at: string | null;
      created_at: string;
    }>(
      `SELECT id, channel, event_type, title, body, metadata_json, is_read, dispatched_at, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 40`,
      [req.user!.id]
    );

    const unreadCount = rows.rows.filter((n) => !n.is_read).length;
    res.json({ notifications: rows.rows, unreadCount });
  } catch (err) {
    next(err);
  }
});

notificationRouter.patch("/notifications/:id/read", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const updated = await db.query(
      "UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING id",
      [req.params.id, req.user!.id]
    );
    if (updated.rows.length === 0) {
      return next(notFound("Notification not found"));
    }
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

notificationRouter.get("/notifications/:id/ics", authenticateToken, async (req, res, next) => {
  try {
    const db = getDb();
    const row = await db.query<{
      id: string;
      title: string;
      body: string;
      created_at: string;
    }>("SELECT id, title, body, created_at FROM notifications WHERE id = $1 AND user_id = $2", [
      req.params.id,
      req.user!.id,
    ]);
    if (row.rows.length === 0) return next(notFound("Notification not found"));
    const n = row.rows[0];

    const start = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";

    const ics = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Orion LMS//EduSphere//EN",
      "BEGIN:VEVENT",
      `UID:${n.id}@edusphere.orionlms.local`,
      `DTSTAMP:${fmt(new Date())}`,
      `DTSTART:${fmt(start)}`,
      `DTEND:${fmt(end)}`,
      `SUMMARY:${n.title}`,
      `DESCRIPTION:${n.body.replace(/\n/g, " ")}`,
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    res.setHeader("content-type", "text/calendar; charset=utf-8");
    res.setHeader("content-disposition", `attachment; filename="edusphere-milestone.ics"`);
    res.send(ics);
  } catch (err) {
    next(err);
  }
});
