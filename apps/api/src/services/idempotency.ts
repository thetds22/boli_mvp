import { type BoliDb, webhookEvents } from "@boli/db";
import type { WebhookSource } from "@boli/shared";

export interface IdempotencyStore {
  /**
   * Attempts to claim a webhook event ID.
   * Returns `true` if this is the first time seeing the event, `false` if duplicate.
   */
  claim(source: WebhookSource, eventId: string): Promise<boolean>;
}

/**
 * Atomic PostgreSQL idempotency guard backed by `webhook_events.event_id` PK.
 * Prefixing with `${source}:` prevents cross-source collisions without altering the table.
 */
export class PostgresIdempotencyStore implements IdempotencyStore {
  constructor(private readonly db: BoliDb) {}

  async claim(source: WebhookSource, eventId: string): Promise<boolean> {
    const compositeId = `${source}:${eventId}`;

    const inserted = await this.db
      .insert(webhookEvents)
      .values({
        eventId: compositeId,
        source,
      })
      .onConflictDoNothing({ target: webhookEvents.eventId })
      .returning({ eventId: webhookEvents.eventId });

    return inserted.length > 0;
  }
}

/**
 * Lightweight in-memory store for unit tests and local dry runs without DB/Redis.
 */
export class InMemoryIdempotencyStore implements IdempotencyStore {
  private readonly seen = new Set<string>();

  async claim(source: WebhookSource, eventId: string): Promise<boolean> {
    const key = `${source}:${eventId}`;
    if (this.seen.has(key)) {
      return false;
    }
    this.seen.add(key);
    return true;
  }
}