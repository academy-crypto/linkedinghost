import { useEffect, useState, useRef } from "react";
import { Bell, BellOff } from "lucide-react";
import { createClient } from "@supabase/supabase-js";
import { useAppStore, type Page } from "../lib/appState";

interface Notification {
  id: string;
  user_id: string;
  workspace_id: string | null;
  type: "welcome" | "billing_request_submitted" | "billing_request_decided";
  title: string;
  body: string;
  link_page: string | null;
  read_at: string | null;
  created_at: string;
}

export default function NotificationBell() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const store = useAppStore((s) => s.store);
  const user = useAppStore((s) => s.user);
  const workspace = useAppStore((s) => s.workspace);

  // Close panel when clicking outside
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  // Load notifications
  const loadNotifications = async () => {
    if (!user || !workspace) return;

    const c = createClient(
      import.meta.env.VITE_SUPABASE_URL || "",
      import.meta.env.VITE_SUPABASE_ANON_KEY || ""
    );

    const { data, error } = await c
      .from("user_notifications")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error) {
      console.error("[NotificationBell] Failed to load notifications:", error);
      return;
    }

    setNotifications(data || []);
    setUnreadCount((data || []).filter((n) => n.read_at === null).length);
  };

  useEffect(() => {
    if (user && workspace) {
      void loadNotifications();
    }
  }, [user, workspace, open]);

  // Realtime subscription
  useEffect(() => {
    if (!user) return;

    const c = createClient(
      import.meta.env.VITE_SUPABASE_URL || "",
      import.meta.env.VITE_SUPABASE_ANON_KEY || ""
    );

    const channel = c
      .channel("user_notifications")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_notifications",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          void loadNotifications();
        }
      )
      .subscribe();

    return () => {
      c.removeChannel(channel);
    };
  }, [user]);

  const markAsRead = async (notificationId: string) => {
    const c = createClient(
      import.meta.env.VITE_SUPABASE_URL || "",
      import.meta.env.VITE_SUPABASE_ANON_KEY || ""
    );

    const { error } = await c
      .from("user_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", notificationId);

    if (error) {
      console.error("[NotificationBell] Failed to mark notification as read:", error);
      return;
    }

    // Update local state
    setNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, read_at: new Date().toISOString() } : n))
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));
  };

  const handleClick = async (notification: Notification) => {
    await markAsRead(notification.id);
    if (notification.link_page) {
      const page = notification.link_page as Page;
      useAppStore.getState().setPage(page);
    }
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notificações (${unreadCount} não lidas)`}
        aria-expanded={open}
        className="p-2 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container-high transition-colors relative"
      >
        <Bell size={20} />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-primary text-surface font-bold text-[10px] flex items-center justify-center rounded-full">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          className="absolute right-0 top-full mt-2 w-80 max-h-96 overflow-y-auto rounded-xl border border-outline-variant/60 bg-surface-container shadow-2xl z-50"
          role="listbox"
          aria-label="Notificações"
        >
          {notifications.length === 0 ? (
            <div className="p-4 text-center text-outline text-sm">
              <BellOff size={24} className="mx-auto mb-2" />
              <p>Sem notificações</p>
            </div>
          ) : (
            <div className="divide-y divide-outline-variant/40">
              {notifications.map((notification) => (
                <button
                  key={notification.id}
                  type="button"
                  onClick={() => handleClick(notification)}
                  className={`w-full text-left p-3 hover:bg-surface-container-high transition-colors ${
                    notification.read_at === null ? "bg-surface-container-high/50" : ""
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <p className="font-sans text-sm font-medium text-on-surface truncate">
                        {notification.title}
                      </p>
                      <p className="font-sans text-xs text-on-surface-variant line-clamp-2">
                        {notification.body}
                      </p>
                      <p className="font-mono text-[10px] text-outline mt-1">
                        {new Date(notification.created_at).toLocaleDateString("pt-PT", {
                          day: "2-digit",
                          month: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                    {notification.read_at === null && (
                      <span className="w-2 h-2 bg-primary rounded-full shrink-0" />
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
