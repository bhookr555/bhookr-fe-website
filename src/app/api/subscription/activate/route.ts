import { NextRequest, NextResponse } from "next/server";
import { collection } from "@/lib/db/docstore";

const appSubscriptions = collection("app_subscriptions");
import { requireAuth } from "@/lib/api-auth";
import logger from "@/lib/logger";

/**
 * POST /api/subscription/activate
 * Activate a pending subscription after successful payment
 */
export async function POST(request: NextRequest) {
  try {
    // Authenticate the request
    const user = await requireAuth(request);
    
    const { orderId } = await request.json();

    if (!orderId) {
      return NextResponse.json(
        { error: "Order ID is required" },
        { status: 400 }
      );
    }

    // Find subscription by orderId
    const subscriptionDoc = await appSubscriptions
      .where("orderId", "==", orderId)
      .where("userId", "==", user.uid)
      .first();

    if (!subscriptionDoc) {
      logger.warn('Subscription not found for order', { orderId, userId: user.uid });
      return NextResponse.json(
        { error: "Subscription not found" },
        { status: 404 }
      );
    }

    const subscriptionData = subscriptionDoc.data;

    // Only a paid order can activate a subscription.
    const orderDoc = await collection("app_orders").get(String(orderId));
    const order = (orderDoc?.data ?? null) as Record<string, unknown> | null;
    if (!order || order.status !== "PAID" || (order.userId && order.userId !== user.uid)) {
      logger.warn('Activation refused: order not paid', { orderId, userId: user.uid, orderStatus: order?.status });
      return NextResponse.json(
        { error: "Payment not confirmed for this order" },
        { status: 402 }
      );
    }

    // Check if already active
    if (subscriptionData.status === 'active') {
      logger.info('Subscription already active', { 
        subscriptionId: subscriptionDoc.id, 
        orderId 
      });
      return NextResponse.json({
        success: true,
        message: "Subscription is already active",
        subscription: { id: subscriptionDoc.id, ...subscriptionData },
      });
    }

    // Activate the subscription
    await appSubscriptions.update(subscriptionDoc.id, {
      status: "active",
      activatedAt: new Date(),
      updatedAt: new Date(),
    });

    logger.info('Subscription activated successfully', {
      subscriptionId: subscriptionDoc.id,
      orderId,
      userId: user.uid,
    });

    return NextResponse.json({
      success: true,
      message: "Subscription activated successfully",
      subscription: {
        id: subscriptionDoc.id,
        ...subscriptionData,
        status: "active",
      },
    });
  } catch (error) {
    logger.error(
      "Failed to activate subscription",
      error instanceof Error ? error : new Error(String(error))
    );
    
    return NextResponse.json(
      { error: "Failed to activate subscription" },
      { status: 500 }
    );
  }
}
