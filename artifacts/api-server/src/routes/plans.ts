import { Router, type IRouter } from "express";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  or,
} from "drizzle-orm";
import {
  blocksTable,
  db,
  planMembersTable,
  planMessagesTable,
  plansTable,
  userPhotosTable,
  usersTable,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { uploadPlanImageIfNeeded } from "../lib/storage";

const router: IRouter = Router();

const ALLOWED_PLAN_MODES = [
  "friendship",
  "dating",
  "plans",
  "companionship",
  "open",
] as const;
type PlanMode = (typeof ALLOWED_PLAN_MODES)[number];

type PlanScopeTab = "nearby" | "mine" | "joined";

function normalizePlanMode(raw: unknown): PlanMode {
  const val = String(raw ?? "plans").trim().toLowerCase();
  if (val === "amigos" || val === "friends") return "friendship";
  if (val === "citas" || val === "date") return "dating";
  if (val === "compania" || val === "compañia") return "companionship";
  if (val === "abierto") return "open";
  return (ALLOWED_PLAN_MODES as readonly string[]).includes(val)
    ? (val as PlanMode)
    : "plans";
}

function normalizePlanTab(raw: unknown): PlanScopeTab {
  const val = String(raw ?? "nearby").trim().toLowerCase();
  if (val === "mine" || val === "mis" || val === "my" || val === "my_plans") {
    return "mine";
  }
  if (val === "joined" || val === "participando" || val === "participating") {
    return "joined";
  }
  return "nearby";
}

function normalizeCityText(raw?: string | null): string {
  if (!raw) return "";
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

async function getBlockedUserIds(userId: string): Promise<Set<string>> {
  const rows = await db
    .select({
      blockerId: blocksTable.blockerId,
      blockedId: blocksTable.blockedId,
    })
    .from(blocksTable)
    .where(
      or(
        eq(blocksTable.blockerId, userId),
        eq(blocksTable.blockedId, userId),
      ),
    );

  return new Set(
    rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)),
  );
}

async function isPlanMember(planId: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: planMembersTable.id })
    .from(planMembersTable)
    .where(
      and(
        eq(planMembersTable.planId, planId),
        eq(planMembersTable.userId, userId),
      ),
    )
    .limit(1);
  return Boolean(row);
}

