self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch (error) {
    console.error("[PushServiceWorker] Invalid push payload", error);
  }

  const title =
    typeof message.title === "string" ? message.title : "Golf Note";
  const body =
    typeof message.body === "string" ? message.body : "You have an update.";
  const url = typeof message.url === "string" ? message.url : "/";

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  if (target.origin !== self.location.origin) return;

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(
      (windows) => {
        const existing = windows.find((client) => client.url === target.href);
        if (existing) return existing.focus();
        return self.clients.openWindow(target.href);
      },
    ),
  );
});
