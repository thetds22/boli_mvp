import { z } from "zod";

const supabaseTokenResponseSchema = z.object({
  access_token: z.string().min(1),
});

export function isSupabaseAuthConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

export async function signInWithSupabasePassword(
  email: string,
  password: string,
): Promise<string> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !anonKey) {
    throw new Error("Supabase auth is not configured in environment variables");
  }

  const res = await fetch(
    `${supabaseUrl.replace(/\/+$/, "")}/auth/v1/token?grant_type=password`,
    {
      method: "POST",
      headers: {
        apikey: anonKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
    },
  );

  if (!res.ok) {
    throw new Error("Invalid email or password");
  }

  const json: unknown = await res.json();
  const parsed = supabaseTokenResponseSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error("Unexpected auth response from Supabase");
  }

  return parsed.data.access_token;
}