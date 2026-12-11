import { Router, type Request, type Response } from "express";
import { db, redis } from "../store.js";

export const workerRouter = Router();

workerRouter.get("/health", async (_req: Request, res: Response) => {
  let redisStatus: { status: string; mode?: string; error?: string };
  try {
    await redis.ping();
    redisStatus = { status: "UP", mode: "in-memory-mock" };
  } catch (err) {
    redisStatus = { status: "DOWN", error: err instanceof Error ? err.message : String(err) };
  }

  const queues: Record<string, Record<string, number>> = {};
  for (const job of db.queueJobs.values()) {
    if (!queues[job.queueName]) {
      queues[job.queueName] = {};
    }
    queues[job.queueName][job.status] = (queues[job.queueName][job.status] || 0) + 1;
  }

  res.json({
    checked_at: new Date().toISOString(),
    database: { status: "UP", mode: "in-memory-mock" },
    redis: redisStatus,
    queues,
  });
});
