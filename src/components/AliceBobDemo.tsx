"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Unlock,
  Users,
  Zap,
} from "lucide-react";
import type {
  DemoRoom,
  EllipticCurveInfo,
  EncryptedMessageRow,
  SupportedDemoCurveId,
} from "@/types/crypto";
import {
  computeSharedSecretHex,
  decryptMessageOnCurve,
  encryptMessageOnCurve,
  flipOneBitInHex,
  generateKeyPair,
  generateRoomCode,
  isSupportedDemoCurve,
  SUPPORTED_DEMO_CURVES,
  truncateHex,
  type DecryptionResult,
  type EncryptionTrace,
  type KeyPairHex,
} from "@/lib/ecc-engine";
import { getSupabaseClient } from "@/lib/supabase";

interface AliceBobDemoProps {
  curves: EllipticCurveInfo[];
  selectedCurveId: SupportedDemoCurveId;
  onSelectCurve: (curveId: SupportedDemoCurveId) => void;
  initialRoomCode?: string | null;
  initialRole?: "alice" | "bob" | null;
  recentGlobalMessages: EncryptedMessageRow[];
  onGlobalMessageSent?: (msg: EncryptedMessageRow) => void;
  onJumpToCurves: (curveId: string) => void;
}

interface DecryptedMessageState {
  row: EncryptedMessageRow;
  decrypted: DecryptionResult | null;
  tamperedMode: boolean;
  tamperedCiphertextHex?: string;
  localTrace?: EncryptionTrace;
}

const QUICK_PROMPTS = [
  "Hello Bob! The deli is out of whitefish 🥯",
  "Don't tell Susie I broke the espresso machine",
  "Pretty, pretty, pretty secret message!",
];

