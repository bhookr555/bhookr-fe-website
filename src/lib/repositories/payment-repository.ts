/**
 * Repository for Payment Orders
 *
 * Payment orders and transactions (Supabase tables app_orders / app_payments,
 * formerly Firestore "orders" / "payments"). Server-only.
 */

import { collection, toDate } from '@/lib/db/docstore';
import logger from '@/lib/logger';
import type {
  PaymentOrder,
  PaymentTransaction,
  OrderStatus,
} from '@/types/payment';

const orders = collection('app_orders');
const payments = collection('app_payments');

function toPaymentOrder(data: Record<string, any>): PaymentOrder {
  return {
    ...data,
    createdAt: toDate(data.createdAt) || new Date(),
    updatedAt: toDate(data.updatedAt) || new Date(),
    paidAt: toDate(data.paidAt) || undefined,
    expiresAt: toDate(data.expiresAt) || undefined,
    razorpayData: data.razorpayData || undefined,
  } as PaymentOrder;
}

/**
 * Create a new order
 */
export async function createOrder(order: PaymentOrder): Promise<void> {
  try {
    logger.info('[Orders] Creating order', {
      orderId: order.orderId,
      userId: order.userId,
      amount: order.amount,
    });
    
    const orderData = {
      ...order,
      createdAt: order.createdAt,
      updatedAt: order.updatedAt,
      paidAt: order.paidAt || null,
      expiresAt: order.expiresAt || null,
      razorpayData: order.razorpayData || null,
    };
    
    await orders.set(order.orderId, orderData);
    
    logger.info('[Orders] Order created successfully', {
      orderId: order.orderId,
    });
    
  } catch (error) {
    logger.error(
      '[Orders] Failed to create order',
      error instanceof Error ? error : new Error(String(error)),
      { orderId: order.orderId }
    );
    throw error;
  }
}

/**
 * Get an order by ID
 */
export async function getOrder(orderId: string): Promise<PaymentOrder | null> {
  try {
    const doc = await orders.get(orderId);
    
    if (!doc) {
      logger.warn('[Orders] Order not found', { orderId });
      return null;
    }
    
    return toPaymentOrder(doc.data);
    
  } catch (error) {
    logger.error(
      '[Orders] Failed to get order',
      error instanceof Error ? error : new Error(String(error)),
      { orderId }
    );
    throw error;
  }
}

/**
 * Update order status
 */
export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
  additionalData?: {
    paidAt?: Date;
    razorpayData?: {
      orderId?: string;
      paymentId?: string;
      method?: string;
    };
  }
): Promise<void> {
  try {
    logger.info('[Orders] Updating order status', {
      orderId,
      status,
      razorpayPaymentId: additionalData?.razorpayData?.paymentId,
    });
    
    const updateData: any = {
      status,
      updatedAt: new Date(),
    };
    
    if (additionalData?.razorpayData) {
      updateData.razorpayData = additionalData.razorpayData;
    }
    
    if (additionalData?.paidAt) {
      updateData.paidAt = additionalData.paidAt;
    }
    
    await orders.update(orderId, updateData);
    
    logger.info('[Orders] Order status updated', { orderId, status });
    
  } catch (error) {
    logger.error(
      '[Orders] Failed to update order status',
      error instanceof Error ? error : new Error(String(error)),
      { orderId, status }
    );
    throw error;
  }
}

/**
 * Get orders by user ID
 */
export async function getOrdersByUserId(
  userId: string,
  limit: number = 10
): Promise<PaymentOrder[]> {
  try {
    const docs = await orders
      .where('userId', '==', userId)
      .orderBy('createdAt', 'desc')
      .limit(limit)
      .get();
    
    return docs.map((doc) => toPaymentOrder(doc.data));
    
  } catch (error) {
    logger.error(
      '[Orders] Failed to get orders by user',
      error instanceof Error ? error : new Error(String(error)),
      { userId }
    );
    throw error;
  }
}

/**
 * Create a payment transaction record
 */
export async function createPaymentTransaction(
  transaction: PaymentTransaction
): Promise<void> {
  try {
    logger.info('[Orders] Creating payment transaction', {
      paymentId: transaction.paymentId,
      orderId: transaction.orderId,
      amount: transaction.amount,
    });
    
    const transactionData = {
      ...transaction,
      createdAt: transaction.createdAt,
      updatedAt: transaction.updatedAt,
      verifiedAt: transaction.verifiedAt || null,
    };
    
    await payments.set(transaction.paymentId, transactionData);
    
    logger.info('[Orders] Payment transaction created', {
      paymentId: transaction.paymentId,
    });
    
  } catch (error) {
    logger.error(
      '[Orders] Failed to create payment transaction',
      error instanceof Error ? error : new Error(String(error)),
      { paymentId: transaction.paymentId }
    );
    throw error;
  }
}

/**
 * Get payment transaction by order ID
 */
export async function getPaymentByOrderId(
  orderId: string
): Promise<PaymentTransaction | null> {
  try {
    const doc = await payments.where('orderId', '==', orderId).first();
    if (!doc) {
      return null;
    }
    
    const data = doc.data;
    return {
      ...data,
      createdAt: toDate(data.createdAt) || new Date(),
      updatedAt: toDate(data.updatedAt) || new Date(),
      verifiedAt: toDate(data.verifiedAt) || undefined,
    } as PaymentTransaction;
    
  } catch (error) {
    logger.error(
      '[Orders] Failed to get payment by order ID',
      error instanceof Error ? error : new Error(String(error)),
      { orderId }
    );
    throw error;
  }
}

/**
 * Check if order exists and is still valid
 */
export async function isOrderValid(orderId: string): Promise<boolean> {
  const order = await getOrder(orderId);
  
  if (!order) {
    return false;
  }
  
  // Check if order is expired
  if (order.expiresAt && order.expiresAt < new Date()) {
    logger.info('[Orders] Order has expired', {
      orderId,
      expiresAt: order.expiresAt,
    });
    
    // Update status to EXPIRED
    await updateOrderStatus(orderId, 'EXPIRED');
    return false;
  }
  
  // Order is valid if it's PENDING or PAID
  return ['PENDING', 'PAID'].includes(order.status);
}

/**
 * Mark expired orders (background job)
 * This can be called periodically to clean up expired orders
 */
export async function markExpiredOrders(): Promise<number> {
  try {
    const now = new Date();
    
    const docs = await orders
      .where('status', '==', 'PENDING')
      .where('expiresAt', '<', now)
      .limit(100)
      .get();
    
    await Promise.all(docs.map((doc) => orders.update(doc.id, { status: 'EXPIRED', updatedAt: now })));
    const count = docs.length;
    
    logger.info('[Orders] Marked expired orders', { count });
    return count;
    
  } catch (error) {
    logger.error(
      '[Orders] Failed to mark expired orders',
      error instanceof Error ? error : new Error(String(error))
    );
    throw error;
  }
}
