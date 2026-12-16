"use client";

// Notification bell: shows a live count of unread notifications for the
// logged-in person (mentions, replies, resolved comments, page changes,
// team assignments) and lets them open each one.

import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { NotificationRow } from "@/lib/types";

export default function NotificationBell({ userId }: { userId: string }) {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [open, setOpen] = useState(false);
  const chanRef = useRef<RealtimeChannel | null>(null);

  async function load() {
    if (!supabase || !userId) return;
    const { data } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30);
    setItems((data as NotificationRow[]) || []);
  }

  useEffect(() => {
    if (!supabase || !userId) return;
    const sb = supabase;
    load();
    const ch = sb
      .channel(`user:${userId}:notifications`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${userId}`,
        },
        (payload: { new: NotificationRow }) =>
          setItems((cur) => [payload.new, ...cur].slice(0, 30))
      )
      .subscribe();
    chanRef.current = ch;
    return () => {
      try {
        sb.removeChannel(ch);
      } catch {
        /* ignore */
      }
      chanRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const unread = items.filter((i) => !i.read).length;

  async function markAllRead() {
    if (!supabase) return;
    setItems((cur) => cur.map((i) => ({ ...i, read: true })));
    await supabase
      .from("notifications")
      .update({ read: true })
      .eq("user_id", userId)
      .eq("read", false);
  }

  async function openItem(n: NotificationRow) {
    if (!supabase) return;
    if (!n.read) {
      setItems((cur) => cur.map((i) => (i.id === n.id ? { ...i, read: true } : i)));
      await supabase.from("notifications").update({ read: true }).eq("id", n.id);
    }
    setOpen(false);
    if (n.link) window.location.href = n.link;
  }

  return (
    <span className="bellWrap">
      <button
        className="btn bellBtn"
        onClick={() => setOpen(!open)}
        title="Notifications"
        aria-label="Notifications"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {unread > 0 && <span className="bellBadge">{unread > 9 ? "9+" : unread}</span>}
      </button>

      {open && (
        <>
          <div className="bellBack" onClick={() => setOpen(false)} />
          <div className="notifMenu">
            <div className="notifHead">
              <strong>Notifications</strong>
              {unread > 0 && (
                <button className="btn btnTiny" onClick={markAllRead}>
                  Mark all read
                </button>
              )}
            </div>
            {items.length === 0 && (
              <p className="muted small" style={{ padding: "10px" }}>
                Nothing yet. You will see mentions, replies and page changes here.
              </p>
            )}
            {items.map((n) => (
              <div
                key={n.id}
                className={"notifItem" + (n.read ? "" : " unread")}
                onClick={() => openItem(n)}
              >
                <div className="notifMeta">
                  {n.type === "mention"
                    ? "Mention"
                    : n.type === "reply"
                      ? "Reply"
                      : n.type === "resolved"
                        ? "Resolved"
                        : n.type === "assigned"
                          ? "Team"
                          : "Update"}
                  {" · "}
                  {new Date(n.created_at).toLocaleString()}
                </div>
                <div>
                  {n.actor_name ? <strong>{n.actor_name}: </strong> : null}
                  {n.body}
                </div>
                {n.page_number ? (
                  <div className="muted small">{n.book_title} · page {n.page_number}</div>
                ) : n.book_title ? (
                  <div className="muted small">{n.book_title}</div>
                ) : null}
              </div>
            ))}
          </div>
        </>
      )}
    </span>
  );
}
