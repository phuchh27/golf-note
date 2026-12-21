import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../core/database/prisma.client", () => ({
  prisma: {
    $transaction: vi.fn(),
    trustedDevice: {
      findUnique: vi.fn(),
    },
  },
}));

import { prisma } from "../core/database/prisma.client";
import { UserManagementService } from "../modules/admin/user-management.service";

describe("UserManagementService device deletion", () => {
  const actor = { id: "admin-1", roles: ["ADMIN"] };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("deletes linked sessions before deleting the trusted device", async () => {
    const tx = {
      session: {
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
      trustedDevice: {
        delete: vi.fn().mockResolvedValue({ id: "device-1" }),
      },
    };
    vi.mocked(prisma.trustedDevice.findUnique).mockResolvedValue({
      id: "device-1",
      user: {
        id: "user-1",
        roleAssignments: [{ role: { code: "USER" } }],
      },
    } as never);
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: any) =>
      callback(tx),
    );

    const result = await new UserManagementService().deleteDevice(
      "user-1",
      "device-1",
      actor,
    );

    expect(result).toEqual({ success: true, deletedSessions: 2 });
    expect(tx.session.deleteMany).toHaveBeenCalledWith({
      where: { trustedDeviceId: "device-1" },
    });
    expect(tx.trustedDevice.delete).toHaveBeenCalledWith({
      where: { id: "device-1" },
    });
    expect(tx.session.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.trustedDevice.delete.mock.invocationCallOrder[0],
    );
  });

  it("does not delete a device through a different user's route", async () => {
    vi.mocked(prisma.trustedDevice.findUnique).mockResolvedValue({
      id: "device-1",
      user: {
        id: "another-user",
        roleAssignments: [{ role: { code: "USER" } }],
      },
    } as never);

    await expect(
      new UserManagementService().deleteDevice("user-1", "device-1", actor),
    ).rejects.toThrow("DEVICE_NOT_FOUND");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("protects super-admin devices from regular admin deletion", async () => {
    vi.mocked(prisma.trustedDevice.findUnique).mockResolvedValue({
      id: "device-1",
      user: {
        id: "user-1",
        roleAssignments: [{ role: { code: "SUPER_ADMIN" } }],
      },
    } as never);

    await expect(
      new UserManagementService().deleteDevice("user-1", "device-1", actor),
    ).rejects.toThrow("SUPER_ADMIN_REQUIRED");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
