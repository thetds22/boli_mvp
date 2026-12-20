import {
  LOCK_TTL_SECONDS,
  REDIS_KEYS,
  type WaitlistEntry,
  waitlistEntrySchema,
} from "@boli/shared";
import type { RedisLockClient } from "./redis";

const WAITLIST_TTL_SECONDS = 86_400;

export class InventoryLockService {
  constructor(private readonly redis: RedisLockClient) {}

  async acquireLock(
    itemId: string,
    orderId: string,
    ttlSeconds: number = LOCK_TTL_SECONDS,
  ): Promise<boolean> {
    const key = REDIS_KEYS.inventoryLock(itemId);
    const result = await this.redis.setLockNxEx(key, orderId, ttlSeconds);
    return result === "OK";
  }

  async getLockOwner(itemId: string): Promise<string | null> {
    const key = REDIS_KEYS.inventoryLock(itemId);
    return this.redis.get(key);
  }

  async releaseLock(itemId: string, orderId: string): Promise<boolean> {
    const key = REDIS_KEYS.inventoryLock(itemId);
    const deleted = await this.redis.releaseLockIfMatch(key, orderId);
    return deleted === 1;
  }

  async enqueueWaitlist(itemId: string, entry: WaitlistEntry): Promise<number> {
    const validated = waitlistEntrySchema.parse(entry);
    const key = REDIS_KEYS.itemWaitlist(itemId);
    const length = await this.redis.lpush(key, JSON.stringify(validated));
    await this.redis.expire(key, WAITLIST_TTL_SECONDS);
    return length;
  }

  async requeueWaitlistFront(
    itemId: string,
    entry: WaitlistEntry,
  ): Promise<number> {
    const validated = waitlistEntrySchema.parse(entry);
    const key = REDIS_KEYS.itemWaitlist(itemId);
    const length = await this.redis.rpush(key, JSON.stringify(validated));
    await this.redis.expire(key, WAITLIST_TTL_SECONDS);
    return length;
  }

  async popNextWaitlisted(itemId: string): Promise<WaitlistEntry | null> {
    const key = REDIS_KEYS.itemWaitlist(itemId);

    while (true) {
      const raw = await this.redis.rpop(key);
      if (raw === null) {
        return null;
      }

      try {
        const json: unknown = JSON.parse(raw);
        const parsed = waitlistEntrySchema.safeParse(json);
        if (parsed.success) {
          return parsed.data;
        }
      } catch {
        // Ignore malformed JSON and continue to the next waitlist entry
      }
    }
  }

  async getWaitlistLength(itemId: string): Promise<number> {
    const key = REDIS_KEYS.itemWaitlist(itemId);
    return this.redis.llen(key);
  }
}