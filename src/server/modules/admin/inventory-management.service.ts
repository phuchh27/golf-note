import { prisma } from "../../core/database/prisma.client";

export type ExpiryFilter = "ALL" | "EXPIRED" | "UPCOMING" | "ORPHAN";

export interface ExpiryLotQuery {
  filter: ExpiryFilter;
  page: number;
  limit: number;
}

interface DashboardMetricsRow {
  totalUsers: number;
  activeUsers: number;
  activeSessions: number;
  pendingDevices: number;
  activeItems: number;
  lowStockItems: number;
  salesTodayCount: number;
  salesTodayAmount: number;
  bookingsTodayCount: number;
  expiredLots: number;
  expiringLots: number;
}

interface ExpiryGroupRow {
  itemId: string;
  itemName: string | null;
  sku: string | null;
  categoryName: string | null;
  expiryDate: Date;
  quantity: number;
  lotCount: number;
  borrowedQuantity: number;
  status: "ORPHAN" | "EXPIRED" | "UPCOMING" | "OK";
}

function getVietnamDayRange(now: Date): { start: Date; end: Date } {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const start = new Date(`${date}T00:00:00.000+07:00`);

  return {
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
}

function getUtcDayStart(now: Date): Date {
  return new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
}

const MAX_STOCK_QUANTITY = 999_999_999.999;

function getExpiryDateRange(expiryDate: string): { start: Date; end: Date } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
    throw new Error("INVALID_EXPIRY_DATE");
  }

  const start = new Date(`${expiryDate}T00:00:00.000Z`);
  if (
    Number.isNaN(start.getTime()) ||
    start.toISOString().slice(0, 10) !== expiryDate
  ) {
    throw new Error("INVALID_EXPIRY_DATE");
  }
  return {
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
}

function parseStockQuantity(quantity: number, allowZero: boolean): number {
  if (
    !Number.isFinite(quantity) ||
    quantity < 0 ||
    (!allowZero && quantity === 0) ||
    quantity > MAX_STOCK_QUANTITY
  ) {
    throw new Error("INVALID_STOCK_QUANTITY");
  }

  const roundedQuantity = Number(quantity.toFixed(3));
  if (Math.abs(quantity - roundedQuantity) > 0.0000001) {
    throw new Error("INVALID_STOCK_QUANTITY");
  }
  return roundedQuantity;
}

function toStockUnits(quantity: number): number {
  return Math.round(quantity * 1000);
}

function fromStockUnits(units: number): number {
  return units / 1000;
}

export class InventoryManagementService {
  async getDashboardMetrics() {
    const now = new Date();
    const utcDayStart = getUtcDayStart(now);
    const utcDayEnd = new Date(utcDayStart.getTime() + 24 * 60 * 60 * 1000);
    const expiryWindowEnd = new Date(
      utcDayStart.getTime() + 30 * 24 * 60 * 60 * 1000,
    );
    const vietnamDay = getVietnamDayRange(now);

    const [row] = await prisma.$queryRaw<DashboardMetricsRow[]>`
      SELECT
        (SELECT COUNT(*)::int FROM "User") AS "totalUsers",
        (SELECT COUNT(*)::int FROM "User" WHERE "status" = 'ACTIVE') AS "activeUsers",
        (
          SELECT COUNT(*)::int
          FROM "Session"
          WHERE "revokedAt" IS NULL AND "expiresAt" > ${now}
        ) AS "activeSessions",
        (
          SELECT COUNT(*)::int
          FROM "TrustedDevice"
          WHERE "status" = 'PENDING'
        ) AS "pendingDevices",
        (
          SELECT COUNT(*)::int
          FROM "Item"
          WHERE "status" = 'ACTIVE'
        ) AS "activeItems",
        (
          SELECT COUNT(*)::int
          FROM "Item" item
          LEFT JOIN "StockBalance" balance ON balance."itemId" = item."id"
          WHERE item."status" = 'ACTIVE'
            AND COALESCE(balance."quantity", 0) <= 0
        ) AS "lowStockItems",
        (
          SELECT COUNT(*)::int
          FROM "Sale"
          WHERE "status" = 'COMPLETED'
            AND "soldAt" >= ${utcDayStart}
            AND "soldAt" < ${utcDayEnd}
        ) AS "salesTodayCount",
        (
          SELECT COALESCE(SUM("totalAmount"), 0)::float8
          FROM "Sale"
          WHERE "status" = 'COMPLETED'
            AND "soldAt" >= ${utcDayStart}
            AND "soldAt" < ${utcDayEnd}
        ) AS "salesTodayAmount",
        (
          SELECT COUNT(*)::int
          FROM "Booking"
          WHERE "status" = 'BOOKED'
            AND "scheduledAt" >= ${vietnamDay.start}
            AND "scheduledAt" < ${vietnamDay.end}
        ) AS "bookingsTodayCount",
        (
          SELECT COUNT(*)::int
          FROM "StockLot"
          WHERE "expiresAt" IS NOT NULL
            AND "expiresAt" < ${utcDayStart}
            AND "quantity" > 0
        ) AS "expiredLots",
        (
          SELECT COUNT(*)::int
          FROM "StockLot"
          WHERE "expiresAt" >= ${utcDayStart}
            AND "expiresAt" < ${expiryWindowEnd}
            AND "quantity" > 0
        ) AS "expiringLots"
    `;

    return row;
  }

