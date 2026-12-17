import { TokenService } from "../../core/security";

import { prisma } from "../../core/database";

const SESSION_DURATION_MS = 9 * 60 * 60 * 1000;
const REMEMBERED_SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export class SessionService {
  constructor(private readonly tokenService = new TokenService()) {}

  async createSession(
    userId: string,
    rememberMe = false,
    trustedDeviceId?: string,
  ) {
    const token = this.tokenService.generate();

    const tokenHash = this.tokenService.hash(token);

    const expiresAt = new Date(
      Date.now() +
        (rememberMe
          ? REMEMBERED_SESSION_DURATION_MS
          : SESSION_DURATION_MS),
    );

    await prisma.session.create({
      data: {
        userId,
        tokenHash,
        trustedDeviceId,
        expiresAt,
      },
    });

    return {
      token,
      expiresAt,
    };
  }

  async getUserBySessionToken(token: string) {
    const tokenHash = this.tokenService.hash(token);

    const session = await prisma.session.findUnique({
      where: {
        tokenHash,
      },

      include: {
        user: {
          include: {
            roleAssignments: {
              include: {
                role: true,
              },
            },

            permissionGrants: {
              include: {
                permission: true,
              },
            },
          },
        },
        trustedDevice: true,
      },
    });

    if (!session) {
      return null;
    }

    if (session.revokedAt) {
      return null;
    }

    if (session.expiresAt <= new Date()) {
      return null;
    }

    if (session.user.status !== "ACTIVE") {
      return null;
    }

    if (
      session.trustedDeviceId &&
      session.trustedDevice?.status !== "APPROVED"
    ) {
      return null;
    }

    return session.user;
  }

  async trustCurrentSessionDevice(
    token: string,
    deviceToken: string | undefined,
    userAgent: string | undefined,
  ) {
    const tokenHash = this.tokenService.hash(token);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            roleAssignments: { include: { role: true } },
            permissionGrants: { include: { permission: true } },
          },
        },
        trustedDevice: true,
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt <= new Date() ||
      session.user.status !== "ACTIVE"
    ) {
      return null;
    }

    if (session.trustedDeviceId) {
      if (session.trustedDevice?.status !== "APPROVED") return null;
      if (
        deviceToken &&
        this.tokenService.hash(deviceToken) !== session.trustedDevice.tokenHash
      ) {
        return null;
      }
      await prisma.trustedDevice.update({
        where: { id: session.trustedDeviceId },
        data: { lastSeenAt: new Date() },
      });
      return { user: session.user, deviceToken: null };
    }

    const rawDeviceToken = this.tokenService.generate();
    const device = await prisma.trustedDevice.create({
      data: {
        userId: session.userId,
        tokenHash: this.tokenService.hash(rawDeviceToken),
        label: this.deviceLabel(userAgent),
        userAgent: userAgent?.slice(0, 512),
        status: "APPROVED",
        approvedAt: new Date(),
      },
    });
    await prisma.session.update({
      where: { id: session.id },
      data: { trustedDeviceId: device.id },
    });
    return { user: session.user, deviceToken: rawDeviceToken };
  }

  async requestTrustedDevice(
    userId: string,
    currentToken: string | undefined,
    userAgent: string | undefined,
  ) {
    let deviceToken = currentToken;
    let tokenHash = deviceToken ? this.tokenService.hash(deviceToken) : "";
    let device = deviceToken
      ? await prisma.trustedDevice.findUnique({ where: { tokenHash } })
      : null;

    if (device && device.userId !== userId) {
      device = null;
      deviceToken = undefined;
    }

    if (!deviceToken) {
      deviceToken = this.tokenService.generate();
      tokenHash = this.tokenService.hash(deviceToken);
    }

    const now = new Date();
    if (device) {
      device = await prisma.trustedDevice.update({
        where: { id: device.id },
        data: {
          lastSeenAt: now,
          userAgent: userAgent?.slice(0, 512),
          label: this.deviceLabel(userAgent),
          ...(device.status === "REVOKED"
            ? { status: "PENDING", approvedAt: null }
            : {}),
        },
      });
    } else {
      device = await prisma.trustedDevice.create({
        data: {
          userId,
          tokenHash,
          label: this.deviceLabel(userAgent),
          userAgent: userAgent?.slice(0, 512),
          status: "PENDING",
        },
      });
    }

    return {
      deviceId: device.id,
      deviceToken,
      approved: device.status === "APPROVED",
    };
  }

  private deviceLabel(userAgent: string | undefined): string {
    if (!userAgent) return "Unknown device";
    if (/iphone|ipad/i.test(userAgent)) return "iPhone / iPad";
    if (/android/i.test(userAgent)) return "Android device";
    if (/macintosh|mac os/i.test(userAgent)) return "Mac";
    if (/windows/i.test(userAgent)) return "Windows PC";
    return "Web browser";
  }
  async validateSession(token: string) {
    const tokenHash = this.tokenService.hash(token);

    const session = await prisma.session.findFirst({
      where: {
        tokenHash,
        expiresAt: {
          gt: new Date(),
        },
      },
    });

    return Boolean(session);
  }

  async revokeSession(token: string) {
    const tokenHash = this.tokenService.hash(token);

    await prisma.session.deleteMany({
      where: {
        tokenHash,
      },
    });
  }
}
