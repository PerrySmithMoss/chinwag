import type { Response } from "express";
import prisma from "../lib/prisma";
import { removeFieldsFromObject } from "../utils/removeFieldsFromObject";
import { verifyRefreshToken } from "./auth.service";
import { findUserById } from "./user.service";

const intervalSeconds = 5;
const burst = 12;

export function sendRefreshRateLimit(res: Response) {
  res.set("Retry-After", String(intervalSeconds))
    .status(429).json({ error: "Too many session refresh requests. Please try again shortly." });
}

export async function refreshSession(token: unknown) {
  const userId = verifyRefreshToken(token);
  if (userId === null) return { kind: "invalid" } as const;

  // Verified accounts share one budget across routes, replica changes and restarts.
  const [decision] = await prisma.$queryRaw<{ admitted: boolean }[]>`
    WITH account AS (
      SELECT "id" FROM "User" WHERE "id" = ${userId}::integer
    ), reserved AS (
      INSERT INTO "SessionRefreshBudget" ("userId", "nextSlotAt")
      SELECT "id", statement_timestamp() + ${intervalSeconds}::integer * INTERVAL '1 second'
      FROM account
      ON CONFLICT ("userId") DO UPDATE
        SET "nextSlotAt" = GREATEST("SessionRefreshBudget"."nextSlotAt", statement_timestamp())
                           + ${intervalSeconds}::integer * INTERVAL '1 second'
        WHERE "SessionRefreshBudget"."nextSlotAt" <= statement_timestamp()
              + ${(burst - 1) * intervalSeconds}::integer * INTERVAL '1 second'
      RETURNING "userId"
    )
    SELECT reserved."userId" IS NOT NULL AS admitted
    FROM account LEFT JOIN reserved ON reserved."userId" = account."id"
  `;
  if (!decision) return { kind: "invalid" } as const;
  if (!decision.admitted) return { kind: "limited" } as const;

  const user = await findUserById(userId, true);
  if (!user) return { kind: "invalid" } as const;
  return { kind: "ok", user: removeFieldsFromObject(user, ["password", "email"]) } as const;
}
