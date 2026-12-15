import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  Calendar,
  Download,
  ExternalLink,
  Flag,
  MessageSquare,
  Paperclip,
  PhoneCall,
  Send,
  ShieldCheck,
  Video,
} from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { isSafeHttpsUrl, isSafeJitsiUrl, supabase } from "../lib/supabase";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { VideoCallModal } from "../components/VideoCallModal";

type ContactProfile = {
  id: string;
  full_name: string;
  headline: string;
  company_name: string;
  portfolio_url: string;
  role: "student" | "hr" | "admin";
  hr_status: "none" | "pending" | "verified" | "rejected";
};

type ChatMessage = {
  id: number;
  sender: string;
  recipient: string;
  body: string;
  attachment_path?: string | null;
  attachment_name?: string | null;
  read_at?: string | null;
  created_at: string;
};

type InterviewItem = Awaited<ReturnType<typeof api.listInterviews>>["interviews"][number];

const TIMEZONES = ["Asia/Kolkata", "UTC", "America/New_York", "America/Los_Angeles", "Europe/London", "Asia/Singapore"];

export function HrConnect() {
  const { session, profile } = useAuth();
  const { pushToast } = useToast();
  const uid = session?.user.id;
  const isVerifiedHr = profile?.role === "admin" || (profile?.role === "hr" && profile?.hr_status === "verified");

  const [contacts, setContacts] = useState<ContactProfile[]>([]);
  const [peer, setPeer] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [unreadBySender, setUnreadBySender] = useState<Record<string, number>>({});
  const [blockedIds, setBlockedIds] = useState<Set<string>>(new Set());
  const [interviews, setInterviews] = useState<InterviewItem[]>([]);
  const [text, setText] = useState("");
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [callOpen, setCallOpen] = useState(false);
  const [reportReason, setReportReason] = useState("");
  const [reportOpen, setReportOpen] = useState(false);
  const [ivDraft, setIvDraft] = useState({ title: "Technical Interview", starts_at: "", ends_at: "", timezone: "Asia/Kolkata", meeting_mode: "webrtc" });

  const loadMeta = useCallback(async () => {
    if (!supabase || !uid) return;
    setLoadingContacts(true);
    setError(null);
    const { data, error: qErr } = await supabase
      .from("profiles")
      .select("id,full_name,headline,company_name,portfolio_url,role,hr_status")
      .neq("id", uid);
    setLoadingContacts(false);
    if (qErr) {
      setError(`Unable to load contacts: ${qErr.message}`);
      return;
    }
    setContacts((data as ContactProfile[]) ?? []);
    try {
      const [uRes, bRes, iRes] = await Promise.all([
        api.getUnreadCounts(),
        api.listBlocks(),
        api.listInterviews(),
      ]);
      setUnreadBySender(uRes.by_sender);
      setBlockedIds(new Set(bRes.blocks.map((b) => b.blocked_id)));
      setInterviews(iRes.interviews);
    } catch {
      // Optional if migration 0007 isn't applied yet.
    }
  }, [uid]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const loadMessages = useCallback(async () => {
    if (!supabase || !uid || !peer) return;
    setLoadingMessages(true);
    const { data, error: qErr } = await supabase
      .from("messages")
      .select("*")
      .or(`and(sender.eq.${uid},recipient.eq.${peer}),and(sender.eq.${peer},recipient.eq.${uid})`)
      .order("id", { ascending: true });
    setLoadingMessages(false);
    if (qErr) {
      setError(`Unable to load messages: ${qErr.message}`);
      return;
    }
    setMessages((data as ChatMessage[]) ?? []);
    void api.markMessagesRead(peer).then(() => {
      setUnreadBySender((prev) => ({ ...prev, [peer]: 0 }));
    }).catch(() => {});
  }, [uid, peer]);

  useEffect(() => {
    if (!supabase || !uid || !peer) {
      setMessages([]);
      return;
    }
    void loadMessages();
    const channel = supabase
      .channel(`chat-${uid}-${peer}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `recipient=eq.${uid}` }, (payload) => {
        const msg = payload.new as ChatMessage;
        if (msg.sender === peer) {
          setMessages((prev) => [...prev, msg]);
          void api.markMessagesRead(peer).catch(() => {});
        } else {
          setUnreadBySender((prev) => ({ ...prev, [msg.sender]: (prev[msg.sender] || 0) + 1 }));
        }
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `sender=eq.${uid}` }, (payload) => {
        const msg = payload.new as ChatMessage;
        if (msg.recipient === peer) setMessages((prev) => [...prev, msg]);
      })
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [uid, peer, loadMessages]);

  async function send(body: string, attachment?: { attachment_path: string; attachment_name: string; attachment_mime: string; attachment_size: number }) {
    const trimmed = body.trim();
    if (!trimmed || !peer) return;
    setSending(true);
    setError(null);
    try {
      await api.sendMessage(peer, trimmed, attachment);
      setText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Message not sent.");
    } finally {
      setSending(false);
    }
  }

  async function handleAttachment(file: File | null) {
    if (!file || !peer) return;
    try {
      const uploaded = await api.uploadChatAttachment(file);
      await send(`Shared attachment: ${uploaded.attachment_name}`, uploaded);
    } catch (e) {
      pushToast("error", "Attachment Failed", e instanceof Error ? e.message : "Upload rejected.");
    }
  }

  async function downloadIcs(id: string) {
    try {
      await api.downloadInterviewIcs(id);
    } catch (e) {
      pushToast("error", "Calendar Export Failed", e instanceof Error ? e.message : "Could not generate .ics");
    }
  }

  if (!supabase || !uid || !profile) return null;

  const selectedPeer = contacts.find((c) => c.id === peer);
  const peerBlocked = peer ? blockedIds.has(peer) : false;
  const roomKey = peer ? [uid, peer].sort().join("-") : "";

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Talk to Verified HR
            </h2>
          </div>
          <Badge tone="emerald">
            <ShieldCheck className="h-3 w-3" />
            RLS + Block Protected
          </Badge>
        </div>

        {error && <ErrorState message={error} onRetry={() => void loadMeta()} />}

        {loadingContacts ? (
          <LoadingState label="Loading verified HR directory…" />
        ) : contacts.length === 0 ? (
          <EmptyState
            title="No verified HR contacts available yet"
            description="Only admin-verified HR accounts appear here. Students cannot enumerate or message other students."
          />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <select
                className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                value={peer}
                onChange={(e) => setPeer(e.target.value)}
                aria-label="Choose a contact"
              >
                <option value="">Choose a contact</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.full_name || "Recruiter"}
                    {c.company_name ? ` · ${c.company_name}` : ""}
                    {unreadBySender[c.id] ? ` (${unreadBySender[c.id]} unread)` : ""}
                  </option>
                ))}
              </select>

              {selectedPeer && isSafeHttpsUrl(selectedPeer.portfolio_url) && (
                <a className="inline-flex items-center gap-1 text-xs underline" target="_blank" rel="noreferrer" href={selectedPeer.portfolio_url}>
                  Link <ExternalLink className="h-3 w-3" />
                </a>
              )}

              {peer && (
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                  <button type="button" onClick={() => setCallOpen(true)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800">
                    <PhoneCall className="h-3 w-3" /> Video Call
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void (peerBlocked ? api.unblockUser(peer) : api.blockUser(peer))
                        .then(loadMeta)
                        .catch((e) => pushToast("error", "Action Failed", e instanceof Error ? e.message : "Could not update block list."))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    <Ban className="h-3 w-3" /> {peerBlocked ? "Unblock" : "Block"}
                  </button>
                  <button type="button" onClick={() => setReportOpen((v) => !v)} className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400">
                    <Flag className="h-3 w-3" /> Report
                  </button>
                </div>
              )}
            </div>

            {reportOpen && peer && (
              <div className="flex flex-wrap gap-2 rounded-lg border border-rose-200 bg-rose-50/60 p-2.5 text-xs dark:border-rose-900 dark:bg-rose-950/20">
                <input className="flex-1 rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950" placeholder="Reason for report (min 5 chars)…" value={reportReason} onChange={(e) => setReportReason(e.target.value)} />
                <button
                  type="button"
                  onClick={() => {
                    if (reportReason.trim().length < 5) return;
                    void api.reportAbuse(peer, reportReason.trim()).then(() => {
                      setReportReason("");
                      setReportOpen(false);
                      pushToast("success", "Report Submitted", "An admin will review this report.");
                    }).catch((e) => pushToast("error", "Failed", e.message));
                  }}
                  className="rounded bg-rose-700 px-3 py-1 text-white hover:bg-rose-800"
                >
                  Submit report
                </button>
              </div>
            )}

            {peer && (
              <div className="space-y-3">
                <div className="h-64 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-2 dark:border-zinc-800 dark:bg-zinc-950">
                  {loadingMessages ? (
                    <p className="text-xs text-zinc-500">Loading messages…</p>
                  ) : messages.length === 0 ? (
                    <p className="text-xs text-zinc-500">No messages yet.</p>
                  ) : (
                    messages.map((m) => {
                      const mine = m.sender === uid;
                      const jitsi = isSafeJitsiUrl(m.body);
                      return (
                        <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                          <div className={`max-w-[78%] rounded-lg px-3 py-1.5 text-xs space-y-1 ${mine ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900" : "border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900"}`}>
                            {jitsi ? (
                              <a className="inline-flex items-center gap-1.5 underline" href={m.body} target="_blank" rel="noreferrer">
                                <Video className="h-3.5 w-3.5" /> Join Jitsi video call
                              </a>
                            ) : (
                              <span>{m.body}</span>
                            )}
                            {m.attachment_path && (
                              <button
                                type="button"
                                onClick={() =>
                                  void api.signChatAttachment(m.attachment_path!)
                                    .then((r) => window.open(r.url, "_blank", "noopener,noreferrer"))
                                    .catch((e) => pushToast("error", "Attachment Failed", e instanceof Error ? e.message : "Could not open attachment."))
                                }
                                className="flex items-center gap-1 underline text-[11px] opacity-90"
                              >
                                <Paperclip className="h-3 w-3" /> {m.attachment_name || "Attachment"}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    className="flex-1 min-w-[200px] rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    value={text}
                    maxLength={2000}
                    disabled={peerBlocked}
                    placeholder={peerBlocked ? "Unblock user to send messages" : "Write a message…"}
                    aria-label="Message text"
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !sending && void send(text)}
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800" title="Attach PDF, DOCX, TXT, PNG, or JPEG (max 5 MB)">
                    <Paperclip className="h-3.5 w-3.5" />
                    <input type="file" className="sr-only" accept=".pdf,.docx,.txt,.png,.jpg,.jpeg" disabled={peerBlocked} onChange={(e) => { void handleAttachment(e.target.files?.[0] ?? null); e.target.value = ""; }} />
                  </label>
                  <button type="button" disabled={sending || peerBlocked || !text.trim()} onClick={() => void send(text)} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
                    <Send className="h-3.5 w-3.5" /> Send
                  </button>
                  <button type="button" disabled={sending || peerBlocked} onClick={() => void send(`https://meet.jit.si/allociq-${crypto.randomUUID()}`)} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800">
                    <Video className="h-3.5 w-3.5" /> Jitsi link
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      {/* Interviews & .ics scheduler */}
      <Card className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Calendar className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
          <h3 className="text-sm font-semibold">Scheduled Interviews (.ics)</h3>
        </div>
        {isVerifiedHr && peer && (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <input className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950" value={ivDraft.title} onChange={(e) => setIvDraft({ ...ivDraft, title: e.target.value })} placeholder="Interview title" />
            <input className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950" type="datetime-local" value={ivDraft.starts_at} onChange={(e) => setIvDraft({ ...ivDraft, starts_at: e.target.value })} />
            <input className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950" type="datetime-local" value={ivDraft.ends_at} onChange={(e) => setIvDraft({ ...ivDraft, ends_at: e.target.value })} />
            <select className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950" value={ivDraft.timezone} onChange={(e) => setIvDraft({ ...ivDraft, timezone: e.target.value })}>
              {TIMEZONES.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
            </select>
            <button
              type="button"
              onClick={() => {
                if (!ivDraft.starts_at || !ivDraft.ends_at) return;
                void api.scheduleInterview({ student_id: peer, ...ivDraft }).then(() => {
                  pushToast("success", "Interview Scheduled", "Calendar .ics invite is ready.");
                  return loadMeta();
                }).catch((e) => pushToast("error", "Schedule Failed", e.message));
              }}
              className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Schedule
            </button>
          </div>
        )}
        {interviews.length === 0 ? (
          <p className="text-xs text-zinc-500">No upcoming interviews scheduled.</p>
        ) : (
          <ul className="divide-y divide-zinc-100 text-xs dark:divide-zinc-800">
            {interviews.map((iv) => (
              <li key={iv.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-medium">{iv.title}</span>
                  <span className="ml-2 text-zinc-500">{new Date(iv.starts_at).toLocaleString()} ({iv.timezone})</span>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="slate">{iv.status}</Badge>
                  {(iv.status === "scheduled" || iv.status === "rescheduled") && (
                    <>
                      <button
                        type="button"
                        onClick={() => void api.updateInterviewStatus(iv.id, "completed").then(() => {
                          pushToast("success", "Interview Updated", "Marked as completed.");
                          return loadMeta();
                        }).catch((e) => pushToast("error", "Update Failed", e instanceof Error ? e.message : "Failed."))}
                        className="rounded border border-emerald-300 px-2 py-1 text-[11px] text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-950/30"
                      >
                        Mark completed
                      </button>
                      <button
                        type="button"
                        onClick={() => void api.updateInterviewStatus(iv.id, "cancelled").then(() => {
                          pushToast("success", "Interview Cancelled", "Status updated to cancelled.");
                          return loadMeta();
                        }).catch((e) => pushToast("error", "Cancel Failed", e instanceof Error ? e.message : "Failed."))}
                        className="rounded border border-rose-200 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/30"
                      >
                        Cancel
                      </button>
                    </>
                  )}
                  <button type="button" onClick={() => void downloadIcs(iv.id)} className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                    <Download className="h-3 w-3" /> .ics
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <VideoCallModal
        open={callOpen}
        roomKey={roomKey}
        selfId={uid}
        peerName={selectedPeer?.full_name || "Contact"}
        onClose={() => setCallOpen(false)}
        onFallbackJitsi={() => {
          setCallOpen(false);
          const url = `https://meet.jit.si/allociq-${crypto.randomUUID()}`;
          void send(url);
          window.open(url, "_blank", "noopener,noreferrer");
        }}
      />
    </div>
  );
}
