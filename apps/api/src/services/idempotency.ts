import { type BoliDb, webhookEvents } from "@boli/db";
import type { WebhookSource } from "@boli/shared";

export interface IdempotencyStore {
  /**
   * Attempts to record an event ID for a webhook source.
   * Returns `true` if this is the first time the event was seen, `false` if duplicate.
   */
  claim(source: WebhookSource, eventId: string): Promise<boolean>;
}

export class PostgresIdempotencyStore implements IdempotencyStore {
  constructor(private readonly db: BoliDb) {}

  async claim(source: WebhookSource, eventId: string): Promise<boolean> {
    const inserted = await this.db
      .insert(webhookEvents)
      .values({ eventId, source })
      .onConflictDoNothing({ target: webhookEvents.eventId })
      .returning({ eventId: webhookEvents.eventId });

    return inserted.length > 0;
  }
}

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