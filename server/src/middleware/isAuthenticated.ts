import { NextFunction, Request, Response } from "express";
import { signAccessToken, verifyAccessToken } from "../services/auth.service";
import { accessTokenCookieOptions } from "../constants/cookies";
import { config } from "../config/config";
import { refreshSession, sendRefreshRateLimit } from "../services/refreshSession";

export async function isAuthenticated(req: Request, res: Response, next: NextFunction) {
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
