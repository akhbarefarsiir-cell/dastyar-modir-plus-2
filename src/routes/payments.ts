import { Router, type Request, type Response } from "express";

export const paymentsRouter = Router();

paymentsRouter.post("/abangateway/callback", (_req: Request, res: Response) => {
  res.status(501).json({
    error: "Not yet migrated",
    detail: "AbanGateway payment confirmation workflow was not migrated from Python.",
  });
});
