"use client";

// Team panel (Admin): assign registered people to this magazine with a role,
// change roles, remove them, and see everyone's availability.

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { MemberRow, ProfileRow } from "@/lib/types";
import {
  addMember,
  colorFor,
  getTeam,
  initialsOf,
  listProfiles,
  logActivity,
  notify,
  removeMember,
} from "@/lib/collab";
import { IconPlus, IconTrash } from "./icons";

const ROLES = ["owner", "editor", "reviewer", "viewer"];

interface Props {
  bookId: string;
  me: { id: string; name: string; email: string };
}

const ROLE_HINTS: Record<string, string> = {
  owner: "Full control of this magazine",
  editor: "Can upload, replace and edit pages",
  reviewer: "Reviews and comments",
  viewer: "Can see team areas",
};

export default function TeamPanel({ bookId, me }: Props) {
  const [team, setTeam] = useState<MemberRow[]>([]);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [addId, setAddId] = useState("");
  const [addRole, setAddRole] = useState("editor");
  const [busy, setBusy] = useState("");

  async function load() {
    if (!supabase || !bookId) return;
    const [t, p] = await Promise.all([getTeam(bookId), listProfiles()]);
    setTeam(t);
    setProfiles(p);
    setLoaded(true);
  }

  useEffect(() => {
    setLoaded(false);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  async function onAdd() {
    if (!addId) return;
    setBusy("Adding team member…");
    const prof = profiles.find((p) => p.id === addId);
    await addMember(bookId, addId, addRole);
    await logActivity(bookId, {
      actor_id: me.id,
      actor_name: me.name,
      action: "assigned",
      object_type: "member",
      details: addRole,
    });
    if (prof) {
      await notify([addId], {
        type: "assigned",
        book_id: bookId,
        book_title: "",
        slug: "",
        body: `You were added to a magazine team as ${addRole}.`,
        actor_id: me.id,
        actor_name: me.name,
      });
    }
    setAddId("");
    setBusy("");
    await load();
  }

  async function onRole(m: MemberRow, role: string) {
    setBusy("Updating role…");
    await addMember(bookId, m.user_id, role); // upsert = update role
    setBusy("");
    await load();
  }

  async function onRemove(m: MemberRow) {
    if (
      !confirm(
        `Remove ${m.display_name || m.email || "this member"} from the team?`
      )
    )
      return;
    setBusy("Removing…");
    await removeMember(bookId, m.user_id);
    await logActivity(bookId, {
      actor_id: me.id,
      actor_name: me.name,
      action: "removed_member",
      object_type: "member",
      details: m.display_name || m.email || "",
    });
    setBusy("");
    await load();
  }

  const candidates = profiles.filter(
    (p) => !team.some((m) => m.user_id === p.id)
  );

  return (
    <div className="panel" style={{ marginBottom: 16 }}>
      <h2>Team on this magazine</h2>
      <p className="muted small">
        Assign people (accounts created in Supabase) to this magazine, set their
        role, and see their availability. Teammates get a notification when
        pages change.
      </p>

      {!loaded && <p className="muted small">Loading team…</p>}

      {loaded && (
        <>
          {team.length === 0 && (
            <p className="muted small">No members assigned yet.</p>
          )}
          {team.map((m) => (
            <div key={m.user_id} className="memberRow">
              <span
                className="avatarDot sm"
                style={{ background: m.color || colorFor(m.user_id) }}
              >
                {initialsOf(m.display_name || m.email || "?")}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {m.display_name || "Member"}
                  {m.user_id === me.id && (
                    <span className="muted small"> (you)</span>
                  )}
                </div>
                <div className="muted small" style={{ overflowWrap: "anywhere" }}>
                  {m.email}
                </div>
              </div>
              <span
                className={"availTag " + (m.status || "available")}
                title="Availability"
              >
                {m.status || "available"}
              </span>
              <select
                className="roleSelect"
                value={m.role}
                onChange={(e) => onRole(m, e.target.value)}
                title={ROLE_HINTS[m.role]}
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button
                className="btn btnTiny btnDanger"
                title={`Remove ${m.display_name || m.email || "this member"}`}
                onClick={() => onRemove(m)}
              >
                <IconTrash size={13} />
                <span className="hideSm">Remove</span>
              </button>
            </div>
          ))}

          <div style={{ marginTop: 12 }}>
            <label>Add a team member</label>
            {candidates.length === 0 ? (
              <p className="muted small">
                Everyone with an account is already on the team (or there are no
                other accounts yet). Create accounts in Supabase &gt;
                Authentication &gt; Users first.
              </p>
            ) : (
              <>
                <select
                  className="iosSelect wFull"
                  value={addId}
                  onChange={(e) => setAddId(e.target.value)}
                >
                  <option value="">Choose a person…</option>
                  {candidates.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.display_name || p.email} ({p.email})
                    </option>
                  ))}
                </select>
                <label>Role</label>
                <select
                  className="iosSelect wFull"
                  value={addRole}
                  onChange={(e) => setAddRole(e.target.value)}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r} — {ROLE_HINTS[r]}
                    </option>
                  ))}
                </select>
                <div className="popupActions">
                  <button
                    className="btn btnPrimary btnSmall"
                    disabled={!addId || Boolean(busy)}
                    onClick={onAdd}
                  >
                    <IconPlus />
                    Add to team
                  </button>
                </div>
              </>
            )}
          </div>

          {busy && <div className="progressLine">{busy}</div>}
        </>
      )}
    </div>
  );
}
