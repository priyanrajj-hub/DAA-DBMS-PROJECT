import { useCallback, useEffect, useState } from "react";
import { ExternalLink, MessageSquare, Send, ShieldCheck, Video } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { isSafeHttpsUrl, isSafeJitsiUrl, supabase } from "../lib/supabase";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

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
  created_at: string;
};

export function HrConnect() {
  const { session, profile } = useAuth();
  const uid = session?.user.id;
  const [contacts, setContacts] = useState<ContactProfile[]>([]);
  const [peer, setPeer] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const loadContacts = useCallback(async () => {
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
  }, [uid]);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const loadMessages = useCallback(async () => {
    if (!supabase || !uid || !peer) return;
    setLoadingMessages(true);
    const { data, error: qErr } = await supabase
      .from("messages")
      .select("id,sender,recipient,body,created_at")
      .or(`and(sender.eq.${uid},recipient.eq.${peer}),and(sender.eq.${peer},recipient.eq.${uid})`)
      .order("id", { ascending: true });
    setLoadingMessages(false);
    if (qErr) {
      setError(`Unable to load messages: ${qErr.message}`);
      return;
    }
    setMessages((data as ChatMessage[]) ?? []);
  }, [uid, peer]);

  useEffect(() => {
    if (!supabase || !uid || !peer) {
      setMessages([]);
      return;
    }
    void loadMessages();
    const channel = supabase
      .channel(`chat-${uid}-${peer}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `recipient=eq.${uid}` },
        (payload) => {
          const msg = payload.new as ChatMessage;
          if (msg.sender === peer) setMessages((prev) => [...prev, msg]);
        }
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `sender=eq.${uid}` },
        (payload) => {
          const msg = payload.new as ChatMessage;
          if (msg.recipient === peer) setMessages((prev) => [...prev, msg]);
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [uid, peer, loadMessages]);

  async function send(body: string) {
    const trimmed = body.trim();
    if (!supabase || !trimmed || !peer) return;
    setSending(true);
    setError(null);
    const { error: insErr } = await supabase.from("messages").insert({ recipient: peer, body: trimmed });
    setSending(false);
    if (insErr) {
      setError(`Message not sent: ${insErr.message}`);
      return;
    }
    setText("");
  }

  if (!supabase || !uid || !profile) return null;

  const selectedPeer = contacts.find((c) => c.id === peer);

  return (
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
          RLS-protected
        </Badge>
      </div>

      {error && <ErrorState message={error} onRetry={() => void loadContacts()} />}

      {loadingContacts ? (
        <LoadingState label="Loading verified HR directory…" />
      ) : contacts.length === 0 ? (
        <EmptyState
          title="No verified HR contacts available yet"
          description="Only admin-verified HR accounts appear here. Students cannot enumerate or message other students."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <select
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              value={peer}
              onChange={(e) => setPeer(e.target.value)}
              aria-label="Choose a contact"
            >
              <option value="">Choose a contact</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name || "Recruiter"}
                  {c.company_name ? ` · ${c.company_name}` : ""}
                  {c.role === "hr" && c.hr_status === "verified" ? " (Verified HR)" : c.role === "admin" ? " (Admin)" : ""}
                </option>
              ))}
            </select>

            {selectedPeer && isSafeHttpsUrl(selectedPeer.portfolio_url) && (
              <a
                className="inline-flex items-center gap-1 text-xs underline text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-zinc-50"
                target="_blank"
                rel="noreferrer"
                href={selectedPeer.portfolio_url}
              >
                View link
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          {peer && (
            <div className="space-y-3">
              <div className="h-64 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-2 dark:border-zinc-800 dark:bg-zinc-950">
                {loadingMessages ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Loading messages…</p>
                ) : messages.length === 0 ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    No messages yet. Say hello to start the conversation.
                  </p>
                ) : (
                  messages.map((m) => {
                    const mine = m.sender === uid;
                    const jitsi = isSafeJitsiUrl(m.body);
                    return (
                      <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                        <div
                          className={`max-w-[78%] rounded-lg px-3 py-1.5 text-xs ${
                            mine
                              ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                              : "border border-zinc-200 bg-white text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
                          }`}
                        >
                          {jitsi ? (
                            <a
                              className="inline-flex items-center gap-1.5 underline"
                              href={m.body}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <Video className="h-3.5 w-3.5" />
                              Join Jitsi video call
                            </a>
                          ) : (
                            m.body
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  className="flex-1 min-w-[200px] rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  value={text}
                  maxLength={2000}
                  placeholder="Write a message…"
                  aria-label="Message text"
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !sending && void send(text)}
                />
                <button
                  type="button"
                  disabled={sending || !text.trim()}
                  onClick={() => void send(text)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => void send(`https://meet.jit.si/allociq-${crypto.randomUUID()}`)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Video className="h-3.5 w-3.5" />
                  Send call link
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
