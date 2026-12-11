import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextFunction, Request, Response } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(
  __dirname,
  __dirname.includes(`${path.sep}dist${path.sep}`) ? "../.." : ".."
);

export const SUPER_ADMIN_EMAIL = "akhbarefarsi.ir@gmail.com";
export const BOOTSTRAPPED_ADMIN_EMAIL = SUPER_ADMIN_EMAIL;
export const SUPER_ADMIN_PHONE = "09333129698";
export const SUPER_ADMIN_PHONE_E164 = "+989333129698";

function loadFirebaseProjectId(): string {
  try {
    const raw = fs.readFileSync(path.join(projectRoot, "firebase-applet-config.json"), "utf8");
    const parsed = JSON.parse(raw) as { projectId?: string };
    return (parsed.projectId || "").trim();
  } catch {
    return (process.env.FIREBASE_PROJECT_ID || "").trim();
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(CERTS_URL, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Failed to fetch Firebase auth certs (${res.status})`);
    }
    const cacheControl = res.headers.get("cache-control") || "";
    const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
    const maxAgeSec = maxAgeMatch ? Number.parseInt(maxAgeMatch[1], 10) : 3600;
    cachedCerts = (await res.json()) as Record<string, string>;
    certsExpiresAt = now + Math.max(60, maxAgeSec) * 1000;
    return cachedCerts;
  } finally {
    clearTimeout(timer);
  }
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  phoneNumber: string;
  isAdmin: boolean;
}

export interface FirebaseAuthRequest extends Request {
  firebaseUser?: VerifiedFirebaseUser;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser | null> {
  if (!FIREBASE_PROJECT_ID) return null;
  const decodedComplete = jwt.decode(token, { complete: true });
  if (
    !decodedComplete ||
    typeof decodedComplete === "string" ||
    decodedComplete.header.alg !== "RS256" ||
    typeof decodedComplete.header.kid !== "string"
  ) {
    return null;
  }

  try {
    const certs = await getGooglePublicCerts();
    const cert = certs[decodedComplete.header.kid];
    if (!cert) return null;

    const payload = jwt.verify(token, cert, {
      algorithms: ["RS256"],
      audience: FIREBASE_PROJECT_ID,
      issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
    }) as JwtPayload & { email?: string; email_verified?: boolean; phone_number?: string };

    const uid = typeof payload.sub === "string" ? payload.sub : "";
    if (!uid || uid.length > 128) return null;

    const email = typeof payload.email === "string" ? payload.email.toLowerCase() : "";
    const emailVerified = payload.email_verified === true;
    const phoneNumber = typeof payload.phone_number === "string" ? payload.phone_number.trim() : "";
    const isAdmin =
      (emailVerified && email === SUPER_ADMIN_EMAIL.toLowerCase()) ||
      phoneNumber === SUPER_ADMIN_PHONE_E164;

    return { uid, email, emailVerified, phoneNumber, isAdmin };
  } catch {
    return null;
  }
}

export async function requireFirebaseAuth(
  req: FirebaseAuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.header("authorization") || "";
  if (!header.toLowerCase().startsWith("bearer ")) {
    res.status(401).json({ ok: false, error: "برای انجام این عملیات ابتدا وارد حساب کاربری شوید." });
    return;
  }

  const token = header.slice(7).trim();
  const user = await verifyFirebaseIdToken(token);
  if (!user || (!user.emailVerified && user.phoneNumber !== SUPER_ADMIN_PHONE_E164)) {
    res.status(401).json({ ok: false, error: "نشست کاربری نامعتبر است. لطفاً دوباره وارد شوید." });
    return;
  }

  req.firebaseUser = user;
  next();
}

export async function requireFirebaseAdmin(
  req: FirebaseAuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  await requireFirebaseAuth(req, res, () => {
    if (!req.firebaseUser?.isAdmin) {
      res.status(403).json({ ok: false, error: "این عملیات فقط برای مدیر پلتفرم مجاز است." });
      return;
    }
    next();
  });
}
