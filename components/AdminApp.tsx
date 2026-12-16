"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { supabase, supabaseReady, PAGES_BUCKET } from "@/lib/supabase";
import { Book, LinkRow, PageRow, ProfileRow } from "@/lib/types";
import { shrinkImage } from "@/lib/image";
import { ensureProfile, logActivity, notifyMembers, updateStatus } from "@/lib/collab";
import LoginBox from "./LoginBox";
import NotificationBell from "./NotificationBell";
import PresenceBar from "./PresenceBar";
import TeamPanel from "./TeamPanel";
import {
  IconChevronDown,
  IconChevronUp,
  IconClose,
  IconEye,
  IconGear,
  IconLibrary,
  IconLink,
  IconPlus,
  IconSwap,
  IconTrash,
  IconUpload,
} from "./icons";

function slugify(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function pageUrl(path: string): string {
  if (!supabase) return "";
  return supabase.storage.from(PAGES_BUCKET).getPublicUrl(path).data.publicUrl;
}

// (pageUrl helper above; image shrinking now lives in lib/image.ts and is
// shared with the comment attachment uploader)

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export default function AdminApp() {
  const [loading, setLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(false);
  const [userEmail, setUserEmail] = useState("");
  const [userId, setUserId] = useState("");
  const [profile, setProfile] = useState<ProfileRow | null>(null);

  const [books, setBooks] = useState<Book[]>([]);
  const [activeId, setActiveId] = useState("");
  const [pages, setPages] = useState<PageRow[]>([]);
  const [links, setLinks] = useState<LinkRow[]>([]);

  const [newTitle, setNewTitle] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [busyMsg, setBusyMsg] = useState("");
  const [note, setNote] = useState("");
  const [noteIsError, setNoteIsError] = useState(false);

  // link editor
  const [linkPageId, setLinkPageId] = useState("");
  const [dragging, setDragging] = useState(false);
  const [draftRect, setDraftRect] = useState<Rect | null>(null);
  const [pendingRect, setPendingRect] = useState<Rect | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const hotRef = useRef<HTMLDivElement | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  // Pull a readable message out of anything thrown (PostgrestError, Error,
  // unknown).
  function message(err: unknown): string {
    if (err && typeof err === "object" && "message" in err) {
      return String((err as { message: unknown }).message);
    }
    return String(err);
  }

  function say(msg: string, isError = false) {    setNote(msg);
    setNoteIsError(isError);
    if (msg) {
      setTimeout(() => {
        setNote((current) => (current === msg ? "" : current));
      }, 6000);
    }
  }

  // ---------- session ----------
  useEffect(() => {
    let cancelled = false;
    async function check() {
      if (!supabase) {
        setLoading(false);
        return;
      }
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (data?.session?.user) {
        setLoggedIn(true);
        setUserEmail(data.session.user.email || "");
        setUserId(data.session.user.id);
        ensureProfile(data.session.user.id, data.session.user.email || null).then(
          (p) => {
            if (!cancelled) setProfile(p);
          }
        );
      }
      setLoading(false);
    }
    check();
    let unsub: (() => void) | null = null;
    if (supabase) {
      const { data } = supabase.auth.onAuthStateChange((_e, s) => {
        setLoggedIn(Boolean(s?.user));
        setUserEmail(s?.user?.email || "");
        setUserId(s?.user?.id || "");
        if (s?.user) {
          loadBooks();
          ensureProfile(s.user.id, s.user.email || null).then((p) => setProfile(p));
        }
      });
      unsub = () => data.subscription.unsubscribe();
    }
    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- data ----------
  async function loadBooks() {
    if (!supabase) return;
    const { data } = await supabase.from("books").select("*").order("created_at");
    const rows = (data as Book[]) || [];
    setBooks(rows);
    setActiveId((cur) => cur || (rows.length ? rows[0].id : ""));
  }

  async function loadActive() {
    if (!supabase || !activeId) {
      setPages([]);
      setLinks([]);
      return;
    }
    const [{ data: pgs }, { data: lks }] = await Promise.all([
      supabase.from("pages").select("*").eq("book_id", activeId).order("page_number"),
      supabase.from("links").select("*").eq("book_id", activeId).order("page_number"),
    ]);
    setPages((pgs as PageRow[]) || []);
    setLinks((lks as LinkRow[]) || []);
  }

  useEffect(() => {
    loadActive();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  const activeBook = books.find((b) => b.id === activeId) || null;
  const linkPage = pages.find((p) => p.id === linkPageId) || null;

  // ---------- create magazine ----------
  async function createBook(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const title = newTitle.trim();
    const slug = (newSlug || slugify(title)).trim();
    if (!title || !slug) {
      say("Please enter a magazine title.", true);
      return;
    }
    setBusyMsg("Creating magazine…");
    const { data, error } = await supabase
      .from("books")
      .insert({ title, slug })
      .select()
      .single();
    setBusyMsg("");
    if (error) {
      say(
        error.message.includes("duplicate")
          ? "That web address (slug) is already used. Pick a slightly different title or address."
          : error.message,
        true
      );
      return;
    }
    setNewTitle("");
    setNewSlug("");
    await loadBooks();
    if (data) {
      const newBook = data as Book;
      setActiveId(newBook.id);
      logActivity(newBook.id, {
        actor_id: userId || null,
        actor_name: profile?.display_name || userEmail,
        action: "created_book",
        object_type: "book",
        details: title,
      });
    }
    say(`Magazine "${title}" created. Now add your page images below.`);
  }

  // ---------- upload pages ----------
  async function handleFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !supabase || !activeBook) return;
    const sorted = Array.from(files).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" })
    );
    const images = sorted.filter((f) => f.type.startsWith("image/"));
    if (images.length === 0) {
      say("Those files are not images. Use JPG, PNG or WEBP files.", true);
      e.target.value = "";
      return;
    }
    const maxNow = pages.reduce((m, p) => Math.max(m, p.page_number), 0);
    let done = 0;
    let failed = 0;
    try {
      for (let i = 0; i < images.length; i++) {
        const f = images[i];
        setBusyMsg(`Preparing page ${i + 1} of ${images.length}…`);
        const shrunk = await shrinkImage(f);
        setBusyMsg(`Uploading page ${i + 1} of ${images.length}…`);
        const safe = shrunk.name.replace(/[^\w.\-]+/g, "-");
        const path = `${activeBook.slug}/${Date.now()}-${i}-${safe}`;
        const { error: upErr } = await supabase.storage
          .from(PAGES_BUCKET)
          .upload(path, shrunk, { cacheControl: "31536000", upsert: false });
        if (upErr) {
          failed++;
          continue;
        }
        const { error: insErr } = await supabase.from("pages").insert({
          book_id: activeBook.id,
          page_number: maxNow + i + 1,
          image_path: path,
        });
        if (insErr) {
          failed++;
          await supabase.storage.from(PAGES_BUCKET).remove([path]);
          continue;
        }
        done++;
      }
    } catch (err) {
      // Network died mid-upload: stop cleanly instead of hanging forever.
      say("Upload stopped: " + message(err), true);
    } finally {
      setBusyMsg("");
      e.target.value = "";
    }
    await loadActive();
    if (done > 0) {
      logActivity(activeBook.id, {
        actor_id: userId || null,
        actor_name: profile?.display_name || userEmail,
        action: "uploaded",
        object_type: "pages",
        details: `${done} new page${done === 1 ? "" : "s"}`,
      });
      notifyMembers(activeBook.id, userId || null, {
        type: "page_changed",
        book_id: activeBook.id,
        book_title: activeBook.title,
        slug: activeBook.slug,
        page_number: null,
        body: `${profile?.display_name || userEmail} added ${done} new page${done === 1 ? "" : "s"} to "${activeBook.title}".`,
        link: `/read/${activeBook.slug}`,
      });
    }
    if (failed === 0) {
      say(`${done} page${done === 1 ? "" : "s"} uploaded. They appear below in order.`);
    } else {
      say(`${done} uploaded, ${failed} failed. Try the failed ones again.`, true);
    }
  }

  // ---------- reorder / delete pages ----------
  // Re-index every page in ONE database request (PostgREST upsert on the
  // row id = a single INSERT … ON CONFLICT statement). The old version
  // wrote each page twice in 2×N slow sequential round-trips, so a reader
  // (or this admin's own refetch) could load a half-renumbered magazine
  // and look stuck "recreating / reindexing". One request can't be seen
  // half-done.
  async function renumberAll(bookId: string, ordered: PageRow[]) {
    if (!supabase) return;
    if (ordered.length === 0) return;
    const rows = ordered.map((p, i) => ({
      id: p.id,
      book_id: p.book_id || bookId,
      page_number: i + 1,
      image_path: p.image_path,
      created_at: p.created_at,
    }));
    const { error } = await supabase.from("pages").upsert(rows);
    if (error) throw error;
  }

  async function movePage(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= pages.length) return;
    const ordered = [...pages];
    const tmp = ordered[index];
    ordered[index] = ordered[target];
    ordered[target] = tmp;
    setPages(ordered);
    if (!activeBook) return;
    setBusyMsg("Saving new order…");
    try {
      await renumberAll(activeBook.id, ordered);
      await loadActive();
      setBusyMsg("");
    } catch (err) {
      setBusyMsg("");
      say("Could not save the new order: " + message(err) + " — refreshing.", true);
      await loadActive();
    }
  }

  async function deletePage(page: PageRow) {
    if (!supabase || !activeBook) return;
    if (!confirm(`Delete page ${page.page_number}? This cannot be undone.`)) return;
    setBusyMsg("Deleting page…");
    try {
      await supabase.storage.from(PAGES_BUCKET).remove([page.image_path]);
      await supabase.from("pages").delete().eq("id", page.id);
      const remaining = pages.filter((p) => p.id !== page.id);
      await renumberAll(activeBook.id, remaining);
      setBusyMsg("");
      await loadActive();
      logActivity(activeBook.id, {
        actor_id: userId || null,
        actor_name: profile?.display_name || userEmail,
        action: "removed_page",
        object_type: "page",
        page_number: page.page_number,
      });
      notifyMembers(activeBook.id, userId || null, {
        type: "page_changed",
        book_id: activeBook.id,
        book_title: activeBook.title,
        slug: activeBook.slug,
        page_number: null,
        body: `${profile?.display_name || userEmail} removed page ${page.page_number} of "${activeBook.title}".`,
        link: `/read/${activeBook.slug}`,
      });
      say("Page deleted and order fixed.");
    } catch (err) {
      setBusyMsg("");
      say("Could not finish the delete: " + message(err) + " — refreshing.", true);
      await loadActive();
    }
  }

  // ---------- replace one page's image (keeps its number and order) ----------
  async function replacePage(page: PageRow, e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || !files[0] || !supabase || !activeBook) return;
    e.target.value = "";
    const f = files[0];
    if (!f.type.startsWith("image/")) {
      say("That file is not an image. Use a JPG, PNG or WEBP file.", true);
      return;
    }
    setBusyMsg(`Preparing new image for page ${page.page_number}…`);
    try {
      const shrunk = await shrinkImage(f);
      setBusyMsg(`Replacing page ${page.page_number}…`);
      const safe = shrunk.name.replace(/[^\w.\-]+/g, "-");
      const path = `${activeBook.slug}/${Date.now()}-replace-${page.page_number}-${safe}`;
      const { error: upErr } = await supabase.storage
        .from(PAGES_BUCKET)
        .upload(path, shrunk, { cacheControl: "31536000", upsert: false });
      if (upErr) {
        say(upErr.message, true);
        return;
      }
      const { error: updErr } = await supabase
        .from("pages")
        .update({ image_path: path })
        .eq("id", page.id);
      if (updErr) {
        await supabase.storage.from(PAGES_BUCKET).remove([path]);
        say(updErr.message, true);
        return;
      }
      await supabase.storage.from(PAGES_BUCKET).remove([page.image_path]);
      await loadActive();
      logActivity(activeBook.id, {
        actor_id: userId || null,
        actor_name: profile?.display_name || userEmail,
        action: "replaced",
        object_type: "page",
        page_number: page.page_number,
      });
      notifyMembers(activeBook.id, userId || null, {
        type: "page_changed",
        book_id: activeBook.id,
        book_title: activeBook.title,
        slug: activeBook.slug,
        page_number: page.page_number,
        body: `${profile?.display_name || userEmail} replaced page ${page.page_number} of "${activeBook.title}".`,
        link: `/read/${activeBook.slug}?page=${page.page_number}`,
      });
      say(`Page ${page.page_number} replaced.`);
    } catch (err) {
      say("Could not replace the page: " + message(err) + " — refreshing.", true);
      await loadActive();
    } finally {
      setBusyMsg("");
    }
  }

  async function deleteBook() {
    if (!supabase || !activeBook) return;
    if (
      !confirm(
        `Delete the whole magazine "${activeBook.title}" including all its pages, links and comments? This cannot be undone.`
      )
    )
      return;
    setBusyMsg("Deleting magazine…");
    try {
      const { data: files } = await supabase.storage.from(PAGES_BUCKET).list(activeBook.slug);
      if (files && files.length) {
        await supabase
          .storage
          .from(PAGES_BUCKET)
          .remove(files.map((f) => `${activeBook.slug}/${f.name}`));
      }
      await supabase.from("books").delete().eq("id", activeBook.id);
      setActiveId("");
      await loadBooks();
      say("Magazine deleted.");
    } catch (err) {
      say("Could not delete the magazine: " + message(err), true);
    } finally {
      setBusyMsg("");
    }
  }

  // ---------- links (hotspots) ----------
  function hotCoords(e: React.MouseEvent): { x: number; y: number } | null {
    const el = hotRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)),
      y: Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)),
    };
  }

  function onHotDown(e: React.MouseEvent) {
    if (!linkPage) return;
    const c = hotCoords(e);
    if (!c) return;
    startRef.current = c;
    setDragging(true);
    setDraftRect({ x: c.x, y: c.y, w: 0, h: 0 });
  }

  function onHotMove(e: React.MouseEvent) {
    if (!dragging || !startRef.current) return;
    const c = hotCoords(e);
    if (!c) return;
    const s = startRef.current;
    setDraftRect({
      x: Math.min(s.x, c.x),
      y: Math.min(s.y, c.y),
      w: Math.abs(c.x - s.x),
      h: Math.abs(c.y - s.y),
    });
  }

  function onHotUp() {
    if (!dragging) return;
    setDragging(false);
    startRef.current = null;
    setDraftRect((r) => {
      if (r && r.w > 1.5 && r.h > 1.5) setPendingRect(r);
      return null;
    });
  }

  async function saveLink() {
    if (!supabase || !pendingRect || !activeBook || !linkPage) return;
    const url = linkUrl.trim();
    if (!url) {
      say("Please type the web address the link should open.", true);
      return;
    }
    const full = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    const { error } = await supabase.from("links").insert({
      book_id: activeBook.id,
      page_number: linkPage.page_number,
      label: linkLabel.trim() || null,
      url: full,
      x: Math.round(pendingRect.x * 100) / 100,
      y: Math.round(pendingRect.y * 100) / 100,
      w: Math.round(pendingRect.w * 100) / 100,
      h: Math.round(pendingRect.h * 100) / 100,
    });
    if (error) {
      say(error.message, true);
      return;
    }
    setPendingRect(null);
    setLinkUrl("");
    setLinkLabel("");
    await loadActive();
    logActivity(activeBook.id, {
      actor_id: userId || null,
      actor_name: profile?.display_name || userEmail,
      action: "link_added",
      object_type: "link",
      page_number: linkPage.page_number,
      details: linkLabel.trim() || full,
    });
    say("Link saved. Readers will see a clickable box there.");
  }

  async function deleteLink(id: string) {
    if (!supabase || !activeBook) return;
    const { data: lrow } = await supabase
      .from("links")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    await supabase.from("links").delete().eq("id", id);
    await loadActive();
    if (lrow) {
      logActivity(activeBook.id, {
        actor_id: userId || null,
        actor_name: profile?.display_name || userEmail,
        action: "link_removed",
        object_type: "link",
        page_number: (lrow as LinkRow).page_number,
      });
    }
    say("Link removed.");
  }

  // ---------- render ----------
  if (!supabaseReady) {
    return (
      <div className="pageWrap">
        <div className="card">
          <h2>Setup incomplete</h2>
          <p>
            The app is missing its database settings. In Vercel, add{" "}
            <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, then redeploy. See your
            Setup Guide (Part 4).
          </p>
          <Link className="btn" href="/">
            Back to library
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="pageWrap">
        <p className="muted">Loading admin area…</p>
      </div>
    );
  }

  if (!loggedIn) {
    return (
      <div className="pageWrap">
        <header className="topbar">
          <div className="brand">
            <IconGear /> Admin area
          </div>
          <Link className="btn btnGhost" href="/">
            <IconLibrary />
            <span className="hideSm">Library</span>
          </Link>
        </header>
        <div className="card" style={{ marginTop: 20 }}>
          <LoginBox
            hint="Use the account that was created for you in Supabase (Setup Guide, Part 2). If you have not created it yet, do Part 2 of the guide first."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="pageWrap">
      <header className="topbar">
        <div className="brand">
          <IconGear /> Admin area
        </div>
        <div className="topActions">
          {activeBook && (
            <Link className="btn" href={`/read/${activeBook.slug}`}>
              <IconEye />
              <span className="hideSm">View magazine</span>
            </Link>
          )}
          {userId && <NotificationBell userId={userId} />}
          {activeBook && (
            <PresenceBar
              bookId={activeBook.id}
              userId={userId || null}
              email={userEmail}
              displayName={profile?.display_name || ""}
              status={profile?.status || "available"}
              currentPage={linkPage?.page_number || 1}
              editingPage={linkPage ? linkPage.page_number : null}
            />
          )}
          <select
            className="availSelect"
            value={profile?.status || "available"}
            onChange={async (e) => {
              const next = e.target.value;
              if (profile) setProfile({ ...profile, status: next });
              if (userId) await updateStatus(userId, next);
            }}
            title="Your availability - teammates see this"
          >
            <option value="available">Available</option>
            <option value="busy">Busy</option>
            <option value="away">Away</option>
          </select>
          <span className="muted small">{userEmail}</span>
          <button
            className="btn"
            onClick={async () => {
              await supabase?.auth.signOut();
              setLoggedIn(false);
            }}
          >
            Log out
          </button>
        </div>
      </header>

      {note && <div className={noteIsError ? "errorBox" : "noteBox"}>{note}</div>}
      {busyMsg && <div className="progressLine">{busyMsg}</div>}

      <div className="adminGrid">
        {/* left column */}
        <div>
          <div className="panel" style={{ marginBottom: 16 }}>
            <h2>Create a new magazine</h2>
            <form onSubmit={createBook}>
              <label>Magazine title</label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => {
                  setNewTitle(e.target.value);
                  setNewSlug(slugify(e.target.value));
                }}
                placeholder="e.g. My Magazine - Issue 1"
              />
              <label>Web address (filled in for you)</label>
              <input
                type="text"
                value={newSlug}
                onChange={(e) => setNewSlug(e.target.value)}
                placeholder="my-magazine-issue-1"
              />
              <div className="popupActions">
                <button className="btn btnPrimary" type="submit">
                  <IconPlus />
                  Create magazine
                </button>
              </div>
            </form>
          </div>

          <div className="panel">
            <h2>Your magazines</h2>
            {books.length === 0 && (
              <p className="muted small">Nothing yet. Create your first magazine above.</p>
            )}
            {books.map((b) => (
              <div
                key={b.id}
                className={"bookRow" + (b.id === activeId ? " active" : "")}
                onClick={() => setActiveId(b.id)}
              >
                <div>
                  <div style={{ fontWeight: 600 }}>{b.title}</div>
                  <div className="muted small">/read/{b.slug}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* right column */}
        <div>
          {!activeBook && (
            <div className="panel">
              <p className="muted">
                Select or create a magazine on the left to manage its pages.
              </p>
            </div>
          )}

          {activeBook && (
            <>
              <div className="panel" style={{ marginBottom: 16 }}>
                <h2>Pages of “{activeBook.title}”</h2>
                <p className="muted small">
                  Tip: name your files 01.jpg, 02.jpg, 03.jpg… so they upload in
                  the right order. Images are automatically resized to keep the
                  reader fast. Fix the order with the arrow buttons, or use
                  Replace to swap one page's image.
                </p>
                <label className="dropHint">
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    style={{ display: "none" }}
                    onChange={handleFiles}
                  />
                  <span className="btn btnPrimary" style={{ pointerEvents: "none" }}>
                    <IconUpload />
                    <span className="hideSm">Choose page images to upload</span>
                  </span>
                  <div style={{ marginTop: 8 }}>
                    Click the button and select one or many image files (JPG,
                    PNG, WEBP). Hold Ctrl to select several at once.
                  </div>
                </label>

                <div style={{ marginTop: 12 }}>
                  {pages.length === 0 && (
                    <p className="muted small">No pages uploaded yet.</p>
                  )}
                  {pages.map((p, i) => (
                    <div key={p.id} className="pageRow">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        className="thumb"
                        src={pageUrl(p.image_path)}
                        alt={`Page ${p.page_number}`}
                        loading="lazy"
                      />
                      <div>
                        <strong>Page {p.page_number}</strong>
                        <div className="muted small">{p.image_path.split("/").pop()}</div>
                      </div>
                      <div className="arrowBtns">
                        <button className="btn btnTiny" onClick={() => movePage(i, -1)} title="Move up" aria-label="Move page up">
                          <IconChevronUp size={13} />
                        </button>
                        <button className="btn btnTiny" onClick={() => movePage(i, 1)} title="Move down" aria-label="Move page down">
                          <IconChevronDown size={13} />
                        </button>
                        <label className="btn btnTiny" title="Swap this page's image">
                          <input
                            type="file"
                            accept="image/*"
                            style={{ display: "none" }}
                            onChange={(e) => replacePage(p, e)}
                          />
                          <span style={{ pointerEvents: "none" }}>
                            <IconSwap size={13} />
                            <span className="hideSm">Replace</span>
                          </span>
                        </label>
                        <button className="btn btnTiny btnDanger" onClick={() => deletePage(p)} title="Delete this page" aria-label="Delete page">
                          <IconTrash size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {userId && (
                <TeamPanel
                  bookId={activeBook.id}
                  me={{
                    id: userId,
                    name: profile?.display_name || userEmail,
                    email: userEmail,
                  }}
                />
              )}

              <div className="panel">
                <h2>Clickable links on pages</h2>
                <p className="muted small">
                  Choose a page, drag a rectangle on it, then type the web
                  address. Readers will see a highlighted box they can click.
                </p>
                <label>Page</label>
                <select
                  className="iosSelect wFull"
                  value={linkPageId}
                  onChange={(e) => setLinkPageId(e.target.value)}
                >
                  <option value="">Choose a page…</option>
                  {pages.map((p) => (
                    <option key={p.id} value={p.id}>
                      Page {p.page_number}
                    </option>
                  ))}
                </select>

                {linkPage && (
                  <>
                    <div
                      className="hotspotWrap"
                      ref={hotRef}
                      onMouseDown={onHotDown}
                      onMouseMove={onHotMove}
                      onMouseUp={onHotUp}
                      onMouseLeave={onHotUp}
                      style={{ marginTop: 12, cursor: "crosshair" }}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        className="hotspotImg"
                        src={pageUrl(linkPage.image_path)}
                        alt={`Page ${linkPage.page_number}`}
                        draggable={false}
                      />
                      {links
                        .filter((l) => l.page_number === linkPage.page_number)
                        .map((l) => (
                          <div
                            key={l.id}
                            className="hotspotRect done"
                            style={{ left: `${l.x}%`, top: `${l.y}%`, width: `${l.w}%`, height: `${l.h}%` }}
                          >
                            <button
                              className="btn btnTiny btnDanger hotspotDelete"
                              onClick={() => deleteLink(l.id)}
                              title="Remove this link"
                              aria-label="Remove this link"
                            >
                              <IconClose size={11} />
                            </button>
                          </div>
                        ))}
                      {draftRect && (
                        <div
                          className="hotspotRect"
                          style={{
                            left: `${draftRect.x}%`,
                            top: `${draftRect.y}%`,
                            width: `${draftRect.w}%`,
                            height: `${draftRect.h}%`,
                          }}
                        />
                      )}
                    </div>

                    {pendingRect && (
                      <div style={{ marginTop: 10 }}>
                        <label>Web address to open</label>
                        <input
                          type="text"
                          value={linkUrl}
                          onChange={(e) => setLinkUrl(e.target.value)}
                          placeholder="https://example.com"
                        />
                        <label>Small label (optional)</label>
                        <input
                          type="text"
                          value={linkLabel}
                          onChange={(e) => setLinkLabel(e.target.value)}
                          placeholder="e.g. Visit our shop"
                        />
                        <div className="popupActions">
                          <button className="btn btnPrimary btnSmall" onClick={saveLink}>
                            <IconLink />
                            Save link
                          </button>
                          <button className="btn btnSmall" onClick={() => setPendingRect(null)}>
                            <IconClose />
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div style={{ marginTop: 12 }}>
                  {links
                    .filter((l) => !linkPage || l.page_number === linkPage.page_number)
                    .map((l) => (
                      <div key={l.id} className="linkItem">
                        <span>
                          <strong>Page {l.page_number}</strong> · {l.label || "link"} ·{" "}
                          <a href={l.url} target="_blank" rel="noopener noreferrer">
                            {l.url}
                          </a>
                        </span>
                        <button
                          className="btn btnTiny btnDanger"
                          style={{ marginLeft: "auto" }}
                          onClick={() => deleteLink(l.id)}
                          title="Delete this link"
                        >
                          <IconTrash size={13} />
                          <span className="hideSm">Delete</span>
                        </button>
                      </div>
                    ))}
                </div>
              </div>

              <div className="panel" style={{ marginTop: 16 }}>
                <h2>Danger zone</h2>
                <button className="btn btnDanger" onClick={deleteBook}>
                  <IconTrash />
                  Delete this whole magazine
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}