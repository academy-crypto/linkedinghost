import { useEffect, useState, useRef } from "react";
import { AlertTriangle, Bell, BellOff } from "lucide-react";
import { getSupabaseClient } from "../lib/authService";
import { useAppStore, type Page } from "../lib/appState";

const LINKEDIN_EXPIRY_WARN_DAYS = 14;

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
  const [expiryDismissed, setExpiryDismissed] = useState(false);
  const [bellError, setBellError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const user = useAppStore((s) => s.user);
  const workspace = useAppStore((s) => s.workspace);
  const linkedInStatus = useAppStore((s) => s.linkedInStatus);
  const linkedInExpiresAt = useAppStore((s) => s.linkedInExpiresAt);
  const setPage = useAppStore((s) => s.setPage);
  const setSettingsTargetTab = useAppStore((s) => s.setSettingsTargetTab);

  useEffect(() => {
    setExpiryDismissed(false);
  }, [workspace?.id, linkedInStatus, linkedInExpiresAt]);

  const expiryDaysRemaining = (() => {
    if (!linkedInExpiresAt) return null;
    const ms = Date.parse(linkedInExpiresAt);
    if (Number.isNaN(ms)) return null;
    return Math.ceil((ms - Date.now()) / 86_400_000);
  })();

  const hasLinkedInExpiryAlert =
    linkedInStatus === "expired" ||
    (linkedInStatus === "connected" &&
      expiryDaysRemaining !== null &&
      expiryDaysRemaining <= LINKEDIN_EXPIRY_WARN_DAYS);

  const totalUnread = unreadCount + (hasLinkedInExpiryAlert && !expiryDismissed ? 1 : 0);

  // Close panel when clicking outside or pressing Escape
  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  // Load notifications
  const loadNotifications = async () => {
    if (!user || !workspace) return;

    const c = getSupabaseClient();
    if (!c) return;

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

    const c = getSupabaseClient();
    if (!c) return;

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
    const c = getSupabaseClient();
    if (!c) return;

    const { error } = await c
      .from("user_notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("id", notificationId);

    if (error) {
      console.error("[NotificationBell] Failed to mark notification as read:", error);
      setBellError("Não foi possível marcar a notificação como lida.");
      return;
    }
    setBellError(null);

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
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notificações (${totalUnread} não lidas)`}
        aria-expanded={open}
        className="p-2 rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high transition-colors relative"
      >
        <Bell size={20} />
        {totalUnread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-primary text-primary-foreground font-bold text-xs leading-none flex items-center justify-center rounded-full">
            {totalUnread > 9 ? "9+" : totalUnread}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute bottom-full right-0 lg:left-0 lg:right-auto mb-2 w-60 lg:w-80 max-w-[calc(100vw-2rem)] max-h-96 overflow-y-auto rounded-xl border border-outline-variant bg-surface-container shadow-lg z-50"
          role="region"
          aria-label="Notificações"
        >
          {bellError && (
            <div role="alert" className="border-b border-error/30 bg-error/10 px-3 py-2 text-xs text-error">
              {bellError}
            </div>
          )}
          {notifications.length === 0 && !hasLinkedInExpiryAlert ? (
            <div className="p-4 text-center text-on-surface-variant text-sm">
              <BellOff size={24} className="mx-auto mb-2" aria-hidden="true" />
              <p>Sem notificações</p>
            </div>
          ) : (
            <ul className="divide-y divide-outline-variant/40">
              {hasLinkedInExpiryAlert && (
                <li data-testid="linkedin-expiry-notification">
                  <button
                    type="button"
                    onClick={() => {
                      setExpiryDismissed(true);
                      setSettingsTargetTab("channels");
                      setPage("settings");
                      setOpen(false);
                    }}
                    className={`w-full text-left p-3 hover:bg-surface-container-high transition-colors ${
                      !expiryDismissed ? "bg-warning/10" : ""
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle size={16} className="text-warning shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="flex-1 min-w-0">
                        <p className="font-sans text-sm font-semibold text-on-surface">
                          {linkedInStatus === "expired" || (expiryDaysRemaining !== null && expiryDaysRemaining <= 0)
                            ? "Ligação LinkedIn expirada"
                            : `Ligação LinkedIn expira em ${expiryDaysRemaining}d`}
                        </p>
                        <p className="font-sans text-xs text-on-surface-variant mt-0.5">
                          Clica para abrir Canais de Publicação e renovar a autorização (validade de 60 dias).
                        </p>
                      </div>
                      {!expiryDismissed && (
                        <span className="w-2 h-2 bg-warning rounded-full shrink-0 mt-1.5" aria-label="Não lida" />
                      )}
                    </div>
                  </button>
                </li>
              )}
              {notifications.map((notification) => (
                <li key={notification.id}>
                  <button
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
                        <p
                          className="font-sans text-xs text-on-surface-variant line-clamp-4"
                          title={notification.body}
                        >
                          {notification.body}
                        </p>
                        <p className="font-mono text-xs text-on-surface-variant mt-1">
                          {new Date(notification.created_at).toLocaleDateString("pt-PT", {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                      {notification.read_at === null && (
                        <span className="w-2 h-2 bg-primary rounded-full shrink-0 mt-1.5" aria-label="Não lida" />
                      )}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
