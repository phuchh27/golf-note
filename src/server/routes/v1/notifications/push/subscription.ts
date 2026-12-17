import {
  createError,
  defineEventHandler,
  readBody,
  type H3Event,
} from "h3";

import { requireHandoverUser } from "../../../../modules/handover/handover.http";
import {
  removePushSubscription,
  savePushSubscription,
} from "../../../../modules/notifications/push-notification.service";

interface SubscriptionBody {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
}

const PUSH_SERVICE_DOMAINS = [
  "fcm.googleapis.com",
  "push.apple.com",
  "push.services.mozilla.com",
];

function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      PUSH_SERVICE_DOMAINS.some(
        (domain) =>
          url.hostname === domain || url.hostname.endsWith(`.${domain}`),
      )
    );
  } catch {
    return false;
  }
}

function invalidSubscription() {
  return createError({
    statusCode: 400,
    statusMessage: "Invalid push subscription",
  });
}

export default defineEventHandler(async (event: H3Event) => {
  const user = await requireHandoverUser(event);
  if (event.method === "POST") {
    const body = await readBody<SubscriptionBody>(event);
    if (
      !validEndpoint(body?.endpoint) ||
      typeof body.keys?.p256dh !== "string" ||
      typeof body.keys.auth !== "string" ||
      body.keys.p256dh.length > 256 ||
      body.keys.auth.length > 256
    ) {
      throw invalidSubscription();
    }

    await savePushSubscription(user.id, {
      endpoint: body.endpoint,
      keys: { p256dh: body.keys.p256dh, auth: body.keys.auth },
    });
    return { success: true };
  }

  if (event.method === "DELETE") {
    const body = await readBody<Pick<SubscriptionBody, "endpoint">>(event);
    if (!validEndpoint(body?.endpoint)) throw invalidSubscription();
    await removePushSubscription(user.id, body.endpoint);
    return { success: true };
  }

  throw createError({ statusCode: 405, statusMessage: "Method not allowed" });
});
