import type { Db } from "../common/db.js";

export interface NotificationInput {
  userId: string;
  companyId: string;
  type: string;
  title: string;
  body?: string;
}

// Notifications are best effort and must not break the business action.
export async function notify(db: Db, items: NotificationInput[]): Promise<void> {
  if (items.length === 0) return;
  try {
    await db.notification.createMany({ data: items });
  } catch (err) {
    console.error("Notification write failed:", err);
  }
}