  async listExpiryLots(query: ExpiryLotQuery) {
    const page = Math.max(1, Math.floor(query.page));
    const limit = Math.min(100, Math.max(1, Math.floor(query.limit)));
    const offset = (page - 1) * limit;
    const now = new Date();
    const today = getUtcDayStart(now);
    const upcomingLimit = new Date(
      today.getTime() + 30 * 24 * 60 * 60 * 1000,
    );
    const showAll = query.filter === "ALL";
    const showExpired = query.filter === "EXPIRED";
    const showUpcoming = query.filter === "UPCOMING";
    const showOrphan = query.filter === "ORPHAN";

    const [items, totals] = await Promise.all([
      prisma.$queryRaw<ExpiryGroupRow[]>`
        WITH borrowed_groups AS (
          SELECT
            loan_lot."itemId",
            loan_lot."expiresAt"::date AS "expiryDate",
            SUM(loan."quantity")::float8 AS "borrowedQuantity"
          FROM "StockLoan" loan
          JOIN "StockLot" loan_lot ON loan_lot."id" = loan."lotId"
          WHERE loan."status" = 'BORROWED'
            AND loan_lot."expiresAt" IS NOT NULL
          GROUP BY loan_lot."itemId", loan_lot."expiresAt"::date
        ), expiry_groups AS (
          SELECT
            lot."itemId",
            item."name" AS "itemName",
            item."sku",
            category."name" AS "categoryName",
            lot."expiresAt"::date AS "expiryDate",
            SUM(lot."quantity")::float8 AS "quantity",
            COUNT(*)::int AS "lotCount",
            COALESCE(borrowed_groups."borrowedQuantity", 0)::float8
              AS "borrowedQuantity"
          FROM "StockLot" lot
          LEFT JOIN "Item" item ON item."id" = lot."itemId"
          LEFT JOIN "Category" category ON category."id" = item."categoryId"
          LEFT JOIN borrowed_groups
            ON borrowed_groups."itemId" = lot."itemId"
            AND borrowed_groups."expiryDate" = lot."expiresAt"::date
          WHERE lot."expiresAt" IS NOT NULL
          GROUP BY
            lot."itemId",
            item."name",
            item."sku",
            category."name",
            lot."expiresAt"::date,
            borrowed_groups."borrowedQuantity"
        ), filtered_groups AS (
          SELECT
            expiry_groups.*,
            CASE
              WHEN expiry_groups."itemName" IS NULL THEN 'ORPHAN'
              WHEN expiry_groups."expiryDate" < ${today}::date THEN 'EXPIRED'
              WHEN expiry_groups."expiryDate" < ${upcomingLimit}::date THEN 'UPCOMING'
              ELSE 'OK'
            END AS "status"
          FROM expiry_groups
          WHERE
            ${showAll}
            OR (
              ${showExpired}
              AND expiry_groups."expiryDate" < ${today}::date
            )
            OR (
              ${showUpcoming}
              AND expiry_groups."expiryDate" >= ${today}::date
              AND expiry_groups."expiryDate" < ${upcomingLimit}::date
            )
            OR (${showOrphan} AND expiry_groups."itemName" IS NULL)
        ), paged_products AS (
          SELECT "itemId", MIN("itemName") AS "sortName"
          FROM filtered_groups
          GROUP BY "itemId"
          ORDER BY "sortName" ASC NULLS LAST, "itemId" ASC
          LIMIT ${limit}
          OFFSET ${offset}
        )
        SELECT filtered_groups.*
        FROM filtered_groups
        JOIN paged_products USING ("itemId")
        ORDER BY filtered_groups."itemName" ASC NULLS LAST,
          filtered_groups."expiryDate" ASC
      `,
      prisma.$queryRaw<
        {
          total: number;
          expired: number;
          upcoming: number;
          orphaned: number;
          filteredTotal: number;
        }[]
      >`
        WITH expiry_groups AS (
          SELECT
            lot."itemId",
            item."name" AS "itemName",
            lot."expiresAt"::date AS "expiryDate",
            SUM(lot."quantity")::float8 AS "quantity"
          FROM "StockLot" lot
          LEFT JOIN "Item" item ON item."id" = lot."itemId"
          WHERE lot."expiresAt" IS NOT NULL
          GROUP BY lot."itemId", item."name", lot."expiresAt"::date
        )
        SELECT
          COUNT(*)::int AS "total",
          COUNT(*) FILTER (
            WHERE "expiryDate" < ${today}::date AND "quantity" > 0
          )::int AS "expired",
          COUNT(*) FILTER (
            WHERE "expiryDate" >= ${today}::date
              AND "expiryDate" < ${upcomingLimit}::date
              AND "quantity" > 0
          )::int AS "upcoming",
          COUNT(*) FILTER (
            WHERE "itemName" IS NULL
          )::int AS "orphaned",
          COUNT(DISTINCT "itemId") FILTER (
            WHERE
              ${showAll}
              OR (${showExpired} AND "expiryDate" < ${today}::date)
              OR (
                ${showUpcoming}
                AND "expiryDate" >= ${today}::date
                AND "expiryDate" < ${upcomingLimit}::date
              )
              OR (${showOrphan} AND "itemName" IS NULL)
          )::int AS "filteredTotal"
        FROM expiry_groups
      `,
    ]);

    const filteredTotal = totals[0]?.filteredTotal ?? 0;
    return {
      items,
      summary: totals[0],
      pagination: {
        page,
        limit,
        total: filteredTotal,
        totalPages: Math.ceil(filteredTotal / limit),
      },
    };
  }

