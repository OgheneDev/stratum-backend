import pinoHttp from "pino-http";
import { logger } from "../config/logger";
import { v4 as uuidv4 } from "uuid";

export const requestLogger = pinoHttp({
  logger,
  genReqId: () => uuidv4(),
  customLogLevel: (_req, res) => {
    if (res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  customSuccessMessage: (req, res) => {
    return `${req.method} ${req.url} ${res.statusCode}`;
  },
  serializers: {
    req: (req) => ({
      id: req.id,
      method: req.method,
      url: req.url,
    }),
    res: (res) => ({
      statusCode: res.statusCode,
    }),
  },
});
