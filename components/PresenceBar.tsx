"use client";

// Live presence bar: shows small avatar chips for everyone currently viewing
// or working on this magazine, updated in real time. Logged-in people show
// their name colour + initials; anonymous visitors show as "Guest".
// A gold ring means that person is EDITING that page right now.

import { useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { colorFor, initialsOf, PresenceInfo, presenceChannelName } from "@/lib/collab";

interface Props {
  bookId: string;
  userId: string | null;
  email: string | null;
  displayName: string;
  status: string;
  currentPage: number;
  editingPage?: number | null;
  onSync?: (list: PresenceInfo[]) => void;
}

export default function PresenceBar({
  bookId,
  userId,
  email,
  displayName,
  status,
  currentPage,
  editingPage = null,
  onSync,
}: Props) {
  const [list, setList] = useState<PresenceInfo[]>([]);
  const chanRef = useRef<RealtimeChannel | null>(null);
  const joinedRef = useRef(false);

  // keep the latest values in refs so track() always sends fresh data
  const meRef = useRef({ userId, email, displayName, status });
  meRef.current = { userId, email, displayName, status };
  const pageRef = useRef(currentPage);
  pageRef.current = currentPage;
  const editRef = useRef(editingPage);
  editRef.current = editingPage;
  const onSyncRef = useRef(onSync);
  onSyncRef.current = onSync;

  function myPayload() {
    const me = meRef.current;
    return {
      user_id: me.userId,
      name: me.userId ? me.displayName || "Team member" : "Guest",
      email: me.email,
      page: pageRef.current || null,
      editing_page: editRef.current,
      status: me.userId ? me.status || "available" : "guest",
      color: me.userId ? colorFor(me.userId) : "#8a92a3",
    };
  }

  useEffect(() => {
    if (!supabase || !bookId) return;
    const sb = supabase;

    let key = userId || "";
    if (!key) {
      // anonymous visitors get a stable random id so each browser counts once
      let g = window.localStorage.getItem("fbGuestId");
      if (!g) {
        g = Math.random().toString(36).slice(2, 12);
        window.localStorage.setItem("fbGuestId", g);
      }
      key = "guest-" + g;
    }

    const chan = sb.channel(presenceChannelName(bookId), {
      config: { presence: { key } },
    });
    joinedRef.current = false;

    chan
      .on("presence", { event: "sync" }, () => {
        const state = chan.presenceState<PresenceInfo>();
        const seen = new Map<string, PresenceInfo>();
        for (const [, arr] of Object.entries(state)) {
          for (const s of arr) {
            const idKey = s.user_id || s.presence_ref || key;
            const info: PresenceInfo = {
              key: idKey,
              user_id: s.user_id || null,
              name: s.name || "Guest",
              email: s.email || null,
              page: s.page ?? null,
              editing_page: s.editing_page ?? null,
              status: s.status || "available",
              color: s.color || "#8a92a3",
            };
            const prev = seen.get(idKey);
            if (!prev || (info.user_id && !prev.user_id)) seen.set(idKey, info);
          }
        }
        const flat = Array.from(seen.values());
        setList(flat);
        onSyncRef.current?.(flat);
      })
      .subscribe((s: string) => {
        if (s === "SUBSCRIBED") {
          joinedRef.current = true;
          chan.track(myPayload());
        }
      });

    chanRef.current = chan;
    return () => {
      joinedRef.current = false;
      try {
        sb.removeChannel(chan);
      } catch {
        /* ignore */
      }
      chanRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, userId || "guest"]);

  // re-broadcast whenever my page / status / editing target changes
  useEffect(() => {
    if (joinedRef.current && chanRef.current) {
      chanRef.current.track(myPayload());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, editingPage, status, displayName, email]);

  const chips = list.slice(0, 6);
  const extra = list.length - chips.length;

  return (
    <span className="presenceWrap" title="Everyone viewing this magazine right now">
      {chips.map((v) => (
        <span
          key={v.key}
          className={
            "avatarDot" +
            (v.editing_page ? " editing" : "") +
            (v.status === "busy" ? " busy" : "") +
            (v.status === "away" ? " away" : "")
          }
          style={{ background: v.color }}
        >
          {initialsOf(v.name)}
        </span>
      ))}
      {extra > 0 && <span className="presenceCount">+{extra}</span>}
      <span className="presenceCount">
        {list.length} online
      </span>
    </span>
  );
}
