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

interface ExpiryLotRow {
  id: string;
  itemId: string;
  itemName: string | null;
  sku: string | null;
  categoryName: string | null;
  batchCode: string | null;
  expiresAt: Date;
  receivedAt: Date;
  quantity: number;
  status: "ORPHAN" | "EXPIRED" | "UPCOMING" | "OK";
  canDelete: boolean;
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
      prisma.$queryRaw<ExpiryLotRow[]>`
        SELECT
          lot."id",
          lot."itemId",
          item."name" AS "itemName",
          item."sku",
          category."name" AS "categoryName",
          lot."batchCode",
          lot."expiresAt",
          lot."receivedAt",
          lot."quantity"::float8 AS "quantity",
          CASE
            WHEN item."id" IS NULL THEN 'ORPHAN'
            WHEN lot."expiresAt" < ${today} THEN 'EXPIRED'
            WHEN lot."expiresAt" < ${upcomingLimit} THEN 'UPCOMING'
            ELSE 'OK'
          END AS "status",
          (
            item."id" IS NULL
            AND lot."quantity" = 0
            AND NOT EXISTS (
              SELECT 1 FROM "StockMovement" movement
              WHERE movement."lotId" = lot."id"
            )
            AND NOT EXISTS (
              SELECT 1 FROM "StockLoan" loan
              WHERE loan."lotId" = lot."id"
            )
            AND NOT EXISTS (
              SELECT 1 FROM "SaleItem" saleItem
              WHERE saleItem."lotId" = lot."id"
            )
            AND NOT EXISTS (
              SELECT 1 FROM "StockReceiptItem" receiptItem
              WHERE receiptItem."lotId" = lot."id"
            )
          ) AS "canDelete"
        FROM "StockLot" lot
        LEFT JOIN "Item" item ON item."id" = lot."itemId"
        LEFT JOIN "Category" category ON category."id" = item."categoryId"
        WHERE lot."expiresAt" IS NOT NULL
          AND (
            ${showAll}
            OR (${showExpired} AND lot."expiresAt" < ${today})
            OR (
              ${showUpcoming}
              AND lot."expiresAt" >= ${today}
              AND lot."expiresAt" < ${upcomingLimit}
            )
            OR (${showOrphan} AND item."id" IS NULL)
          )
        ORDER BY lot."expiresAt" ASC, lot."receivedAt" ASC
        LIMIT ${limit}
        OFFSET ${offset}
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
        SELECT
          COUNT(*)::int AS "total",
          COUNT(*) FILTER (
            WHERE lot."expiresAt" < ${today} AND lot."quantity" > 0
          )::int AS "expired",
          COUNT(*) FILTER (
            WHERE lot."expiresAt" >= ${today}
              AND lot."expiresAt" < ${upcomingLimit}
              AND lot."quantity" > 0
          )::int AS "upcoming",
          COUNT(*) FILTER (
            WHERE item."id" IS NULL
          )::int AS "orphaned",
          COUNT(*) FILTER (
            WHERE
              ${showAll}
              OR (${showExpired} AND lot."expiresAt" < ${today})
              OR (
                ${showUpcoming}
                AND lot."expiresAt" >= ${today}
                AND lot."expiresAt" < ${upcomingLimit}
              )
              OR (${showOrphan} AND item."id" IS NULL)
          )::int AS "filteredTotal"
        FROM "StockLot" lot
        LEFT JOIN "Item" item ON item."id" = lot."itemId"
        WHERE lot."expiresAt" IS NOT NULL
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

  async deleteOrphanExpiryLot(id: string): Promise<void> {
    const deleted = await prisma.$executeRaw`
      DELETE FROM "StockLot" AS lot
      WHERE lot."id" = ${id}
        AND lot."expiresAt" IS NOT NULL
        AND lot."quantity" = 0
        AND NOT EXISTS (
          SELECT 1 FROM "Item" item
          WHERE item."id" = lot."itemId"
        )
        AND NOT EXISTS (
          SELECT 1 FROM "StockMovement" movement
          WHERE movement."lotId" = lot."id"
        )
        AND NOT EXISTS (
          SELECT 1 FROM "StockLoan" loan
          WHERE loan."lotId" = lot."id"
        )
        AND NOT EXISTS (
          SELECT 1 FROM "SaleItem" saleItem
          WHERE saleItem."lotId" = lot."id"
        )
        AND NOT EXISTS (
          SELECT 1 FROM "StockReceiptItem" receiptItem
          WHERE receiptItem."lotId" = lot."id"
        )
    `;

    if (deleted !== 1) {
      throw new Error("ORPHAN_EXPIRY_NOT_DELETABLE");
    }
  }
}
