import { createError, getCookie, type H3Event } from "h3";

import { SessionService } from "../identity";

const sessions = new SessionService();

export async function requireUserManager(event: H3Event) {
  const token = getCookie(event, "golf_note_session");
  const user = token ? await sessions.getUserBySessionToken(token) : null;
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: "Unauthorized" });
  }

  const roles = user.roleAssignments
    .filter((assignment) => assignment.isActive)
    .map((assignment) => assignment.role.code);
  if (!roles.some((role) => role === "ADMIN" || role === "SUPER_ADMIN")) {
    throw createError({ statusCode: 403, statusMessage: "Forbidden" });
  }

  return { id: user.id, roles };
}

export function userManagerHttpError(error: unknown) {
  if (typeof error === "object" && error !== null && "statusCode" in error) {
    return error;
  }
  const message = error instanceof Error ? error.message : "USER_MANAGER_ERROR";
  const statusCode =
    message === "USER_NOT_FOUND" || message === "DEVICE_NOT_FOUND"
      ? 404
      : message === "SUPER_ADMIN_REQUIRED"
        ? 403
        : message === "CANNOT_REMOVE_LAST_SUPER_ADMIN"
          ? 409
          : 400;
  return createError({ statusCode, statusMessage: message });
}
