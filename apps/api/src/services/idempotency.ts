import { type BoliDb, webhookEvents } from "@boli/db";
import type { WebhookSource } from "@boli/shared";

export interface IdempotencyStore {
  claim(source: WebhookSource, eventId: string): Promise<boolean>;
}

export class PostgresIdempotencyStore implements IdempotencyStore {
  constructor(private readonly db: BoliDb) {}

  async claim(source: WebhookSource, eventId: string): Promise<boolean> {
    const scopedId = `${source}:${eventId}`;
    const inserted = await this.db
      .insert(webhookEvents)
      .values({ eventId: scopedId, source })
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