import { useCallback, useEffect, useState } from "react";
import { Bell, Check } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../lib/supabase";

type Notif = {
  id: string;
  kind: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
};

export function NotificationBell() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    if (!uid) return;
    try {
      const res = await api.listNotifications();
      setItems(res.notifications);
      setUnread(res.unread);
    } catch {
      // Optional before migration 0007
    }
  }, [uid]);

  useEffect(() => {
    if (!uid || !supabase) return;
    void load();
    const ch = supabase
      .channel(`notif-${uid}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${uid}` }, () => void load())
      .subscribe();
    return () => {
      void supabase?.removeChannel(ch);
    };
  }, [uid, load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!uid) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications (${unread} unread)`}
        className="relative inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-white p-1.5 text-zinc-700 hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
      >
        <Bell className="h-3.5 w-3.5" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div role="region" aria-label="Notifications panel" className="absolute right-0 mt-2 w-80 rounded-xl border border-zinc-200 bg-white p-3 shadow-lg dark:border-zinc-800 dark:bg-zinc-950 z-50">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="font-semibold">Notifications</span>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => void api.markAllNotificationsRead().then(load)}
                className="inline-flex items-center gap-1 text-[11px] underline text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
              >
                <Check className="h-3 w-3" /> Mark all read
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500">All caught up.</p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto text-xs">
              {items.map((n) => (
                <li
                  key={n.id}
                  className={`rounded-lg border p-2 ${n.read_at ? "border-zinc-100 opacity-75 dark:border-zinc-800" : "border-zinc-300 bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900"}`}
                >
                  <p className="font-medium">{n.title}</p>
                  {n.body && <p className="text-[11px] text-zinc-500">{n.body}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