// Listar planes por pestaña (nearby | mine | joined), ciudad y etiqueta
router.get("/plans", requireAuth, async (req, res): Promise<void> => {
  const viewerId = req.auth!.userId;
  const cityParam =
    typeof req.query.city === "string" ? req.query.city : undefined;
  const cityFilter = normalizeCityText(cityParam);
  const tabFilter = normalizePlanTab(req.query.tab ?? req.query.scope);
  const rawModeFilter = String(req.query.mode ?? "all").trim().toLowerCase();
  const modeFilter =
    !rawModeFilter || rawModeFilter === "all" || rawModeFilter === "todo"
      ? "all"
      : normalizePlanMode(rawModeFilter);

  const blockedIds = await getBlockedUserIds(viewerId);

  const allOpenPlans = await db
    .select()
    .from(plansTable)
    .where(eq(plansTable.status, "OPEN"))
    .orderBy(desc(plansTable.createdAt))
    .limit(100);

  const candidatePlans = allOpenPlans.filter((plan) => {
    if (blockedIds.has(plan.creatorId)) return false;
    if (modeFilter !== "all" && plan.intentMode !== modeFilter) return false;
    if (cityFilter) {
      const planCity = normalizeCityText(plan.city);
      if (!planCity.includes(cityFilter) && !cityFilter.includes(planCity)) {
        return false;
      }
    }
    return true;
  });

  if (candidatePlans.length === 0) {
    res.json({ plans: [] });
    return;
  }

  const planIds = candidatePlans.map((p) => p.id);

  const membersRows = await db
    .select({
      planId: planMembersTable.planId,
      userId: planMembersTable.userId,
      role: planMembersTable.role,
    })
    .from(planMembersTable)
    .where(inArray(planMembersTable.planId, planIds));

  const membersByPlan = new Map<
    string,
    Array<{ userId: string; role: string }>
  >();
  const involvedUserIds = new Set<string>(
    candidatePlans.map((p) => p.creatorId),
  );

  for (const m of membersRows) {
    if (blockedIds.has(m.userId)) continue;
    const list = membersByPlan.get(m.planId) ?? [];
    list.push({ userId: m.userId, role: m.role });
    membersByPlan.set(m.planId, list);
    involvedUserIds.add(m.userId);
  }

  const scopedPlans = candidatePlans.filter((plan) => {
    const members = membersByPlan.get(plan.id) ?? [];
    const isHost = plan.creatorId === viewerId;
    const isJoined = members.some((m) => m.userId === viewerId);

    if (tabFilter === "mine") return isHost;
    if (tabFilter === "joined") return isJoined && !isHost;
    return true;
  });

  if (scopedPlans.length === 0) {
    res.json({ plans: [] });
    return;
  }

  const userIdList = Array.from(involvedUserIds);

  const [usersRows, photosRows] = await Promise.all([
    db
      .select({
        id: usersTable.id,
        displayName: usersTable.displayName,
        city: usersTable.city,
      })
      .from(usersTable)
      .where(inArray(usersTable.id, userIdList)),
    db
      .select({
        userId: userPhotosTable.userId,
        dataUri: userPhotosTable.dataUri,
        isAvatar: userPhotosTable.isAvatar,
      })
      .from(userPhotosTable)
      .where(inArray(userPhotosTable.userId, userIdList))
      .orderBy(
        desc(userPhotosTable.isAvatar),
        asc(userPhotosTable.sortOrder),
        asc(userPhotosTable.createdAt),
      ),
  ]);

  const userMap = new Map(usersRows.map((u) => [u.id, u]));
  const photoMap = new Map<string, string>();
  for (const ph of photosRows) {
    if (!photoMap.has(ph.userId)) {
      photoMap.set(ph.userId, ph.dataUri);
    }
  }

  const formatted = scopedPlans.map((plan) => {
    const members = membersByPlan.get(plan.id) ?? [];
    const membersCount = members.length;
    const spotsLeft = Math.max(0, plan.maxSpots - membersCount);
    const isJoined = members.some((m) => m.userId === viewerId);
    const isHost = plan.creatorId === viewerId;
    const creator = userMap.get(plan.creatorId);
    const hostPhoto = photoMap.get(plan.creatorId) ?? null;

    const participants = members.slice(0, 4).map((m) => {
      const u = userMap.get(m.userId);
      return {
        id: m.userId,
        displayName: u?.displayName ?? "Usuario",
        photoUrl: photoMap.get(m.userId) ?? null,
      };
    });

    const resolvedImage = plan.imageUrl || hostPhoto;

    return {
      id: plan.id,
      title: plan.title,
      description: plan.description,
      intentMode: plan.intentMode,
      city: plan.city,
      scheduledFor: plan.scheduledFor,
      imageUrl: resolvedImage,
      photoUrl: resolvedImage,
      participants,
      maxSpots: plan.maxSpots,
      membersCount,
      spotsLeft,
      status: plan.status,
      isJoined,
      isHost,
      createdAt: plan.createdAt,
      host: {
        id: plan.creatorId,
        displayName: creator?.displayName ?? "Usuario",
        photoUrl: hostPhoto,
      },
    };
  });

  res.json({ plans: formatted });
});

// Crear un plan, subir imagen al bucket si aplica y unir al creador como HOST
router.post("/plans", requireAuth, async (req, res): Promise<void> => {
  const viewerId = req.auth!.userId;
  const body = (req.body ?? {}) as Record<string, unknown>;

  const title = String(body.title ?? "").trim();
  const description = String(body.description ?? "").trim();
  const city = String(body.city ?? "").trim();
  const intentMode = normalizePlanMode(body.intentMode);
  const rawMaxSpots = Number(body.maxSpots ?? 6);
  const maxSpots = Number.isFinite(rawMaxSpots)
    ? Math.min(30, Math.max(2, Math.round(rawMaxSpots)))
    : 6;

  let scheduledFor: Date | null = null;
  if (typeof body.scheduledFor === "string" && body.scheduledFor.trim()) {
    const parsedDate = new Date(body.scheduledFor);
    if (!Number.isNaN(parsedDate.getTime())) {
      scheduledFor = parsedDate;
    }
  }

  if (!title || !city) {
    res.status(400).json({ error: "Title and city are required." });
    return;
  }

  let imageUrl: string | null = null;
  try {
    imageUrl = await uploadPlanImageIfNeeded(
      body.imageUrl ?? body.photoUrl,
      viewerId,
    );
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : "No se pudo subir la imagen del plan.",
    });
    return;
  }

  const created = await db.transaction(async (tx) => {
    const [plan] = await tx
      .insert(plansTable)
      .values({
        creatorId: viewerId,
        title: title.slice(0, 80),
        description: description.slice(0, 500),
        intentMode,
        city: city.slice(0, 80),
        scheduledFor,
        imageUrl,
        maxSpots,
        status: "OPEN",
      })
      .returning();

    await tx
      .insert(planMembersTable)
      .values({
        planId: plan.id,
        userId: viewerId,
        role: "HOST",
      })
      .onConflictDoNothing();

    return plan;
  });

  res.status(201).json({
    plan: {
      ...created,
      imageUrl: created.imageUrl ?? null,
      photoUrl: created.imageUrl ?? null,
      membersCount: 1,
      spotsLeft: Math.max(0, created.maxSpots - 1),
      isJoined: true,
      isHost: true,
    },
  });
});

