/**
 * Subscription Repository
 * Subscription documents (Supabase table app_subscriptions, formerly Firestore
 * "subscriptions"). Server-only.
 */

import { collection, flat } from '@/lib/db/docstore';
import logger from '@/lib/logger';
import type { Subscription } from '@/types';

const subscriptions = collection('app_subscriptions');

export class SubscriptionRepository {
  /**
   * Create new subscription
   */
  async create(subscription: Subscription): Promise<Subscription> {
    try {
      await subscriptions.set(subscription.id, subscription);
      logger.info('Subscription created', { subscriptionId: subscription.id, userId: subscription.userId });
      return subscription;
    } catch (error) {
      logger.error('Failed to create subscription', error as Error, { subscriptionId: subscription.id });
      throw error;
    }
  }

  /**
   * Find subscription by ID
   */
  async findById(subscriptionId: string): Promise<Subscription | null> {
    try {
      const doc = await subscriptions.get(subscriptionId);
      return doc ? (flat(doc) as unknown as Subscription) : null;
    } catch (error) {
      logger.error('Failed to fetch subscription by ID', error as Error, { subscriptionId });
      throw error;
    }
  }

  /**
   * Find active subscriptions by user ID
   */
  async findActiveByUserId(userId: string): Promise<Subscription[]> {
    try {
      const docs = await subscriptions
        .where('userId', '==', userId)
        .where('status', '==', 'active')
        .orderBy('createdAt', 'desc')
        .get();
      return docs.map((d) => flat(d) as unknown as Subscription);
    } catch (error) {
      logger.error('Failed to fetch active subscriptions', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Find all subscriptions by user ID
   */
  async findByUserId(userId: string): Promise<Subscription[]> {
    try {
      const docs = await subscriptions.where('userId', '==', userId).orderBy('createdAt', 'desc').get();
      return docs.map((d) => flat(d) as unknown as Subscription);
    } catch (error) {
      logger.error('Failed to fetch subscriptions by user', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Update subscription status
   */
  async updateStatus(subscriptionId: string, status: Subscription['status']): Promise<void> {
    try {
      await subscriptions.update(subscriptionId, { status, updatedAt: new Date() });
      logger.info('Subscription status updated', { subscriptionId, status });
    } catch (error) {
      logger.error('Failed to update subscription status', error as Error, { subscriptionId, status });
      throw error;
    }
  }

  /**
   * Cancel subscription
   */
  async cancel(subscriptionId: string): Promise<void> {
    try {
      await subscriptions.update(subscriptionId, { status: 'cancelled', endDate: new Date(), updatedAt: new Date() });
      logger.info('Subscription cancelled', { subscriptionId });
    } catch (error) {
      logger.error('Failed to cancel subscription', error as Error, { subscriptionId });
      throw error;
    }
  }

  /**
   * Pause subscription
   */
  async pause(subscriptionId: string): Promise<void> {
    await this.updateStatus(subscriptionId, 'paused');
  }

  /**
   * Resume subscription
   */
  async resume(subscriptionId: string): Promise<void> {
    await this.updateStatus(subscriptionId, 'active');
  }

  /**
   * Update next billing date
   */
  async updateNextBillingDate(subscriptionId: string, nextBillingDate: Date): Promise<void> {
    try {
      await subscriptions.update(subscriptionId, { nextBillingDate, updatedAt: new Date() });
      logger.info('Subscription billing date updated', { subscriptionId });
    } catch (error) {
      logger.error('Failed to update billing date', error as Error, { subscriptionId });
      throw error;
    }
  }
}

// Singleton instance
export const subscriptionRepository = new SubscriptionRepository();
