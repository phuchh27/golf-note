import { createError, defineEventHandler } from "h3";

import { requireHandoverUser } from "../../../../modules/handover/handover.http";
import { getPushConfiguration } from "../../../../modules/notifications/push-notification.service";

export default defineEventHandler(async (event) => {
  try {
    await requireHandoverUser(event);
    return getPushConfiguration();
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error
    ) {
      throw error;
    }
    throw createError({ statusCode: 500, statusMessage: "Push unavailable" });
  }
});