// Editar un plan existente (solo creador)
router.patch("/plans/:id", requireAuth, async (req, res): Promise<void> => {
  const viewerId = req.auth!.userId;
  const planId = String(req.params.id ?? "").trim();
  const body = (req.body ?? {}) as Record<string, unknown>;

  if (!planId) {
    res.status(400).json({ error: "Invalid plan id." });
    return;
  }

  const [existing] = await db
    .select()
    .from(plansTable)
    .where(eq(plansTable.id, planId))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: "Plan not found." });
    return;
  }

  if (existing.creatorId !== viewerId) {
    res.status(403).json({ error: "Only the plan creator can edit it." });
    return;
  }

  const title =
    body.title !== undefined ? String(body.title).trim() : existing.title;
  const city =
    body.city !== undefined ? String(body.city).trim() : existing.city;

  if (!title || !city) {
    res.status(400).json({ error: "Title and city are required." });
    return;
  }

  const description =
    body.description !== undefined
      ? String(body.description).trim().slice(0, 500)
      : existing.description;

  const intentMode =
    body.intentMode !== undefined
      ? normalizePlanMode(body.intentMode)
      : existing.intentMode;

  let maxSpots = existing.maxSpots;
  if (body.maxSpots !== undefined) {
    const rawMaxSpots = Number(body.maxSpots);
    if (Number.isFinite(rawMaxSpots)) {
      maxSpots = Math.min(30, Math.max(2, Math.round(rawMaxSpots)));
    }
  }

  let scheduledFor: Date | null = existing.scheduledFor;
  if (body.scheduledFor !== undefined) {
    if (typeof body.scheduledFor === "string" && body.scheduledFor.trim()) {
      const parsedDate = new Date(body.scheduledFor);
      if (!Number.isNaN(parsedDate.getTime())) {
        scheduledFor = parsedDate;
      }
    } else if (body.scheduledFor === null || body.scheduledFor === "") {
      scheduledFor = null;
    }
  }

  let nextImageUrl: string | null = existing.imageUrl ?? null;
  const rawImageInput =
    body.imageUrl !== undefined ? body.imageUrl : body.photoUrl;

  if (rawImageInput !== undefined) {
    if (rawImageInput === null || String(rawImageInput).trim() === "") {
      nextImageUrl = null;
    } else {
      try {
        nextImageUrl = await uploadPlanImageIfNeeded(rawImageInput, viewerId);
      } catch (err) {
        res.status(502).json({
          error:
            err instanceof Error
              ? err.message
              : "No se pudo subir la imagen del plan.",
        });
        return;
      }
    }
  }

  const [updated] = await db
    .update(plansTable)
    .set({
      title: title.slice(0, 80),
      description,
      city: city.slice(0, 80),
      intentMode,
      maxSpots,
      scheduledFor,
      imageUrl: nextImageUrl,
      updatedAt: new Date(),
    })
    .where(eq(plansTable.id, planId))
    .returning();

  const members = await db
    .select({ id: planMembersTable.id })
    .from(planMembersTable)
    .where(eq(planMembersTable.planId, planId));

  const membersCount = members.length;

  res.json({
    plan: {
      ...updated,
      imageUrl: updated.imageUrl ?? null,
      photoUrl: updated.imageUrl ?? null,
      membersCount,
      spotsLeft: Math.max(0, updated.maxSpots - membersCount),
      isJoined: true,
      isHost: true,
    },
  });
});

// Borrar un plan existente (solo creador)
router.delete("/plans/:id", requireAuth, async (req, res): Promise<void> => {
  const viewerId = req.auth!.userId;
  const planId = String(req.params.id ?? "").trim();

  if (!planId) {
    res.status(400).json({ error: "Invalid plan id." });
    return;
  }

  const [existing] = await db
    .select()
    .from(plansTable)
    .where(eq(plansTable.id, planId))
    .limit(1);

  if (!existing) {
    res.status(404).json({ error: "Plan not found." });
    return;
  }

  if (existing.creatorId !== viewerId) {
    res.status(403).json({ error: "Only the plan creator can delete it." });
    return;
  }

  await db.transaction(async (tx) => {
    await tx
      .delete(planMessagesTable)
      .where(eq(planMessagesTable.planId, planId));
    await tx
      .delete(planMembersTable)
      .where(eq(planMembersTable.planId, planId));
    await tx.delete(plansTable).where(eq(plansTable.id, planId));
  });

  res.json({ deleted: true, planId });
});

