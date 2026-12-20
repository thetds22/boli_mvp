import type { ConnectionOptions } from "bullmq";
import Redis, { type RedisOptions } from "ioredis";

export interface RedisLockClient {
  setLockNxEx(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<"OK" | null>;
  get(key: string): Promise<string | null>;
  releaseLockIfMatch(key: string, expectedValue: string): Promise<number>;
  lpush(key: string, value: string): Promise<number>;
  rpush(key: string, value: string): Promise<number>;
  rpop(key: string): Promise<string | null>;
  llen(key: string): Promise<number>;
  expire(key: string, ttlSeconds: number): Promise<number>;
}

const RELEASE_IF_MATCH_LUA = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
`;

export function parseBullMqConnection(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  const isTls = url.protocol === "rediss:";
  const parsedPort = url.port ? Number(url.port) : 6379;
  const dbSegment = url.pathname.replace(/^\//, "");
  const parsedDb = dbSegment.length > 0 ? Number(dbSegment) : undefined;

  return {
    host: url.hostname,
    port: Number.isFinite(parsedPort) ? parsedPort : 6379,
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    ...(parsedDb !== undefined && Number.isFinite(parsedDb)
      ? { db: parsedDb }
      : {}),
    ...(isTls ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: 10_000,
    keepAlive: 30_000,
  };
}

export function createRedisClient(redisUrl: string): Redis {
  const isTls = redisUrl.startsWith("rediss://");
  const options: RedisOptions = {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: 10_000,
    keepAlive: 30_000,
    ...(isTls ? { tls: {} } : {}),
  };

  return new Redis(redisUrl, options);
}

export class IoRedisLockClient implements RedisLockClient {
  constructor(private readonly redis: Redis) {}

  async setLockNxEx(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<"OK" | null> {
    return this.redis.set(key, value, "EX", ttlSeconds, "NX");
  }

  async get(key: string): Promise<string | null> {
    return this.redis.get(key);
  }

  async releaseLockIfMatch(
    key: string,
    expectedValue: string,
  ): Promise<number> {
    const result = await this.redis.eval(
      RELEASE_IF_MATCH_LUA,
      1,
      key,
      expectedValue,
    );
    return typeof result === "number" ? result : Number(result ?? 0);
  }

  async lpush(key: string, value: string): Promise<number> {
    return this.redis.lpush(key, value);
  }

  async rpush(key: string, value: string): Promise<number> {
    return this.redis.rpush(key, value);
  }

  async rpop(key: string): Promise<string | null> {
    return this.redis.rpop(key);
  }

  async llen(key: string): Promise<number> {
    return this.redis.llen(key);
  }

  async expire(key: string, ttlSeconds: number): Promise<number> {
    return this.redis.expire(key, ttlSeconds);
  }
}

interface InMemoryLockEntry {
  value: string;
  expiresAtMs: number;
}

export class InMemoryRedisLockClient implements RedisLockClient {
  private readonly locks = new Map<string, InMemoryLockEntry>();
  private readonly lists = new Map<string, string[]>();

  constructor(private readonly nowFn: () => number = () => Date.now()) {}

  private pruneIfExpired(key: string): void {
    const entry = this.locks.get(key);
    if (entry && entry.expiresAtMs <= this.nowFn()) {
      this.locks.delete(key);
    }
  }

  async setLockNxEx(
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<"OK" | null> {
    this.pruneIfExpired(key);
    if (this.locks.has(key)) {
      return null;
    }

    this.locks.set(key, {
      value,
      expiresAtMs: this.nowFn() + ttlSeconds * 1000,
    });
    return "OK";
  }

  async get(key: string): Promise<string | null> {
    this.pruneIfExpired(key);
    return this.locks.get(key)?.value ?? null;
  }

  async releaseLockIfMatch(
    key: string,
    expectedValue: string,
  ): Promise<number> {
    this.pruneIfExpired(key);
    const entry = this.locks.get(key);
    if (!entry || entry.value !== expectedValue) {
      return 0;
    }
    this.locks.delete(key);
    return 1;
  }

  async lpush(key: string, value: string): Promise<number> {
    const list = this.lists.get(key) ?? [];
    list.unshift(value);
    this.lists.set(key, list);
    return list.length;
  }

  async rpush(key: string, value: string): Promise<number> {
    const list = this.lists.get(key) ?? [];
    list.push(value);
    this.lists.set(key, list);
    return list.length;
  }

  async rpop(key: string): Promise<string | null> {
    const list = this.lists.get(key);
    if (!list || list.length === 0) {
      return null;
    }
    const popped = list.pop();
    return popped ?? null;
  }

  async llen(key: string): Promise<number> {
    return this.lists.get(key)?.length ?? 0;
  }

  async expire(_key: string, _ttlSeconds: number): Promise<number> {
    return 1;
  }
}