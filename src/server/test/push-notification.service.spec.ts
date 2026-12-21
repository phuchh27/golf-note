import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { prismaMock, webPushMock } = vi.hoisted(() => ({
  prismaMock: {
    pushSubscription: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
      findMany: vi.fn(),
      delete: vi.fn(),
    },
  },
  webPushMock: {
    setVapidDetails: vi.fn(),
    sendNotification: vi.fn(),
  },
}));

vi.mock("../core/database/prisma.client", () => ({ prisma: prismaMock }));
vi.mock("web-push", () => webPushMock);

import {
  getPushConfiguration,
  removePushSubscription,
  savePushSubscription,
  sendHandoverPush,
} from "../modules/notifications/push-notification.service";

describe("push notification service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("VAPID_PUBLIC_KEY", "");
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    vi.stubEnv("VAPID_SUBJECT", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("reports when VAPID settings are missing", () => {
    expect(getPushConfiguration()).toEqual({
      enabled: false,
      publicKey: null,
    });
  });

  it("saves and removes subscriptions for the current user", async () => {
    await savePushSubscription("user-1", {
      endpoint: "https://push.example/device",
      keys: { p256dh: "public", auth: "secret" },
    });
    await removePushSubscription("user-1", "https://push.example/device");

    expect(prismaMock.pushSubscription.upsert).toHaveBeenCalledWith({
      where: { endpoint: "https://push.example/device" },
      create: {
        userId: "user-1",
        endpoint: "https://push.example/device",
        p256dh: "public",
        auth: "secret",
      },
      update: { userId: "user-1", p256dh: "public", auth: "secret" },
    });
    expect(prismaMock.pushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1", endpoint: "https://push.example/device" },
    });
  });

  it("sends a handover notification to subscribed active users", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
    vi.stubEnv("VAPID_SUBJECT", "mailto:admin@example.com");
    prismaMock.pushSubscription.findMany.mockResolvedValue([
      {
        id: "subscription-1",
        endpoint: "https://push.example/device",
        p256dh: "p256dh-key",
        auth: "auth-key",
      },
    ]);

    await sendHandoverPush({
      id: "task-1",
      title: "Clean posters",
      area: "Clubhouse",
    });

    expect(prismaMock.pushSubscription.findMany).toHaveBeenCalledWith({
      where: { user: { status: "ACTIVE" } },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    expect(webPushMock.sendNotification).toHaveBeenCalledWith(
      {
        endpoint: "https://push.example/device",
        keys: { p256dh: "p256dh-key", auth: "auth-key" },
      },
      JSON.stringify({
        title: "Có bàn giao mới",
        body: "Clean posters · Clubhouse",
        url: "/handover/task-1",
      }),
      {
        TTL: 60 * 60 * 24,
        urgency: "high",
      },
    );
  });

  it("removes expired subscriptions", async () => {
    vi.stubEnv("VAPID_PUBLIC_KEY", "public-key");
    vi.stubEnv("VAPID_PRIVATE_KEY", "private-key");
    vi.stubEnv("VAPID_SUBJECT", "mailto:admin@example.com");
    prismaMock.pushSubscription.findMany.mockResolvedValue([
      {
        id: "expired-subscription",
        endpoint: "https://push.example/device",
        p256dh: "p256dh-key",
        auth: "auth-key",
      },
    ]);
    webPushMock.sendNotification.mockRejectedValue({ statusCode: 410 });

    await sendHandoverPush({
      id: "task-2",
      title: "Task",
      area: null,
    });

    expect(prismaMock.pushSubscription.delete).toHaveBeenCalledWith({
      where: { id: "expired-subscription" },
    });
  });
});
