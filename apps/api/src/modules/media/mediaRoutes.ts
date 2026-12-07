import { Router } from "express";
import { getDb } from "../../db/client.js";
import { authenticateToken } from "../../middleware/auth.js";
import { forbidden, notFound, unauthorized } from "../../utils/httpErrors.js";
import {
  readStoredObject,
  verifyVideoPlaybackSignature,
} from "../integrations/storageService.js";

export const mediaRouter = Router();

/**
 * Mock Video Streaming Provider Endpoint (Assessment 08 & 15):
 * Validates HMAC-signed expiring URL + active enrollment before delivering stream manifest/info.
 */
mediaRouter.get("/media/stream/:assetKey", async (req, res, next) => {
  try {
    const assetKey = decodeURIComponent(req.params.assetKey);
    const userId = String(req.query.userId || "");
    const lessonId = String(req.query.lessonId || "");
    const exp = Number(req.query.exp || 0);
    const sig = String(req.query.sig || "");

    const verification = verifyVideoPlaybackSignature({
      assetKey,
      userId,
      lessonId,
      exp,
      sig,
    });
    if (!verification.valid) {
      return next(unauthorized(verification.reason || "Invalid video playback token"));
    }

    const db = getDb();
    const lessonRes = await db.query<{
      id: string;
      title: string;
      course_id: string;
      duration_minutes: number;
      video_asset_key: string | null;
    }>("SELECT id, title, course_id, duration_minutes, video_asset_key FROM lessons WHERE id = $1", [
      lessonId,
    ]);
    if (lessonRes.rows.length === 0 || lessonRes.rows[0].video_asset_key !== assetKey) {
      return next(notFound("Video asset not associated with this lesson"));
    }

    res.json({
      provider: "orion-stream-sandbox",
      assetKey,
      lessonId,
      lessonTitle: lessonRes.rows[0].title,
      durationMinutes: lessonRes.rows[0].duration_minutes,
      expiresAt: exp,
      streamMode: "simulated_hls_adaptive",
      chapters: [
        { startSec: 0, title: "Core Concept & Architecture" },
        { startSec: 180, title: "Implementation Walkthrough" },
        { startSec: 420, title: "Edge Cases & Verification" },
      ],
    });
  } catch (err) {
    next(err);
  }
});

mediaRouter.get("/media/download", authenticateToken, async (req, res, next) => {
  try {
    const key = typeof req.query.key === "string" ? req.query.key : "";
    if (!key) return next(notFound("Missing object key"));

    // Restrict assignment downloads to owner or grading staff
    if (key.startsWith("assignments/") && req.user!.role === "learner") {
      const own = await getDb().query(
        "SELECT id FROM assignment_submissions WHERE attachment_key = $1 AND user_id = $2",
        [key, req.user!.id]
      );
      if (own.rows.length === 0) {
        return next(forbidden("You can only download your own assignment attachments"));
      }
    }

    const buf = readStoredObject(key);
    if (!buf) {
      return next(notFound("Stored object not found"));
    }
    const fileName = key.split("/").pop() || "attachment.bin";
    res.setHeader("content-disposition", `attachment; filename="${fileName}"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});
