import {
  type CreateItemInput,
  type CreateLiveSessionInput,
  type LiveSessionDetailDto,
  liveSessionDetailDtoSchema,
  type LiveSessionSummaryDto,
  liveSessionSummaryDtoSchema,
  type SessionItemDto,
  sessionItemDtoSchema,
} from "@boli/shared";
import { z } from "zod";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000"
).replace(/\/+$/, "");

const listSessionsResponseSchema = z.object({
  seller: z.object({
    id: z.string().uuid(),
    businessName: z.string(),
  }),
  sessions: z.array(liveSessionSummaryDtoSchema),
});

export type ListSessionsResponse = z.infer<typeof listSessionsResponseSchema>;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function apiFetch<T>(
  path: string,
  token: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errJson = (await res.json()) as { message?: string };
      if (errJson.message) {
        message = errJson.message;
      }
    } catch {
      // keep fallback message
    }
    throw new ApiError(res.status, message);
  }

  return (await res.json()) as T;
}

export async function listSessions(
  token: string,
  signal?: AbortSignal,
): Promise<ListSessionsResponse> {
  const json = await apiFetch<unknown>("/api/v1/sessions", token, { signal });
  return listSessionsResponseSchema.parse(json);
}

export async function createSession(
  token: string,
  input: CreateLiveSessionInput,
): Promise<LiveSessionSummaryDto> {
  const json = await apiFetch<{ session: unknown }>("/api/v1/sessions", token, {
    method: "POST",
    body: JSON.stringify(input),
  });
  return liveSessionSummaryDtoSchema.parse(json.session);
}

export async function getSessionDetail(
  token: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<LiveSessionDetailDto> {
  const json = await apiFetch<unknown>(`/api/v1/sessions/${sessionId}`, token, {
    signal,
  });
  return liveSessionDetailDtoSchema.parse(json);
}

export async function addSessionItem(
  token: string,
  sessionId: string,
  input: CreateItemInput,
): Promise<SessionItemDto> {
  const json = await apiFetch<{ item: unknown }>(
    `/api/v1/sessions/${sessionId}/items`,
    token,
    {
      method: "POST",
      body: JSON.stringify(input),
    },
  );
  return sessionItemDtoSchema.parse(json.item);
}

export async function setActiveSessionItem(
  token: string,
  sessionId: string,
  itemId: string | null,
): Promise<LiveSessionSummaryDto> {
  const json = await apiFetch<{ session: unknown }>(
    `/api/v1/sessions/${sessionId}/active-item`,
    token,
    {
      method: "PATCH",
      body: JSON.stringify({ itemId }),
    },
  );
  return liveSessionSummaryDtoSchema.parse(json.session);
}

export async function endLiveSession(
  token: string,
  sessionId: string,
): Promise<LiveSessionSummaryDto> {
  const json = await apiFetch<{ session: unknown }>(
    `/api/v1/sessions/${sessionId}/end`,
    token,
    {
      method: "PATCH",
      body: JSON.stringify({}),
    },
  );
  return liveSessionSummaryDtoSchema.parse(json.session);
}