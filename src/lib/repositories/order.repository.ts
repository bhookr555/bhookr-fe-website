/**
 * Order Repository
 * Order documents (Supabase table app_orders, formerly Firestore "orders"). Server-only.
 */

import { collection, flat } from '@/lib/db/docstore';
import logger from '@/lib/logger';
import type { Order } from '@/types';

const orders = collection('app_orders');

export class OrderRepository {
  /**
   * Create new order
   */
  async create(order: Order): Promise<Order> {
    try {
      await orders.set(order.id, order);
      logger.info('Order created', { orderId: order.id, userId: order.userId });
      return order;
    } catch (error) {
      logger.error('Failed to create order', error as Error, { orderId: order.id });
      throw error;
    }
  }

  /**
   * Find order by ID
   */
  async findById(orderId: string): Promise<Order | null> {
    try {
      const doc = await orders.get(orderId);
      return doc ? (flat(doc) as unknown as Order) : null;
    } catch (error) {
      logger.error('Failed to fetch order by ID', error as Error, { orderId });
      throw error;
    }
  }

  /**
   * Find orders by user ID
   */
  async findByUserId(userId: string, limitCount = 50): Promise<Order[]> {
    try {
      const docs = await orders.where('userId', '==', userId).orderBy('createdAt', 'desc').limit(limitCount).get();
      return docs.map((d) => flat(d) as unknown as Order);
    } catch (error) {
      logger.error('Failed to fetch orders by user', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Update order status
   */
  async updateStatus(orderId: string, status: Order['status']): Promise<void> {
    try {
      await orders.update(orderId, { status, updatedAt: new Date() });
      logger.info('Order status updated', { orderId, status });
    } catch (error) {
      logger.error('Failed to update order status', error as Error, { orderId, status });
      throw error;
    }
  }

  /**
   * Update payment status
   */
  async updatePaymentStatus(orderId: string, paymentStatus: Order['paymentStatus'], paymentId?: string): Promise<void> {
    try {
      const updates: Record<string, unknown> = { paymentStatus, updatedAt: new Date() };
      if (paymentId) updates.paymentId = paymentId;
      await orders.update(orderId, updates);
      logger.info('Order payment status updated', { orderId, paymentStatus });
    } catch (error) {
      logger.error('Failed to update payment status', error as Error, { orderId, paymentStatus });
      throw error;
    }
  }

  /**
   * Add tracking update
   */
  async addTrackingUpdate(orderId: string, update: { status: string; timestamp: Date; message: string }): Promise<void> {
    try {
      const order = await this.findById(orderId);
      if (!order) {
        throw new Error('Order not found');
      }
      const trackingUpdates = [...(order.trackingUpdates || []), update];
      await orders.update(orderId, { trackingUpdates, updatedAt: new Date() });
      logger.info('Order tracking updated', { orderId });
    } catch (error) {
      logger.error('Failed to add tracking update', error as Error, { orderId });
      throw error;
    }
  }
}

// Singleton instance
export const orderRepository = new OrderRepository();