// Unirse a un plan para entrar a su chat grupal
router.post("/plans/:id/join", requireAuth, async (req, res): Promise<void> => {
  const viewerId = req.auth!.userId;
  const planId = String(req.params.id ?? "").trim();

  if (!planId) {
    res.status(400).json({ error: "Invalid plan id." });
    return;
  }

  const [plan] = await db
    .select()
    .from(plansTable)
    .where(eq(plansTable.id, planId))
    .limit(1);

  if (!plan || plan.status !== "OPEN") {
    res.status(404).json({ error: "Plan not found or closed." });
    return;
  }

  if (await getBlockedUserIds(viewerId).then((s) => s.has(plan.creatorId))) {
    res.status(403).json({ error: "Cannot join this plan." });
    return;
  }

  const alreadyMember = await isPlanMember(planId, viewerId);
  if (alreadyMember) {
    res.json({ joined: true, planId });
    return;
  }

  const members = await db
    .select({ id: planMembersTable.id })
    .from(planMembersTable)
    .where(eq(planMembersTable.planId, planId));

  if (members.length >= plan.maxSpots) {
    res.status(409).json({ error: "Plan is already full." });
    return;
  }

  await db
    .insert(planMembersTable)
    .values({
      planId,
      userId: viewerId,
      role: "MEMBER",
    })
    .onConflictDoNothing();

  res.json({ joined: true, planId });
});

// Salir de un plan
router.post("/plans/:id/leave", requireAuth, async (req, res): Promise<void> => {
  const viewerId = req.auth!.userId;
  const planId = String(req.params.id ?? "").trim();

  if (!planId) {
    res.status(400).json({ error: "Invalid plan id." });
    return;
  }

  const [plan] = await db
    .select()
    .from(plansTable)
    .where(eq(plansTable.id, planId))
    .limit(1);

  if (!plan) {
    res.status(404).json({ error: "Plan not found." });
    return;
  }

  if (plan.creatorId === viewerId) {
    await db
      .update(plansTable)
      .set({ status: "CLOSED", updatedAt: new Date() })
      .where(eq(plansTable.id, planId));
    res.json({ left: true, closed: true, planId });
    return;
  }

  await db
    .delete(planMembersTable)
    .where(
      and(
        eq(planMembersTable.planId, planId),
        eq(planMembersTable.userId, viewerId),
      ),
    );

  res.json({ left: true, closed: false, planId });
});

// Leer mensajes del chat grupal del plan
router.get(
  "/plans/:id/messages",
  requireAuth,
  async (req, res): Promise<void> => {
    const viewerId = req.auth!.userId;
    const planId = String(req.params.id ?? "").trim();

    if (!planId) {
      res.status(400).json({ error: "Invalid plan id." });
      return;
    }

    const member = await isPlanMember(planId, viewerId);
    if (!member) {
      res
        .status(403)
        .json({ error: "Join the plan to read the group chat." });
      return;
    }

    const blockedIds = await getBlockedUserIds(viewerId);

    const rows = await db
      .select({
        id: planMessagesTable.id,
        planId: planMessagesTable.planId,
        senderId: planMessagesTable.senderId,
        body: planMessagesTable.body,
        createdAt: planMessagesTable.createdAt,
        senderName: usersTable.displayName,
      })
      .from(planMessagesTable)
      .innerJoin(usersTable, eq(planMessagesTable.senderId, usersTable.id))
      .where(
        and(
          eq(planMessagesTable.planId, planId),
          isNull(planMessagesTable.deletedAt),
        ),
      )
      .orderBy(asc(planMessagesTable.createdAt))
      .limit(100);

    const messages = rows.filter((m) => !blockedIds.has(m.senderId));
    res.json({ messages });
  },
);

// Enviar mensaje al chat grupal del plan
router.post(
  "/plans/:id/messages",
  requireAuth,
  async (req, res): Promise<void> => {
    const viewerId = req.auth!.userId;
    const planId = String(req.params.id ?? "").trim();
    const bodyText = String(
      ((req.body ?? {}) as Record<string, unknown>).body ?? "",
    ).trim();

    if (!planId) {
      res.status(400).json({ error: "Invalid plan id." });
      return;
    }

    if (!bodyText) {
      res.status(400).json({ error: "Message body is required." });
      return;
    }

    const member = await isPlanMember(planId, viewerId);
    if (!member) {
      res
        .status(403)
        .json({ error: "Join the plan to send group messages." });
      return;
    }

    const [inserted] = await db
      .insert(planMessagesTable)
      .values({
        planId,
        senderId: viewerId,
        body: bodyText.slice(0, 4000),
      })
      .returning();

    const [sender] = await db
      .select({ displayName: usersTable.displayName })
      .from(usersTable)
      .where(eq(usersTable.id, viewerId))
      .limit(1);

    res.status(201).json({
      message: {
        ...inserted,
        senderName: sender?.displayName ?? "Tú",
      },
    });
  },
);

export default router;