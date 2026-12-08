// Deno-only helpers: Supabase clients and the booking RPC adapter.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { BookingRpc, PrepareResult } from "./booking.ts";

function env(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`missing environment variable ${name}`);
  return value;
}

/** Service-role client. Only ever created inside Edge Functions. */
export function adminClient(): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Client acting as the caller: their JWT, so RLS and auth.uid() apply. */
export function userClient(authorization: string): SupabaseClient {
  return createClient(env("SUPABASE_URL"), env("SUPABASE_ANON_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
}

export class RpcError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export async function rpc<T>(client: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new RpcError(error.code ?? "unknown", error.message);
  return data as T;
}

export function bookingRpc(admin: SupabaseClient): BookingRpc {
  return {
    prepare: (messageId) => rpc<PrepareResult>(admin, "booking_prepare_turn", { p_message_id: messageId }),
    refresh: (messageId) => rpc<PrepareResult>(admin, "booking_refresh_turn", { p_message_id: messageId }),
    apply: (a) =>
      rpc(admin, "booking_apply_decision", {
        p_message_id: a.messageId,
        p_attempt: a.attempt,
        p_expected_version: a.expectedVersion,
        p_mode: a.mode,
        p_model: a.model,
        p_candidates: a.candidates,
        p_raw_output: a.rawOutput ?? null,
      }),
    claim: (id) => rpc(admin, "claim_outbound", { p_outbound_id: id }),
    markSubmitted: (id, providerId) =>
      rpc(admin, "mark_outbound_submitted", { p_outbound_id: id, p_provider_message_id: providerId }),
  };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
