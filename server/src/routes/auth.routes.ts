import { NextFunction, Request, Response, Router } from "express";
import {
  createSessionHandler, refreshAccessTokenHandler, deleteUserSessionHandler, registerSessionHandler,
  createSocketTicketHandler,
} from "../controllers/auth.controller";
import { requireUser } from "../middleware/requireUser";

const refreshAttempts = new Map<string, { count: number; resetAt: number }>();

function refreshRateLimit(req: Request, res: Response, next: NextFunction) {
  const now = Date.now();
  const key = req.socket.remoteAddress ?? req.ip ?? "unknown";
  const current = refreshAttempts.get(key);

  if (!current || current.resetAt <= now) {
    refreshAttempts.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }

  if (current.count >= 10) {
    res.set("Retry-After", String(Math.ceil((current.resetAt - now) / 1000)));
    res.status(429).json({ error: "Too many refresh attempts." });
    return;
  }

  current.count += 1;
  next();
}

const authRouter = Router();

// Register user
authRouter.post("/register", registerSessionHandler);

// Login user
authRouter.post("/create", createSessionHandler);

// Refresh access token
authRouter.post("/refresh", refreshRateLimit, refreshAccessTokenHandler);
authRouter.post("/socket-ticket", requireUser, createSocketTicketHandler);

// Logout user
authRouter.delete("/", deleteUserSessionHandler);

export default authRouter;
