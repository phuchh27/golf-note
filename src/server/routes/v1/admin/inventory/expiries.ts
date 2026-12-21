import {
  createError,
  defineEventHandler,
  getQuery,
  readBody,
} from "h3";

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
const EXPIRY_ERROR_STATUS: Record<string, number> = {
  EXPIRY_GROUP_NOT_FOUND: 404,
  ITEM_NOT_FOUND: 404,
  INVALID_EXPIRY_DATE: 400,
  INVALID_STOCK_QUANTITY: 400,
  EXPIRY_GROUP_ALREADY_EXISTS: 409,
  EXPIRY_GROUP_CHANGED: 409,
  EXPIRY_STOCK_CONFIRMATION_REQUIRED: 409,
  INVALID_LOT_STOCK: 409,
  STOCK_RESERVED_BY_LOAN: 409,
  STOCK_BALANCE_MISMATCH: 409,
  STOCK_BALANCE_CHANGED: 409,
  STOCK_BALANCE_LIMIT_EXCEEDED: 409,
};

function throwExpiryError(error: unknown): never {
  const message = error instanceof Error ? error.message : "EXPIRY_OPERATION_FAILED";
  const statusCode = EXPIRY_ERROR_STATUS[message];
  if (!statusCode) throw error;
  throw createError({ statusCode, statusMessage: message });
}

export default defineEventHandler(async (event) => {
  const actor = await requireUserManager(event);

  if (event.method === "GET") {
    const query = getQuery(event);
    const filter =
      typeof query["filter"] === "string" ? query["filter"] : "ALL";
    if (!EXPIRY_FILTERS.has(filter as ExpiryFilter)) {
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid expiry filter",
      });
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
  }

  if (
    event.method !== "POST" &&
    event.method !== "PATCH" &&
    event.method !== "DELETE"
  ) {
    throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
  }

  const body = await readBody<{
    itemId?: unknown;
    expiryDate?: unknown;
    quantity?: unknown;
    disposeStock?: unknown;
  }>(event);
  if (
    typeof body?.itemId !== "string" ||
    !body.itemId.trim() ||
    typeof body.expiryDate !== "string"
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid expiry request",
    });
  }

  if (event.method === "POST" || event.method === "PATCH") {
    if (typeof body.quantity !== "number" || !Number.isFinite(body.quantity)) {
      throw createError({
        statusCode: 400,
        statusMessage: "Invalid expiry stock quantity",
      });
    }

    try {
      const result =
        event.method === "POST"
          ? await inventoryManagement.addExpiryGroup({
              itemId: body.itemId.trim(),
              expiryDate: body.expiryDate,
              quantity: body.quantity,
              actorId: actor.id,
            })
          : await inventoryManagement.adjustExpiryGroup({
              itemId: body.itemId.trim(),
              expiryDate: body.expiryDate,
              quantity: body.quantity,
              actorId: actor.id,
            });
      return { success: true, ...result };
    } catch (error) {
      throwExpiryError(error);
    }
  }

  if (typeof body.disposeStock !== "boolean") {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid expiry removal request",
    });
  }

  try {
    return {
      success: true,
      ...(await inventoryManagement.clearExpiryGroup({
        itemId: body.itemId.trim(),
        expiryDate: body.expiryDate,
        disposeStock: body.disposeStock,
        actorId: actor.id,
      })),
    };
  } catch (error) {
    throwExpiryError(error);
  }
});
