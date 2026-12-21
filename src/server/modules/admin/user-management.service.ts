import { PasswordService } from "../../core/security";
import { prisma } from "../../core/database/prisma.client";

const USER_STATUSES = new Set(["ACTIVE", "INACTIVE", "SUSPENDED"]);
const MANAGED_ROLES = {
  USER: "User",
  STAFF: "Staff",
  SUPERVISOR: "Supervisor",
  MANAGER: "Manager",
  ADMIN: "Admin",
  SUPER_ADMIN: "Super Admin",
} as const;

export interface UserManagerActor {
  id: string;
  roles: string[];
}

export class UserManagementService {
  constructor(private readonly passwordService = new PasswordService()) {}

  async listUsers() {
    const now = new Date();
    const users = await prisma.user.findMany({
        orderBy: [{ status: "asc" }, { fullName: "asc" }],
        select: {
          id: true,
          username: true,
          fullName: true,
          status: true,
          createdAt: true,
          roleAssignments: {
            where: { isActive: true },
            select: { role: { select: { code: true, name: true } } },
          },
          sessions: {
            where: { revokedAt: null, expiresAt: { gt: now } },
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              createdAt: true,
              expiresAt: true,
              trustedDeviceId: true,
            },
          },
          trustedDevices: {
            orderBy: { lastSeenAt: "desc" },
            select: {
              id: true,
              label: true,
              status: true,
              createdAt: true,
              lastSeenAt: true,
              approvedAt: true,
            },
          },
        },
      });

