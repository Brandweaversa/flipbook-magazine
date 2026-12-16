"use client";

// Team panel drawer for the reader: page comments, the internal team
// discussion (magazine-wide), and the live activity feed.
// Features: threaded replies, @mention autocomplete, resolve/reopen,
// reference image attachments, and live updates (the Reader refreshes
// comments through a realtime subscription).

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { CommentRow, MemberRow } from "@/lib/types";
import {
  colorFor,
  getTeam,
  initialsOf,
  logActivity,
  notify,
  parseMentions,
  renderSegments,
  snippet,
} from "@/lib/collab";
import { shrinkImage } from "@/lib/image";
import ActivityFeed from "./ActivityFeed";
import {
  IconCheck,
  IconClose,
  IconExternal,
  IconPaperclip,
  IconReply,
  IconSend,
  IconTarget,
  IconTrash,
} from "./icons";

interface Props {
  slug: string;
  bookId: string;
  bookTitle: string;
  comments: CommentRow[];
  refresh: () => Promise<void>;
  userId: string | null;
  userEmail: string | null;
  displayName: string;
  viewPages: number[];
  pageCount?: number;
  // Set when a comment pin is clicked on a page: the panel scrolls to that
  // comment and blinks it. nonce makes repeat clicks re-trigger.
  focus?: { commentId: string; nonce: number } | null;
  // Jump from a comment in the panel to its page in the flipbook.
  onGoToPage?: (page: number, commentId: string) => void;
  // A screenshot captured from the reader (camera button): opens the
  // composer with it already attached. nonce makes repeat shots re-trigger.
  pendingShot?: { path: string; nonce: number } | null;
  onClose: () => void;
}

type Tab = "page" | "discussion" | "activity";

function attUrl(path: string): string {
  if (!supabase) return "";
  return supabase.storage.from("comment-attachments").getPublicUrl(path).data.publicUrl;
}

