import express, { Application } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { config } from "./config/config";
import router from "./routes";
import { isAuthenticated } from "./middleware/isAuthenticated";
import { errorHandler } from "./middleware/errorHandler";

export const createApp = (): Application => {
  const app: Application = express();
  app.disable("x-powered-by");

  app.use(
    cors({
      origin: config.clientURL,
      credentials: true,
    })
  );
  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin && !["GET", "HEAD", "OPTIONS"].includes(req.method)
        && origin !== config.clientURL && origin !== config.serverURL) {
      res.sendStatus(403);
      return;
    }
    res.set("Cache-Control", "no-store");
    next();
  });
  // Public process-liveness check for external monitors; no auth or DB work.
  // Express also serves HEAD using this GET handler, without a response body.
  const healthzRequests = new Map<string, { startedAt: number; count: number }>();
  app.get("/healthz", (req, res) => {
    const now = Date.now();
    const key = req.socket.remoteAddress ?? "unknown";
    const entry = healthzRequests.get(key);

    if (!entry || now - entry.startedAt >= 60_000) {
      healthzRequests.set(key, { startedAt: now, count: 1 });
    } else if (entry.count >= 60) {
      res.set("Retry-After", "60").sendStatus(429);
      return;
    } else {
      entry.count += 1;
    }

    const revision = process.env.APP_REVISION;
    if (revision && /^[a-f0-9]{40}$/.test(revision)) res.set("X-App-Revision", revision);
    res.status(200).set("Cache-Control", "no-store").json({ status: "ok" });
  });

  app.use(cookieParser());
  app.use(express.json({ limit: "16kb" }));

  app.use(isAuthenticated);

  app.use(router);

  app.use(errorHandler);

  return app;
};
