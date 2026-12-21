import {
  createError,
  defineEventHandler,
  getRouterParam,
} from "h3";

import { InventoryManagementService } from "../../../../../modules/admin/inventory-management.service";
import { requireUserManager } from "../../../../../modules/admin/admin-auth";

const inventoryManagement = new InventoryManagementService();

export default defineEventHandler(async (event) => {
  if (event.method !== "DELETE") {
    throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
  }

  await requireUserManager(event);
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: "Expiry ID required" });
  }

  try {
    await inventoryManagement.deleteOrphanExpiryLot(id);
    return { success: true };
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "ORPHAN_EXPIRY_NOT_DELETABLE"
    ) {
      throw createError({
        statusCode: 409,
        statusMessage: "Expiry is linked to an item or stock history",
      });
    }

    throw error;
  }
});
