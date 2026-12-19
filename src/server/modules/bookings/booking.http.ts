import { createError, getCookie, type H3Event } from "h3";

import { SessionService } from "../identity";

const sessions = new SessionService();

export async function requireBookingUser(event: H3Event) {
  const token = getCookie(event, "golf_note_session");
  const user = token ? await sessions.getUserBySessionToken(token) : null;
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: "Unauthorized" });
  }
  return user;
}

export async function requireBookingAdmin(event: H3Event) {
  const user = await requireBookingUser(event);
  const isAdmin = user.roleAssignments.some(
    (assignment) =>
      assignment.isActive &&
      ["ADMIN", "SUPER_ADMIN"].includes(assignment.role.code),
  );
  if (!isAdmin) {
    throw createError({ statusCode: 403, statusMessage: "Forbidden" });
  }
  return user;
}

export function bookingHttpError(error: unknown) {
  if (
    typeof error === "object" &&
    error !== null &&
    "statusCode" in error
  ) {
    return error;
  }
  const message = error instanceof Error ? error.message : "BOOKING_ERROR";
  const statusCode = message === "BOOKING_NOT_FOUND" ? 404 : 400;
  return createError({ statusCode, statusMessage: message });
}