    return {
      roles: Object.entries(MANAGED_ROLES).map(([code, name]) => ({
        code,
        name,
      })),
      users: users.map(({ sessions, roleAssignments, ...user }) => ({
        ...user,
        roles: roleAssignments.map(({ role }) => role),
        activeSessions: sessions,
        activeSessionCount: sessions.length,
        lastLoginAt: sessions[0]?.createdAt ?? null,
        trustedDevices: user.trustedDevices,
      })),
    };
  }

  async updateUser(
    id: string,
    input: { roles?: string[]; status?: string },
    actor: UserManagerActor,
  ) {
    if (input.status !== undefined && !USER_STATUSES.has(input.status)) {
      throw new Error("USER_STATUS_INVALID");
    }

    const target = await prisma.user.findUnique({
      where: { id },
      include: {
        roleAssignments: {
          where: { isActive: true },
          include: { role: true },
        },
      },
    });
    if (!target) throw new Error("USER_NOT_FOUND");
    const targetRoles = target.roleAssignments.map(
      (assignment) => assignment.role.code,
    );
    this.assertCanManage(target.id, targetRoles, actor);

    const roles =
      input.roles === undefined
        ? undefined
        : [...new Set(input.roles.map((role) => role.trim().toUpperCase()))];
    if (roles?.length === 0) throw new Error("USER_ROLE_REQUIRED");
    if (roles?.some((role) => !Object.hasOwn(MANAGED_ROLES, role))) {
      throw new Error("USER_ROLE_INVALID");
    }
    if (
      !actor.roles.includes("SUPER_ADMIN") &&
      roles?.includes("SUPER_ADMIN")
    ) {
      throw new Error("SUPER_ADMIN_REQUIRED");
    }
    if (actor.id === target.id && input.status && input.status !== "ACTIVE") {
      throw new Error("CANNOT_DISABLE_SELF");
    }
    if (actor.id === target.id && roles) {
      throw new Error("CANNOT_CHANGE_SELF_ROLES");
    }

    await prisma.$transaction(async (tx) => {
      const removingSuperAdmin =
        targetRoles.includes("SUPER_ADMIN") &&
        roles !== undefined &&
        !roles.includes("SUPER_ADMIN");
      const deactivatingSuperAdmin =
        targetRoles.includes("SUPER_ADMIN") &&
        input.status !== undefined &&
        input.status !== "ACTIVE";
      if (removingSuperAdmin || deactivatingSuperAdmin) {
        const activeSuperAdmins = await tx.userRoleAssignment.count({
          where: {
            isActive: true,
            role: { code: "SUPER_ADMIN" },
            user: { status: "ACTIVE" },
          },
        });
        if (activeSuperAdmins <= 1) {
          throw new Error("CANNOT_REMOVE_LAST_SUPER_ADMIN");
        }
      }

      if (roles) {
        const roleRecords = [];
        for (const code of roles) {
          const existing =
            (await tx.role.findUnique({ where: { code } })) ??
            (await tx.role.create({
              data: {
                code,
                name: MANAGED_ROLES[code as keyof typeof MANAGED_ROLES],
                description: `System role ${code}`,
              },
            }));
          roleRecords.push(existing);
        }

        await tx.userRoleAssignment.updateMany({
          where: { userId: id },
          data: { isActive: false },
        });
        for (const role of roleRecords) {
          await tx.userRoleAssignment.upsert({
            where: { userId_roleId: { userId: id, roleId: role.id } },
            create: {
              userId: id,
              roleId: role.id,
              isActive: true,
              assignedBy: actor.id,
            },
            update: { isActive: true, assignedBy: actor.id },
          });
        }
      }

      if (input.status !== undefined) {
        await tx.user.update({
          where: { id },
          data: { status: input.status as "ACTIVE" | "INACTIVE" | "SUSPENDED" },
        });
        if (input.status !== "ACTIVE") {
          await tx.session.deleteMany({ where: { userId: id } });
        }
      }
    });

    return { success: true };
  }

  async resetPassword(id: string, password: string, actor: UserManagerActor) {
    if (password.length < 8) throw new Error("PASSWORD_TOO_SHORT");
    const target = await prisma.user.findUnique({
      where: { id },
      include: {
        roleAssignments: {
          where: { isActive: true },
          include: { role: true },
        },
      },
    });
    if (!target) throw new Error("USER_NOT_FOUND");
    this.assertCanManage(
      target.id,
      target.roleAssignments.map((assignment) => assignment.role.code),
      actor,
    );

    const passwordHash = await this.passwordService.hash(password);
    await prisma.$transaction([
      prisma.user.update({
        where: { id },
        data: { passwordHash },
      }),
      prisma.session.deleteMany({ where: { userId: id } }),
    ]);
    return { success: true };
  }

  async logoutUser(id: string, actor: UserManagerActor) {
    const target = await prisma.user.findUnique({
      where: { id },
      include: {
        roleAssignments: {
          where: { isActive: true },
          include: { role: true },
        },
      },
    });
    if (!target) throw new Error("USER_NOT_FOUND");
    this.assertCanManage(
      target.id,
      target.roleAssignments.map((assignment) => assignment.role.code),
      actor,
    );
    const result = await prisma.session.deleteMany({ where: { userId: id } });
    return { success: true, loggedOutSessions: result.count };
  }

  async updateDevice(
    userId: string,
    deviceId: string,
    action: "approve" | "revoke",
    actor: UserManagerActor,
  ) {
    const device = await prisma.trustedDevice.findUnique({
      where: { id: deviceId },
      include: {
        user: {
          select: {
            id: true,
            roleAssignments: {
              where: { isActive: true },
              include: { role: true },
            },
          },
        },
      },
    });
    if (!device) throw new Error("DEVICE_NOT_FOUND");
    if (device.user.id !== userId) throw new Error("DEVICE_NOT_FOUND");
    this.assertCanManage(
      device.user.id,
      device.user.roleAssignments.map((assignment) => assignment.role.code),
      actor,
    );

    await prisma.$transaction(async (tx) => {
      await tx.trustedDevice.update({
        where: { id: deviceId },
        data:
          action === "approve"
            ? { status: "APPROVED", approvedAt: new Date() }
            : { status: "REVOKED", approvedAt: null },
      });
      if (action === "revoke") {
        await tx.session.deleteMany({
          where: { trustedDeviceId: deviceId },
        });
      }
    });
    return { success: true };
  }

  async deleteDevice(
    userId: string,
    deviceId: string,
    actor: UserManagerActor,
  ) {
    const device = await prisma.trustedDevice.findUnique({
      where: { id: deviceId },
      include: {
        user: {
          select: {
            id: true,
            roleAssignments: {
              where: { isActive: true },
              include: { role: true },
            },
          },
        },
      },
    });
    if (!device || device.user.id !== userId) {
      throw new Error("DEVICE_NOT_FOUND");
    }
    this.assertCanManage(
      device.user.id,
      device.user.roleAssignments.map((assignment) => assignment.role.code),
      actor,
    );

    return prisma.$transaction(async (tx) => {
      const deletedSessions = await tx.session.deleteMany({
        where: { trustedDeviceId: deviceId },
      });
      await tx.trustedDevice.delete({ where: { id: deviceId } });

      return {
        success: true,
        deletedSessions: deletedSessions.count,
      };
    });
  }

  private assertCanManage(
    targetId: string,
    targetRoles: string[],
    actor: UserManagerActor,
  ) {
    if (
      targetRoles.includes("SUPER_ADMIN") &&
      !actor.roles.includes("SUPER_ADMIN")
    ) {
      throw new Error("SUPER_ADMIN_REQUIRED");
    }
  }
}
