import { defineEventHandler } from "h3";

import { InventoryManagementService } from "../../../modules/admin/inventory-management.service";
import { requireUserManager } from "../../../modules/admin/admin-auth";

const inventoryManagement = new InventoryManagementService();

export default defineEventHandler(async (event) => {
  await requireUserManager(event);

  return {
    success: true,
    data: await inventoryManagement.getDashboardMetrics(),
  };
});
