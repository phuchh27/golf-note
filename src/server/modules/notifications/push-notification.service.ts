import * as webPush from "web-push";

import { prisma } from "../../core/database/prisma.client";

function getVapidDetails() {
  const publicKey = process.env["VAPID_PUBLIC_KEY"]?.trim();
  const privateKey = process.env["VAPID_PRIVATE_KEY"]?.trim();
  const subject = process.env["VAPID_SUBJECT"]?.trim();
  return publicKey && privateKey && subject
    ? { publicKey, privateKey, subject }
    : null;
}

export function getPushConfiguration() {
  const details = getVapidDetails();
  return details
    ? { enabled: true, publicKey: details.publicKey }
    : { enabled: false, publicKey: null };
}

export async function savePushSubscription(
  userId: string,
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
) {
  return prisma.pushSubscription.upsert({
    where: { endpoint: subscription.endpoint },
    create: {
      userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
    update: {
      userId,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
    },
  });
}

export async function removePushSubscription(userId: string, endpoint: string) {
  await prisma.pushSubscription.deleteMany({
    where: { userId, endpoint },
  });
}

export async function sendHandoverPush(task: {
  id: string;
  title: string;
  area: string | null;
}) {
  const details = getVapidDetails();
  if (!details) return;

  webPush.setVapidDetails(
    details.subject,
    details.publicKey,
    details.privateKey,
  );
  const subscriptions = await prisma.pushSubscription.findMany({
    where: { user: { status: "ACTIVE" } },
    select: { id: true, endpoint: true, p256dh: true, auth: true },
  });
  const payload = JSON.stringify({
    title: "Có bàn giao mới",
    body: task.area ? `${task.title} · ${task.area}` : task.title,
    url: `/handover/${encodeURIComponent(task.id)}`,
  });

  await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await webPush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: {
              p256dh: subscription.p256dh,
              auth: subscription.auth,
            },
          },
          payload,
        );
      } catch (error) {
        const statusCode =
          typeof error === "object" && error !== null && "statusCode" in error
            ? error.statusCode
            : undefined;
        if (statusCode === 404 || statusCode === 410) {
          await prisma.pushSubscription.delete({
            where: { id: subscription.id },
          });
          return;
        }
        console.error("[PushNotificationService] Failed to send push", error);
      }
    }),
  );
}
