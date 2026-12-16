"use client";

// Collaboration helpers: team profiles, magazine membership, @mentions,
// notifications, the activity feed and the realtime presence naming.

import { supabase } from "@/lib/supabase";
import { MemberRow, ProfileRow } from "@/lib/types";

export const AVATAR_COLORS = [
  "#4f46e5",
  "#0e9f6e",
  "#d97706",
  "#dc2626",
  "#0891b2",
  "#7c3aed",
  "#db2777",
  "#65a30d",
];

export interface PresenceInfo {
  key: string;
  user_id: string | null;
  name: string;
  email: string | null;
  page: number | null;
  editing_page: number | null;
  status: string;
  color: string;
}

export function colorFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export function initialsOf(name: string): string {
  const parts = (name || "?").trim().split(/[\s._-]+/).filter(Boolean);
  const a = parts[0]?.[0] || "?";
  const b = parts[1]?.[0] || parts[0]?.[1] || "";
  return (a + b).toUpperCase();
}

export function prettyNameFromEmail(email: string): string {
  const local = (email || "friend").split("@")[0] || "friend";
  const words = local.split(/[._-]+/).filter(Boolean);
  const nice = words
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
  return nice.slice(0, 24) || "Friend";
}

export function snippet(s: string, n = 80): string {
  const s2 = (s || "").replace(/\s+/g, " ").trim();
  return s2.length > n ? s2.slice(0, n - 1) + "..." : s2;
}

// ---------- profiles ----------

export async function ensureProfile(
  userId: string,
  email: string | null
): Promise<ProfileRow | null> {
  if (!supabase || !userId) return null;
  const name = prettyNameFromEmail(email || "friend");
  await supabase
    .from("profiles")
    .upsert(
      { id: userId, email: email || "", display_name: name },
      { onConflict: "id", ignoreDuplicates: true }
    );
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .maybeSingle();
  const row = (data as ProfileRow) || null;
  if (row && !row.color) {
    const color = colorFor(userId);
    await supabase.from("profiles").update({ color }).eq("id", userId);
    row.color = color;
  }
  return row;
}

export async function updateStatus(userId: string, status: string) {
  if (!supabase || !userId) return;
  await supabase.from("profiles").update({ status }).eq("id", userId);
}

export async function listProfiles(): Promise<ProfileRow[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from("profiles")
    .select("*")
    .order("display_name");
  return (data as ProfileRow[]) || [];
}

// ---------- magazine membership ----------

export async function getTeam(bookId: string): Promise<MemberRow[]> {
  if (!supabase || !bookId) return [];
  const [{ data: mem }, { data: prof }] = await Promise.all([
    supabase
      .from("magazine_members")
      .select("*")
      .eq("book_id", bookId)
      .order("created_at"),
    supabase.from("profiles").select("id, email, display_name, color, status"),
  ]);
  const pmap = new Map<string, ProfileRow>();
  ((prof as ProfileRow[]) || []).forEach((p) => pmap.set(p.id, p));
  return ((mem as MemberRow[]) || []).map((m) => {
    const p = pmap.get(m.user_id);
    return {
      ...m,
      display_name: p?.display_name || null,
      email: p?.email || null,
      color: p?.color || null,
      status: p?.status || null,
    };
  });
}

export async function addMember(
  bookId: string,
  userId: string,
  role: string
) {
  if (!supabase || !bookId || !userId) return;
  await supabase
    .from("magazine_members")
    .upsert(
      { book_id: bookId, user_id: userId, role },
      { onConflict: "book_id,user_id" }
    );
}

export async function removeMember(bookId: string, userId: string) {
  if (!supabase || !bookId || !userId) return;
  await supabase
    .from("magazine_members")
    .delete()
    .eq("book_id", bookId)
    .eq("user_id", userId);
}

// ---------- @mentions ----------

function mentionCandidates(team: MemberRow[]): string[] {
  const set: string[] = [];
  for (const m of team) {
    if (m.display_name) set.push(m.display_name);
    if (m.email) set.push(m.email.split("@")[0]);
  }
  return Array.from(new Set(set)).filter(Boolean).sort(
    (a, b) => b.length - a.length // longest first so "Ana Lee" beats "Ana"
  );
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseMentions(body: string, team: MemberRow[]): string[] {
  if (!body || team.length === 0) return [];
  const lower = body.toLowerCase();
  const ids: string[] = [];
  for (const m of team) {
    const cands = [
      m.display_name || "",
      m.email ? m.email.split("@")[0] : "",
    ].filter(Boolean);
    if (cands.some((c) => lower.includes("@" + c.toLowerCase()))) {
      ids.push(m.user_id);
    }
  }
  return Array.from(new Set(ids));
}

export function renderSegments(
  body: string,
  team: MemberRow[]
): Array<{ t: string; m: boolean }> {
  if (!body) return [];
  const raw = mentionCandidates(team).map((c) => "@" + c);
  // No mentionable people: return the body as one plain segment (an empty
  // regex here would split the text into single characters).
  if (raw.length === 0) return [{ t: body, m: false }];
  const escaped = raw.map(escapeRegExp);
  const re = new RegExp(`(${escaped.join("|")})`, "gi");
  return body
    .split(re)
    .filter((p) => p !== "")
    .map((p) => ({
      t: p,
      m: raw.some((c) => p.toLowerCase() === c.toLowerCase()),
    }));
}

// ---------- notifications ----------

export interface NotifyPayload {
  type: string;
  book_id: string;
  book_title: string;
  slug: string;
  page_number?: number | null;
  body?: string;
  link?: string;
  actor_id?: string | null;
  actor_name?: string | null;
}

export async function notify(userIds: string[], n: NotifyPayload) {
  if (!supabase || userIds.length === 0) return;
  const rows = userIds.map((uid) => ({
    user_id: uid,
    type: n.type,
    book_id: n.book_id,
    book_title: n.book_title,
    slug: n.slug,
    page_number: n.page_number ?? null,
    body: n.body || "",
    link: n.link || null,
    actor_id: n.actor_id ?? null,
    actor_name: n.actor_name ?? null,
    read: false,
  }));
  try {
    await supabase.from("notifications").insert(rows);
  } catch {
    /* notifications are best-effort */
  }
}

export async function notifyMembers(
  bookId: string,
  exceptUserId: string | null,
  n: NotifyPayload
) {
  const team = await getTeam(bookId);
  const ids = team
    .map((m) => m.user_id)
    .filter((uid) => uid && uid !== exceptUserId) as string[];
  await notify(ids, n);
}

// ---------- activity feed ----------

export interface ActivityPayload {
  actor_id?: string | null;
  actor_name?: string | null;
  action: string;
  object_type: string;
  page_number?: number | null;
  details?: string | null;
}

export async function logActivity(bookId: string, a: ActivityPayload) {
  if (!supabase || !bookId) return;
  try {
    await supabase.from("activity_log").insert({
      book_id: bookId,
      actor_id: a.actor_id ?? null,
      actor_name: a.actor_name ?? null,
      action: a.action,
      object_type: a.object_type,
      page_number: a.page_number ?? null,
      details: a.details ?? null,
    });
  } catch {
    /* activity logging is best-effort */
  }
}

// ---------- realtime presence ----------

export function presenceChannelName(bookId: string): string {
  return `book:${bookId}:presence`;
}
