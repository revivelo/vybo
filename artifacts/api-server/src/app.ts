import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(
  cors({
    origin: true,
    credentials: true,
  }),
);
app.use(express.json({ limit: "8mb" }));
app.use(express.urlencoded({ extended: true, limit: "8mb" }));

app.use("/api", router);

app.use((error: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (
    error instanceof SyntaxError ||
    (error &&
      typeof error === "object" &&
      "type" in error &&
      error.type === "entity.parse.failed")
  ) {
    res.status(400).json({ error: "Invalid JSON payload." });
    return;
  }

  if (
    error &&
    typeof error === "object" &&
    "type" in error &&
    error.type === "entity.too.large"
  ) {
    res.status(413).json({ error: "Payload too large." });
    return;
  }

  req.log.error(
    {
      errorName: error instanceof Error ? error.name : "UnknownError",
    },
    "Unhandled API request error",
  );
  res.status(500).json({ error: "The request could not be completed." });
});

export default app;
