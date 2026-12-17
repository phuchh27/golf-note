import { beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findFirst: vi.fn() },
  },
}));

vi.mock("../core/database", () => ({ prisma: prismaMock }));

import { IdentityService } from "../modules/identity/identity.service";

describe("IdentityService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("matches usernames without case sensitivity", async () => {
    const user = {
      id: "user-1",
      username: "tt",
      status: "ACTIVE",
      passwordHash: "password-hash",
    };
    prismaMock.user.findFirst.mockResolvedValue(user);
    const passwordService = {
      hash: vi.fn(),
      verify: vi.fn().mockResolvedValue(true),
    };

    const result = await new IdentityService(passwordService).authenticate(
      " TT ",
      "password",
    );

    expect(prismaMock.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          username: { equals: "TT", mode: "insensitive" },
        },
      }),
    );
    expect(passwordService.verify).toHaveBeenCalledWith(
      "password",
      "password-hash",
    );
    expect(result).toBe(user);
  });
});
