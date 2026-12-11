"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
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
  Sparkles,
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
  onJumpToFamilies: () => void;
}

interface DecryptedMessageState {
  row: EncryptedMessageRow;
  decrypted: DecryptionResult | null;
  tamperedMode: boolean;
  tamperedCiphertextHex?: string;
  localTrace?: EncryptionTrace;
}

const QUICK_PROMPTS = [
  "Hello Bob! 🔐",
  "Meet me at Supabase Builder Day Austin!",
  "Secret math works without sharing private keys!",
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
  onJumpToFamilies,
}: AliceBobDemoProps) {
  const supabase = useMemo(() => getSupabaseClient(), []);

  // Room & mode state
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

  // Client-side ONLY keypairs (private keys NEVER go to Supabase!)
  const [aliceKeys, setAliceKeys] = useState<KeyPairHex | null>(null);
  const [bobKeys, setBobKeys] = useState<KeyPairHex | null>(null);
  const [remoteAlicePub, setRemoteAlicePub] = useState<string | null>(null);
  const [remoteBobPub, setRemoteBobPub] = useState<string | null>(null);

  const [showAlicePriv, setShowAlicePriv] = useState(false);
  const [showBobPriv, setShowBobPriv] = useState(false);

  // Messages & interactive inspection
  const [messages, setMessages] = useState<DecryptedMessageState[]>([]);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);

  // Inputs
  const [aliceInput, setAliceInput] = useState("Hello Bob! 🔐");
  const [bobInput, setBobInput] = useState("");
  const [sendingSender, setSendingSender] = useState<"alice" | "bob" | null>(
    null
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Keep latest keys in refs for Realtime callbacks without resubscribing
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

  // Derived shared secrets (computed purely from local private + peer public)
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
      // Mismatched curve during switch transition
    }

    return {
      aliceSharedHex: aShared,
      bobSharedHex: bShared,
      secretsMatch: Boolean(aShared && bShared && aShared === bShared),
    };
  }, [aliceKeys, bobKeys, remoteAlicePub, remoteBobPub, selectedCurveId]);

  // Decrypt a single Supabase message row using whichever local private key can open it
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

      // Determine the private key + peer public key for decryption
      let recipientPriv: string | null = null;
      let peerPub: string | null = null;

      if (row.sender === "alice") {
        // Bob decrypts Alice's message (or Alice decrypts her own sent message using Bob's pub)
        if (bKeys) {
          recipientPriv = bKeys.privateKeyHex;
          peerPub = row.sender_public_key;
        } else if (aKeys && bPub) {
          recipientPriv = aKeys.privateKeyHex;
          peerPub = bPub;
        }
      } else {
        // Alice decrypts Bob's message (or Bob decrypts his own sent message using Alice's pub)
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

  // Create a brand-new room in Supabase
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
      const newBob = targetMode === "sandbox" ? generateKeyPair(targetCurve) : null;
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

  // Join an existing two-device room as Bob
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

      // Restore or generate Bob's local private key (never sent to Supabase!)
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
        // ignore sessionStorage failure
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

      // Publish ONLY Bob's public key to Supabase so Alice's browser gets notified via Realtime!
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

      // Load existing messages in this room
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

  // Boot initial room (either joining via ?room= or creating fresh sandbox)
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

  // Subscribe to Supabase Realtime for live room updates (Bob's public key) & encrypted messages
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

  // Send an encrypted message as Alice or Bob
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

      // Optimistically ensure the UI updates even if Realtime is a few ms behind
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

  // Eve flips 1 bit in transit to demonstrate AES-GCM authenticated integrity!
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
    <div className="space-y-6">
      {/* Top Control Deck: Curve Picker + Sandbox / Two-Device Mode + Live Status */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/65 p-4 sm:p-5 backdrop-blur-md">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          {/* Curve Selector */}
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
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
                <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                  Room: {room.room_code}
                </span>
              )}
              <span className="text-[11px] text-slate-400">
                Real client-side ECDH + HKDF-SHA256 + AES-256-GCM
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 mr-1">
                Curve:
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
                    className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                      active
                        ? "border-emerald-400/70 bg-emerald-500/20 text-emerald-200 shadow-sm shadow-emerald-500/15"
                        : "border-slate-800 bg-slate-950/75 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                    }`}
                  >
                    {c.shortLabel}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => onJumpToCurves(selectedCurveId)}
                className="cursor-pointer ml-1 inline-flex items-center gap-1 text-xs font-medium text-cyan-300 hover:text-cyan-200"
              >
                Inspect curve math →
              </button>
            </div>
          </div>

          {/* Right controls: Mode switcher + Regenerate */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  bootedRef.current = `create:${selectedCurveId}:sandbox`;
                  void createRoom(selectedCurveId, "sandbox");
                }}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  mode === "sandbox"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Zap className="h-3.5 w-3.5 text-emerald-400" />
                1-Screen Sandbox
              </button>
              <button
                type="button"
                onClick={() => {
                  bootedRef.current = `create:${selectedCurveId}:two-device`;
                  void createRoom(selectedCurveId, "two-device");
                }}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition ${
                  mode === "two-device"
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Users className="h-3.5 w-3.5 text-violet-400" />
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
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                New Keys
              </button>
            )}
          </div>
        </div>

        {/* Two-Device Invite Banner */}
        {mode === "two-device" && room && (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-violet-500/35 bg-violet-500/10 p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs text-violet-100">
              {deviceRole === "bob" ? (
                <>
                  <span className="font-bold text-violet-300">
                    Joined Room {room.room_code} as Bob!
                  </span>{" "}
                  Your private key was generated locally in this tab—only your
                  public key was published to Supabase.
                </>
              ) : remoteBobPub ? (
                <>
                  <span className="font-bold text-emerald-300">
                    Bob connected to {room.room_code}!
                  </span>{" "}
                  Bob&apos;s public key arrived over Supabase Realtime. Both
                  devices now share an identical secret key!
                </>
              ) : (
                <>
                  <span className="font-bold text-violet-300">
                    Waiting for Bob to join {room.room_code}…
                  </span>{" "}
                  Open the link in another tab or phone so Bob generates his own
                  private key and completes the ECDH handshake!
                </>
              )}
            </div>

            {deviceRole !== "bob" && inviteUrl && (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText("invite", inviteUrl)}
                  className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg border border-violet-400/40 bg-slate-950/90 px-3 py-1.5 text-xs font-semibold text-violet-200 hover:bg-slate-900"
                >
                  {copiedKey === "invite" ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Copied Link!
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
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-400 px-3 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-violet-300"
                >
                  Open Bob Tab
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </div>
        )}

        {roomError && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            {roomError}
          </div>
        )}
      </div>

      {/* Step 1 Strip: Live ECDH Key Handshake Overview */}
      <div className="grid gap-3 md:grid-cols-3">
        {/* Alice Keys */}
        <div className="rounded-xl border border-cyan-500/25 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-cyan-500/20 font-bold text-xs text-cyan-300 border border-cyan-500/30">
                A
              </span>
              <div>
                <div className="text-xs font-bold text-white">
                  Alice&apos;s Keypair
                </div>
                <div className="text-[10px] text-cyan-300">
                  {aliceKeys ? "Generated in this browser" : "Remote sender"}
                </div>
              </div>
            </div>
            {aliceKeys && (
              <button
                type="button"
                onClick={() => setShowAlicePriv((v) => !v)}
                className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-1 text-[10px] text-slate-400 hover:text-white"
              >
                {showAlicePriv ? (
                  <>
                    <EyeOff className="h-3 w-3" /> Hide secret
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" /> Peek private
                  </>
                )}
              </button>
            )}
          </div>

          <div className="mt-3 space-y-1.5 font-mono text-[11px]">
            <div className="flex items-center justify-between rounded-lg bg-slate-950/80 px-2.5 py-1.5">
              <span className="text-slate-500">Private a:</span>
              <span className="text-rose-300">
                {aliceKeys
                  ? showAlicePriv
                    ? truncateHex(aliceKeys.privateKeyHex, 10, 8)
                    : "••••••••••••••••••••"
                  : "Held on Alice's device"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-950/80 px-2.5 py-1.5">
              <span className="text-slate-500">Public A = a·G:</span>
              <span className="text-cyan-300">
                {truncateHex(aliceKeys?.publicKeyHex ?? remoteAlicePub ?? "…")}
              </span>
            </div>
          </div>
        </div>

        {/* Shared Secret Proof */}
        <div className="rounded-xl border border-emerald-500/30 bg-gradient-to-b from-emerald-500/10 to-slate-900/60 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <KeyRound className="h-4 w-4" />
              ECDH Shared Secret
            </div>
            {secretsMatch ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" /> a·B === b·A
              </span>
            ) : aliceSharedHex || bobSharedHex ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3" /> Derived Locally
              </span>
            ) : (
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                Waiting for peer…
              </span>
            )}
          </div>

          <div className="mt-2 rounded-lg border border-emerald-500/25 bg-slate-950/90 px-2.5 py-2 font-mono text-[11px] text-emerald-200 break-all">
            {aliceSharedHex || bobSharedHex
              ? truncateHex(aliceSharedHex ?? bobSharedHex ?? "", 16, 12)
              : "Waiting for Bob's public key B = b·G…"}
          </div>

          <p className="mt-2 text-[11px] text-slate-400 leading-snug">
            Never sent over the network! Both sides arrive at the exact same
            point on{" "}
            <span className="font-mono text-slate-200">
              {activeCurveInfo?.name ?? selectedCurveId}
            </span>
            , then derive a 256-bit AES key via HKDF-SHA256.
          </p>
        </div>

        {/* Bob Keys */}
        <div className="rounded-xl border border-violet-500/25 bg-slate-900/60 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-500/20 font-bold text-xs text-violet-300 border border-violet-500/30">
                B
              </span>
              <div>
                <div className="text-xs font-bold text-white">
                  Bob&apos;s Keypair
                </div>
                <div className="text-[10px] text-violet-300">
                  {bobKeys
                    ? "Generated in this browser"
                    : remoteBobPub
                      ? "Connected on remote device"
                      : "Waiting to join…"}
                </div>
              </div>
            </div>
            {bobKeys && (
              <button
                type="button"
                onClick={() => setShowBobPriv((v) => !v)}
                className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-1 text-[10px] text-slate-400 hover:text-white"
              >
                {showBobPriv ? (
                  <>
                    <EyeOff className="h-3 w-3" /> Hide secret
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" /> Peek private
                  </>
                )}
              </button>
            )}
          </div>

          <div className="mt-3 space-y-1.5 font-mono text-[11px]">
            <div className="flex items-center justify-between rounded-lg bg-slate-950/80 px-2.5 py-1.5">
              <span className="text-slate-500">Private b:</span>
              <span className="text-rose-300">
                {bobKeys
                  ? showBobPriv
                    ? truncateHex(bobKeys.privateKeyHex, 10, 8)
                    : "••••••••••••••••••••"
                  : remoteBobPub
                    ? "Held on Bob's device"
                    : "Not generated yet"}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-slate-950/80 px-2.5 py-1.5">
              <span className="text-slate-500">Public B = b·G:</span>
              <span className="text-violet-300">
                {remoteBobPub
                  ? truncateHex(remoteBobPub)
                  : "Waiting for Bob…"}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Main 3-Column Interactive Theater: ALICE -> SUPABASE WIRE (EVE) -> BOB */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* LEFT COLUMN: ALICE */}
        <div className="lg:col-span-4 flex flex-col rounded-2xl border border-cyan-500/30 bg-slate-900/60 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800/80 bg-cyan-950/25 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-cyan-500/20 border border-cyan-400/40 font-bold text-sm text-cyan-200">
                A
              </div>
              <div>
                <div className="text-sm font-bold text-white">Alice</div>
                <div className="text-[11px] text-cyan-300">
                  Encrypts with a · B
                </div>
              </div>
            </div>
            <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
              {deviceRole === "bob" ? "Remote Peer" : "Active"}
            </span>
          </div>

          {/* Alice Message Thread */}
          <div className="flex-1 space-y-2.5 p-4 min-h-[260px] max-h-[380px] overflow-y-auto">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 p-5 text-center">
                <Lock className="h-7 w-7 text-cyan-400/70" />
                <p className="mt-2 text-xs font-medium text-slate-300">
                  Type a message below to run your first &ldquo;Hello
                  World&rdquo; curve encryption!
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  Watch it turn into ciphertext in Supabase, then unlock live on
                  Bob&apos;s side.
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
                        ? "border-cyan-500/35 bg-cyan-500/10"
                        : "border-slate-800 bg-slate-950/70"
                    } ${isSelected ? "ring-1 ring-cyan-400/60" : ""}`}
                  >
                    <div className="flex items-center justify-between text-[10px]">
                      <span
                        className={`font-semibold uppercase tracking-wide ${
                          isMine ? "text-cyan-300" : "text-violet-300"
                        }`}
                      >
                        {isMine ? "Alice (Encrypted & Sent)" : "From Bob (Decrypted)"}
                      </span>
                      <span className="font-mono text-slate-500">
                        {item.row.curve_id.toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-1 text-sm text-white break-words">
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

          {/* Alice Composer */}
          <div className="border-t border-slate-800/80 bg-slate-950/75 p-3.5 space-y-2.5">
            {deviceRole !== "bob" && (
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={!canAliceSend || sendingSender !== null}
                    onClick={() => void handleSend("alice", q)}
                    className="cursor-pointer rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[10px] text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-200 disabled:opacity-40"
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
                className="flex-1 rounded-xl border border-slate-700/80 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={
                  !canAliceSend ||
                  deviceRole === "bob" ||
                  !aliceInput.trim() ||
                  sendingSender !== null
                }
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingSender === "alice" ? "Encrypting…" : "Encrypt"}
              </button>
            </form>
          </div>
        </div>

        {/* CENTER COLUMN: THE WIRE & SUPABASE POSTGRES (WHAT EVE SEES) */}
        <div className="lg:col-span-4 flex flex-col rounded-2xl border border-amber-500/35 bg-slate-900/70 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800/80 bg-amber-950/20 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300">
                <Database className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">
                  Supabase Wire (Eve&apos;s View)
                </div>
                <div className="text-[11px] text-amber-300">
                  Zero plaintext stored in Postgres!
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowRawJson((v) => !v)}
              className={`cursor-pointer inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-medium transition ${
                showRawJson
                  ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                  : "border-slate-700 bg-slate-950 text-slate-400 hover:text-white"
              }`}
            >
              <Code2 className="h-3 w-3" />
              {showRawJson ? "Steps View" : "Raw Row"}
            </button>
          </div>

          <div className="flex-1 p-4 space-y-3 overflow-y-auto max-h-[470px]">
            {!inspectedMessage ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-amber-500/25 bg-slate-950/50 p-5 text-center">
                <ShieldCheck className="h-8 w-8 text-amber-400/70" />
                <div className="mt-2 text-xs font-semibold text-amber-200">
                  Intercepting encrypted packets…
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  When Alice clicks <strong className="text-white">Encrypt</strong>,
                  only the public key, random IV, HKDF salt, and AES-GCM
                  ciphertext are saved into Supabase&apos;s{" "}
                  <code className="text-emerald-300">encrypted_messages</code>{" "}
                  table and pushed via Realtime.
                </p>
              </div>
            ) : showRawJson ? (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-emerald-300">
                  Exact row stored in public.encrypted_messages:
                </div>
                <pre className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-3 font-mono text-[10.5px] leading-relaxed text-slate-300">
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
                {/* Packet Header + Eve Tamper Button */}
                <div className="rounded-xl border border-amber-500/30 bg-slate-950/85 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      Intercepted Packet (
                      {inspectedMessage.row.sender.toUpperCase()} →{" "}
                      {inspectedMessage.row.sender === "alice" ? "BOB" : "ALICE"}
                      )
                    </span>
                    <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                      {inspectedMessage.row.curve_id.toUpperCase()}
                    </span>
                  </div>

                  {/* Ciphertext Display */}
                  <div className="mt-2">
                    <div className="flex items-center justify-between text-[10px] text-slate-400">
                      <span>AES-256-GCM Ciphertext + Auth Tag (hex)</span>
                      <span>{inspectedMessage.row.plaintext_length}B plain</span>
                    </div>
                    <div
                      className={`mt-1 break-all rounded-lg border p-2 font-mono text-[10.5px] leading-relaxed ${
                        inspectedMessage.tamperedMode
                          ? "border-rose-500/60 bg-rose-950/40 text-rose-200"
                          : "border-slate-800 bg-slate-900/90 text-amber-200"
                      }`}
                    >
                      {inspectedMessage.tamperedMode
                        ? inspectedMessage.tamperedCiphertextHex
                        : inspectedMessage.row.ciphertext_hex}
                    </div>
                  </div>

                  {/* Metadata */}
                  <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                    <div className="rounded bg-slate-900/80 px-2 py-1 text-slate-400 truncate">
                      IV: <span className="text-slate-200">{inspectedMessage.row.iv_hex}</span>
                    </div>
                    <div className="rounded bg-slate-900/80 px-2 py-1 text-slate-400 truncate">
                      Salt: <span className="text-slate-200">{truncateHex(inspectedMessage.row.hkdf_salt_hex, 8, 4)}</span>
                    </div>
                  </div>

                  {/* Eve Attack Simulator */}
                  <button
                    type="button"
                    onClick={() => void toggleTamper(inspectedMessage.row.id)}
                    className={`mt-3 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                      inspectedMessage.tamperedMode
                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                        : "border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                    }`}
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    {inspectedMessage.tamperedMode
                      ? "Restore Authentic Ciphertext"
                      : "Simulate Eve Attack: Flip 1 Bit in Transit"}
                  </button>
                </div>

                {/* Step-by-Step Pipeline Explainer */}
                <div className="rounded-xl border border-slate-800/90 bg-slate-950/70 p-3 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Crypto Pipeline Breakdown
                  </div>
                  {[
                    {
                      step: "1",
                      title: `ECDH on ${inspectedMessage.row.curve_id.toUpperCase()}`,
                      detail: "Shared point S = a·B = b·A computed independently",
                      color: "text-cyan-300",
                    },
                    {
                      step: "2",
                      title: "HKDF-SHA256 Key Derivation",
                      detail: inspectedMessage.decrypted?.derivedAesKeyHex
                        ? `AES-256 key: ${truncateHex(inspectedMessage.decrypted.derivedAesKeyHex, 10, 6)}`
                        : "Stretches S + random salt into a uniform 256-bit key",
                      color: "text-violet-300",
                    },
                    {
                      step: "3",
                      title: "AES-256-GCM Encrypt + Auth Tag",
                      detail: `Random 96-bit IV + 128-bit tamper-evident tag`,
                      color: "text-amber-300",
                    },
                    {
                      step: "4",
                      title: "Supabase Postgres + Realtime",
                      detail: "Persists & streams ciphertext — server cannot read it",
                      color: "text-emerald-300",
                    },
                  ].map((s) => (
                    <div
                      key={s.step}
                      className="flex items-start gap-2.5 text-[11px]"
                    >
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-800 font-mono text-[10px] font-bold text-slate-200">
                        {s.step}
                      </span>
                      <div>
                        <div className={`font-semibold ${s.color}`}>
                          {s.title}
                        </div>
                        <div className="text-slate-400 font-mono text-[10px]">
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

        {/* RIGHT COLUMN: BOB */}
        <div className="lg:col-span-4 flex flex-col rounded-2xl border border-violet-500/30 bg-slate-900/60 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800/80 bg-violet-950/25 px-4 py-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-500/20 border border-violet-400/40 font-bold text-sm text-violet-200">
                B
              </div>
              <div>
                <div className="text-sm font-bold text-white">Bob</div>
                <div className="text-[11px] text-violet-300">
                  Decrypts live with b · A
                </div>
              </div>
            </div>
            <span className="rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-300">
              {deviceRole === "alice"
                ? remoteBobPub
                  ? "Remote Peer"
                  : "Waiting…"
                : "Active"}
            </span>
          </div>

          {/* Bob Decrypted Feed */}
          <div className="flex-1 space-y-2.5 p-4 min-h-[260px] max-h-[380px] overflow-y-auto">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 p-5 text-center">
                <Unlock className="h-7 w-7 text-violet-400/70" />
                <p className="mt-2 text-xs font-medium text-slate-300">
                  Bob is listening on Supabase Realtime…
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  As soon as Alice sends ciphertext, Bob derives the exact same
                  key and decrypts it here in milliseconds.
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
                        ? "border-rose-500/60 bg-rose-500/15"
                        : fromAlice
                          ? "border-violet-500/35 bg-violet-500/10"
                          : "border-slate-800 bg-slate-950/70"
                    } ${isSelected ? "ring-1 ring-violet-400/60" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span
                        className={`font-semibold uppercase tracking-wide ${
                          item.tamperedMode
                            ? "text-rose-300"
                            : fromAlice
                              ? "text-emerald-300"
                              : "text-violet-300"
                        }`}
                      >
                        {item.tamperedMode
                          ? "⚠️ Tamper Detected!"
                          : fromAlice
                            ? "Decrypted from Alice ✓"
                            : "Bob (Encrypted & Sent)"}
                      </span>
                      {item.decrypted && (
                        <span className="font-mono text-slate-400">
                          {item.decrypted.elapsedMs}ms
                        </span>
                      )}
                    </div>

                    {item.decrypted?.ok ? (
                      <>
                        <div className="mt-1 text-sm font-medium text-white break-words">
                          {item.decrypted.plaintext}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1 text-[10px] text-emerald-400">
                          <ShieldCheck className="h-3 w-3" />
                          AES-GCM Auth Tag Valid
                        </div>
                      </>
                    ) : (
                      <div className="mt-1.5 text-xs text-rose-200 leading-snug">
                        {item.decrypted?.error ??
                          "Decryption requires Bob's private key."}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>

          {/* Bob Reply Composer */}
          <div className="border-t border-slate-800/80 bg-slate-950/75 p-3.5">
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
                className="flex-1 rounded-xl border border-slate-700/80 bg-slate-900 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={
                  !canBobSend ||
                  deviceRole === "alice" ||
                  !bobInput.trim() ||
                  sendingSender !== null
                }
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-violet-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-violet-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingSender === "bob" ? "Encrypting…" : "Reply"}
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Live Supabase Global Ciphertext Ledger */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Database className="h-4 w-4 text-emerald-400" />
              Live Supabase Ciphertext Ledger
            </div>
            <p className="text-xs text-slate-400">
              Recent encrypted transmissions persisted in Postgres across all
              rooms. Even with full database read access, all anyone sees is
              unreadable ciphertext.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onJumpToFamilies}
              className="cursor-pointer inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500 hover:text-white"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Learn the Algo Families
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {recentGlobalMessages.length === 0 ? (
          <div className="mt-4 rounded-xl border border-slate-800/80 bg-slate-950/60 p-4 text-center text-xs text-slate-500">
            Send a message above to write the first live elliptic-curve
            ciphertext to Supabase!
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left font-mono text-[11px]">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500">
                  <th className="pb-2 pr-3 font-medium">Room</th>
                  <th className="pb-2 pr-3 font-medium">Curve</th>
                  <th className="pb-2 pr-3 font-medium">Sender</th>
                  <th className="pb-2 pr-3 font-medium">Ciphertext (hex)</th>
                  <th className="pb-2 text-right font-medium">Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {recentGlobalMessages.slice(0, 8).map((m) => (
                  <tr key={m.id} className="text-slate-300">
                    <td className="py-2 pr-3 text-slate-400">{m.room_code}</td>
                    <td className="py-2 pr-3">
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                        {m.curve_id.toUpperCase()}
                      </span>
                    </td>
                    <td className="py-2 pr-3 capitalize text-cyan-300">
                      {m.sender}
                    </td>
                    <td className="py-2 pr-3 text-amber-200/90">
                      {truncateHex(m.ciphertext_hex, 22, 10)}
                    </td>
                    <td className="py-2 text-right text-slate-400">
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
