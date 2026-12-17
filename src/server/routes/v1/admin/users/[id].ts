import {
  createError,
  defineEventHandler,
  getRouterParam,
  readBody,
} from "h3";

import {
  requireUserManager,
  userManagerHttpError,
} from "../../../../modules/admin/admin-auth";
import { UserManagementService } from "../../../../modules/admin/user-management.service";

const userManagement = new UserManagementService();

export default defineEventHandler(async (event) => {
  if (event.method !== "PATCH") {
    throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
  }
  const actor = await requireUserManager(event);
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "User ID required" });

  try {
    const body = await readBody<{ roles?: unknown; status?: unknown }>(event);
    if (
      (body.roles !== undefined &&
        (!Array.isArray(body.roles) ||
          body.roles.some((role) => typeof role !== "string"))) ||
      (body.status !== undefined && typeof body.status !== "string") ||
      (body.roles === undefined && body.status === undefined)
    ) {
      throw createError({ statusCode: 400, statusMessage: "Invalid user update" });
    }

    await userManagement.updateUser(
      id,
      {
        roles: body.roles as string[] | undefined,
        status: body.status as string | undefined,
      },
      actor,
    );
    return { success: true };
  } catch (error) {
    throw userManagerHttpError(error);
  }
});
