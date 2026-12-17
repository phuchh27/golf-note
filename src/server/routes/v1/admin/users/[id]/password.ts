import {
  createError,
  defineEventHandler,
  getRouterParam,
  readBody,
} from "h3";

import {
  requireUserManager,
  userManagerHttpError,
} from "../../../../../modules/admin/admin-auth";
import { UserManagementService } from "../../../../../modules/admin/user-management.service";

const userManagement = new UserManagementService();

export default defineEventHandler(async (event) => {
  if (event.method !== "POST") {
    throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
  }
  const actor = await requireUserManager(event);
  const id = getRouterParam(event, "id");
  if (!id) throw createError({ statusCode: 400, statusMessage: "User ID required" });
  try {
    const body = await readBody<{ password?: unknown }>(event);
    if (typeof body.password !== "string") {
      throw createError({ statusCode: 400, statusMessage: "Password required" });
    }
    return await userManagement.resetPassword(id, body.password, actor);
  } catch (error) {
    throw userManagerHttpError(error);
  }
});
