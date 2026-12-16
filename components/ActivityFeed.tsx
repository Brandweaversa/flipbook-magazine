"use client";

// Collaboration activity feed: a live list of everything the team did on
// this magazine (pages uploaded/replaced/removed, comments, resolutions,
// team changes). Updates in real time.

import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { ActivityRow } from "@/lib/types";

const DOT_COLORS: Record<string, string> = {
  uploaded: "#0e9f6e",
  replaced: "#d97706",
  removed_page: "#dc2626",
  created_book: "#4f46e5",
  link_added: "#0891b2",
  link_removed: "#67707f",
  commented: "#7c3aed",
  resolved: "#0e9f6e",
  reopened: "#d97706",
  assigned: "#4f46e5",
  removed_member: "#67707f",
};

function phraseFor(a: ActivityRow): string {
  const pg = a.page_number ? `page ${a.page_number}` : "";
  switch (a.action) {
    case "uploaded":
      return `added ${a.details || "new pages"}`;
    case "replaced":
      return `replaced the image on ${pg}`;
    case "removed_page":
      return `removed ${pg}`;
    case "created_book":
      return "created this magazine";
    case "link_added":
      return `added a clickable link on ${pg}`;
    case "link_removed":
      return `removed a link on ${pg}`;
    case "commented":
      return a.object_type === "discussion"
        ? "posted in the team discussion"
        : `commented on ${pg}`;
    case "resolved":
      return `resolved a comment on ${pg}`;
    case "reopened":
      return `reopened a comment on ${pg}`;
    case "assigned":
      return `joined the team as ${a.details || "a member"}`;
    case "removed_member":
      return "was removed from the team";
    default:
      return a.details || "made a change";
  }
}

interface Props {
  bookId: string;
  userId?: string | null;
  limit?: number;
}

export default function ActivityFeed({ bookId, userId, limit = 30 }: Props) {
  const [items, setItems] = useState<ActivityRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const chanRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!supabase || !bookId) return;
    const sb = supabase;
    let alive = true;

    (async () => {
      const { data } = await sb
        .from("activity_log")
        .select("*")
        .eq("book_id", bookId)
        .order("created_at", { ascending: false })
        .limit(limit);
      if (!alive) return;
      setItems((data as ActivityRow[]) || []);
      setLoaded(true);
    })();

    const ch = sb
      .channel(`book:${bookId}:activity`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "activity_log",
          filter: `book_id=eq.${bookId}`,
        },
        (payload: { new: ActivityRow }) =>
          setItems((cur) => [payload.new, ...cur].slice(0, limit))
      )
      .subscribe();
    chanRef.current = ch;

    return () => {
      alive = false;
      try {
        sb.removeChannel(ch);
      } catch {
        /* ignore */
      }
      chanRef.current = null;
    };
  }, [bookId, limit]);

  if (!userId) {
    return (
      <p className="muted small">Log in to see the team activity feed.</p>
    );
  }

  if (!loaded) {
    return <p className="muted small">Loading activity…</p>;
  }

  if (items.length === 0) {
    return <p className="muted small">No team activity yet.</p>;
  }

  return (
    <div>
      {items.map((a) => (
        <div key={a.id} className="activityItem">
          <span
            className="activityDot"
            style={{ background: DOT_COLORS[a.action] || "#67707f" }}
          />
          <span>
            <strong>{a.actor_name || "Someone"}</strong> {phraseFor(a)}
            <span className="muted small">
              {" "}
              · {new Date(a.created_at).toLocaleString()}
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}
