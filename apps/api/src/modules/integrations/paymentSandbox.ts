import crypto from "node:crypto";
import { config } from "../../config/env.js";

export function signPaymentWebhookPayload(rawJson: string): string {
  return crypto
    .createHmac("sha256", config.paymentWebhookSecret)
    .update(rawJson)
    .digest("hex");
}

export function verifyPaymentWebhookSignature(rawJson: string, signatureHeader: string): boolean {
  const expected = signPaymentWebhookPayload(rawJson);
  const a = Buffer.from(expected, "utf-8");
  const b = Buffer.from(signatureHeader.trim(), "utf-8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