export default function CommentsPanel({
  slug,
  bookId,
  bookTitle,
  comments,
  refresh,
  userId,
  userEmail,
  displayName,
  viewPages,
  pageCount,
  focus = null,
  onGoToPage,
  pendingShot = null,
  onClose,
}: Props) {
  const [tab, setTab] = useState<Tab>("page");
  const [team, setTeam] = useState<MemberRow[]>([]);
  const [draft, setDraft] = useState("");
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [attachPath, setAttachPath] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<CommentRow | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [replyMention, setReplyMention] = useState<string | null>(null);
  const [replyAttach, setReplyAttach] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const myName = displayName || (userEmail || "Someone").split("@")[0];

  // A screenshot taken with the camera button arrives pre-uploaded: put it
  // in the composer's attach slot and make sure the page tab (with the
  // composer) is showing.
  useEffect(() => {
    if (pendingShot) {
      setAttachPath(pendingShot.path);
      setTab("page");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingShot?.nonce]);

  // who can be @mentioned here
  useEffect(() => {
    let alive = true;
    getTeam(bookId).then((t) => {
      if (alive) setTeam(t);
    });
    return () => {
      alive = false;
    };
  }, [bookId]);

  const topLevel = useMemo(
    () => comments.filter((c) => !c.parent_id),
    [comments]
  );
  const replyMap = useMemo(() => {
    const m = new Map<string, CommentRow[]>();
    comments.forEach((c) => {
      if (c.parent_id) {
        const a = m.get(c.parent_id) || [];
        a.push(c);
        m.set(c.parent_id, a);
      }
    });
    m.forEach((arr) => arr.sort((x, y) => (x.created_at < y.created_at ? -1 : 1)));
    return m;
  }, [comments]);

  const threads = useMemo(() => {
    const base =
      tab === "discussion"
        ? topLevel.filter((c) => c.page_number === null)
        : topLevel.filter(
            (c) =>
              c.page_number !== null &&
              (viewPages.length === 0 || viewPages.includes(c.page_number))
          );
    return base.sort((x, y) => (x.created_at < y.created_at ? -1 : 1));
  }, [topLevel, tab, viewPages]);

  // Live counts for the tab badges (thread + its replies), so the numbers
  // change the moment teammates comment or reply.
  const tabCounts = useMemo(() => {
    const withReplies = (list: CommentRow[]): number =>
      list.reduce((n, c) => n + 1 + (replyMap.get(c.id)?.length || 0), 0);
    return {
      page: withReplies(
        topLevel.filter(
          (c) =>
            c.page_number !== null &&
            (viewPages.length === 0 || viewPages.includes(c.page_number))
        )
      ),
      discussion: withReplies(topLevel.filter((c) => c.page_number === null)),
    };
  }, [topLevel, replyMap, viewPages]);

  // A pin was clicked on a page: switch to the page tab, scroll the thread
  // into view and blink it so the reader sees who commented.
  useEffect(() => {
    if (!focus) return;
    setTab("page");
    setReplyTo(null);
    const t = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>(
        `.thread[data-comment-id="${focus.commentId}"]`
      );
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("threadBlink");
      void el.offsetWidth; // restart the CSS animation
      el.classList.add("threadBlink");
      window.setTimeout(() => el.classList.remove("threadBlink"), 2800);
    }, 180);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.commentId, focus?.nonce]);

  // ---------- mention autocomplete ----------
  function onDraftChange(v: string) {
    setDraft(v);
    const m = /@([\w.-]*)$/.exec(v);
    setMentionQuery(m ? m[1] : null);
  }
  function onReplyChange(v: string) {
    setReplyDraft(v);
    const m = /@([\w.-]*)$/.exec(v);
    setReplyMention(m ? m[1] : null);
  }
  function pickMainMention(m: MemberRow) {
    const name = m.display_name || (m.email || "team").split("@")[0];
    setDraft(draft.replace(/@([\w.-]*)$/, `@${name} `));
    setMentionQuery(null);
  }
  function pickReplyMention(m: MemberRow) {
    const name = m.display_name || (m.email || "team").split("@")[0];
    setReplyDraft(replyDraft.replace(/@([\w.-]*)$/, `@${name} `));
    setReplyMention(null);
  }

  function mentionMenuFor(query: string, pick: (m: MemberRow) => void) {
    const q = query.toLowerCase();
    const matches = team
      .filter(
        (m) =>
          (m.display_name || "").toLowerCase().includes(q) ||
          (m.email || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
    if (matches.length === 0) return null;
    return (
      <div className="mentionMenu">
        {matches.map((m) => (
          <div key={m.user_id} className="mentionOpt" onClick={() => pick(m)}>
            <span
              className="avatarDot sm"
              style={{ background: m.color || colorFor(m.user_id) }}
            >
              {initialsOf(m.display_name || m.email || "?")}
            </span>{" "}
            {m.display_name || m.email}
            <span className="muted small"> · {m.role}</span>
          </div>
        ))}
      </div>
    );
  }

  // ---------- attachments ----------
  async function pickMainAttach(e: React.ChangeEvent<HTMLInputElement>) {
    await uploadAttach(e, setAttachPath);
  }
  async function pickReplyAttach(e: React.ChangeEvent<HTMLInputElement>) {
    await uploadAttach(e, setReplyAttach);
  }
  async function uploadAttach(
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (p: string | null) => void
  ) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f || !supabase || !userId) return;
    setErr("");
    setBusy(true);
    try {
      const shrunk = await shrinkImage(f, 1200, 0.85);
      const safe = shrunk.name.replace(/[^\w.\-]+/g, "-");
      const path = `${bookId}/${Date.now()}-ref-${Math.random()
        .toString(36)
        .slice(2, 8)}-${safe}`;
      const { error } = await supabase.storage
        .from("comment-attachments")
        .upload(path, shrunk, { cacheControl: "31536000", upsert: false });
      if (error) {
        setErr("Could not upload the image: " + error.message);
      } else {
        setter(path);
      }
    } catch {
      setErr("Could not read that image file.");
    }
    setBusy(false);
  }

  // ---------- posting ----------
  async function postMain() {
    await postComment({ body: draft, parentId: null, attach: attachPath });
  }
  async function postReplyFor(t: CommentRow) {
    await postComment({ body: replyDraft, parentId: t.id, attach: replyAttach, parent: t });
  }

  async function postComment(opts: {
    body: string;
    parentId: string | null;
    attach: string | null;
    parent?: CommentRow;
  }) {
    if (!supabase || !userId) return;
    const body = opts.body.trim();
    if (!body) return;
    const isDiscussion = tab === "discussion";
    const page = isDiscussion ? null : viewPages[0] || 1;
    setErr("");
    setBusy(true);
    const mentioned = parseMentions(body, team);
    const { error } = await supabase.from("comments").insert({
      book_id: bookId,
      page_number: page,
      user_id: userId,
      email: userEmail,
      body,
      parent_id: opts.parentId,
      mentions: mentioned,
      attachment_path: opts.attach,
    });
    setBusy(false);
    if (error) {
      setErr("Could not post: " + error.message);
      return;
    }
    setDraft("");
    setReplyDraft("");
    setReplyTo(null);
    setAttachPath(null);
    setReplyAttach(null);
    setMentionQuery(null);
    setReplyMention(null);
    await refresh();

    // notifications (best-effort)
    const link = `/read/${slug}${page ? `?page=${page}` : ""}`;
    if (opts.parent && opts.parent.user_id && opts.parent.user_id !== userId) {
      await notify([opts.parent.user_id], {
        type: "reply",
        actor_id: userId,
        actor_name: myName,
        book_id: bookId,
        book_title: bookTitle,
        slug,
        page_number: page,
        body: `${myName} replied: ${snippet(body)}`,
        link,
      });
    }
    const others = mentioned.filter((u) => u !== userId);
    if (others.length) {
      await notify(others, {
        type: "mention",
        actor_id: userId,
        actor_name: myName,
        book_id: bookId,
        book_title: bookTitle,
        slug,
        page_number: page,
        body: `${myName} mentioned you: ${snippet(body)}`,
        link,
      });
    }
    await logActivity(bookId, {
      actor_id: userId,
      actor_name: myName,
      action: "commented",
      object_type: isDiscussion ? "discussion" : "page",
      page_number: page,
    });
  }

  async function toggleResolve(c: CommentRow) {
    if (!supabase || !userId) return;
    const next = !c.resolved;
    await supabase
      .from("comments")
      .update({
        resolved: next,
        resolved_at: next ? new Date().toISOString() : null,
        resolved_by: next ? userId : null,
      })
      .eq("id", c.id);
    await refresh();
    await logActivity(bookId, {
      actor_id: userId,
      actor_name: myName,
      action: next ? "resolved" : "reopened",
      object_type: "comment",
      page_number: c.page_number,
    });
    if (next && c.user_id && c.user_id !== userId) {
      await notify([c.user_id], {
        type: "resolved",
        actor_id: userId,
        actor_name: myName,
        book_id: bookId,
        book_title: bookTitle,
        slug,
        page_number: c.page_number,
        body: `${myName} resolved your comment: ${snippet(c.body, 60)}`,
        link: `/read/${slug}${c.page_number ? `?page=${c.page_number}` : ""}`,
      });
    }
  }

  async function del(id: string) {
    if (!supabase) return;
    await supabase.from("comments").delete().eq("id", id);
    await refresh();
  }

  // Turn pasted links (https://… or www.…) into clickable links that open
  // in a new tab, so teammates can share references right in a comment.
  function linkify(text: string): ReactNode[] {
    const re = /(https?:\/\/[^\s<>"')\]]+|www\.[^\s<>"')\]]+)/gi;
    const out: ReactNode[] = [];
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const raw = m[0];
      const href = raw.startsWith("www.") ? `https://${raw}` : raw;
      out.push(
        <a
          key={`${m.index}-${raw}`}
          className="bodyLink"
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          title="Open in a new tab"
        >
          {raw}
          <IconExternal size={11} />
        </a>
      );
      last = m.index + raw.length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  function renderBody(body: string) {
    const segs = renderSegments(body, team);
    return segs.map((s, i) =>
      s.m ? (
        <span key={i} className="mentionTag">
          {s.t}
        </span>
      ) : (
        <span key={i}>{linkify(s.t)}</span>
      )
    );
  }

  function threadView(t: CommentRow) {
    const replies = replyMap.get(t.id) || [];
    const author = t.email || "Anonymous";
    return (
      <div
        key={t.id}
        data-comment-id={t.id}
        className={"thread" + (t.resolved ? " resolved" : "")}
      >
        <div className="commentMeta">
          <span
            className="avatarDot sm"
            style={{ background: colorFor(t.user_id) }}
          >
            {initialsOf(author)}
          </span>{" "}
          <strong>{author}</strong>
          {t.page_number ? (
            <button
              className="pageJump"
              title="Go to this page and highlight the comment"
              onClick={() => {
                if (t.page_number) onGoToPage?.(t.page_number, t.id);
              }}
            >
              page {t.page_number}
            </button>
          ) : (
            <span> · discussion</span>
          )}
          {" · "}
          {new Date(t.created_at).toLocaleString()}
          {t.resolved && <span className="resolvedBadge">Resolved</span>}
        </div>
        <div className="threadBody">{renderBody(t.body)}</div>
        {t.attachment_path && (
          <a href={attUrl(t.attachment_path)} target="_blank" rel="noopener noreferrer">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="attachThumb"
              src={attUrl(t.attachment_path)}
              alt="Reference image"
            />
          </a>
        )}
        <div className="popupActions">
          {userId && (
            <button
              className="btn btnTiny"
              onClick={() => {
                setReplyTo(replyTo?.id === t.id ? null : t);
                setReplyDraft("");
                setReplyAttach(null);
              }}
            >
              <IconReply size={13} />
              Reply
            </button>
          )}
          {userId && (
            <button className="btn btnTiny" onClick={() => toggleResolve(t)}>
              <IconCheck size={13} />
              {t.resolved ? "Reopen" : "Resolve"}
            </button>
          )}
          {Boolean(t.page_number) && onGoToPage && (
            <button
              className="btn btnTiny"
              title="Flip to this page and blink the comment pin"
              onClick={() => {
                if (t.page_number) onGoToPage(t.page_number, t.id);
              }}
            >
              <IconTarget size={13} />
              <span className="hideSm">Show on page</span>
            </button>
          )}
          {userId === t.user_id && (
            <button
              className="btn btnTiny btnDanger"
              title="Delete this comment"
              onClick={() => del(t.id)}
            >
              <IconTrash size={13} />
              <span className="hideSm">Delete</span>
            </button>
          )}
        </div>

        {replies.map((r) => (
          <div key={r.id} className="replyItem">
            <div className="commentMeta">
              <strong>{r.email || "Anonymous"}</strong> ·{" "}
              {new Date(r.created_at).toLocaleString()}
            </div>
            <div className="threadBody">{renderBody(r.body)}</div>
            {r.attachment_path && (
              <a href={attUrl(r.attachment_path)} target="_blank" rel="noopener noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  className="attachThumb"
                  src={attUrl(r.attachment_path)}
                  alt="Reference image"
                />
              </a>
            )}
            {userId === r.user_id && (
              <button className="btn btnTiny btnDanger" onClick={() => del(r.id)}>
                Delete
              </button>
            )}
          </div>
        ))}

        {replyTo?.id === t.id && (
          <div style={{ marginTop: 8 }}>
            <textarea
              rows={2}
              value={replyDraft}
              onChange={(e) => onReplyChange(e.target.value)}
              placeholder={`Reply to ${author}… type @ to mention, paste a link to share`}
              autoFocus
            />
            {replyMention !== null && mentionMenuFor(replyMention, pickReplyMention)}
            <div className="popupActions">
              <label className="btn btnTiny" title="Attach a reference image">
                <input
                  type="file"
                  accept="image/*"
                  style={{ display: "none" }}
                  onChange={pickReplyAttach}
                />
                <span style={{ pointerEvents: "none" }}>
                  <IconPaperclip size={13} />
                </span>
              </label>
              {replyAttach && (
                <span className="attachChip" title="Image attached">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={attUrl(replyAttach)} alt="Attached" />
                  <button
                    className="attachRemove"
                    title="Remove image"
                    onClick={() => setReplyAttach(null)}
                  >
                    <IconClose size={9} />
                  </button>
                </span>
              )}
              <button
                className="btn btnTiny btnPrimary"
                disabled={busy || !replyDraft.trim()}
                onClick={() => postReplyFor(t)}
              >
                <IconSend size={13} />
                Reply
              </button>
              <button
                className="btn btnTiny"
                onClick={() => {
                  setReplyTo(null);
                  setReplyAttach(null);
                }}
              >
                <IconClose size={13} />
                <span className="hideSm">Cancel</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  const newPage = viewPages[0] || 1;
  const spreadLabel =
    viewPages.length > 1
      ? `Pages ${viewPages.join("–")}`
      : `Page ${newPage}`;
  const spreadSuffix = pageCount ? ` of ${pageCount}` : "";

  return (
    <>
      <div className="drawerBack" onClick={onClose} />
      <aside className="drawer">
        <div className="sheetGrabber" aria-hidden="true" />
        <div className="drawerHead">
          <div>
            <strong>{bookTitle}</strong>
            <div className="muted small">
              <span className="headPageChip">{spreadLabel}{spreadSuffix}</span>
              <span className="hideSm"> · Team comments &amp; activity</span>
            </div>
          </div>
          <button className="btn btnSmall" onClick={onClose}>
            Done
          </button>
        </div>
        <div className="drawerTabs">
          <button
            className={"drawerTab" + (tab === "page" ? " active" : "")}
            onClick={() => setTab("page")}
          >
            This page
            {tabCounts.page > 0 && (
              <span className="tabBadge">{tabCounts.page}</span>
            )}
          </button>
          <button
            className={"drawerTab" + (tab === "discussion" ? " active" : "")}
            onClick={() => setTab("discussion")}
          >
            Discussion
            {tabCounts.discussion > 0 && (
              <span className="tabBadge">{tabCounts.discussion}</span>
            )}
          </button>
          <button
            className={"drawerTab" + (tab === "activity" ? " active" : "")}
            onClick={() => setTab("activity")}
          >
            Activity
          </button>
        </div>
        <div className="drawerBody">
          {tab === "activity" ? (
            <ActivityFeed bookId={bookId} userId={userId} />
          ) : (
            <>
              {threads.length === 0 && (
                <p className="muted small">
                  {tab === "discussion"
                    ? userId
                      ? "No discussion posts yet. Start the conversation below."
                      : "No discussion posts yet."
                    : viewPages.length === 0
                      ? "Flip to a page to see its comments."
                      : "No comments on this page yet."}
                </p>
              )}
              {threads.map((t) => threadView(t))}

              <div className="thread composerBox">
                <div className="popupTitle">
                  {tab === "discussion"
                    ? "Post to the team discussion"
                    : `Comment on page ${newPage}`}
                </div>
                {!userId && (
                  <div className="errorBox">
                    Log in (top right) to write comments.
                  </div>
                )}
                <textarea
                  rows={3}
                  value={draft}
                  onChange={(e) => onDraftChange(e.target.value)}
                  placeholder={
                    tab === "discussion"
                      ? "Start a discussion… type @ to mention, paste a link to share"
                      : "Write a comment about this page… type @ to mention, paste a link to share"
                  }
                  disabled={!userId}
                />
                {mentionQuery !== null &&
                  userId &&
                  mentionMenuFor(mentionQuery, pickMainMention)}
                {err && <div className="errorBox">{err}</div>}
                <div className="popupActions">
                  <label className="btn btnSmall" title="Attach a reference image">
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={pickMainAttach}
                    />
                    <span style={{ pointerEvents: "none" }}>
                      <IconPaperclip size={14} />
                    </span>
                  </label>
                  {attachPath && (
                    <span className="attachChip" title="Image attached">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={attUrl(attachPath)} alt="Attached" />
                      <button
                        className="attachRemove"
                        title="Remove image"
                        onClick={() => setAttachPath(null)}
                      >
                        <IconClose size={9} />
                      </button>
                    </span>
                  )}
                  <button
                    className="btn btnSmall btnPrimary"
                    disabled={busy || !userId || !draft.trim()}
                    onClick={postMain}
                  >
                    {busy ? "Working…" : "Post"}
                    {!busy && <IconSend size={13} />}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
