// App data helpers (users, orders, subscriptions).
// Data lives in Supabase (app_users / app_orders / app_subscriptions); this file keeps
// the function names it had as src/lib/firebase/firestore.ts.
// Authentication is still Firebase Auth.
import { collection, flat, toDate } from "@/lib/db/docstore";
import { updateSubscriptionStatus as updateGoogleSheetStatus } from "@/lib/google-sheets";

const users = collection("app_users");
const orders = collection("app_orders");
const subscriptions = collection("app_subscriptions");

type UserDoc = { id: string; email: string; name: string; image?: string | null; role?: string; [key: string]: any };

// User operations
// Note: Password management is handled by Firebase Auth, not stored in the database
export async function createUser(userData: {
  id: string;
  email: string;
  name: string;
  image?: string;
}): Promise<{ id: string; email: string; name: string; image: string | null; role: string; createdAt: Date; updatedAt: Date }> {
  const user = {
    email: userData.email,
    name: userData.name,
    image: userData.image || null,
    role: "user" as const,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  await users.set(userData.id, user);
  return { id: userData.id, ...user };
}

export async function getUserByEmail(email: string): Promise<UserDoc | null> {
  const doc = await users.where("email", "==", email).first();
  return doc ? (flat(doc) as UserDoc) : null;
}

export async function getUserById(userId: string): Promise<UserDoc | null> {
  const doc = await users.get(userId);
  return doc ? (flat(doc) as UserDoc) : null;
}

// Credential verification is handled by Firebase Auth
// This function is deprecated - use Firebase Auth directly
export async function verifyUserCredentials(_email: string, _password: string): Promise<UserDoc | null> {
  console.warn('verifyUserCredentials is deprecated. Use Firebase Auth signInWithEmailAndPassword instead.');
  return null;
}

// Order operations
export async function createOrder(orderData: any) {
  const id = await orders.add({
    ...orderData,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return { id, ...orderData };
}

export async function getOrderById(orderId: string) {
  const doc = await orders.get(orderId);
  return doc ? flat(doc) : null;
}

export async function getUserOrders(userId: string) {
  const docs = await orders.where("userId", "==", userId).orderBy("createdAt", "desc").get();
  return docs.map(flat);
}

// Subscription operations
export async function createSubscription(subscriptionData: any) {
  const id = await subscriptions.add({
    ...subscriptionData,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  return { id, ...subscriptionData };
}

export async function getSubscriptionById(subscriptionId: string) {
  const doc = await subscriptions.get(subscriptionId);
  return doc ? flat(doc) : null;
}

export async function getUserSubscriptions(userId: string) {
  const docs = await subscriptions.where("userId", "==", userId).orderBy("createdAt", "desc").get();
  const list = docs.map(flat) as any[];

  // Mark active subscriptions whose end date has passed as expired, on the fly
  const now = new Date();
  const expired: Array<{ id: string; orderId: string | undefined }> = [];

  for (const subscription of list) {
    if (subscription.status !== "active" || !subscription.endDate) continue;
    try {
      const endDate = toDate(subscription.endDate);
      if (endDate && endDate < now) {
        subscription.status = "expired";
        subscription.expiredAt = now;
        subscription.updatedAt = now;
        subscription.expiredReason = "Subscription period ended";
        expired.push({ id: subscription.id, orderId: subscription.orderId });
      }
    } catch (error) {
      console.error(`Error checking expiry for subscription ${subscription.id}:`, error);
    }
  }

  if (expired.length > 0) {
    try {
      await Promise.all(
        expired.map(({ id }) =>
          subscriptions.update(id, {
            status: "expired",
            expiredAt: now,
            updatedAt: now,
            expiredReason: "Subscription period ended",
          })
        )
      );
      console.log("[getUserSubscriptions] Updated expired subscriptions");

      // Update Google Sheets for each expired subscription (non-blocking)
      for (const { id, orderId } of expired) {
        if (!orderId) continue;
        updateGoogleSheetStatus(orderId, "expired", "Subscription period ended")
          .then(() => console.log(`[getUserSubscriptions] Updated Google Sheets for subscription ${id}`))
          .catch((error) => console.error(`[getUserSubscriptions] Failed to update Google Sheets for subscription ${id}:`, error));
      }
    } catch (error) {
      console.error("[getUserSubscriptions] Failed to update expired subscriptions:", error);
    }
  }

  return list;
}
