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
  Users,
  Zap,
} from "lucide-react";
import type {
  DemoRoom,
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
  truncateHex,
  type DecryptionResult,
  type EncryptionTrace,
  type KeyPairHex,
} from "@/lib/ecc-engine";
import { getSupabaseClient } from "@/lib/supabase";

interface RightAliceBobPanelProps {
  selectedCurveId: SupportedDemoCurveId;
  onSelectCurve: (curveId: SupportedDemoCurveId) => void;
  initialRoomCode?: string | null;
  initialRole?: "alice" | "bob" | null;
  onGlobalMessageSent?: (msg: EncryptedMessageRow) => void;
  onSharedSecretStateChange?: (ready: boolean) => void;
  onMessageActivity?: () => void;
}

interface DecryptedMessageState {
  row: EncryptedMessageRow;
  decrypted: DecryptionResult | null;
  tamperedMode: boolean;
  tamperedCiphertextHex?: string;
  localTrace?: EncryptionTrace;
}

const QUICK_PROMPTS = [
  "Deli is out of whitefish 🥯",
  "Don't tell Susie about the espresso machine",
  "Pretty, pretty, pretty secret!",
];

export function RightAliceBobPanel({
  selectedCurveId,
  onSelectCurve,
  initialRoomCode,
  initialRole,
  onGlobalMessageSent,
  onSharedSecretStateChange,
  onMessageActivity,
}: RightAliceBobPanelProps) {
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

  const [showKeyDetails, setShowKeyDetails] = useState(false);
  const [showPrivKeys, setShowPrivKeys] = useState(false);
  const [rawJsonMsgId, setRawJsonMsgId] = useState<string | null>(null);

  const [messages, setMessages] = useState<DecryptedMessageState[]>([]);
  const [composerSender, setComposerSender] = useState<"alice" | "bob">(
    initialRoomCode && initialRole === "bob" ? "bob" : "alice"
  );
  const [draftText, setDraftText] = useState("Deli is out of whitefish 🥯");
  const [sending, setSending] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const aliceKeysRef = useRef<KeyPairHex | null>(null);
  const bobKeysRef = useRef<KeyPairHex | null>(null);
  const remoteAlicePubRef = useRef<string | null>(null);
  const remoteBobPubRef = useRef<string | null>(null);
  const localTracesRef = useRef<Map<string, EncryptionTrace>>(new Map());
  const feedEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    aliceKeysRef.current = aliceKeys;
    bobKeysRef.current = bobKeys;
    remoteAlicePubRef.current = remoteAlicePub;
    remoteBobPubRef.current = remoteBobPub;
  }, [aliceKeys, bobKeys, remoteAlicePub, remoteBobPub]);

  const { sharedSecretHex, secretsMatch } = useMemo(() => {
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
      // curve transition
    }
    return {
      sharedSecretHex: aShared ?? bShared,
      secretsMatch: Boolean(aShared && bShared && aShared === bShared),
    };
  }, [aliceKeys, bobKeys, remoteAlicePub, remoteBobPub, selectedCurveId]);

  useEffect(() => {
    onSharedSecretStateChange?.(Boolean(sharedSecretHex));
  }, [onSharedSecretStateChange, sharedSecretHex]);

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
      setRawJsonMsgId(null);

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
      setComposerSender("alice");

      aliceKeysRef.current = newAlice;
      bobKeysRef.current = newBob;
      remoteAlicePubRef.current = newAlice.publicKeyHex;
      remoteBobPubRef.current = newBob ? newBob.publicKeyHex : null;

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
        setRoomError(error?.message ?? "Could not initialize Supabase room.");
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
        setRoomError(`Room "${code}" not found — started a fresh room.`);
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
      setComposerSender("bob");

      aliceKeysRef.current = null;
      bobKeysRef.current = bobPair;
      remoteAlicePubRef.current = foundRoom.alice_public_key;
      remoteBobPubRef.current = bobPair.publicKeyHex;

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
      .channel(`panel-room-${room.id}`)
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
          onGlobalMessageSent?.(newRow);
          onMessageActivity?.();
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
  }, [decryptRow, onGlobalMessageSent, onMessageActivity, room, supabase]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  const handleSend = async (explicitText?: string) => {
    if (!room) return;
    const sender =
      deviceRole === "alice"
        ? "alice"
        : deviceRole === "bob"
          ? "bob"
          : composerSender;

    const rawText = (explicitText ?? draftText).trim();
    if (!rawText) return;

    const senderPair = sender === "alice" ? aliceKeys : bobKeys;
    const recipientPub =
      sender === "alice"
        ? (bobKeys?.publicKeyHex ?? remoteBobPub)
        : (aliceKeys?.publicKeyHex ?? remoteAlicePub);

    if (!senderPair || !recipientPub) {
      setRoomError(
        sender === "alice"
          ? "Waiting for Bob to open the invite link."
          : "Missing Alice's public key."
      );
      return;
    }

    setSending(true);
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
        throw new Error(error?.message ?? "Failed to persist encrypted row");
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
          { row, decrypted, tamperedMode: false, localTrace: trace },
        ];
      });
      onGlobalMessageSent?.(row);
      onMessageActivity?.();
      setDraftText("");
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : "Encryption failed");
    } finally {
      setSending(false);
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
  };

  const inviteUrl =
    typeof window !== "undefined" && room
      ? `${window.location.origin}/?room=${room.room_code}&role=bob`
      : "";

  const canSend =
    !initializing &&
    !sending &&
    Boolean(
      composerSender === "alice"
        ? aliceKeys && (bobKeys?.publicKeyHex || remoteBobPub)
        : bobKeys && (aliceKeys?.publicKeyHex || remoteAlicePub)
    );

  return (
    <div className="flex flex-col h-full gap-3">
      {/* Compact Room + Mode Strip */}
      <div className="rounded-xl border border-[#E5D9C4] bg-[#FAF6EE] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#BDD6C5] bg-[#E9F3EC] px-2 py-0.5 text-[10px] font-bold text-[#2B5239]">
              <Radio
                className={`h-2.5 w-2.5 ${
                  realtimeStatus === "subscribed" ? "animate-pulse" : ""
                }`}
              />
              {realtimeStatus === "subscribed" ? "Realtime" : "Syncing…"}
            </span>
            <span className="rounded bg-[#1F1A17] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FAF6EE]">
              {selectedCurveId.toUpperCase()}
            </span>
            {room && (
              <span className="font-mono text-[10px] text-[#6E6256]">
                {room.room_code}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                const nextMode = mode === "sandbox" ? "two-device" : "sandbox";
                bootedRef.current = `create:${selectedCurveId}:${nextMode}`;
                void createRoom(selectedCurveId, nextMode);
              }}
              className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-[#DFD3BF] bg-[#FFFDF8] px-2 py-1 text-[10px] font-bold text-[#4A4037] hover:border-[#1F1A17]"
              title="Toggle 1-Screen Sandbox vs 2-Device Live Room"
            >
              {mode === "sandbox" ? (
                <>
                  <Users className="h-3 w-3 text-[#7C4D6B]" /> 2-Device
                </>
              ) : (
                <>
                  <Zap className="h-3 w-3 text-[#C98A1B]" /> 1-Screen
                </>
              )}
            </button>
            {deviceRole !== "bob" && (
              <button
                type="button"
                onClick={() => {
                  bootedRef.current = `regen:${Date.now()}`;
                  void createRoom(selectedCurveId, mode);
                }}
                className="cursor-pointer rounded-md border border-[#DFD3BF] bg-[#FFFDF8] p-1 text-[#5C5248] hover:border-[#1F1A17] hover:text-[#1F1A17]"
                title="Generate new Alice & Bob keypairs"
              >
                <RefreshCw className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* Shared Secret Proof Bar */}
        <div className="flex items-center justify-between gap-2 rounded-lg border border-[#BDD6C5] bg-[#E9F3EC]/70 px-2.5 py-1.5 text-[10.5px]">
          <div className="flex items-center gap-1.5 font-bold text-[#2B5239]">
            <KeyRound className="h-3.5 w-3.5 shrink-0" />
            {secretsMatch ? (
              <span>a·B === b·A Verified</span>
            ) : sharedSecretHex ? (
              <span>Shared Secret Ready</span>
            ) : (
              <span>Waiting for Bob…</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowKeyDetails((v) => !v)}
            className="cursor-pointer font-mono text-[10px] font-bold text-[#1E5660] hover:underline"
          >
            {showKeyDetails ? "Hide keys" : "Inspect keys"}
          </button>
        </div>

        {showKeyDetails && (
          <div className="space-y-1.5 rounded-lg border border-[#E5D9C4] bg-[#FFFDF8] p-2.5 font-mono text-[10px]">
            <div className="flex items-center justify-between">
              <span className="font-sans text-[10px] font-bold text-[#6E6256]">
                ECDH Keypairs (private keys stay in browser)
              </span>
              <button
                type="button"
                onClick={() => setShowPrivKeys((v) => !v)}
                className="cursor-pointer inline-flex items-center gap-1 text-[#C85A32]"
              >
                {showPrivKeys ? (
                  <>
                    <EyeOff className="h-3 w-3" /> Mask
                  </>
                ) : (
                  <>
                    <Eye className="h-3 w-3" /> Peek
                  </>
                )}
              </button>
            </div>
            <div className="text-[#1E5660]">
              Alice Pub: {truncateHex(aliceKeys?.publicKeyHex ?? remoteAlicePub ?? "…", 8, 6)}
            </div>
            {aliceKeys && (
              <div className="text-[#A94438]">
                Alice Priv:{" "}
                {showPrivKeys
                  ? truncateHex(aliceKeys.privateKeyHex, 8, 6)
                  : "••••••••••••••"}
              </div>
            )}
            <div className="text-[#5F344F]">
              Bob Pub: {remoteBobPub ? truncateHex(remoteBobPub, 8, 6) : "Waiting…"}
            </div>
            {bobKeys && (
              <div className="text-[#A94438]">
                Bob Priv:{" "}
                {showPrivKeys
                  ? truncateHex(bobKeys.privateKeyHex, 8, 6)
                  : "••••••••••••••"}
              </div>
            )}
            {sharedSecretHex && (
              <div className="border-t border-[#EAE0CF] pt-1 text-[#2B5239]">
                Shared S: {truncateHex(sharedSecretHex, 10, 6)}
              </div>
            )}
          </div>
        )}

        {/* 2-Device Invite Bar */}
        {mode === "two-device" && room && deviceRole !== "bob" && inviteUrl && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#D8C0CE] bg-[#F4EAF0] px-2.5 py-2 text-[10.5px]">
            <span className="font-semibold text-[#5F344F] truncate">
              {remoteBobPub ? "Bob joined!" : "Invite Bob on another tab:"}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(inviteUrl);
                  setCopiedInvite(true);
                  setTimeout(() => setCopiedInvite(false), 1500);
                }}
                className="cursor-pointer inline-flex items-center gap-1 rounded bg-[#FFFDF8] border border-[#D8C0CE] px-2 py-1 text-[10px] font-bold text-[#5F344F]"
              >
                {copiedInvite ? (
                  <Check className="h-3 w-3 text-[#3F6E50]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                Copy
              </button>
              <a
                href={inviteUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded bg-[#7C4D6B] px-2 py-1 text-[10px] font-bold text-[#FFFDF8]"
              >
                Open Tab <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
          </div>
        )}

        {roomError && (
          <div className="flex items-center gap-1.5 rounded-lg border border-[#E3BEBA] bg-[#F9EAE8] px-2.5 py-1.5 text-[10.5px] font-medium text-[#842D23]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {roomError}
          </div>
        )}
      </div>

      {/* Live Game Feed: Sender -> Supabase Wire (Eve) -> Receiver */}
      <div className="flex-1 min-h-[280px] max-h-[460px] overflow-y-auto space-y-3 pr-0.5">
        {messages.length === 0 ? (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center rounded-xl border border-dashed border-[#D8CBB5] bg-[#FAF6EE]/60 p-5 text-center">
            <Lock className="h-7 w-7 text-[#C85A32]" />
            <div className="mt-2 text-xs font-extrabold text-[#1F1A17]">
              Play the Alice &amp; Bob Encryption Game
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#6E6256]">
              Send a message below on{" "}
              <strong className="font-mono text-[#1F1A17]">
                {selectedCurveId.toUpperCase()}
              </strong>
              . Watch it encrypt into ciphertext in Supabase Postgres, let Eve
              try to tamper with 1 bit, and see Bob decrypt it live!
            </p>
          </div>
        ) : (
          messages.map((item) => {
            const fromAlice = item.row.sender === "alice";
            const showRaw = rawJsonMsgId === item.row.id;
            return (
              <div
                key={item.row.id}
                className="rounded-xl border border-[#DFD3BF] bg-[#FAF6EE]/70 p-2.5 space-y-2"
              >
                {/* 1. Sender Bubble */}
                <div
                  className={`rounded-lg border px-2.5 py-2 ${
                    fromAlice
                      ? "border-[#BBD6DB] bg-[#E6F1F3]/80"
                      : "border-[#D8C0CE] bg-[#F4EAF0]/80"
                  }`}
                >
                  <div className="flex items-center justify-between text-[9.5px] font-extrabold uppercase tracking-wider">
                    <span
                      className={
                        fromAlice ? "text-[#1E5660]" : "text-[#5F344F]"
                      }
                    >
                      {fromAlice ? "1. Alice types & locks" : "1. Bob types & locks"}
                    </span>
                    <span className="font-mono text-[#6E6256]">
                      {item.row.curve_id.toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-[#1F1A17] break-words">
                    {item.decrypted?.ok
                      ? item.decrypted.plaintext
                      : item.tamperedMode
                        ? "(Original message altered in transit)"
                        : "Encrypted on sender's device"}
                  </div>
                </div>

                {/* 2. Supabase Postgres / Eve Wire Strip */}
                <div className="rounded-lg border border-[#E7CE99] bg-[#FBF1DC]/70 px-2.5 py-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-1 text-[9.5px]">
                    <span className="inline-flex items-center gap-1 font-extrabold uppercase tracking-wider text-[#8E5F0E]">
                      <Database className="h-3 w-3" />
                      2. Supabase DB (Eve sees hex)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRawJsonMsgId(showRaw ? null : item.row.id)
                      }
                      className="cursor-pointer inline-flex items-center gap-0.5 font-mono text-[9.5px] font-bold text-[#5C5248] hover:text-[#1F1A17]"
                    >
                      <Code2 className="h-2.5 w-2.5" />
                      {showRaw ? "Compact" : "Row JSON"}
                    </button>
                  </div>

                  {showRaw ? (
                    <pre className="overflow-x-auto rounded bg-[#FFFDF8] p-2 font-mono text-[9px] text-[#38302A] border border-[#E5D9C4]">
                      {JSON.stringify(
                        {
                          id: item.row.id.slice(0, 8) + "…",
                          curve_id: item.row.curve_id,
                          iv_hex: item.row.iv_hex,
                          ciphertext_hex: item.tamperedMode
                            ? item.tamperedCiphertextHex
                            : item.row.ciphertext_hex,
                        },
                        null,
                        2
                      )}
                    </pre>
                  ) : (
                    <div
                      className={`break-all rounded bg-[#FFFDF8] px-2 py-1 font-mono text-[9.5px] border ${
                        item.tamperedMode
                          ? "border-[#A94438] text-[#842D23] font-bold"
                          : "border-[#E5D9C4] text-[#4A4037]"
                      }`}
                    >
                      {truncateHex(
                        item.tamperedMode
                          ? (item.tamperedCiphertextHex ?? item.row.ciphertext_hex)
                          : item.row.ciphertext_hex,
                        24,
                        14
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void toggleTamper(item.row.id)}
                    className={`w-full cursor-pointer inline-flex items-center justify-center gap-1 rounded-md border px-2 py-1 text-[10px] font-extrabold transition ${
                      item.tamperedMode
                        ? "border-[#3F6E50] bg-[#3F6E50] text-[#FFFDF8]"
                        : "border-[#A94438]/60 bg-[#F9EAE8] text-[#842D23] hover:bg-[#F3D8D5]"
                    }`}
                  >
                    <ShieldAlert className="h-3 w-3" />
                    {item.tamperedMode
                      ? "Restore Authentic Ciphertext"
                      : "Eve Attack: Flip 1 Bit in Transit"}
                  </button>
                </div>

                {/* 3. Receiver Decrypted Result (or Curb Tuba Gag Card!) */}
                {item.tamperedMode ? (
                  <div className="sitcom-credit-card rounded-lg px-3 py-2.5 text-center space-y-0.5">
                    <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-[#D4962A]">
                      ♪ Cue Tuba Music ♪
                    </div>
                    <div className="font-serif text-xs font-bold text-[#FAF6EE]">
                      Tamper Detected by {fromAlice ? "Bob" : "Alice"}!
                    </div>
                    <div className="text-[10px] text-[#D7CEC0]">
                      AES-GCM auth tag mismatch — decryption aborted.
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-[#BDD6C5] bg-[#E9F3EC]/80 px-2.5 py-2">
                    <div className="flex items-center justify-between text-[9.5px]">
                      <span className="inline-flex items-center gap-1 font-extrabold uppercase tracking-wider text-[#2B5239]">
                        <CheckCircle2 className="h-3 w-3" />
                        3. {fromAlice ? "Bob" : "Alice"} decrypts live
                      </span>
                      {item.decrypted && (
                        <span className="font-mono text-[#3F6E50]">
                          {item.decrypted.elapsedMs}ms
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-bold text-[#1F1A17] break-words">
                      {item.decrypted?.ok
                        ? item.decrypted.plaintext
                        : "Awaiting peer private key…"}
                    </div>
                    {item.decrypted?.ok && (
                      <div className="mt-1 inline-flex items-center gap-1 text-[9.5px] font-bold text-[#2B5239]">
                        <ShieldCheck className="h-3 w-3" />
                        AES-256-GCM Tag Verified
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Composer at Bottom of Right Panel */}
      <div className="rounded-xl border border-[#DFD3BF] bg-[#FAF6EE] p-3 space-y-2">
        {/* Quick Prompts */}
        <div className="flex flex-wrap gap-1">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={!canSend}
              onClick={() => void handleSend(q)}
              className="cursor-pointer rounded-md border border-[#DFD3BF] bg-[#FFFDF8] px-2 py-0.5 text-[10px] font-medium text-[#4A4037] transition hover:border-[#C85A32] hover:text-[#9E3E1B] disabled:opacity-40"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Sender Toggle (when in 1-screen sandbox) */}
        {deviceRole === "both" && (
          <div className="flex items-center gap-1 text-[10px] font-bold">
            <span className="text-[#7A6E61] mr-1">Speak as:</span>
            <button
              type="button"
              onClick={() => setComposerSender("alice")}
              className={`cursor-pointer rounded px-2 py-0.5 transition ${
                composerSender === "alice"
                  ? "bg-[#2A6F7B] text-[#FFFDF8]"
                  : "bg-[#FFFDF8] text-[#5C5248] border border-[#DFD3BF]"
              }`}
            >
              Alice → Bob
            </button>
            <button
              type="button"
              onClick={() => setComposerSender("bob")}
              className={`cursor-pointer rounded px-2 py-0.5 transition ${
                composerSender === "bob"
                  ? "bg-[#7C4D6B] text-[#FFFDF8]"
                  : "bg-[#FFFDF8] text-[#5C5248] border border-[#DFD3BF]"
              }`}
            >
              Bob → Alice
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSend();
          }}
          className="flex gap-1.5"
        >
          <input
            type="text"
            value={draftText}
            onChange={(e) => setDraftText(e.target.value)}
            disabled={!canSend}
            placeholder={
              composerSender === "alice"
                ? "Type a message as Alice…"
                : "Reply back as Bob…"
            }
            className="flex-1 min-w-0 rounded-lg border border-[#D8CBB5] bg-[#FFFDF8] px-2.5 py-2 text-xs text-[#1F1A17] placeholder:text-[#8A7E71] focus:border-[#C85A32] focus:outline-none disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!canSend || !draftText.trim()}
            className="cursor-pointer inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#C85A32] px-3 py-2 text-xs font-extrabold text-[#FFFDF8] shadow-[0_2px_0_#943B1B] transition hover:bg-[#B44D27] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Send className="h-3 w-3" />
            {sending ? "…" : "Send"}
          </button>
        </form>
      </div>
    </div>
  );
}
