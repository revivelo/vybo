import { Router, type IRouter } from "express";
import authRouter from "./auth";
import connectionsRouter from "./connections";
import conversationsRouter from "./conversations";
import discoveryRouter from "./discovery";
import healthRouter from "./health";
import profileRouter from "./profile";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(profileRouter);
router.use(discoveryRouter);
router.use(connectionsRouter);
router.use(conversationsRouter);

export default router;
