/* Service worker: receives web push reminders and handles the Done / Snooze actions. */

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
// A fetch handler is required for older Chrome versions to offer "Install app". It does not cache anything.
self.addEventListener("fetch", () => {});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = { title: "Reminder", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Reminder";
  const options = {
    body: data.body || "",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: data.taskId ? "task-" + data.taskId : undefined,
    data: { taskId: data.taskId || null, url: data.url || "/" },
    actions: data.taskId
      ? [
          { action: "done", title: "Done" },
          { action: "snooze", title: "Snooze 1 hour" },
        ]
      : [],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  const { taskId, url } = event.notification.data || {};
  event.notification.close();

  if (taskId && (event.action === "done" || event.action === "snooze")) {
    const body =
      event.action === "done" ? { done: true } : { snooze_minutes: 60 };
    event.waitUntil(
      fetch("/api/tasks/" + taskId, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }).catch(() => {})
    );
    return;
  }

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) {
          client.navigate(url || "/");
          return client.focus();
        }
      }
      return self.clients.openWindow(url || "/");
    })
  );
});
