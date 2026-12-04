import { NextFunction, Request, Response } from "express";
import { signAccessToken, verifyAccessToken } from "../services/auth.service";
import { accessTokenCookieOptions } from "../constants/cookies";
import { config } from "../config/config";
import { refreshSession, sendRefreshRateLimit } from "../services/refreshSession";

const standaloneSessionRequests = new Set([
  "POST /api/sessions/register",
  "POST /api/sessions/create",
  "POST /api/sessions/refresh",
  "DELETE /api/sessions",
]);

export async function isAuthenticated(req: Request, res: Response, next: NextFunction) {
  // Match Express's case-insensitive, non-strict session routes. These handlers
  // own their session changes, so implicit renewal would charge twice or block sign-in.
  const route = req.path.toLowerCase().replace(/\/$/, "");
  if (standaloneSessionRequests.has(`${req.method} ${route}`)) {
    next();
    return;
  }

  const access = verifyAccessToken(req.cookies[config.accessTokenCookieName]);
  if (access) {
    res.locals.user = access;
    next();
    return;
  }

  const refresh = await refreshSession(req.cookies[config.refreshTokenCookieName]);
  if (refresh.kind === "limited") {
    sendRefreshRateLimit(res);
    return;
  }
  if (refresh.kind === "ok") {
    res.cookie(config.accessTokenCookieName, signAccessToken(refresh.user), accessTokenCookieOptions);
    res.locals.user = refresh.user;
  }

  next();
}