export function AliceBobDemo({
  curves,
  selectedCurveId,
  onSelectCurve,
  initialRoomCode,
  initialRole,
  recentGlobalMessages,
  onGlobalMessageSent,
  onJumpToCurves,
}: AliceBobDemoProps) {
  const supabase = useMemo(() => getSupabaseClient(), []);

  const [mode, setMode] = useState<"sandbox" | "two-device">(
    initialRoomCode ? "two-device" : "sandbox"
  );
  const [deviceRole, setDeviceRole] = useState<"both" | "alice" | "bob">(
    initialRoomCode ? (initialRole === "alice" ? "alice" : "bob") : "both"
  );

  const [room, setRoom] = useState<DemoRoom | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [initializing, setInitializing] = useState<boolean>(true);
  const [realtimeStatus, setRealtimeStatus] = useState<
    "connecting" | "subscribed" | "error"
  >("connecting");

  const [aliceKeys, setAliceKeys] = useState<KeyPairHex | null>(null);
  const [bobKeys, setBobKeys] = useState<KeyPairHex | null>(null);
  const [remoteAlicePub, setRemoteAlicePub] = useState<string | null>(null);
  const [remoteBobPub, setRemoteBobPub] = useState<string | null>(null);

  const [showAlicePriv, setShowAlicePriv] = useState(false);
  const [showBobPriv, setShowBobPriv] = useState(false);

  const [messages, setMessages] = useState<DecryptedMessageState[]>([]);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);

  const [aliceInput, setAliceInput] = useState(
    "Hello Bob! The deli is out of whitefish 🥯"
  );
  const [bobInput, setBobInput] = useState("");
  const [sendingSender, setSendingSender] = useState<"alice" | "bob" | null>(
    null
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const aliceKeysRef = useRef<KeyPairHex | null>(null);
  const bobKeysRef = useRef<KeyPairHex | null>(null);
  const remoteAlicePubRef = useRef<string | null>(null);
  const remoteBobPubRef = useRef<string | null>(null);
  const deviceRoleRef = useRef<"both" | "alice" | "bob">(deviceRole);
  const localTracesRef = useRef<Map<string, EncryptionTrace>>(new Map());

  useEffect(() => {
    aliceKeysRef.current = aliceKeys;
    bobKeysRef.current = bobKeys;
    remoteAlicePubRef.current = remoteAlicePub;
    remoteBobPubRef.current = remoteBobPub;
    deviceRoleRef.current = deviceRole;
  }, [aliceKeys, bobKeys, remoteAlicePub, remoteBobPub, deviceRole]);

  const activeCurveInfo = useMemo(
    () => curves.find((c) => c.id === selectedCurveId) ?? curves[0],
    [curves, selectedCurveId]
  );

  const { aliceSharedHex, bobSharedHex, secretsMatch } = useMemo(() => {
    const aPub = aliceKeys?.publicKeyHex ?? remoteAlicePub;
    const bPub = bobKeys?.publicKeyHex ?? remoteBobPub;

    let aShared: string | null = null;
    let bShared: string | null = null;

    try {
      if (aliceKeys && bPub) {
        aShared = computeSharedSecretHex(
          selectedCurveId,
          aliceKeys.privateKeyHex,
          bPub
        );
      }
      if (bobKeys && aPub) {
        bShared = computeSharedSecretHex(
          selectedCurveId,
          bobKeys.privateKeyHex,
          aPub
        );
      }
    } catch {
      // Mismatched curve during transition
    }

    return {
      aliceSharedHex: aShared,
      bobSharedHex: bShared,
      secretsMatch: Boolean(aShared && bShared && aShared === bShared),
    };
  }, [aliceKeys, bobKeys, remoteAlicePub, remoteBobPub, selectedCurveId]);

  const decryptRow = useCallback(
    async (
      row: EncryptedMessageRow,
      overrideCiphertextHex?: string
    ): Promise<DecryptionResult | null> => {
      if (!isSupportedDemoCurve(row.curve_id)) return null;

      const aKeys = aliceKeysRef.current;
      const bKeys = bobKeysRef.current;
      const aPub = aKeys?.publicKeyHex ?? remoteAlicePubRef.current;
      const bPub = bKeys?.publicKeyHex ?? remoteBobPubRef.current;

      let recipientPriv: string | null = null;
      let peerPub: string | null = null;

      if (row.sender === "alice") {
        if (bKeys) {
          recipientPriv = bKeys.privateKeyHex;
          peerPub = row.sender_public_key;
        } else if (aKeys && bPub) {
          recipientPriv = aKeys.privateKeyHex;
          peerPub = bPub;
        }
      } else {
        if (aKeys) {
          recipientPriv = aKeys.privateKeyHex;
          peerPub = row.sender_public_key;
        } else if (bKeys && aPub) {
          recipientPriv = bKeys.privateKeyHex;
          peerPub = aPub;
        }
      }

      if (!recipientPriv || !peerPub) return null;

      return decryptMessageOnCurve({
        curveId: row.curve_id,
        recipientPrivateKeyHex: recipientPriv,
        senderPublicKeyHex: peerPub,
        hkdfSaltHex: row.hkdf_salt_hex,
        ivHex: row.iv_hex,
        ciphertextHex: overrideCiphertextHex ?? row.ciphertext_hex,
      });
    },
    []
  );

  const createRoom = useCallback(
    async (
      targetCurve: SupportedDemoCurveId,
      targetMode: "sandbox" | "two-device"
    ) => {
      setInitializing(true);
      setRoomError(null);
      setMessages([]);
      setSelectedMsgId(null);

      const newAlice = generateKeyPair(targetCurve);
      const newBob =
        targetMode === "sandbox" ? generateKeyPair(targetCurve) : null;
      const code = generateRoomCode();

      setAliceKeys(newAlice);
      setBobKeys(newBob);
      setRemoteAlicePub(newAlice.publicKeyHex);
      setRemoteBobPub(newBob ? newBob.publicKeyHex : null);
      setMode(targetMode);
      setDeviceRole(targetMode === "sandbox" ? "both" : "alice");

      aliceKeysRef.current = newAlice;
      bobKeysRef.current = newBob;
      remoteAlicePubRef.current = newAlice.publicKeyHex;
      remoteBobPubRef.current = newBob ? newBob.publicKeyHex : null;
      deviceRoleRef.current = targetMode === "sandbox" ? "both" : "alice";

      const { data, error } = await supabase
        .from("demo_rooms")
        .insert({
          room_code: code,
          curve_id: targetCurve,
          mode: targetMode,
          alice_public_key: newAlice.publicKeyHex,
          bob_public_key: newBob ? newBob.publicKeyHex : null,
        })
        .select("*")
        .single();

      if (error || !data) {
        setRoomError(
          error?.message ?? "Could not initialize Supabase demo room."
        );
        setInitializing(false);
        return;
      }

      setRoom(data as DemoRoom);
      setInitializing(false);
    },
    [supabase]
  );

  const joinExistingRoomAsBob = useCallback(
    async (code: string) => {
      setInitializing(true);
      setRoomError(null);

      const { data, error } = await supabase
        .from("demo_rooms")
        .select("*")
        .eq("room_code", code.toUpperCase())
        .single();

      if (error || !data) {
        setRoomError(
          `Room "${code}" was not found. Starting a fresh sandbox room instead.`
        );
        await createRoom(selectedCurveId, "sandbox");
        return;
      }

      const foundRoom = data as DemoRoom;
      const roomCurve: SupportedDemoCurveId = isSupportedDemoCurve(
        foundRoom.curve_id
      )
        ? foundRoom.curve_id
        : "p256";

      if (roomCurve !== selectedCurveId) {
        onSelectCurve(roomCurve);
      }

      const storageKey = `ciphercurve_bob_key_${foundRoom.room_code}`;
      let bobPair: KeyPairHex | null = null;
      try {
        const saved = sessionStorage.getItem(storageKey);
        if (saved) {
          const parsed = JSON.parse(saved) as KeyPairHex;
          if (parsed.curveId === roomCurve && parsed.privateKeyHex) {
            bobPair = parsed;
          }
        }
      } catch {
        // ignore
      }

      if (!bobPair) {
        bobPair = generateKeyPair(roomCurve);
        try {
          sessionStorage.setItem(storageKey, JSON.stringify(bobPair));
        } catch {
          // ignore
        }
      }

      setAliceKeys(null);
      setBobKeys(bobPair);
      setRemoteAlicePub(foundRoom.alice_public_key);
      setRemoteBobPub(bobPair.publicKeyHex);
      setMode("two-device");
      setDeviceRole("bob");

      aliceKeysRef.current = null;
      bobKeysRef.current = bobPair;
      remoteAlicePubRef.current = foundRoom.alice_public_key;
      remoteBobPubRef.current = bobPair.publicKeyHex;
      deviceRoleRef.current = "bob";

      const { data: updatedRoom } = await supabase
        .from("demo_rooms")
        .update({
          bob_public_key: bobPair.publicKeyHex,
          updated_at: new Date().toISOString(),
        })
        .eq("id", foundRoom.id)
        .select("*")
        .single();

      setRoom((updatedRoom as DemoRoom) ?? foundRoom);

      const { data: existingMsgs } = await supabase
        .from("encrypted_messages")
        .select("*")
        .eq("room_id", foundRoom.id)
        .order("created_at", { ascending: true });

      const rows = (existingMsgs ?? []) as EncryptedMessageRow[];
      const decryptedItems: DecryptedMessageState[] = await Promise.all(
        rows.map(async (row) => ({
          row,
          decrypted: await decryptRow(row),
          tamperedMode: false,
        }))
      );
      setMessages(decryptedItems);
      if (decryptedItems.length > 0) {
        setSelectedMsgId(decryptedItems[decryptedItems.length - 1].row.id);
      }
      setInitializing(false);
    },
    [createRoom, decryptRow, onSelectCurve, selectedCurveId, supabase]
  );

  const bootedRef = useRef<string | null>(null);
  useEffect(() => {
    const bootKey = initialRoomCode
      ? `join:${initialRoomCode}`
      : `create:${selectedCurveId}:${mode}`;

    if (bootedRef.current === bootKey) return;
    bootedRef.current = bootKey;

    if (initialRoomCode && deviceRole === "bob") {
      void joinExistingRoomAsBob(initialRoomCode);
    } else {
      void createRoom(selectedCurveId, mode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCurveId, initialRoomCode]);

  useEffect(() => {
    if (!room) return;
    setRealtimeStatus("connecting");

    const channel = supabase
      .channel(`room-live-${room.id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "demo_rooms",
          filter: `id=eq.${room.id}`,
        },
        (payload) => {
          const updated = payload.new as DemoRoom;
          setRoom(updated);
          if (updated.bob_public_key) {
            setRemoteBobPub(updated.bob_public_key);
            remoteBobPubRef.current = updated.bob_public_key;
          }
          if (updated.alice_public_key) {
            setRemoteAlicePub(updated.alice_public_key);
            remoteAlicePubRef.current = updated.alice_public_key;
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "encrypted_messages",
          filter: `room_id=eq.${room.id}`,
        },
        async (payload) => {
          const newRow = payload.new as EncryptedMessageRow;
          const decrypted = await decryptRow(newRow);
          const localTrace = localTracesRef.current.get(newRow.id);

          setMessages((prev) => {
            if (prev.some((m) => m.row.id === newRow.id)) return prev;
            return [
              ...prev,
              {
                row: newRow,
                decrypted,
                tamperedMode: false,
                localTrace,
              },
            ];
          });
          setSelectedMsgId(newRow.id);
          onGlobalMessageSent?.(newRow);
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setRealtimeStatus("subscribed");
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setRealtimeStatus("error");
        }
      });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [decryptRow, onGlobalMessageSent, room, supabase]);

  const handleSend = async (sender: "alice" | "bob", explicitText?: string) => {
    if (!room) return;
    const rawText = (
      explicitText ?? (sender === "alice" ? aliceInput : bobInput)
    ).trim();
    if (!rawText) return;

    const senderPair = sender === "alice" ? aliceKeys : bobKeys;
    const recipientPub =
      sender === "alice"
        ? (bobKeys?.publicKeyHex ?? remoteBobPub)
        : (aliceKeys?.publicKeyHex ?? remoteAlicePub);

    if (!senderPair || !recipientPub) {
      setRoomError(
        sender === "alice"
          ? "Waiting for Bob to open the invite link and publish his public key."
          : "Missing Alice's public key."
      );
      return;
    }

    setSendingSender(sender);
    setRoomError(null);

    try {
      const trace = await encryptMessageOnCurve({
        curveId: selectedCurveId,
        senderPrivateKeyHex: senderPair.privateKeyHex,
        recipientPublicKeyHex: recipientPub,
        plaintext: rawText,
      });

      const { data: inserted, error } = await supabase
        .from("encrypted_messages")
        .insert({
          room_id: room.id,
          room_code: room.room_code,
          curve_id: selectedCurveId,
          sender,
          sender_public_key: senderPair.publicKeyHex,
          hkdf_salt_hex: trace.hkdfSaltHex,
          iv_hex: trace.ivHex,
          ciphertext_hex: trace.ciphertextHex,
          plaintext_length: trace.plaintextLength,
        })
        .select("*")
        .single();

      if (error || !inserted) {
        throw new Error(error?.message ?? "Failed to store encrypted packet");
      }

      const row = inserted as EncryptedMessageRow;
      localTracesRef.current.set(row.id, trace);

      const decrypted = await decryptRow(row);
      setMessages((prev) => {
        if (prev.some((m) => m.row.id === row.id)) {
          return prev.map((m) =>
            m.row.id === row.id ? { ...m, localTrace: trace } : m
          );
        }
        return [
          ...prev,
          {
            row,
            decrypted,
            tamperedMode: false,
            localTrace: trace,
          },
        ];
      });
      setSelectedMsgId(row.id);
      onGlobalMessageSent?.(row);

      if (sender === "alice") {
        setAliceInput("");
      } else {
        setBobInput("");
      }
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "Encryption failed");
    } finally {
      setSendingSender(null);
    }
  };

  const toggleTamper = async (msgId: string) => {
    const target = messages.find((m) => m.row.id === msgId);
    if (!target) return;

    const nextTampered = !target.tamperedMode;
    const tamperedHex = nextTampered
      ? flipOneBitInHex(target.row.ciphertext_hex)
      : undefined;

    const nextDecrypted = await decryptRow(target.row, tamperedHex);

    setMessages((prev) =>
      prev.map((m) =>
        m.row.id === msgId
          ? {
              ...m,
              tamperedMode: nextTampered,
              tamperedCiphertextHex: tamperedHex,
              decrypted: nextDecrypted,
            }
          : m
      )
    );
    setSelectedMsgId(msgId);
  };

  const copyText = (key: string, value: string) => {
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const inviteUrl =
    typeof window !== "undefined" && room
      ? `${window.location.origin}/?room=${room.room_code}&role=bob`
      : "";

  const inspectedMessage =
    messages.find((m) => m.row.id === selectedMsgId) ??
    messages[messages.length - 1] ??
    null;

  const canAliceSend = Boolean(
    aliceKeys && (bobKeys?.publicKeyHex || remoteBobPub) && !initializing
  );
  const canBobSend = Boolean(
    bobKeys && (aliceKeys?.publicKeyHex || remoteAlicePub) && !initializing
  );

  return (
    <div className="space-y-5">
      {/* Control Deck */}
      <div className="editorial-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BDD6C5] bg-[#E9F3EC] px-2.5 py-0.5 text-[11px] font-bold text-[#2B5239]">
                <Radio
                  className={`h-3 w-3 ${
                    realtimeStatus === "subscribed" ? "animate-pulse" : ""
                  }`}
                />
                {realtimeStatus === "subscribed"
                  ? "Supabase Realtime Live"
                  : realtimeStatus === "connecting"
                    ? "Connecting Realtime…"
                    : "Realtime Reconnecting"}
              </span>
              {room && (
                <span className="rounded-full border border-[#DFD3BF] bg-[#FAF6EE] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#5C5248]">
                  Room: {room.room_code}
                </span>
              )}
              <span className="text-[11px] text-[#7A6E61]">
                Real ECDH + HKDF-SHA256 + AES-256-GCM in your browser
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-[#6E6256] mr-1">
                Active Curve:
              </span>
              {SUPPORTED_DEMO_CURVES.map((c) => {
                const active = selectedCurveId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={deviceRole === "bob"}
                    onClick={() => {
                      onSelectCurve(c.id);
                      bootedRef.current = `create:${c.id}:${mode}`;
                      void createRoom(c.id, mode);
                    }}
                    className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                      active
                        ? "border-[#C85A32] bg-[#C85A32] text-[#FFFDF8]"
                        : "border-[#DFD3BF] bg-[#FAF6EE] text-[#5C5248] hover:border-[#1F1A17] hover:text-[#1F1A17]"
                    }`}
                  >
                    {c.shortLabel}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onJumpToCurves(selectedCurveId)}
                className="cursor-pointer ml-1 text-xs font-bold text-[#2A6F7B] hover:underline"
              >
                See this curve on stage ↑
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-xl border border-[#DFD3BF] bg-[#FAF6EE] p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  bootedRef.current = `create:${selectedCurveId}:sandbox`;
                  void createRoom(selectedCurveId, "sandbox");
                }}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                  mode === "sandbox"
                    ? "bg-[#1F1A17] text-[#FAF6EE]"
                    : "text-[#5C5248] hover:text-[#1F1A17]"
                }`}
              >
                <Zap className="h-3.5 w-3.5 text-[#D4962A]" />
                1-Screen Sandbox
              </button>
              <button
                type="button"
                onClick={() => {
                  bootedRef.current = `create:${selectedCurveId}:two-device`;
                  void createRoom(selectedCurveId, "two-device");
                }}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-bold transition ${
                  mode === "two-device"
                    ? "bg-[#1F1A17] text-[#FAF6EE]"
                    : "text-[#5C5248] hover:text-[#1F1A17]"
                }`}
              >
                <Users className="h-3.5 w-3.5 text-[#C85A32]" />
                2-Device Live Room
              </button>
            </div>

            {deviceRole !== "bob" && (
              <button
                type="button"
                onClick={() => {
                  bootedRef.current = `regen:${Date.now()}`;
                  void createRoom(selectedCurveId, mode);
                }}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-[#D8CBB5] bg-[#FFFDF8] px-3 py-2 text-xs font-bold text-[#38302A] transition hover:border-[#1F1A17]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                New Keys
              </button>
            )}
          </div>
        </div>

        {mode === "two-device" && room && (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-[#D8C0CE] bg-[#F4EAF0] p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-[#38302A]">
              {deviceRole === "bob" ? (
                <>
                  <strong className="text-[#5F344F]">
                    Joined Room {room.room_code} as Bob!
                  </strong>{" "}
                  Your private key was generated locally—only your public key
                  was saved to Supabase.
                </>
              ) : remoteBobPub ? (
                <>
                  <strong className="text-[#2B5239]">
                    Bob connected to {room.room_code}!
                  </strong>{" "}
                  Bob&apos;s public key arrived over Supabase Realtime. Both
                  devices derived the exact same secret!
                </>
              ) : (
                <>
                  <strong className="text-[#5F344F]">
                    Waiting for Bob to join {room.room_code}…
                  </strong>{" "}
                  Open the link in a second tab or on your phone so Bob
                  generates his own private key locally.
                </>
              )}
            </div>

            {deviceRole !== "bob" && inviteUrl && (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText("invite", inviteUrl)}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-[#C9A6BC] bg-[#FFFDF8] px-3 py-1.5 text-xs font-bold text-[#5F344F] hover:bg-[#FAF6EE]"
                >
                  {copiedKey === "invite" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#3F6E50]" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy Bob Link
                    </>
                  )}
                </button>
                <a
                  href={inviteUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#7C4D6B] px-3 py-1.5 text-xs font-bold text-[#FFFDF8] transition hover:bg-[#663E58]"
                >
                  Open Bob Tab
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </div>
        )}

        {roomError && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#E3BEBA] bg-[#F9EAE8] px-3.5 py-2.5 text-xs font-medium text-[#842D23]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {roomError}
          </div>
        )}
      </div>

      {/* ECDH Key Handshake Strip */}
      <div className="grid gap-3 md:grid-cols-3">
        {/* Alice Keypair */}
        <div className="editorial-card rounded-xl p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2A6F7B] font-black text-xs text-[#FFFDF8]">
                A
              </span>
              <div>
                <div className="text-xs font-extrabold text-[#1F1A17]">
                  Alice&apos;s Keypair
                </div>
                <div className="text-[10px] font-medium text-[#2A6F7B]">
                  {aliceKeys ? "Private key stays in browser" : "Remote peer"}
                </div>
              </div>
            </div>
            {aliceKeys && (
              <button
                type="button"
                onClick={() => setShowAlicePriv((v) => !v)}
                className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-[#DFD3BF] bg-[#FAF6EE] px-2 py-1 text-[10px] font-semibold text-[#5C5248] hover:text-[#1F1A17]"
              >
                {showAlicePriv ? (
                  <>
                    <EyeOff className="h-3 w-3" /> Hide
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" /> Peek
                  </>
                )}
              </button>
            )}
          </div>
          <div className="mt-3 space-y-1.5 font-mono text-[11px]">
            <div className="flex items-center justify-between rounded-lg bg-[#FAF6EE] px-2.5 py-1.5">
              <span className="text-[#7A6E61]">Private a:</span>
              <span className="font-semibold text-[#A94438]">
                {aliceKeys
                  ? showAlicePriv
                    ? truncateHex(aliceKeys.privateKeyHex, 10, 8)
                    : "••••••••••••••••••••"
                  : "On Alice's device"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-[#FAF6EE] px-2.5 py-1.5">
              <span className="text-[#7A6E61]">Public A = a·G:</span>
              <span className="font-semibold text-[#1E5660]">
                {truncateHex(aliceKeys?.publicKeyHex ?? remoteAlicePub ?? "…")}
              </span>
            </div>
          </div>
        </div>

        {/* Shared Secret Proof */}
        <div className="rounded-xl border-[1.5px] border-[#BDD6C5] bg-[#E9F3EC]/70 p-4 flex flex-col justify-between shadow-[0_3px_0_#D2E4D8]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#2B5239]">
              <KeyRound className="h-4 w-4" />
              ECDH Shared Secret
            </div>
            {secretsMatch ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#3F6E50] px-2 py-0.5 font-mono text-[10px] font-bold text-[#FFFDF8]">
                <CheckCircle2 className="h-3 w-3" /> a·B === b·A
              </span>
            ) : aliceSharedHex || bobSharedHex ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#3F6E50] px-2 py-0.5 text-[10px] font-bold text-[#FFFDF8]">
                <CheckCircle2 className="h-3 w-3" /> Derived
              </span>
            ) : (
              <span className="rounded-full bg-[#FAF6EE] px-2 py-0.5 text-[10px] text-[#6E6256]">
                Waiting…
              </span>
            )}
          </div>

          <div className="mt-2 rounded-lg border border-[#BDD6C5] bg-[#FFFDF8] px-2.5 py-2 font-mono text-[11px] font-semibold text-[#2B5239] break-all">
            {aliceSharedHex || bobSharedHex
              ? truncateHex(aliceSharedHex ?? bobSharedHex ?? "", 16, 12)
              : "Waiting for Bob's public point B = b·G…"}
          </div>

          <p className="mt-2 text-[11px] text-[#355A42] leading-snug">
            Never sent across the wire! Both sides land on the exact same dot on{" "}
            <strong className="font-mono">
              {activeCurveInfo?.name ?? selectedCurveId}
            </strong>
            , then refine it via HKDF-SHA256.
          </p>
        </div>

        {/* Bob Keypair */}
        <div className="editorial-card rounded-xl p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#7C4D6B] font-black text-xs text-[#FFFDF8]">
                B
              </span>
              <div>
                <div className="text-xs font-extrabold text-[#1F1A17]">
                  Bob&apos;s Keypair
                </div>
                <div className="text-[10px] font-medium text-[#7C4D6B]">
                  {bobKeys
                    ? "Private key stays in browser"
                    : remoteBobPub
                      ? "Connected remotely"
                      : "Waiting to join…"}
                </div>
              </div>
            </div>
            {bobKeys && (
              <button
                type="button"
                onClick={() => setShowBobPriv((v) => !v)}
                className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-[#DFD3BF] bg-[#FAF6EE] px-2 py-1 text-[10px] font-semibold text-[#5C5248] hover:text-[#1F1A17]"
              >
                {showBobPriv ? (
                  <>
                    <EyeOff className="h-3 w-3" /> Hide
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" /> Peek
                  </>
                )}
              </button>
            )}
          </div>
          <div className="mt-3 space-y-1.5 font-mono text-[11px]">
            <div className="flex items-center justify-between rounded-lg bg-[#FAF6EE] px-2.5 py-1.5">
              <span className="text-[#7A6E61]">Private b:</span>
              <span className="font-semibold text-[#A94438]">
                {bobKeys
                  ? showBobPriv
                    ? truncateHex(bobKeys.privateKeyHex, 10, 8)
                    : "••••••••••••••••••••"
                  : remoteBobPub
                    ? "On Bob's device"
                    : "Not generated yet"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-[#FAF6EE] px-2.5 py-1.5">
              <span className="text-[#7A6E61]">Public B = b·G:</span>
              <span className="font-semibold text-[#5F344F]">
                {remoteBobPub ? truncateHex(remoteBobPub) : "Waiting for Bob…"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main 3-Column Live Theater */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* LEFT: ALICE */}
        <div className="lg:col-span-4 editorial-card flex flex-col rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E5D9C4] bg-[#E6F1F3]/75 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#2A6F7B] font-black text-sm text-[#FFFDF8]">
                A
              </div>
              <div>
                <div className="text-sm font-black text-[#1F1A17]">Alice</div>
                <div className="text-[11px] font-medium text-[#1E5660]">
                  Locks message with a · B
                </div>
              </div>
            </div>
            <span className="rounded-full border border-[#BBD6DB] bg-[#FFFDF8] px-2 py-0.5 text-[10px] font-bold text-[#1E5660]">
              {deviceRole === "bob" ? "Remote" : "Active"}
            </span>
          </div>

          <div className="flex-1 space-y-2.5 p-4 min-h-[250px] max-h-[370px] overflow-y-auto bg-[#FFFDF8]">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[#D8CBB5] bg-[#FAF6EE]/60 p-5 text-center">
                <Lock className="h-7 w-7 text-[#2A6F7B]" />
                <p className="mt-2 text-xs font-bold text-[#1F1A17]">
                  Send a &ldquo;Hello World&rdquo; text on the curve!
                </p>
                <p className="mt-1 text-[11px] text-[#6E6256]">
                  Hit <strong>Encrypt</strong> below and watch your text turn
                  into gibberish in Supabase, then reappear cleanly for Bob.
                </p>
              </div>
            ) : (
              messages.map((item) => {
                const isMine = item.row.sender === "alice";
                const isSelected = inspectedMessage?.row.id === item.row.id;
                return (
                  <button
                    key={item.row.id}
                    type="button"
                    onClick={() => setSelectedMsgId(item.row.id)}
                    className={`w-full cursor-pointer text-left rounded-xl border p-3 transition ${
                      isMine
                        ? "border-[#BBD6DB] bg-[#E6F1F3]/65"
                        : "border-[#E5D9C4] bg-[#FAF6EE]"
                    } ${isSelected ? "ring-2 ring-[#2A6F7B]/35" : ""}`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span
                        className={`font-extrabold uppercase tracking-wide ${
                          isMine ? "text-[#1E5660]" : "text-[#5F344F]"
                        }`}
                      >
                        {isMine
                          ? "Alice (Encrypted & Sent)"
                          : "From Bob (Decrypted)"}
                      </span>
                      <span className="font-mono text-[#7A6E61]">
                        {item.row.curve_id.toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-1 text-sm font-medium text-[#1F1A17] break-words">
                      {item.decrypted?.ok
                        ? item.decrypted.plaintext
                        : item.tamperedMode
                          ? "⚠️ Tampered packet rejected!"
                          : "Encrypted on peer device"}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-[#E5D9C4] bg-[#FAF6EE] p-3.5 space-y-2.5">
            {deviceRole !== "bob" && (
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={!canAliceSend || sendingSender !== null}
                    onClick={() => void handleSend("alice", q)}
                    className="cursor-pointer rounded-md border border-[#DFD3BF] bg-[#FFFDF8] px-2 py-1 text-[10px] font-medium text-[#4A4037] transition hover:border-[#2A6F7B] hover:text-[#1E5660] disabled:opacity-40"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend("alice");
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={aliceInput}
                onChange={(e) => setAliceInput(e.target.value)}
                disabled={!canAliceSend || deviceRole === "bob"}
                placeholder={
                  deviceRole === "bob"
                    ? "Alice sends from her tab…"
                    : canAliceSend
                      ? "Type a message as Alice…"
                      : "Waiting for Bob's public key…"
                }
                className="flex-1 rounded-xl border border-[#D8CBB5] bg-[#FFFDF8] px-3 py-2 text-sm text-[#1F1A17] placeholder:text-[#8A7E71] focus:border-[#2A6F7B] focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={
                  !canAliceSend ||
                  deviceRole === "bob" ||
                  !aliceInput.trim() ||
                  sendingSender !== null
                }
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-[#2A6F7B] px-3.5 py-2 text-xs font-extrabold text-[#FFFDF8] transition hover:bg-[#1E5660] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingSender === "alice" ? "Locking…" : "Encrypt"}
              </button>
            </form>
          </div>
        </div>

        {/* CENTER: SUPABASE WIRE (EVE'S VIEW) */}
        <div className="lg:col-span-4 editorial-card flex flex-col rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E5D9C4] bg-[#FBF1DC]/85 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#C98A1B] text-[#FFFDF8]">
                <Database className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-black text-[#1F1A17]">
                  Supabase Wire (Eve&apos;s View)
                </div>
                <div className="text-[11px] font-medium text-[#8E5F0E]">
                  Zero plaintext ever hits Postgres!
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowRawJson((v) => !v)}
              className={`cursor-pointer inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-bold transition ${
                showRawJson
                  ? "border-[#1F1A17] bg-[#1F1A17] text-[#FAF6EE]"
                  : "border-[#D8CBB5] bg-[#FFFDF8] text-[#5C5248] hover:text-[#1F1A17]"
              }`}
            >
              <Code2 className="h-3 w-3" />
              {showRawJson ? "Steps" : "Raw Row"}
            </button>
          </div>

          <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[465px] bg-[#FFFDF8]">
            {!inspectedMessage ? (
              <div className="flex h-full min-h-[250px] flex-col items-center justify-center rounded-xl border border-dashed border-[#E7CE99] bg-[#FBF1DC]/35 p-5 text-center">
                <ShieldCheck className="h-8 w-8 text-[#C98A1B]" />
                <div className="mt-2 text-xs font-extrabold text-[#1F1A17]">
                  Nosy neighbor Eve is watching the database…
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#5C5248]">
                  When Alice clicks <strong>Encrypt</strong>, only the public
                  key, random IV, HKDF salt, and AES-GCM ciphertext go into{" "}
                  <code className="font-bold text-[#2B5239]">
                    encrypted_messages
                  </code>{" "}
                  and stream over Supabase Realtime.
                </p>
              </div>
            ) : showRawJson ? (
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-[#2B5239]">
                  Exact row stored in public.encrypted_messages:
                </div>
                <pre className="overflow-x-auto rounded-xl border border-[#DFD3BF] bg-[#FAF6EE] p-3 font-mono text-[10.5px] leading-relaxed text-[#38302A]">
                  {JSON.stringify(
                    {
                      ...inspectedMessage.row,
                      ciphertext_hex: inspectedMessage.tamperedMode
                        ? inspectedMessage.tamperedCiphertextHex
                        : inspectedMessage.row.ciphertext_hex,
                    },
                    null,
                    2
                  )}
                </pre>
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-[#E7CE99] bg-[#FAF6EE] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#8E5F0E]">
                      Intercepted Packet (
                      {inspectedMessage.row.sender.toUpperCase()} →{" "}
                      {inspectedMessage.row.sender === "alice" ? "BOB" : "ALICE"}
                      )
                    </span>
                    <span className="rounded bg-[#1F1A17] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FAF6EE]">
                      {inspectedMessage.row.curve_id.toUpperCase()}
                    </span>
                  </div>

                  <div className="mt-2">
                    <div className="flex items-center justify-between text-[10px] text-[#6E6256]">
                      <span>AES-256-GCM Ciphertext + Auth Tag (hex)</span>
                      <span>{inspectedMessage.row.plaintext_length}B plain</span>
                    </div>
                    <div
                      className={`mt-1 break-all rounded-lg border p-2 font-mono text-[10.5px] leading-relaxed ${
                        inspectedMessage.tamperedMode
                          ? "border-[#A94438] bg-[#F9EAE8] text-[#842D23] font-semibold"
                          : "border-[#DFD3BF] bg-[#FFFDF8] text-[#38302A]"
                      }`}
                    >
                      {inspectedMessage.tamperedMode
                        ? inspectedMessage.tamperedCiphertextHex
                        : inspectedMessage.row.ciphertext_hex}
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                    <div className="rounded border border-[#E5D9C4] bg-[#FFFDF8] px-2 py-1 text-[#6E6256] truncate">
                      IV:{" "}
                      <span className="font-semibold text-[#1F1A17]">
                        {inspectedMessage.row.iv_hex}
                      </span>
                    </div>
                    <div className="rounded border border-[#E5D9C4] bg-[#FFFDF8] px-2 py-1 text-[#6E6256] truncate">
                      Salt:{" "}
                      <span className="font-semibold text-[#1F1A17]">
                        {truncateHex(inspectedMessage.row.hkdf_salt_hex, 8, 4)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void toggleTamper(inspectedMessage.row.id)}
                    className={`mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-extrabold transition ${
                      inspectedMessage.tamperedMode
                        ? "border-[#3F6E50] bg-[#3F6E50] text-[#FFFDF8] hover:bg-[#31583F]"
                        : "border-[#A94438] bg-[#F9EAE8] text-[#842D23] hover:bg-[#F3DBD8]"
                    }`}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {inspectedMessage.tamperedMode
                      ? "Restore Authentic Ciphertext"
                      : "Simulate Eve Attack: Flip 1 Bit in Transit"}
                  </button>
                </div>

                <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3 space-y-2">
                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#6E6256]">
                    Step-by-Step Encryption Pipeline
                  </div>
                  {[
                    {
                      step: "1",
                      title: `ECDH on ${inspectedMessage.row.curve_id.toUpperCase()}`,
                      detail: "Shared dot S = a·B = b·A computed independently",
                      color: "text-[#1E5660]",
                    },
                    {
                      step: "2",
                      title: "HKDF-SHA256 Key Derivation",
                      detail: inspectedMessage.decrypted?.derivedAesKeyHex
                        ? `AES-256 key: ${truncateHex(inspectedMessage.decrypted.derivedAesKeyHex, 10, 6)}`
                        : "Stretches S + random salt into a clean 256-bit key",
                      color: "text-[#5F344F]",
                    },
                    {
                      step: "3",
                      title: "AES-256-GCM Encrypt + Wax Seal",
                      detail: "Random 96-bit IV + 128-bit tamper-evident tag",
                      color: "text-[#9E3E1B]",
                    },
                    {
                      step: "4",
                      title: "Supabase Postgres + Realtime",
                      detail: "Streams ciphertext — server never sees plaintext",
                      color: "text-[#2B5239]",
                    },
                  ].map((s) => (
                    <div
                      key={s.step}
                      className="flex items-start gap-2.5 text-[11px]"
                    >
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1F1A17] font-mono text-[10px] font-bold text-[#FAF6EE]">
                        {s.step}
                      </span>
                      <div>
                        <div className={`font-bold ${s.color}`}>{s.title}</div>
                        <div className="font-mono text-[10px] text-[#6E6256]">
                          {s.detail}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* RIGHT: BOB */}
        <div className="lg:col-span-4 editorial-card flex flex-col rounded-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#E5D9C4] bg-[#F4EAF0]/80 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#7C4D6B] font-black text-sm text-[#FFFDF8]">
                B
              </div>
              <div>
                <div className="text-sm font-black text-[#1F1A17]">Bob</div>
                <div className="text-[11px] font-medium text-[#5F344F]">
                  Unlocks live with b · A
                </div>
              </div>
            </div>
            <span className="rounded-full border border-[#D8C0CE] bg-[#FFFDF8] px-2 py-0.5 text-[10px] font-bold text-[#5F344F]">
              {deviceRole === "alice"
                ? remoteBobPub
                  ? "Remote"
                  : "Waiting…"
                : "Active"}
            </span>
          </div>

          <div className="flex-1 space-y-2.5 p-4 min-h-[250px] max-h-[370px] overflow-y-auto bg-[#FFFDF8]">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[#D8C0CE] bg-[#F4EAF0]/35 p-5 text-center">
                <Unlock className="h-7 w-7 text-[#7C4D6B]" />
                <p className="mt-2 text-xs font-bold text-[#1F1A17]">
                  Bob is waiting on Supabase Realtime…
                </p>
                <p className="mt-1 text-[11px] text-[#6E6256]">
                  The instant Alice sends ciphertext, Bob computes the same key
                  and decrypts it right here.
                </p>
              </div>
            ) : (
              messages.map((item) => {
                const fromAlice = item.row.sender === "alice";
                const isSelected = inspectedMessage?.row.id === item.row.id;
                return (
                  <button
                    key={item.row.id}
                    type="button"
                    onClick={() => setSelectedMsgId(item.row.id)}
                    className={`w-full cursor-pointer text-left rounded-xl border p-3 transition ${
                      item.tamperedMode
                        ? "sitcom-credit-card"
                        : fromAlice
                          ? "border-[#D8C0CE] bg-[#F4EAF0]/60"
                          : "border-[#E5D9C4] bg-[#FAF6EE]"
                    } ${isSelected && !item.tamperedMode ? "ring-2 ring-[#7C4D6B]/35" : ""}`}
                  >
                    {item.tamperedMode ? (
                      <div className="py-1 text-center space-y-1">
                        <div className="font-mono text-[9px] uppercase tracking-[0.22em] text-[#D4962A]">
                          ♪ Cue Tuba Music ♪
                        </div>
                        <div className="font-serif text-sm font-bold tracking-wide text-[#FAF6EE]">
                          ⚠️ Tamper Detected!
                        </div>
                        <div className="text-[11px] text-[#D7CEC0]">
                          {item.decrypted?.error}
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span
                            className={`font-extrabold uppercase tracking-wide ${
                              fromAlice ? "text-[#2B5239]" : "text-[#5F344F]"
                            }`}
                          >
                            {fromAlice
                              ? "Decrypted from Alice ✓"
                              : "Bob (Encrypted & Sent)"}
                          </span>
                          {item.decrypted && (
                            <span className="font-mono text-[#7A6E61]">
                              {item.decrypted.elapsedMs}ms
                            </span>
                          )}
                        </div>

                        {item.decrypted?.ok ? (
                          <>
                            <div className="mt-1 text-sm font-semibold text-[#1F1A17] break-words">
                              {item.decrypted.plaintext}
                            </div>
                            <div className="mt-1.5 flex items-center gap-1 text-[10px] font-bold text-[#3F6E50]">
                              <ShieldCheck className="h-3 w-3" />
                              AES-GCM Auth Tag Valid · Pretty, pretty good
                            </div>
                          </>
                        ) : (
                          <div className="mt-1.5 text-xs text-[#842D23]">
                            {item.decrypted?.error ??
                              "Decryption requires Bob's private key."}
                          </div>
                        )}
                      </>
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="border-t border-[#E5D9C4] bg-[#FAF6EE] p-3.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend("bob");
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={bobInput}
                onChange={(e) => setBobInput(e.target.value)}
                disabled={!canBobSend || deviceRole === "alice"}
                placeholder={
                  deviceRole === "alice"
                    ? "Bob replies from his tab…"
                    : "Reply back as Bob…"
                }
                className="flex-1 rounded-xl border border-[#D8CBB5] bg-[#FFFDF8] px-3 py-2 text-sm text-[#1F1A17] placeholder:text-[#8A7E71] focus:border-[#7C4D6B] focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={
                  !canBobSend ||
                  deviceRole === "alice" ||
                  !bobInput.trim() ||
                  sendingSender !== null
                }
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-[#7C4D6B] px-3.5 py-2 text-xs font-extrabold text-[#FFFDF8] transition hover:bg-[#5F344F] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingSender === "bob" ? "Locking…" : "Reply"}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Live Supabase Global Ciphertext Ledger */}
      <div className="editorial-card rounded-2xl p-5">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-black text-[#1F1A17]">
              <Database className="h-4 w-4 text-[#3F6E50]" />
              Live Supabase Ciphertext Ledger
            </div>
            <p className="text-xs text-[#6E6256]">
              Actual rows persisted in Postgres across Austin demo rooms. Even
              with full database read access, all anyone sees is unreadable hex.
            </p>
          </div>
          <span className="font-mono text-[11px] font-bold text-[#2B5239]">
            {recentGlobalMessages.length} recent packets
          </span>
        </div>

        {recentGlobalMessages.length === 0 ? (
          <div className="mt-3 rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-4 text-center text-xs text-[#7A6E61]">
            Send a message above to write the first elliptic-curve ciphertext to
            Supabase!
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead>
                <tr className="border-b border-[#E5D9C4] text-[#7A6E61]">
                  <th className="pb-2 pr-3 font-semibold">Room</th>
                  <th className="pb-2 pr-3 font-semibold">Curve</th>
                  <th className="pb-2 pr-3 font-semibold">Sender</th>
                  <th className="pb-2 pr-3 font-semibold">Ciphertext (hex)</th>
                  <th className="pb-2 text-right font-semibold">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7D8]">
                {recentGlobalMessages.slice(0, 6).map((m) => (
                  <tr key={m.id} className="text-[#38302A]">
                    <td className="py-2 pr-3 text-[#6E6256]">{m.room_code}</td>
                    <td className="py-2 pr-3">
                      <span className="rounded bg-[#E9F3EC] px-1.5 py-0.5 font-bold text-[#2B5239]">
                        {m.curve_id.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-2 pr-3 capitalize font-semibold text-[#1E5660]">
                      {m.sender}
                    </td>
                    <td className="py-2 pr-3 text-[#9E3E1B]">
                      {truncateHex(m.ciphertext_hex, 22, 10)}
                    </td>
                    <td className="py-2 text-right text-[#6E6256]">
                      {m.plaintext_length} B
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