  async addExpiryGroup(input: {
    itemId: string;
    expiryDate: string;
    quantity: number;
    actorId: string;
  }) {
    const quantity = parseStockQuantity(input.quantity, false);
    const { start, end } = getExpiryDateRange(input.expiryDate);
    if (!input.itemId.trim()) throw new Error("ITEM_NOT_FOUND");

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "Item"
        WHERE "id" = ${input.itemId}
        FOR UPDATE
      `;

      const item = await tx.item.findUnique({
        where: { id: input.itemId },
        select: { id: true },
      });
      if (!item) throw new Error("ITEM_NOT_FOUND");

      const existingLot = await tx.stockLot.findFirst({
        where: {
          itemId: input.itemId,
          expiresAt: { gte: start, lt: end },
        },
        select: { id: true },
      });
      if (existingLot) throw new Error("EXPIRY_GROUP_ALREADY_EXISTS");

      const balance = await tx.stockBalance.upsert({
        where: { itemId: input.itemId },
        update: {},
        create: { itemId: input.itemId, quantity: 0 },
        select: { quantity: true },
      });
      const balanceBefore = fromStockUnits(toStockUnits(Number(balance.quantity)));
      const balanceAfter = fromStockUnits(
        toStockUnits(balanceBefore) + toStockUnits(quantity),
      );
      if (balanceAfter > MAX_STOCK_QUANTITY) {
        throw new Error("STOCK_BALANCE_LIMIT_EXCEEDED");
      }

      const lot = await tx.stockLot.create({
        data: {
          itemId: input.itemId,
          expiresAt: start,
          quantity,
          note: `Thêm lô mới theo HSD ${input.expiryDate}`,
        },
        select: { id: true },
      });
      const updatedBalance = await tx.stockBalance.updateMany({
        where: { itemId: input.itemId, quantity: balance.quantity },
        data: { quantity: balanceAfter },
      });
      if (updatedBalance.count !== 1) {
        throw new Error("STOCK_BALANCE_CHANGED");
      }

      await tx.stockMovement.create({
        data: {
          itemId: input.itemId,
          lotId: lot.id,
          type: "ADJUSTMENT_IN",
          quantity,
          balanceBefore,
          balanceAfter,
          note: `Thêm lô mới theo HSD ${input.expiryDate}`,
          createdBy: input.actorId,
        },
      });

      return { lotId: lot.id, quantity, balanceAfter };
    }, { isolationLevel: "Serializable" });
  }

  async adjustExpiryGroup(input: {
    itemId: string;
    expiryDate: string;
    quantity: number;
    actorId: string;
  }) {
    const targetQuantity = parseStockQuantity(input.quantity, true);
    const { start, end } = getExpiryDateRange(input.expiryDate);
    if (!input.itemId.trim()) throw new Error("ITEM_NOT_FOUND");

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "StockLot"
        WHERE "itemId" = ${input.itemId}
          AND "expiresAt" >= ${start}
          AND "expiresAt" < ${end}
        ORDER BY "id"
        FOR UPDATE
      `;

      const lots = await tx.stockLot.findMany({
        where: {
          itemId: input.itemId,
          expiresAt: { gte: start, lt: end },
        },
        orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }],
        select: { id: true, quantity: true },
      });
      if (lots.length === 0) throw new Error("EXPIRY_GROUP_NOT_FOUND");

      const lotIds = lots.map((lot) => lot.id);
      const activeLoans = await tx.stockLoan.findMany({
        where: { status: "BORROWED", lotId: { in: lotIds } },
        select: { lotId: true, quantity: true },
      });
      const borrowedByLot = new Map<string, number>();
      for (const loan of activeLoans) {
        if (!loan.lotId) continue;
        borrowedByLot.set(
          loan.lotId,
          (borrowedByLot.get(loan.lotId) ?? 0) +
            toStockUnits(Number(loan.quantity)),
        );
      }
      const borrowedQuantity = [...borrowedByLot.values()].reduce(
        (total, borrowed) => total + borrowed,
        0,
      );
      const targetUnits = toStockUnits(targetQuantity);
      if (targetUnits < borrowedQuantity) {
        throw new Error("STOCK_RESERVED_BY_LOAN");
      }

      const lotQuantities = lots.map((lot) =>
        toStockUnits(Number(lot.quantity)),
      );
      if (lotQuantities.some((quantity) => quantity < 0)) {
        throw new Error("INVALID_LOT_STOCK");
      }
      const currentUnits = lotQuantities.reduce(
        (total, quantity) => total + quantity,
        0,
      );
      const adjustmentUnits = targetUnits - currentUnits;
      const currentQuantity = fromStockUnits(currentUnits);
      if (adjustmentUnits === 0) {
        return { previousQuantity: currentQuantity, quantity: targetQuantity };
      }

      const balance = await tx.stockBalance.findUnique({
        where: { itemId: input.itemId },
        select: { quantity: true },
      });
      const balanceBefore = fromStockUnits(
        toStockUnits(Number(balance?.quantity ?? 0)),
      );
      const balanceBeforeUnits = toStockUnits(balanceBefore);
      if (!balance || balanceBeforeUnits < currentUnits) {
        throw new Error("STOCK_BALANCE_MISMATCH");
      }
      const balanceAfterUnits = balanceBeforeUnits + adjustmentUnits;
      const balanceAfter = fromStockUnits(balanceAfterUnits);
      if (
        balanceAfterUnits < 0 ||
        balanceAfter > MAX_STOCK_QUANTITY
      ) {
        throw new Error("STOCK_BALANCE_MISMATCH");
      }

      if (adjustmentUnits > 0) {
        const lot = lots[0];
        const previousLotQuantity = lotQuantities[0];
        if (!lot || previousLotQuantity === undefined) {
          throw new Error("EXPIRY_GROUP_NOT_FOUND");
        }
        const updated = await tx.stockLot.updateMany({
          where: {
            id: lot.id,
            quantity: lot.quantity,
            expiresAt: { gte: start, lt: end },
          },
          data: {
            quantity: fromStockUnits(previousLotQuantity + adjustmentUnits),
          },
        });
        if (updated.count !== 1) {
          throw new Error("EXPIRY_GROUP_CHANGED");
        }

        await tx.stockMovement.create({
          data: {
            itemId: input.itemId,
            lotId: lot.id,
            type: "ADJUSTMENT_IN",
            quantity: fromStockUnits(adjustmentUnits),
            balanceBefore,
            balanceAfter,
            note: `Điều chỉnh tồn theo HSD ${input.expiryDate}`,
            createdBy: input.actorId,
          },
        });
      } else {
        let remainingUnits = -adjustmentUnits;
        let movementBalanceUnits = balanceBeforeUnits;
        for (let index = 0; index < lots.length && remainingUnits > 0; index += 1) {
          const lot = lots[index];
          const lotQuantity = lotQuantities[index];
          if (!lot || lotQuantity === undefined) continue;

          const availableUnits = Math.max(
            0,
            lotQuantity - (borrowedByLot.get(lot.id) ?? 0),
          );
          const removedUnits = Math.min(availableUnits, remainingUnits);
          if (removedUnits <= 0) continue;

          const updated = await tx.stockLot.updateMany({
            where: {
              id: lot.id,
              quantity: lot.quantity,
              expiresAt: { gte: start, lt: end },
            },
            data: { quantity: fromStockUnits(lotQuantity - removedUnits) },
          });
          if (updated.count !== 1) {
            throw new Error("EXPIRY_GROUP_CHANGED");
          }

          const nextBalanceUnits = movementBalanceUnits - removedUnits;
          await tx.stockMovement.create({
            data: {
              itemId: input.itemId,
              lotId: lot.id,
              type: "ADJUSTMENT_OUT",
              quantity: fromStockUnits(removedUnits),
              balanceBefore: fromStockUnits(movementBalanceUnits),
              balanceAfter: fromStockUnits(nextBalanceUnits),
              note: `Điều chỉnh tồn theo HSD ${input.expiryDate}`,
              createdBy: input.actorId,
            },
          });
          movementBalanceUnits = nextBalanceUnits;
          remainingUnits -= removedUnits;
        }
        if (remainingUnits > 0) {
          throw new Error("STOCK_RESERVED_BY_LOAN");
        }
      }

      const updatedBalance = await tx.stockBalance.updateMany({
        where: { itemId: input.itemId, quantity: balance.quantity },
        data: { quantity: balanceAfter },
      });
      if (updatedBalance.count !== 1) {
        throw new Error("STOCK_BALANCE_CHANGED");
      }

      return { previousQuantity: currentQuantity, quantity: targetQuantity };
    }, { isolationLevel: "Serializable" });
  }

  async clearExpiryGroup(input: {
    itemId: string;
    expiryDate: string;
    disposeStock: boolean;
    actorId: string;
  }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expiryDate)) {
      throw new Error("INVALID_EXPIRY_DATE");
    }

    const start = new Date(`${input.expiryDate}T00:00:00.000Z`);
    if (
      Number.isNaN(start.getTime()) ||
      start.toISOString().slice(0, 10) !== input.expiryDate
    ) {
      throw new Error("INVALID_EXPIRY_DATE");
    }
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);

    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id"
        FROM "StockLot"
        WHERE "itemId" = ${input.itemId}
          AND "expiresAt" >= ${start}
          AND "expiresAt" < ${end}
        ORDER BY "id"
        FOR UPDATE
      `;

      const lots = await tx.stockLot.findMany({
        where: {
          itemId: input.itemId,
          expiresAt: { gte: start, lt: end },
        },
        orderBy: [{ expiresAt: "asc" }, { createdAt: "asc" }],
        select: { id: true, quantity: true },
      });
      if (lots.length === 0) {
        throw new Error("EXPIRY_GROUP_NOT_FOUND");
      }

      const lotIds = lots.map((lot) => lot.id);
      const borrowedLoans = await tx.stockLoan.findMany({
        where: { status: "BORROWED", lotId: { in: lotIds } },
        select: { quantity: true },
      });
      const borrowedQuantity = borrowedLoans.reduce(
        (total, loan) => total + Number(loan.quantity),
        0,
      );
      if (borrowedQuantity > 0) {
        throw new Error("STOCK_RESERVED_BY_LOAN");
      }

      const lotQuantities = lots.map((lot) => Number(lot.quantity));
      if (lotQuantities.some((quantity) => quantity < 0)) {
        throw new Error("INVALID_LOT_STOCK");
      }
      const disposalQuantity = lotQuantities.reduce(
        (total, quantity) => total + quantity,
        0,
      );
      if (disposalQuantity > 0 && !input.disposeStock) {
        throw new Error("EXPIRY_STOCK_CONFIRMATION_REQUIRED");
      }

      const balance = await tx.stockBalance.findUnique({
        where: { itemId: input.itemId },
        select: { quantity: true },
      });
      const balanceBefore = Number(balance?.quantity ?? 0);
      if (
        disposalQuantity > 0 &&
        (!balance || balanceBefore < disposalQuantity)
      ) {
        throw new Error("STOCK_BALANCE_MISMATCH");
      }

      let currentBalance = balanceBefore;
      for (let index = 0; index < lots.length; index += 1) {
        const lot = lots[index];
        const quantity = lotQuantities[index];
        if (!lot || quantity === undefined) continue;

        const updated = await tx.stockLot.updateMany({
          where: {
            id: lot.id,
            quantity: lot.quantity,
            expiresAt: { gte: start, lt: end },
          },
          data: { quantity: 0, expiresAt: null },
        });
        if (updated.count !== 1) {
          throw new Error("EXPIRY_GROUP_CHANGED");
        }

        if (quantity > 0) {
          const nextBalance = currentBalance - quantity;
          await tx.stockMovement.create({
            data: {
              itemId: input.itemId,
              lotId: lot.id,
              type: "DISPOSAL_OUT",
              quantity,
              balanceBefore: currentBalance,
              balanceAfter: nextBalance,
              note: `Hủy tồn theo HSD ${input.expiryDate}`,
              createdBy: input.actorId,
            },
          });
          currentBalance = nextBalance;
        }
      }

      if (disposalQuantity > 0) {
        const updatedBalance = await tx.stockBalance.updateMany({
          where: { itemId: input.itemId, quantity: balance?.quantity },
          data: { quantity: currentBalance },
        });
        if (updatedBalance.count !== 1) {
          throw new Error("STOCK_BALANCE_CHANGED");
        }
      }

      return {
        clearedLots: lots.length,
        disposedQuantity: disposalQuantity,
      };
    }, { isolationLevel: "Serializable" });
  }
}
