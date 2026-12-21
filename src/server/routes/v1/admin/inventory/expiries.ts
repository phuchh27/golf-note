import { createError, defineEventHandler, getQuery } from "h3";

import {
  InventoryManagementService,
  type ExpiryFilter,
} from "../../../../modules/admin/inventory-management.service";
import { requireUserManager } from "../../../../modules/admin/admin-auth";

const inventoryManagement = new InventoryManagementService();
const EXPIRY_FILTERS = new Set<ExpiryFilter>([
  "ALL",
  "EXPIRED",
  "UPCOMING",
  "ORPHAN",
]);

export default defineEventHandler(async (event) => {
  await requireUserManager(event);

  const query = getQuery(event);
  const filter = typeof query["filter"] === "string" ? query["filter"] : "ALL";
  if (!EXPIRY_FILTERS.has(filter as ExpiryFilter)) {
    throw createError({ statusCode: 400, statusMessage: "Invalid expiry filter" });
  }

  const page = Number(query["page"]) || 1;
  const limit = Number(query["limit"]) || 20;

  return {
    success: true,
    ...(await inventoryManagement.listExpiryLots({
      filter: filter as ExpiryFilter,
      page,
      limit,
    })),
  };
});
