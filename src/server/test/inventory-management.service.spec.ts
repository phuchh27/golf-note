import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = {
  $queryRaw: vi.fn(),
  item: {
    findUnique: vi.fn(),
  },
  stockLot: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    updateMany: vi.fn(),
  },
  stockLoan: {
    findMany: vi.fn(),
  },
  stockBalance: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
    updateMany: vi.fn(),
  },
  stockMovement: {
    create: vi.fn(),
  },
};

vi.mock("../core/database/prisma.client", () => ({
  prisma: {
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
  },
}));

import { prisma } from "../core/database/prisma.client";
import { InventoryManagementService } from "../modules/admin/inventory-management.service";

const mockTransaction = prisma.$transaction as unknown as {
  mockImplementation: (
    implementation: (
      operation: (client: typeof tx) => Promise<unknown>,
    ) => Promise<unknown>,
  ) => void;
};

describe("InventoryManagementService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransaction.mockImplementation((operation) => operation(tx));
    tx.item.findUnique.mockResolvedValue({ id: "item-1" });
    tx.stockLot.findMany.mockResolvedValue([]);
    tx.stockLot.findFirst.mockResolvedValue(null);
    tx.stockLot.create.mockResolvedValue({ id: "lot-new" });
    tx.stockLoan.findMany.mockResolvedValue([]);
    tx.$queryRaw.mockResolvedValue([]);
    tx.stockLot.updateMany.mockResolvedValue({ count: 1 });
    tx.stockMovement.create.mockResolvedValue({});
    tx.stockBalance.findUnique.mockResolvedValue({ quantity: 20 });
    tx.stockBalance.upsert.mockResolvedValue({ quantity: 20 });
    tx.stockBalance.updateMany.mockResolvedValue({ count: 1 });
  });

  it("rejects malformed expiry dates before opening a transaction", async () => {
    await expect(
      new InventoryManagementService().clearExpiryGroup({
        itemId: "item-1",
        expiryDate: "2026-02-31",
        disposeStock: false,
        actorId: "admin-1",
      }),
    ).rejects.toThrow("INVALID_EXPIRY_DATE");

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("removes an expiry from zero-stock lots without deleting their history", async () => {
    tx.stockLot.findMany.mockResolvedValue([
      { id: "lot-1", quantity: 0 },
      { id: "lot-2", quantity: 0 },
    ]);

    await expect(
      new InventoryManagementService().clearExpiryGroup({
        itemId: "item-1",
        expiryDate: "2026-12-21",
        disposeStock: false,
        actorId: "admin-1",
      }),
    ).resolves.toEqual({ clearedLots: 2, disposedQuantity: 0 });

    expect(tx.stockLot.updateMany).toHaveBeenCalledTimes(2);
    expect(tx.stockLot.updateMany).toHaveBeenCalledWith({
      where: {
        id: "lot-1",
        quantity: 0,
        expiresAt: {
          gte: new Date("2026-12-21T00:00:00.000Z"),
          lt: new Date("2026-12-22T00:00:00.000Z"),
        },
      },
      data: { quantity: 0, expiresAt: null },
    });
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
    expect(tx.stockBalance.updateMany).not.toHaveBeenCalled();
  });

  it("disposes all lots for the expiry and records balanced movements", async () => {
    tx.stockLot.findMany.mockResolvedValue([
      { id: "lot-1", quantity: 4 },
      { id: "lot-2", quantity: 2 },
    ]);

    await expect(
      new InventoryManagementService().clearExpiryGroup({
        itemId: "item-1",
        expiryDate: "2026-12-21",
        disposeStock: true,
        actorId: "admin-1",
      }),
    ).resolves.toEqual({ clearedLots: 2, disposedQuantity: 6 });

    expect(tx.stockMovement.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        itemId: "item-1",
        lotId: "lot-1",
        type: "DISPOSAL_OUT",
        quantity: 4,
        balanceBefore: 20,
        balanceAfter: 16,
        createdBy: "admin-1",
      }),
    });
    expect(tx.stockMovement.create).toHaveBeenNthCalledWith(2, {
      data: expect.objectContaining({
        itemId: "item-1",
        lotId: "lot-2",
        type: "DISPOSAL_OUT",
        quantity: 2,
        balanceBefore: 16,
        balanceAfter: 14,
        createdBy: "admin-1",
      }),
    });
    expect(tx.stockBalance.updateMany).toHaveBeenCalledWith({
      where: { itemId: "item-1", quantity: 20 },
      data: { quantity: 14 },
    });
  });

  it("requires explicit confirmation before disposing remaining stock", async () => {
    tx.stockLot.findMany.mockResolvedValue([
      { id: "lot-1", quantity: 2 },
    ]);

    await expect(
      new InventoryManagementService().clearExpiryGroup({
        itemId: "item-1",
        expiryDate: "2026-12-21",
        disposeStock: false,
        actorId: "admin-1",
      }),
    ).rejects.toThrow("EXPIRY_STOCK_CONFIRMATION_REQUIRED");

    expect(tx.stockLot.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it("does not remove stock that is reserved by an active loan", async () => {
    tx.stockLot.findMany.mockResolvedValue([
      { id: "lot-1", quantity: 2 },
    ]);
    tx.stockLoan.findMany.mockResolvedValue([{ quantity: 1 }]);

    await expect(
      new InventoryManagementService().clearExpiryGroup({
        itemId: "item-1",
        expiryDate: "2026-12-21",
        disposeStock: true,
        actorId: "admin-1",
      }),
    ).rejects.toThrow("STOCK_RESERVED_BY_LOAN");

    expect(tx.stockLot.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it("adds a new expiry lot and updates the item balance in one transaction", async () => {
    await expect(
      new InventoryManagementService().addExpiryGroup({
        itemId: "item-1",
        expiryDate: "2027-03-15",
        quantity: 2.5,
        actorId: "admin-1",
      }),
    ).resolves.toEqual({
      lotId: "lot-new",
      quantity: 2.5,
      balanceAfter: 22.5,
    });

    expect(tx.stockLot.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        itemId: "item-1",
        expiresAt: new Date("2027-03-15T00:00:00.000Z"),
        quantity: 2.5,
      }),
      select: { id: true },
    });
    expect(tx.stockBalance.updateMany).toHaveBeenCalledWith({
      where: { itemId: "item-1", quantity: 20 },
      data: { quantity: 22.5 },
    });
    expect(tx.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        itemId: "item-1",
        lotId: "lot-new",
        type: "ADJUSTMENT_IN",
        quantity: 2.5,
        balanceBefore: 20,
        balanceAfter: 22.5,
        createdBy: "admin-1",
      }),
    });
  });

  it("rejects adding a second lot for an existing item and expiry date", async () => {
    tx.stockLot.findFirst.mockResolvedValue({ id: "lot-existing" });

    await expect(
      new InventoryManagementService().addExpiryGroup({
        itemId: "item-1",
        expiryDate: "2027-03-15",
        quantity: 2,
        actorId: "admin-1",
      }),
    ).rejects.toThrow("EXPIRY_GROUP_ALREADY_EXISTS");

    expect(tx.stockLot.create).not.toHaveBeenCalled();
    expect(tx.stockBalance.updateMany).not.toHaveBeenCalled();
  });

  it("increases an expiry group and records an adjustment movement", async () => {
    tx.stockLot.findMany.mockResolvedValue([{ id: "lot-1", quantity: 4 }]);

    await expect(
      new InventoryManagementService().adjustExpiryGroup({
        itemId: "item-1",
        expiryDate: "2027-03-15",
        quantity: 7,
        actorId: "admin-1",
      }),
    ).resolves.toEqual({ previousQuantity: 4, quantity: 7 });

    expect(tx.stockLot.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: "lot-1",
        quantity: 4,
      }),
      data: { quantity: 7 },
    });
    expect(tx.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        lotId: "lot-1",
        type: "ADJUSTMENT_IN",
        quantity: 3,
        balanceBefore: 20,
        balanceAfter: 23,
      }),
    });
  });

  it("treats equivalent decimal lot totals as unchanged", async () => {
    tx.stockLot.findMany.mockResolvedValue([
      { id: "lot-1", quantity: 0.1 },
      { id: "lot-2", quantity: 0.2 },
    ]);

    await expect(
      new InventoryManagementService().adjustExpiryGroup({
        itemId: "item-1",
        expiryDate: "2027-03-15",
        quantity: 0.3,
        actorId: "admin-1",
      }),
    ).resolves.toEqual({ previousQuantity: 0.3, quantity: 0.3 });

    expect(tx.stockBalance.findUnique).not.toHaveBeenCalled();
    expect(tx.stockLot.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it("reduces multiple expiry lots without consuming stock reserved by loans", async () => {
    tx.stockLot.findMany.mockResolvedValue([
      { id: "lot-1", quantity: 4 },
      { id: "lot-2", quantity: 3 },
    ]);
    tx.stockLoan.findMany.mockResolvedValue([
      { lotId: "lot-1", quantity: 2 },
    ]);

    await expect(
      new InventoryManagementService().adjustExpiryGroup({
        itemId: "item-1",
        expiryDate: "2027-03-15",
        quantity: 3,
        actorId: "admin-1",
      }),
    ).resolves.toEqual({ previousQuantity: 7, quantity: 3 });

    expect(tx.stockLot.updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: expect.objectContaining({ id: "lot-1", quantity: 4 }),
        data: { quantity: 2 },
      }),
    );
    expect(tx.stockLot.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({ id: "lot-2", quantity: 3 }),
        data: { quantity: 1 },
      }),
    );
    expect(tx.stockMovement.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: expect.objectContaining({
          lotId: "lot-1",
          type: "ADJUSTMENT_OUT",
          quantity: 2,
          balanceBefore: 20,
          balanceAfter: 18,
        }),
      }),
    );
    expect(tx.stockMovement.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: expect.objectContaining({
          lotId: "lot-2",
          type: "ADJUSTMENT_OUT",
          quantity: 2,
          balanceBefore: 18,
          balanceAfter: 16,
        }),
      }),
    );
  });

  it("rejects a target quantity below the active loan reservation", async () => {
    tx.stockLot.findMany.mockResolvedValue([{ id: "lot-1", quantity: 4 }]);
    tx.stockLoan.findMany.mockResolvedValue([
      { lotId: "lot-1", quantity: 2 },
    ]);

    await expect(
      new InventoryManagementService().adjustExpiryGroup({
        itemId: "item-1",
        expiryDate: "2027-03-15",
        quantity: 1,
        actorId: "admin-1",
      }),
    ).rejects.toThrow("STOCK_RESERVED_BY_LOAN");

    expect(tx.stockLot.updateMany).not.toHaveBeenCalled();
    expect(tx.stockMovement.create).not.toHaveBeenCalled();
  });

  it("rejects quantities with more than three decimal places", async () => {
    await expect(
      new InventoryManagementService().adjustExpiryGroup({
        itemId: "item-1",
        expiryDate: "2027-03-15",
        quantity: 1.0001,
        actorId: "admin-1",
      }),
    ).rejects.toThrow("INVALID_STOCK_QUANTITY");

    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
