/**
 * User Repository
 * User profile documents (Supabase table app_users, formerly Firestore "users").
 * Server-only. Browser code goes through /api/users/me.
 */

import { collection, flat } from '@/lib/db/docstore';
import logger from '@/lib/logger';
import type { User } from '@/types';

const users = collection('app_users');

export class UserRepository {
  /**
   * Find user by ID
   */
  async findById(userId: string): Promise<User | null> {
    try {
      const doc = await users.get(userId);
      return doc ? (flat(doc) as unknown as User) : null;
    } catch (error) {
      logger.error('Failed to fetch user by ID', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Find user by email
   */
  async findByEmail(email: string): Promise<User | null> {
    try {
      const doc = await users.where('email', '==', email).first();
      return doc ? (flat(doc) as unknown as User) : null;
    } catch (error) {
      logger.error('Failed to fetch user by email', error as Error, { email });
      throw error;
    }
  }

  /**
   * Create new user
   */
  async create(userId: string, userData: Omit<User, 'id'>): Promise<User> {
    try {
      const now = new Date();
      const user: Omit<User, 'id'> = { ...userData, createdAt: now, updatedAt: now };
      await users.set(userId, user);
      logger.info('User created', { userId, email: userData.email });
      return { id: userId, ...user };
    } catch (error) {
      logger.error('Failed to create user', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Update existing user
   */
  async update(userId: string, updates: Partial<Omit<User, 'id' | 'createdAt'>>): Promise<void> {
    try {
      await users.update(userId, { ...updates, updatedAt: new Date() });
      logger.info('User updated', { userId });
    } catch (error) {
      logger.error('Failed to update user', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Create or update user (upsert)
   */
  async createOrUpdate(userId: string, userData: Partial<Omit<User, 'id'>>): Promise<void> {
    try {
      const existing = await users.get(userId);
      if (existing) {
        await users.update(userId, { ...userData, updatedAt: new Date() });
        logger.info('User updated via upsert', { userId });
      } else {
        await users.set(userId, { ...userData, createdAt: new Date(), updatedAt: new Date() });
        logger.info('User created via upsert', { userId });
      }
    } catch (error) {
      logger.error('Failed to upsert user', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Delete user
   */
  async delete(userId: string): Promise<void> {
    try {
      await users.delete(userId);
      logger.info('User deleted', { userId });
    } catch (error) {
      logger.error('Failed to delete user', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Update last login timestamp
   */
  async updateLastLogin(userId: string): Promise<void> {
    try {
      await users.update(userId, { lastLogin: new Date(), updatedAt: new Date() });
      logger.debug('User last login updated', { userId });
    } catch (error) {
      logger.error('Failed to update last login', error as Error, { userId });
      throw error;
    }
  }

  /**
   * Check if user exists
   */
  async exists(userId: string): Promise<boolean> {
    try {
      return (await users.get(userId)) !== null;
    } catch (error) {
      logger.error('Failed to check user existence', error as Error, { userId });
      return false;
    }
  }
}

// Singleton instance
export const userRepository = new UserRepository();
