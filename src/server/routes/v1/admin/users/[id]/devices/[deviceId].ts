import {
  createError,
  defineEventHandler,
  getRouterParam,
  readBody,
} from "h3";

import {
  requireUserManager,
  userManagerHttpError,
} from "../../../../../../modules/admin/admin-auth";
import { UserManagementService } from "../../../../../../modules/admin/user-management.service";

const userManagement = new UserManagementService();

export default defineEventHandler(async (event) => {
  if (event.method !== "PATCH") {
    throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
  }
  const actor = await requireUserManager(event);
  const deviceId = getRouterParam(event, "deviceId");
  if (!deviceId) {
    throw createError({ statusCode: 400, statusMessage: "Device ID required" });
  }
  try {
    const body = await readBody<{ action?: unknown }>(event);
    if (body.action !== "approve" && body.action !== "revoke") {
      throw createError({ statusCode: 400, statusMessage: "Invalid device action" });
    }
    return await userManagement.updateDevice(deviceId, body.action, actor);
  } catch (error) {
    throw userManagerHttpError(error);
  }
});
