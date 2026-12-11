import { getSupabaseClient } from "@/lib/supabase";
import type {
  CryptoAlgorithm,
  CryptoFamily,
  EllipticCurveInfo,
  EncryptedMessageRow,
  InitialCatalogData,
  PartnerTokenEventRow,
} from "@/types/crypto";

export async function loadInitialCatalogData(): Promise<InitialCatalogData> {
  const supabase = getSupabaseClient();

  const [familiesRes, algorithmsRes, curvesRes, messagesRes, partnerEventsRes] =
    await Promise.all([
      supabase
        .from("crypto_families")
        .select("*")
        .order("sort_order", { ascending: true }),
      supabase
        .from("crypto_algorithms")
        .select("*")
        .order("sort_order", { ascending: true }),
      supabase
        .from("elliptic_curves")
        .select("*")
        .order("sort_order", { ascending: true }),
      supabase
        .from("encrypted_messages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("partner_token_events")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(12),
    ]);

  const families = (familiesRes.data ?? []) as CryptoFamily[];
  const algorithms = (algorithmsRes.data ?? []) as CryptoAlgorithm[];
  const curves = (curvesRes.data ?? []) as EllipticCurveInfo[];
  const recentMessages = (messagesRes.data ?? []) as EncryptedMessageRow[];
  const recentPartnerEvents = (partnerEventsRes.data ??
    []) as PartnerTokenEventRow[];

  const curveStats: Record<string, number> = {};
  for (const msg of recentMessages) {
    curveStats[msg.curve_id] = (curveStats[msg.curve_id] ?? 0) + 1;
  }

  return {
    families,
    algorithms,
    curves,
    recentMessages,
    curveStats,
    recentPartnerEvents,
  };
}
