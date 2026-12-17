import {
  createError,
  defineEventHandler,
  getCookie,
  getMethod,
} from "h3";

import { SessionService } from "../../../modules/identity";
import { SaleService } from "../../../modules/sales/sale.service";

const sessions = new SessionService();
const sales = new SaleService();

export default defineEventHandler(async (event) => {
  const token = getCookie(event, "golf_note_session");
  const user = token ? await sessions.getUserBySessionToken(token) : null;
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: "Unauthorized" });
  }

  const roles = user.roleAssignments
    .filter((assignment: any) => assignment.isActive)
    .map((assignment: any) => assignment.role.code.toUpperCase());
  if (!["ADMIN", "SUPER_ADMIN"].some((role) => roles.includes(role))) {
    throw createError({
      statusCode: 403,
      statusMessage: "Only admin can return a sale",
    });
  }

  const id = event.context.params?.id;
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: "SALE_ID_REQUIRED" });
  }

  try {
    if (getMethod(event) !== "DELETE") {
      throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
    }
    return {
      success: true,
      data: await sales.cancelSale(id, user.id),
    };
  } catch (error) {
    throw createError({
      statusCode: 400,
      statusMessage: error instanceof Error ? error.message : "SALE_CANCEL_FAILED",
    });
  }
});
