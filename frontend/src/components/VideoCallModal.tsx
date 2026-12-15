import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff, Video, VideoOff } from "lucide-react";
import { supabase } from "../lib/supabase";
import { Badge } from "./UiPrimitives";

const env = import.meta.env as Record<string, string | undefined>;

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: "stun:stun.l.google.com:19302" }];
  const turnUrl = env.VITE_TURN_URL?.trim();
  if (turnUrl) {
    servers.push({
      urls: turnUrl,
      username: env.VITE_TURN_USERNAME?.trim() || undefined,
      credential: env.VITE_TURN_CREDENTIAL?.trim() || undefined,
    });
  }
  return servers;
}

export function VideoCallModal({
  open,
  roomKey,
  selfId,
  peerName,
  onClose,
  onFallbackJitsi,
}: {
  open: boolean;
  roomKey: string;
  selfId: string;
  peerName: string;
  onClose: () => void;
  onFallbackJitsi: () => void;
}) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState("Connecting…");
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const hasTurn = Boolean(env.VITE_TURN_URL?.trim());

  useEffect(() => {
    if (!open || !supabase || !roomKey || !selfId) return;
    let active = true;
    let localReady = false;
    let peerReady = false;
    let offerSent = false;
    const isCaller = roomKey.startsWith(`${selfId}-`);
    const pc = new RTCPeerConnection({ iceServers: buildIceServers() });
    pcRef.current = pc;

    const channel = supabase.channel(`call:${roomKey}`, {
      config: { broadcast: { self: false } },
    });

    const maybeStartOffer = async () => {
      if (!active || !isCaller || !localReady || !peerReady || offerSent) return;
      offerSent = true;
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await channel.send({ type: "broadcast", event: "offer", payload: offer });
        if (active) setState("Calling peer…");
      } catch (err) {
        offerSent = false;
        if (active) setError(err instanceof Error ? err.message : "Failed to start call.");
      }
    };

    const cleanup = () => {
      active = false;
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      pc.close();
      pcRef.current = null;
      void supabase?.removeChannel(channel);
    };

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        void channel.send({ type: "broadcast", event: "ice", payload: e.candidate.toJSON() });
      }
    };
    pc.onconnectionstatechange = () => {
      if (!active) return;
      setState(pc.connectionState);
      if (pc.connectionState === "failed") {
        setError("Direct connection failed (symmetric NAT / firewall). Use Jitsi fallback below.");
      }
    };
    pc.ontrack = (e) => {
      if (remoteVideoRef.current && e.streams[0]) {
        remoteVideoRef.current.srcObject = e.streams[0];
      }
    };

    channel
      .on("broadcast", { event: "ready" }, () => {
        peerReady = true;
        if (localReady && !isCaller) {
          void channel.send({ type: "broadcast", event: "ready", payload: { id: selfId } });
        }
        void maybeStartOffer();
      })
      .on("broadcast", { event: "offer" }, async ({ payload }) => {
        try {
          if (pc.signalingState !== "stable") {
            if (!isCaller) {
              await pc.setLocalDescription({ type: "rollback" });
            } else {
              return;
            }
          }
          await pc.setRemoteDescription(new RTCSessionDescription(payload as RTCSessionDescriptionInit));
          const ans = await pc.createAnswer();
          await pc.setLocalDescription(ans);
          await channel.send({ type: "broadcast", event: "answer", payload: ans });
          if (active) setState("Connecting…");
        } catch (err) {
          if (active) setError(err instanceof Error ? err.message : "Failed to answer call.");
        }
      })
      .on("broadcast", { event: "answer" }, async ({ payload }) => {
        try {
          if (pc.signalingState === "have-local-offer") {
            await pc.setRemoteDescription(new RTCSessionDescription(payload as RTCSessionDescriptionInit));
          }
        } catch {
          // Ignore duplicate answers
        }
      })
      .on("broadcast", { event: "ice" }, async ({ payload }) => {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(payload as RTCIceCandidateInit));
        } catch {
          // Ignore stale ICE candidates
        }
      })
      .subscribe(async (status) => {
        if (status !== "SUBSCRIBED" || !active) return;
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          streamRef.current = stream;
          if (localVideoRef.current) localVideoRef.current.srcObject = stream;
          stream.getTracks().forEach((t) => pc.addTrack(t, stream));
          localReady = true;
          await channel.send({ type: "broadcast", event: "ready", payload: { id: selfId } });
          setState("Waiting for peer…");
          void maybeStartOffer();
        } catch (err) {
          if (active) {
            setError(
              err instanceof Error
                ? `Camera/mic unavailable: ${err.message}`
                : "Allow camera and microphone permissions, or use the Jitsi fallback link."
            );
          }
        }
      });

    return cleanup;
  }, [open, roomKey, selfId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggleMic = () => {
    const next = !micOn;
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
  };

  const toggleCam = () => {
    const next = !camOn;
    streamRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamOn(next);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={`Video call with ${peerName}`} className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-xl border border-zinc-700 bg-zinc-950 p-4 text-zinc-100 shadow-2xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">1:1 Call with {peerName}</h3>
            <p className="text-[11px] text-zinc-400">
              WebRTC via Supabase Realtime signaling · {state}
            </p>
          </div>
          <Badge tone={hasTurn ? "emerald" : "amber"}>
            {hasTurn ? "TURN configured" : "STUN only (no TURN)"}
          </Badge>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <video ref={remoteVideoRef} autoPlay playsInline className="h-48 w-full rounded-lg bg-zinc-900 object-cover" />
          <video ref={localVideoRef} autoPlay muted playsInline className="h-48 w-full rounded-lg bg-zinc-900 object-cover" />
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-amber-800 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
            {error}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <button type="button" onClick={toggleMic} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs hover:bg-zinc-800">
              {micOn ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5 text-rose-400" />}
              {micOn ? "Mute" : "Unmute"}
            </button>
            <button type="button" onClick={toggleCam} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs hover:bg-zinc-800">
              {camOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5 text-rose-400" />}
              {camOn ? "Camera off" : "Camera on"}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onFallbackJitsi} className="rounded-lg border border-zinc-600 px-3 py-1.5 text-xs hover:bg-zinc-800">
              Switch to Jitsi fallback
            </button>
            <button type="button" onClick={onClose} className="inline-flex items-center gap-1.5 rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800">
              <PhoneOff className="h-3.5 w-3.5" /> End call
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
