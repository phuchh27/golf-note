import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../core/database/prisma.client", () => ({
  prisma: {
    $executeRaw: vi.fn(),
    $queryRaw: vi.fn(),
  },
}));

import { prisma } from "../core/database/prisma.client";
import { InventoryManagementService } from "../modules/admin/inventory-management.service";

describe("InventoryManagementService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes only an empty orphan lot with no related history", async () => {
    vi.mocked(prisma.$executeRaw).mockResolvedValue(1);

    await expect(
      new InventoryManagementService().deleteOrphanExpiryLot("lot-1"),
    ).resolves.toBeUndefined();

    const [query] = vi.mocked(prisma.$executeRaw).mock.calls[0];
    const sql = String(query);
    expect(sql).toContain('NOT EXISTS');
    expect(sql).toContain('"StockMovement"');
    expect(sql).toContain('"StockLoan"');
    expect(sql).toContain('"SaleItem"');
    expect(sql).toContain('"StockReceiptItem"');
    expect(sql).toContain('"quantity" = 0');
  });

  it("reports when a lot is linked or no longer eligible for deletion", async () => {
    vi.mocked(prisma.$executeRaw).mockResolvedValue(0);

    await expect(
      new InventoryManagementService().deleteOrphanExpiryLot("lot-1"),
    ).rejects.toThrow("ORPHAN_EXPIRY_NOT_DELETABLE");
  });
});
