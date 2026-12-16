"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase, supabaseReady } from "@/lib/supabase";
import { Book, CommentRow, LinkRow, PageRow, ProfileRow } from "@/lib/types";
import { ensureProfile, PresenceInfo } from "@/lib/collab";
import CommentsPanel from "./CommentsPanel";
import PresenceBar from "./PresenceBar";
import NotificationBell from "./NotificationBell";
import LoginBox from "./LoginBox";
import {
  IconCamera,
  IconChevronLeft,
  IconChevronRight,
  IconChat,
  IconClose,
  IconFirst,
  IconLast,
  IconLibrary,
  IconMinus,
  IconPeople,
  IconPlus,
  IconTarget,
} from "./icons";

declare global {
  interface Window {
    jQuery?: any;
  }
}

let scriptsPromise: Promise<void> | null = null;

function loadTurnScripts(): Promise<void> {
  if (!scriptsPromise) {
    scriptsPromise = new Promise<void>((resolve, reject) => {
      const j = document.createElement("script");
      j.src = "/jquery.min.js";
      j.onload = () => {
        const t = document.createElement("script");
        t.src = "/turn.min.js";
        t.onload = () => resolve();
        t.onerror = () => reject(new Error("turn.js failed to load"));
        document.head.appendChild(t);
      };
      j.onerror = () => reject(new Error("jQuery failed to load"));
      document.head.appendChild(j);
    });
  }
  return scriptsPromise;
}

function imgUrl(path: string): string {
  if (!supabase) return "";
  return supabase.storage.from("magazine-pages").getPublicUrl(path).data.publicUrl;
}

function keyOf(c: { x: number | null; y: number | null }): string {
  return `${Math.round((c.x || 0) / 4)}_${Math.round((c.y || 0) / 4)}`;
}

interface ComposerState {
  page: number;
  x: number;
  y: number;
  left: number;
  top: number;
}

function clampLeft(px: number): number {
  const max = (typeof window !== "undefined" ? window.innerWidth : 1200) - 316;
  return Math.max(8, Math.min(max, px));
}
function clampTop(px: number): number {
  const max = (typeof window !== "undefined" ? window.innerHeight : 800) - 240;
  return Math.max(8, Math.min(max, px));
}

export default function Reader({ slug }: { slug: string }) {
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [errMsg, setErrMsg] = useState("");
  const [book, setBook] = useState<Book | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [commentMode, setCommentMode] = useState(false);
  const [toast, setToast] = useState("");
  const [pageLabel, setPageLabel] = useState("");
  // Jump-to-page box: holds what the user types; kept in sync with the
  // current view otherwise.
  const [jumpPage, setJumpPage] = useState("");
  const [showLogin, setShowLogin] = useState(false);
  const [welcomeBack, setWelcomeBack] = useState<number | null>(null);
  const [composer, setComposer] = useState<ComposerState | null>(null);
  const [draft, setDraft] = useState("");
  const [busyImages, setBusyImages] = useState(0);
  // When a comment pin is clicked on a page, the team panel opens scrolled
  // to (and blinking) that comment. nonce makes repeat clicks re-trigger.
  const [panelFocus, setPanelFocus] = useState<{
    commentId: string;
    nonce: number;
  } | null>(null);
  // This visitor's role on THIS magazine: owner / editor / reviewer /
  // viewer. Null for anonymous readers and logged-in non-members.
  // Only team members see the Library link.
  const [myRole, setMyRole] = useState<string | null>(null);

  // collaboration
  const [panelOpen, setPanelOpen] = useState(false);
  const [viewPages, setViewPages] = useState<number[]>([]);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [presenceList, setPresenceList] = useState<PresenceInfo[]>([]);

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const flipRef = useRef<HTMLDivElement | null>(null);
  const bookIdRef = useRef("");
  const pagesRef = useRef<PageRow[]>([]);
  const linksRef = useRef<LinkRow[]>([]);
  const commentsRef = useRef<CommentRow[]>([]);
  const userIdRef = useRef<string | null>(null);
  const commentModeRef = useRef(false);
  const initedRef = useRef(false);
  const aspectRef = useRef(0.72);
  const loadedRef = useRef<Set<number>>(new Set());
  const busyCountRef = useRef(0);
  const rebuildRef = useRef<(() => void) | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const targetPageRef = useRef(0);
  const commentsChanRef = useRef<RealtimeChannel | null>(null);
  const pagesChanRef = useRef<RealtimeChannel | null>(null);

  // Zoom / pan / reset view. The transform lives on .zoomLayer around the
  // flipbook; at 100% the transform is empty so turn.js behaves exactly as
  // before. When zoomed, a .panShield overlay takes over the gestures.
  const [zoomPct, setZoomPct] = useState(100);
  const zoomRef = useRef({ s: 1, x: 0, y: 0 });
  const zoomLayerRef = useRef<HTMLDivElement | null>(null);
  const shieldRef = useRef<HTMLDivElement | null>(null);
  const [shotBusy, setShotBusy] = useState(false);
  // Rectangular area selection for the screenshot tool: while `selecting`
  // is true, a crosshair overlay covers the screen and the user drags a
  // rubber-band rectangle over the part of the page(s) to capture.
  const [selecting, setSelecting] = useState(false);
  const [selRect, setSelRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const selStartRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  // A screenshot captured from the current view, uploaded and handed to
  // the team panel composer (nonce makes repeat shots re-trigger).
  const [shotAttach, setShotAttach] = useState<{
    path: string;
    nonce: number;
  } | null>(null);

  const MAX_ZOOM = 3;

  function applyZoom() {
    const z = zoomRef.current;
    if (zoomLayerRef.current) {
      zoomLayerRef.current.style.transform =
        z.s === 1 && z.x === 0 && z.y === 0
          ? ""
          : `translate(${z.x}px, ${z.y}px) scale(${z.s})`;
      // Counter-scale the comment pins so they keep their screen size and
      // stay crisp (1:1 rasterized) at any zoom, instead of scaling up with
      // the (texture-cached) layer and going blurry.
      zoomLayerRef.current.style.setProperty("--pinScale", String(1 / z.s));
    }
    wrapRef.current?.classList.toggle("zoomed", z.s > 1);
    // Safety net: never come back to 100% with a stale drag promotion.
    if (z.s <= 1) wrapRef.current?.classList.remove("panActive");
    setZoomPct(Math.round(z.s * 100));
  }

  function clampPan(z: { s: number; x: number; y: number }) {
    const stage = wrapRef.current;
    if (!stage || z.s <= 1) return { x: 0, y: 0 };
    const r = stage.getBoundingClientRect();
    const mx = (r.width * (z.s - 1)) / 2 + 60;
    const my = (r.height * (z.s - 1)) / 2 + 60;
    return {
      x: Math.max(-mx, Math.min(mx, z.x)),
      y: Math.max(-my, Math.min(my, z.y)),
    };
  }

  // Zoom to a scale, optionally keeping the point under the cursor fixed
  // (cx/cy in client coordinates).
  function zoomTo(s: number, cx?: number, cy?: number) {
    const z = zoomRef.current;
    const stage = wrapRef.current;
    const ns = Math.max(1, Math.min(MAX_ZOOM, s));
    if (stage && cx !== undefined && cy !== undefined) {
      const r = stage.getBoundingClientRect();
      const dx = cx - (r.left + r.width / 2);
      const dy = cy - (r.top + r.height / 2);
      const k = ns / z.s;
      z.x = dx - k * (dx - z.x);
      z.y = dy - k * (dy - z.y);
    } else if (ns === 1 || ns < z.s) {
      z.x = 0;
      z.y = 0;
    }
    z.s = ns;
    const c = clampPan(z);
    z.x = c.x;
    z.y = c.y;
    applyZoom();
  }

  function resetView() {
    zoomRef.current = { s: 1, x: 0, y: 0 };
    applyZoom();
  }

  function showToast(msg: string) {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4000);
  }

  function applyComments(rows: CommentRow[]) {
    commentsRef.current = rows;
    setComments(rows);
  }

  async function refreshComments() {
    if (!supabase || !bookIdRef.current) return;
    const { data } = await supabase
      .from("comments")
      .select("*")
      .eq("book_id", bookIdRef.current)
      .order("created_at", { ascending: true });
    applyComments((data as CommentRow[]) || []);
  }

  async function saveState(pageNum: number) {
    if (!supabase || !userIdRef.current || !bookIdRef.current) return;
    try {
      await supabase.from("states").upsert(
        {
          book_id: bookIdRef.current,
          user_id: userIdRef.current,
          page_number: pageNum,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "book_id,user_id" }
      );
    } catch {
      /* saving state is best-effort */
    }
  }

  function toggleComments() {
    const next = !commentMode;
    setCommentMode(next);
    commentModeRef.current = next;
    if (next) {
      setComposer(null);
      showToast("Comment mode is ON - click any spot on a page to write a comment there.");
    } else {
      showToast("Comment mode is OFF.");
    }
  }

  async function postComment() {
    const body = draft.trim();
    if (!body || !composer || !supabase || !userIdRef.current) {
      if (!userIdRef.current) showToast("Please log in first to comment.");
      return;
    }
    const { error } = await supabase.from("comments").insert({
      book_id: bookIdRef.current,
      page_number: composer.page,
      user_id: userIdRef.current,
      email: sessionEmail,
      body,
      x: composer.x,
      y: composer.y,
    });
    if (error) {
      showToast("Could not post the comment. Make sure you are logged in.");
      return;
    }
    setDraft("");
    setComposer(null);
    await refreshComments();
    showToast("Comment posted.");
  }

  async function deleteComment(id: string) {
    if (!supabase) return;
    await supabase.from("comments").delete().eq("id", id);
    await refreshComments();
    showToast("Comment deleted.");
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSessionEmail(null);
    userIdRef.current = null;
    setMyRole(null);
    setWelcomeBack(null);
    showToast("Logged out.");
  }

  // Look up this visitor's team role on this magazine (owner / editor /
  // reviewer / viewer). Only team members get the Library link — anonymous
  // readers just see the magazine they were sent to.
  const bookId = book?.id || "";
  useEffect(() => {
    let alive = true;
    async function checkRole() {
      if (!supabase || !bookId || !userIdRef.current) {
        if (alive) setMyRole(null);
        return;
      }
      const { data } = await supabase
        .from("magazine_members")
        .select("role")
        .eq("book_id", bookId)
        .eq("user_id", userIdRef.current)
        .maybeSingle();
      if (alive) setMyRole((data as { role: string } | null)?.role || null);
    }
    checkRole();
    return () => {
      alive = false;
    };
  }, [bookId, sessionEmail]);

  function onSignedIn(email: string, userId: string) {
    setSessionEmail(email);
    userIdRef.current = userId;
    setShowLogin(false);
    showToast(`Logged in as ${email}`);
    if (supabase) {
      ensureProfile(userId, email).then((p) => setProfile(p));
    }
    if (supabase && bookIdRef.current) {
      supabase
        .from("states")
        .select("*")
        .eq("book_id", bookIdRef.current)
        .eq("user_id", userId)
        .maybeSingle()
        .then(({ data }: { data: any }) => {
          if (data && data.page_number > 1) setWelcomeBack(data.page_number);
        });
    }
  }

  function prevNext(dir: number) {
    if (!initedRef.current || !flipRef.current || !window.jQuery) return;
    const f = window.jQuery(flipRef.current);
    if (dir < 0) f.turn("previous");
    else f.turn("next");
  }

  // Jump straight to a page (First/Last buttons, the jump box, deep links).
  function goToPage(n: number) {
    if (!initedRef.current || !flipRef.current || !window.jQuery) return;
    const total = pagesRef.current.length;
    if (total === 0) return;
    const t = Math.max(1, Math.min(total, Math.floor(n)));
    try {
      window.jQuery(flipRef.current).turn("page", t);
    } catch {
      /* ignore */
    }
  }

  // Enter pressed in the jump box: flip to the typed page.
  function submitJump() {
    const n = parseInt(jumpPage, 10);
    if (!n || Number.isNaN(n)) {
      setJumpPage(viewPages[0] ? String(viewPages[0]) : "");
      return;
    }
    goToPage(n);
    setJumpPage(String(Math.max(1, Math.min(pageCount || n, n))));
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  // ---------- screenshot → comment ----------
  // Load one page image with CORS so it can be drawn onto a canvas.
  function loadImg(src: string): Promise<HTMLImageElement | null> {
    return new Promise((res) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      const t = window.setTimeout(() => res(null), 8000);
      img.onload = () => {
        window.clearTimeout(t);
        res(img);
      };
      img.onerror = () => {
        window.clearTimeout(t);
        res(null);
      };
      img.src = src;
    });
  }

  // Capture a rectangular screen region (from the original page images, so
  // it stays crisp at any zoom) into a JPEG blob. The rectangle may span
  // parts of one or two visible pages; each intersecting page contributes
  // the crop of its source image, drawn at the same relative screen
  // position so the layout inside the snapshot matches what the user saw.
  async function captureRegion(rect: {
    x: number;
    y: number;
    w: number;
    h: number;
  }): Promise<Blob | null> {
    // Only the pages currently in view. Hidden pages are stacked at the
    // same position by turn.js, so a pure geometry intersection would
    // capture whatever hidden page happens to sit on top in the DOM.
    if (!flipRef.current || !window.jQuery) return null;
    let view: number[] = [];
    try {
      view = window.jQuery(flipRef.current).turn("view");
    } catch {
      return null;
    }
    const vis = new Set(view.filter((n: number) => n > 0));
    const divs = Array.from(
      flipRef.current?.querySelectorAll<HTMLElement>(".pageDiv") ?? []
    ).filter((pd) => vis.has(Number(pd.dataset.pageNumber)));
    const hits: {
      pd: HTMLElement;
      ix: number;
      iy: number;
      iw: number;
      ih: number;
    }[] = [];
    for (const pd of divs) {
      const r = pd.getBoundingClientRect();
      const ix = Math.max(rect.x, r.left);
      const iy = Math.max(rect.y, r.top);
      const iw = Math.min(rect.x + rect.w, r.right) - ix;
      const ih = Math.min(rect.y + rect.h, r.bottom) - iy;
      if (iw > 4 && ih > 4) hits.push({ pd, ix, iy, iw, ih });
    }
    if (!hits.length) return null;
    const rows = hits.map((h) =>
      pagesRef.current.find((p) => p.page_number === Number(h.pd.dataset.pageNumber))
    );
    if (rows.some((p) => !p)) return null;
    try {
      const imgs = await Promise.all(
        rows.map((p) => loadImg(imgUrl((p as PageRow).image_path)))
      );
      if (imgs.some((i) => !i)) return null;
      // Output scale: source-image pixels per screen pixel (the sharpest
      // of the pages under the rectangle), capped so deep zooms stay sane.
      let k = 0;
      hits.forEach((h, i) => {
        const img = imgs[i] as HTMLImageElement;
        const r = h.pd.getBoundingClientRect();
        k = Math.max(k, img.naturalWidth / Math.max(1, r.width));
      });
      k = Math.max(0.5, Math.min(k, 4));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(rect.w * k));
      canvas.height = Math.max(1, Math.round(rect.h * k));
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#101115";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      hits.forEach((h, i) => {
        const img = imgs[i] as HTMLImageElement;
        const r = h.pd.getBoundingClientRect();
        const fx = img.naturalWidth / Math.max(1, r.width);
        const fy = img.naturalHeight / Math.max(1, r.height);
        const sx = (h.ix - r.left) * fx;
        const sy = (h.iy - r.top) * fy;
        const sw = h.iw * fx;
        const sh = h.ih * fy;
        const dw = sw * (k / fx);
        const dh = sh * (k / fy);
        ctx.drawImage(
          img,
          sx,
          sy,
          sw,
          sh,
          Math.round((h.ix - rect.x) * k),
          Math.round((h.iy - rect.y) * k),
          Math.round(dw),
          Math.round(dh)
        );
      });
      return await new Promise<Blob | null>((res) => {
        try {
          canvas.toBlob((b) => res(b && b.size > 0 ? b : null), "image/jpeg", 0.9);
        } catch {
          res(null); // tainted canvas (storage without CORS)
        }
      });
    } catch {
      return null;
    }
  }

  // Enter rectangle-selection mode: crosshair overlay, drag a rectangle,
  // release to capture that area and attach it to a new comment.
  function startShotSelect() {
    if (shotBusy || selecting) return;
    if (!userIdRef.current) {
      setShowLogin(true);
      showToast("Log in to comment on a screenshot.");
      return;
    }
    setComposer(null);
    setSelRect(null);
    setSelecting(true);
  }

  function cancelShotSelect() {
    selStartRef.current.active = false;
    setSelRect(null);
    setSelecting(false);
  }

  // The 📷 flow, part 2: upload the captured region and "toggle commenting
  // to the screenshot" — the team panel opens with it already attached.
  async function shotAndComment(rect: {
    x: number;
    y: number;
    w: number;
    h: number;
  }) {
    if (shotBusy) return;
    if (!supabase || !bookIdRef.current) return;
    setShotBusy(true);
    try {
      const blob = await captureRegion(rect);
      if (!blob) {
        showToast(
          "Couldn't capture that area — drag over a visible page and try again."
        );
        return;
      }
      const name = `${bookIdRef.current}/${Date.now()}-shot-${Math.random()
        .toString(36)
        .slice(2, 8)}.jpg`;
      const file = new File([blob], "screenshot.jpg", { type: "image/jpeg" });
      const { error } = await supabase.storage
        .from("comment-attachments")
        .upload(name, file, { cacheControl: "31536000", upsert: false });
      if (error) {
        showToast("Screenshot failed to upload: " + error.message);
        setPanelOpen(true);
        return;
      }
      setShotAttach({ path: name, nonce: Date.now() });
      setPanelOpen(true);
      showToast("Screenshot attached — write your comment.");
    } finally {
      setShotBusy(false);
    }
  }

  // Rectangle drag handlers for the selection overlay.
  function onSelDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already gone — drag still tracked below */
    }
    selStartRef.current = { x: e.clientX, y: e.clientY, active: true };
    setSelRect({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
  }

  function onSelMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!selStartRef.current.active) return;
    const s = selStartRef.current;
    setSelRect({
      x: Math.min(s.x, e.clientX),
      y: Math.min(s.y, e.clientY),
      w: Math.abs(e.clientX - s.x),
      h: Math.abs(e.clientY - s.y),
    });
  }

  function onSelUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!selStartRef.current.active) return;
    selStartRef.current.active = false;
    const s = selStartRef.current;
    const rect = {
      x: Math.min(s.x, e.clientX),
      y: Math.min(s.y, e.clientY),
      w: Math.abs(e.clientX - s.x),
      h: Math.abs(e.clientY - s.y),
    };
    setSelRect(null);
    // A click / stray tap: keep selection mode on so the user can retry.
    if (rect.w < 14 || rect.h < 14) return;
    setSelecting(false);
    shotAndComment(rect);
  }

  // Esc leaves rectangle-selection mode.
  useEffect(() => {
    if (!selecting) return;
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") cancelShotSelect();
    };
    document.addEventListener("keydown", onEsc);
    return () => document.removeEventListener("keydown", onEsc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selecting]);

  // Make a comment pin pulse so the reader can spot it (used when jumping
  // here from the team panel).
  function blinkPin(commentId: string, delay = 0) {
    window.setTimeout(() => {
      const el = flipRef.current?.querySelector<HTMLElement>(
        `.commentPin[data-comment-id="${commentId}"]`
      );
      if (!el) return;
      el.classList.remove("pinBlink");
      void el.offsetWidth; // restart the CSS animation
      el.classList.add("pinBlink");
      window.setTimeout(() => el.classList.remove("pinBlink"), 3200);
    }, delay);
  }

  // "Show on page" from the team panel: flip to the comment's page (if it is
  // not visible already) and blink its pin.
  function goToComment(page: number, commentId: string) {
    if (!initedRef.current || !flipRef.current || !window.jQuery) return;
    const f = window.jQuery(flipRef.current);
    let view: number[] = [];
    try {
      view = f.turn("view");
    } catch {
      return;
    }
    const vis = view.filter((n: number) => n > 0);
    if (vis.length === 0 || !vis.includes(page)) {
      try {
        f.turn("page", page);
      } catch {
        /* ignore */
      }
      blinkPin(commentId, 950); // wait for the flip (800 ms) to finish
    } else {
      blinkPin(commentId, 120);
    }
  }

  function continueReading() {
    if (welcomeBack && flipRef.current && window.jQuery && initedRef.current) {
      window.jQuery(flipRef.current).turn("page", welcomeBack);
    }
    setWelcomeBack(null);
  }

  // Someone is editing a page the reader is currently looking at?
  const editingHere = presenceList.filter(
    (v) => v.editing_page && viewPages.includes(v.editing_page)
  );

  // Keep the jump box showing the first page of the visible spread.
  useEffect(() => {
    setJumpPage(viewPages[0] ? String(viewPages[0]) : "");
  }, [viewPages]);

  // -------- rebuild overlays whenever data or mode changes --------
  useEffect(() => {
    if (initedRef.current && rebuildRef.current) rebuildRef.current();
  }, [links, comments, commentMode]);

  // -------- main boot --------
  useEffect(() => {
    let cancelled = false;

    function computeSize(aspect: number) {
      const vw = Math.min(wrapRef.current ? wrapRef.current.clientWidth : 1000, 1160);
      const vh = Math.max(320, window.innerHeight * 0.72);
      const single = window.innerWidth < 760;
      let pageW = single ? Math.min(vw - 16, 640) : Math.min((vw - 24) / 2, 570);
      let pageH = pageW / aspect;
      if (pageH > vh) {
        pageH = vh;
        pageW = pageH * aspect;
      }
      return {
        w: Math.round(single ? pageW : pageW * 2),
        h: Math.round(pageH),
        single,
      };
    }

    function updateLabel() {
      if (!initedRef.current || !flipRef.current || !window.jQuery) return;
      let view: number[] = [];
      try {
        view = window.jQuery(flipRef.current).turn("view");
      } catch {
        return;
      }
      const vis = view.filter((n: number) => n > 0);
      const total = pagesRef.current.length;
      if (vis.length === 0) return;
      setViewPages(vis);
      if (vis.length === 2) setPageLabel(`Pages ${vis[0]}-${vis[1]} of ${total}`);
      else setPageLabel(`Page ${vis[0]} of ${total}`);
    }

    function bumpBusy(delta: number) {
      busyCountRef.current = Math.max(0, busyCountRef.current + delta);
      setBusyImages(busyCountRef.current);
    }

    // Load the image for one page (only once, only when near the reader)
    function applyImage(pn: number) {
      if (!flipRef.current) return;
      if (loadedRef.current.has(pn)) return;
      const p = pagesRef.current.find((x) => x.page_number === pn);
      const el = flipRef.current.querySelector<HTMLElement>(
        `.pageDiv[data-page-number="${pn}"]`
      );
      if (!p || !el) return;
      loadedRef.current.add(pn);
      bumpBusy(1);
      const img = new Image();
      img.onload = () => {
        el.style.backgroundImage = `url("${imgUrl(p.image_path)}")`;
        el.classList.remove("pageLoading");
        el.classList.remove("pageError");
        bumpBusy(-1);
      };
      img.onerror = () => {
        el.classList.remove("pageLoading");
        el.classList.add("pageError");
        bumpBusy(-1);
      };
      img.src = imgUrl(p.image_path);
    }

    // Make sure every page close to what the reader sees is loaded:
    // the visible spread, 2 pages behind and 3 pages ahead.
    function ensureNear() {
      if (!initedRef.current || !flipRef.current || !window.jQuery) return;
      let view: number[] = [];
      try {
        view = window.jQuery(flipRef.current).turn("view");
      } catch {
        return;
      }
      const total = pagesRef.current.length;
      const vis = view.filter((n: number) => n > 0);
      if (vis.length === 0) return;
      const from = Math.max(1, Math.min(...vis) - 2);
      const to = Math.min(total, Math.max(...vis) + 3);
      for (let n = from; n <= to; n++) applyImage(n);
    }

    function rebuildOverlays() {
      const flip = flipRef.current;
      if (!flip) return;
      flip.querySelectorAll(".ovl").forEach((n) => n.remove());
      const allLinks = linksRef.current;
      const allComments = commentsRef.current;
      flip.querySelectorAll<HTMLElement>(".pageDiv").forEach((pd) => {
        const pn = Number(pd.dataset.pageNumber);

        allLinks
          .filter((l) => l.page_number === pn)
          .forEach((l) => {
            const box = document.createElement("div");
            box.className = "ovl linkHotspot";
            box.style.left = l.x + "%";
            box.style.top = l.y + "%";
            box.style.width = l.w + "%";
            box.style.height = l.h + "%";
            if (l.label) box.title = l.label;
            box.addEventListener("click", (ev) => {
              ev.stopPropagation();
              if (!commentModeRef.current && l.url) {
                window.open(l.url, "_blank", "noopener");
              }
            });
            pd.appendChild(box);
          });

        // Replies per parent comment, so pin numbers grow when people reply.
        const replyCounts = new Map<string, number>();
        allComments.forEach((c) => {
          if (c.parent_id) {
            replyCounts.set(c.parent_id, (replyCounts.get(c.parent_id) || 0) + 1);
          }
        });
        const totalFor = (c: CommentRow) => 1 + (replyCounts.get(c.id) || 0);

        const openThread = (first: CommentRow) => {
          setComposer(null);
          setPanelFocus({ commentId: first.id, nonce: Date.now() });
          setPanelOpen(true);
        };

        const groups = new Map<string, CommentRow[]>();
        // Positioned comments become clustered pins at their exact spot.
        allComments
          .filter((c) => c.page_number === pn && !c.parent_id && c.x !== null && c.y !== null)
          .forEach((c) => {
            const k = keyOf(c);
            const arr = groups.get(k) || [];
            arr.push(c);
            groups.set(k, arr);
          });
        groups.forEach((arr) => {
          const c0 = arr[0];
          const pin = document.createElement("button");
          pin.className = "ovl commentPin";
          pin.textContent = String(arr.reduce((n, c) => n + totalFor(c), 0));
          pin.style.left = (c0.x || 0) + "%";
          pin.style.top = (c0.y || 0) + "%";
          pin.dataset.pageNumber = String(pn);
          pin.dataset.commentId = c0.id;
          pin.title = "Show this comment in the team panel";
          pin.addEventListener("click", (ev) => {
            ev.stopPropagation();
            openThread(c0);
          });
          pd.appendChild(pin);
        });

        // Comments posted from the team panel have no exact position on the
        // page. Group them into one "page comments" pin at the top-right of
        // the page so their number changes live as teammates comment.
        const loose = allComments.filter(
          (c) =>
            c.page_number === pn &&
            !c.parent_id &&
            (c.x === null || c.y === null)
        );
        if (loose.length > 0) {
          const pin = document.createElement("button");
          pin.className = "ovl commentPin pagePin";
          pin.textContent = String(loose.reduce((n, c) => n + totalFor(c), 0));
          pin.style.left = "92%";
          pin.style.top = "7%";
          pin.dataset.pageNumber = String(pn);
          pin.dataset.commentId = loose[0].id;
          pin.title = "Show the page comments in the team panel";
          pin.addEventListener("click", (ev) => {
            ev.stopPropagation();
            openThread(loose[0]);
          });
          pd.appendChild(pin);
        }
      });
    }

    function buildAndInit(aspect: number, startAt = 0) {
      if (cancelled || !window.jQuery || !flipRef.current) return;
      aspectRef.current = aspect;
      const pages = pagesRef.current;
      pages.forEach((p) => {
        const d = document.createElement("div");
        d.className = "pageDiv pageLoading";
        d.dataset.pageNumber = String(p.page_number);
        // No backgroundImage here - images load on demand via ensureNear().
        flipRef.current!.appendChild(d);
      });
      const size = computeSize(aspect);
      window.jQuery(flipRef.current).turn({
        width: size.w,
        height: size.h,
        autoCenter: true,
        display: size.single ? "single" : "double",
        elevation: 50,
        duration: 800,
        gradients: true,
        acceleration: true,
        when: {
          turning: function () {
            ensureNear();
          },
          turned: function (_e: unknown, _page: number) {
            updateLabel();
            ensureNear();
            if (flipRef.current && window.jQuery) {
              try {
                const view: number[] = window.jQuery(flipRef.current).turn("view");
                const vis = view.filter((n: number) => n > 0);
                if (vis.length) saveState(vis[0]);
              } catch {
                /* ignore */
              }
            }
          },
        },
      });
      initedRef.current = true;
      rebuildRef.current = rebuildOverlays;
      rebuildOverlays();
      updateLabel();
      ensureNear();
      setPhase("ready");

      // Where to open: startAt (live rebuild keeps the reader's spot), else
      // the deep-link page (?page=N from a notification), else page 1.
      const startPage =
        startAt || (targetPageRef.current > 1 ? targetPageRef.current : 0);
      if (startPage > 1) {
        const t = Math.min(startPage, Math.max(1, pages.length));
        setTimeout(() => {
          try {
            window.jQuery(flipRef.current!).turn("page", t);
          } catch {
            /* ignore */
          }
        }, 80);
      }
    }

    // ---- live self-heal ----
    // When the admin uploads, replaces, swaps or deletes pages (or edits
    // link hotspots), refresh this reader WITHOUT a reload and keep the
    // reader on their current page. This is what used to leave a magazine
    // stuck "recreating/reindexing": mid-renumber data never refreshed.
    let rebuilding = false;
    let rebuildQueued = false;

    function rebuildBook() {
      if (!window.jQuery || !flipRef.current) return;
      let keepAt = 1;
      try {
        const view: number[] = window.jQuery(flipRef.current).turn("view");
        const vis = view.filter((n: number) => n > 0);
        if (vis.length) keepAt = Math.min(...vis);
      } catch {
        /* ignore */
      }
      initedRef.current = false;
      try {
        window.jQuery(flipRef.current).turn("destroy");
      } catch {
        /* ignore */
      }
      flipRef.current.innerHTML = "";
      loadedRef.current.clear();
      busyCountRef.current = 0;
      setBusyImages(0);
      buildAndInit(aspectRef.current, keepAt);
    }

    async function refreshBook() {
      if (!supabase || cancelled || !bookIdRef.current) return;
      if (rebuilding) {
        rebuildQueued = true;
        return;
      }
      rebuilding = true;
      try {
        const [{ data: pgs }, { data: lks }] = await Promise.all([
          supabase
            .from("pages")
            .select("*")
            .eq("book_id", bookIdRef.current)
            .order("page_number", { ascending: true }),
          supabase.from("links").select("*").eq("book_id", bookIdRef.current),
        ]);
        if (cancelled) return;
        const newPages = (pgs as PageRow[]) || [];
        const newLinks = (lks as LinkRow[]) || [];
        const pageSig = JSON.stringify(
          newPages.map((p) => [p.id, p.page_number, p.image_path])
        );
        const oldPageSig = JSON.stringify(
          pagesRef.current.map((p) => [p.id, p.page_number, p.image_path])
        );
        const linkSig = JSON.stringify(
          newLinks.map((l) => [l.id, l.page_number, l.url, l.x, l.y, l.w, l.h, l.label])
        );
        const oldLinkSig = JSON.stringify(
          linksRef.current.map((l) => [l.id, l.page_number, l.url, l.x, l.y, l.w, l.h, l.label])
        );
        if (pageSig === oldPageSig && linkSig === oldLinkSig) return;
        if (newPages.length === 0) {
          setErrMsg(
            "This magazine has no pages anymore (they were removed in the Admin area)."
          );
          setPhase("error");
          return;
        }
        pagesRef.current = newPages;
        linksRef.current = newLinks;
        setPageCount(newPages.length);
        setLinks(newLinks);
        if (initedRef.current) rebuildBook();
      } catch {
        /* transient network error — the next change retries */
      } finally {
        rebuilding = false;
        if (rebuildQueued && !cancelled) {
          rebuildQueued = false;
          scheduleBookRefresh();
        }
      }
    }

    let refreshTimer: number | null = null;
    function scheduleBookRefresh() {
      // Debounce: one admin action fires several realtime events at once;
      // refresh once, after things have settled.
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        refreshBook();
      }, 700);
    }

    async function boot() {
      if (!supabase) {
        setErrMsg(
          "The app is missing its database settings. In Vercel, add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, then redeploy. See your Setup Guide (Part 4)."
        );
        setPhase("error");
        return;
      }
      const { data: sessData } = await supabase.auth.getSession();
      const sess = sessData?.session;
      if (!cancelled && sess?.user) {
        setSessionEmail(sess.user.email || null);
        userIdRef.current = sess.user.id;
      }

      const { data: bk } = await supabase
        .from("books")
        .select("*")
        .eq("slug", slug)
        .maybeSingle();
      if (cancelled) return;
      if (!bk) {
        setErrMsg("Magazine not found. Check the address, or create the magazine in the Admin area first.");
        setPhase("error");
        return;
      }
      const bookRow = bk as Book;
      setBook(bookRow);
      bookIdRef.current = bookRow.id;

      // Deep link support: /read/slug?page=5 opens straight at page 5.
      try {
        const q = new URLSearchParams(window.location.search);
        const qPage = Number(q.get("page") || 0);
        if (qPage >= 1) targetPageRef.current = Math.floor(qPage);
      } catch {
        /* ignore */
      }

      const { data: pgs } = await supabase
        .from("pages")
        .select("*")
        .eq("book_id", bookRow.id)
        .order("page_number", { ascending: true });
      if (cancelled) return;
      const pages = (pgs as PageRow[]) || [];
      pagesRef.current = pages;
      setPageCount(pages.length);
      if (pages.length === 0) {
        setErrMsg("This magazine has no pages yet. Upload page images in the Admin area.");
        setPhase("error");
        return;
      }

      const [{ data: lks }, { data: cms }] = await Promise.all([
        supabase.from("links").select("*").eq("book_id", bookRow.id),
        supabase.from("comments").select("*").eq("book_id", bookRow.id).order("created_at"),
      ]);
      if (cancelled) return;
      linksRef.current = (lks as LinkRow[]) || [];
      setLinks(linksRef.current);
      applyComments((cms as CommentRow[]) || []);

      // Live comments: when teammates post or resolve something, refresh.
      commentsChanRef.current = supabase
        .channel(`book:${bookRow.id}:comments`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "comments", filter: `book_id=eq.${bookRow.id}` },
          () => {
            refreshComments();
          }
        )
        .subscribe();

      // Live pages/links: the book refreshes itself when the admin changes
      // it, instead of showing stale pages until a manual reload.
      pagesChanRef.current = supabase
        .channel(`book:${bookRow.id}:pages`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "pages", filter: `book_id=eq.${bookRow.id}` },
          () => scheduleBookRefresh()
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "links", filter: `book_id=eq.${bookRow.id}` },
          () => scheduleBookRefresh()
        )
        .subscribe();

      // Warm the connection to the storage host so the first images start
      // downloading sooner.
      try {
        const origin = new URL(imgUrl("x")).origin;
        if (!document.querySelector(`link[rel="preconnect"][href="${origin}"]`)) {
          const pre = document.createElement("link");
          pre.rel = "preconnect";
          pre.href = origin;
          pre.crossOrigin = "";
          document.head.appendChild(pre);
        }
      } catch {
        /* ignore */
      }

      if (sess?.user) {
        ensureProfile(sess.user.id, sess.user.email || null).then((p) => {
          if (!cancelled) setProfile(p);
        });
        const { data: st } = await supabase
          .from("states")
          .select("*")
          .eq("book_id", bookRow.id)
          .eq("user_id", sess.user.id)
          .maybeSingle();
        if (!cancelled && !targetPageRef.current && st && st.page_number > 1) {
          setWelcomeBack(st.page_number);
        }
      }

      try {
        await loadTurnScripts();
      } catch {
        if (!cancelled) {
          setErrMsg("The page-flipping library failed to load. Refresh the page and try again.");
          setPhase("error");
        }
        return;
      }
      if (cancelled) return;

      // Open the book immediately with an estimated shape, then quietly
      // correct the proportions once the first page has downloaded.
      buildAndInit(0.72);

      const first = new Image();
      first.onload = () => {
        if (cancelled) return;
        const ratio = first.naturalWidth / Math.max(1, first.naturalHeight);
        if (
          isFinite(ratio) &&
          ratio > 0.2 &&
          ratio < 3 &&
          Math.abs(ratio - aspectRef.current) > 0.02
        ) {
          aspectRef.current = ratio;
          onResize();
        }
      };
      first.onerror = () => {
        /* page shimmer shows the error instead */
      };
      first.src = imgUrl(pages[0].image_path);

      // Idle warm-up: quietly fetch a few pages beyond the ensureNear()
      // window while the reader looks at the cover, so fast flippers never
      // wait on a download.
      const warm = () => {
        if (cancelled || !initedRef.current || !flipRef.current || !window.jQuery) return;
        try {
          const view: number[] = window.jQuery(flipRef.current).turn("view");
          const vis = view.filter((n: number) => n > 0);
          if (!vis.length) return;
          const from = Math.max(...vis) + 4;
          const to = Math.min(pagesRef.current.length, Math.max(...vis) + 8);
          for (let n = from; n <= to; n++) applyImage(n);
        } catch {
          /* ignore */
        }
      };
      const w = window as unknown as {
        requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      };
      if (typeof w.requestIdleCallback === "function") {
        w.requestIdleCallback(warm, { timeout: 4000 });
      } else {
        window.setTimeout(warm, 1500);
      }
    }

    function onResize() {
      resetZoomIfAny();
      if (!initedRef.current || !flipRef.current || !window.jQuery) return;
      const size = computeSize(aspectRef.current);
      const f = window.jQuery(flipRef.current);
      try {
        const cur = f.turn("display");
        if ((cur === "single") !== size.single) {
          f.turn("display", size.single ? "single" : "double");
        }
        f.turn("size", size.w, size.h);
      } catch {
        /* ignore */
      }
    }
    // A window resize invalidates the pan offsets — start from a clean view.
    function resetZoomIfAny() {
      if (zoomRef.current.s !== 1) resetView();
    }

    // Place the comment composer at a point on a page. Used by the normal
    // click path AND by tap-through while zoomed (pan shield active). When
    // preHit is given (tap-through already resolved the element while the
    // shield was disabled), skip the second hit test — with the shield back
    // on top it would just find the shield again.
    function openComposerAt(cx: number, cy: number, preHit?: HTMLElement | null) {
      if (!commentModeRef.current) return;
      const el =
        preHit !== undefined ? preHit : (document.elementFromPoint(cx, cy) as HTMLElement | null);
      if (!el) return;
      if (el.closest(".commentPin") || el.closest(".linkHotspot")) return;
      const pd = el.closest(".pageDiv") as HTMLElement | null;
      if (!pd) return;
      const r = pd.getBoundingClientRect();
      const x = ((cx - r.left) / Math.max(1, r.width)) * 100;
      const y = ((cy - r.top) / Math.max(1, r.height)) * 100;
      setComposer({
        page: Number(pd.dataset.pageNumber),
        x: Math.max(0, Math.min(100, x)),
        y: Math.max(0, Math.min(100, y)),
        left: cx,
        top: cy,
      });
    }

    function onClick(ev: MouseEvent) {
      openComposerAt(ev.clientX, ev.clientY);
    }

    // ---- zoom / pan / reset ----
    const activePointers = new Map<number, { x: number; y: number }>();
    let panStart: { px: number; py: number; tx: number; ty: number } | null = null;
    let pinchStart: { dist: number; s: number } | null = null;
    let dragMoved = false;

    // A tap (no real drag) on the shield while zoomed: pass the click
    // through to whatever is under it (pins, hotspots, comment placement).
    function forwardTap(cx: number, cy: number) {
      const shield = shieldRef.current;
      if (!shield) return;
      shield.style.pointerEvents = "none";
      const el = document.elementFromPoint(cx, cy) as HTMLElement | null;
      shield.style.pointerEvents = "";
      if (!el) return;
      const pin = el.closest(".commentPin") as HTMLElement | null;
      if (pin) {
        pin.click();
        return;
      }
      const hot = el.closest(".linkHotspot") as HTMLElement | null;
      if (hot) {
        hot.click();
        return;
      }
      openComposerAt(cx, cy, el);
    }

    function onShieldDown(ev: PointerEvent) {
      if (zoomRef.current.s <= 1) return;
      const el = shieldRef.current;
      if (!el) return;
      try {
        el.setPointerCapture(ev.pointerId);
      } catch {
        /* pointer already gone (or synthetic) — pan still works below */
      }
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (activePointers.size === 1) {
        panStart = {
          px: ev.clientX,
          py: ev.clientY,
          tx: zoomRef.current.x,
          ty: zoomRef.current.y,
        };
        dragMoved = false;
        // Promote the layer only for the duration of a pan drag: texture
        // panning stays smooth, and on release the flag drops so the
        // raster is redone at the settled zoom (crisp pages again).
        wrapRef.current?.classList.add("panActive");
      } else if (activePointers.size === 2) {
        const [a, b] = Array.from(activePointers.values());
        pinchStart = { dist: Math.hypot(a.x - b.x, a.y - b.y), s: zoomRef.current.s };
        panStart = null;
        // Pinch changes the scale — the raster must follow it, so demote.
        wrapRef.current?.classList.remove("panActive");
      }
      ev.preventDefault();
    }

    function onShieldMove(ev: PointerEvent) {
      if (!activePointers.has(ev.pointerId)) return;
      activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      if (activePointers.size === 2 && pinchStart) {
        const [a, b] = Array.from(activePointers.values());
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d <= 0) return;
        dragMoved = true;
        zoomTo(pinchStart.s * (d / pinchStart.dist), (a.x + b.x) / 2, (a.y + b.y) / 2);
      } else if (panStart) {
        const dx = ev.clientX - panStart.px;
        const dy = ev.clientY - panStart.py;
        if (Math.abs(dx) + Math.abs(dy) > 4) dragMoved = true;
        const z = zoomRef.current;
        z.x = panStart.tx + dx;
        z.y = panStart.ty + dy;
        const c = clampPan(z);
        z.x = c.x;
        z.y = c.y;
        applyZoom();
        ev.preventDefault();
      }
    }

    function onShieldUp(ev: PointerEvent) {
      const had = activePointers.has(ev.pointerId);
      activePointers.delete(ev.pointerId);
      if (activePointers.size < 2) pinchStart = null;
      if (activePointers.size === 0 && panStart) {
        if (had && !dragMoved) forwardTap(ev.clientX, ev.clientY);
        panStart = null;
      }
      if (activePointers.size === 0) {
        // Back to normal rasterization: repaint at the settled zoom.
        wrapRef.current?.classList.remove("panActive");
      }
    }

    function onShieldDbl(ev: MouseEvent) {
      ev.preventDefault();
      if (zoomRef.current.s > 1.6) resetView();
      else zoomTo(2, ev.clientX, ev.clientY);
    }

    // Ctrl + wheel (trackpad pinch sends ctrlKey too) zooms around the cursor.
    function onWheel(ev: WheelEvent) {
      if (!ev.ctrlKey) return;
      const stage = wrapRef.current;
      if (!stage || !initedRef.current) return;
      const r = stage.getBoundingClientRect();
      if (
        ev.clientX < r.left ||
        ev.clientX > r.right ||
        ev.clientY < r.top ||
        ev.clientY > r.bottom
      )
        return;
      ev.preventDefault();
      zoomTo(zoomRef.current.s * (ev.deltaY < 0 ? 1.15 : 1 / 1.15), ev.clientX, ev.clientY);
    }

    function onKey(ev: KeyboardEvent) {
      if (!initedRef.current) return;
      const tag = (ev.target as HTMLElement)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT") return;
      if (ev.key === "ArrowLeft") prevNext(-1);
      if (ev.key === "ArrowRight") prevNext(1);
      if (ev.key === "+" || ev.key === "=") zoomTo(zoomRef.current.s * 1.25);
      if (ev.key === "-" || ev.key === "_") zoomTo(zoomRef.current.s / 1.25);
      if (ev.key === "0") resetView();
    }

    boot();

    window.addEventListener("resize", onResize);
    document.addEventListener("keydown", onKey);
    document.addEventListener("wheel", onWheel, { passive: false });
    const flipEl = flipRef.current;
    flipEl?.addEventListener("click", onClick);
    const shieldEl = shieldRef.current;
    shieldEl?.addEventListener("pointerdown", onShieldDown);
    shieldEl?.addEventListener("pointermove", onShieldMove);
    shieldEl?.addEventListener("pointerup", onShieldUp);
    shieldEl?.addEventListener("pointercancel", onShieldUp);
    shieldEl?.addEventListener("dblclick", onShieldDbl);

    let unsub: (() => void) | null = null;
    if (supabase) {
      const { data } = supabase.auth.onAuthStateChange((_e, s) => {
        setSessionEmail(s?.user?.email || null);
        userIdRef.current = s?.user?.id || null;
      });
      unsub = () => data.subscription.unsubscribe();
    }

    return () => {
      cancelled = true;
      window.removeEventListener("resize", onResize);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("wheel", onWheel);
      flipEl?.removeEventListener("click", onClick);
      const sh = shieldRef.current;
      sh?.removeEventListener("pointerdown", onShieldDown);
      sh?.removeEventListener("pointermove", onShieldMove);
      sh?.removeEventListener("pointerup", onShieldUp);
      sh?.removeEventListener("pointercancel", onShieldUp);
      sh?.removeEventListener("dblclick", onShieldDbl);
      if (unsub) unsub();
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
        refreshTimer = null;
      }
      if (commentsChanRef.current && supabase) {
        try {
          supabase.removeChannel(commentsChanRef.current);
        } catch {
          /* ignore */
        }
        commentsChanRef.current = null;
      }
      if (pagesChanRef.current && supabase) {
        try {
          supabase.removeChannel(pagesChanRef.current);
        } catch {
          /* ignore */
        }
        pagesChanRef.current = null;
      }
      if (initedRef.current && flipRef.current && window.jQuery) {
        try {
          window.jQuery(flipRef.current).turn("destroy").empty();
        } catch {
          /* ignore */
        }
      }
      initedRef.current = false;
      loadedRef.current = new Set();
      busyCountRef.current = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug]);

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

  // The flipbook container must ALWAYS be mounted (in every phase), because
  // buildAndInit() writes the page divs into it before phase becomes "ready".
  // Earlier versions only rendered it when ready, which deadlocked the reader
  // on "Loading magazine…" forever.
  return (
    <div>
      <header className="topbar readerBar">
        <div className="topLeft">
          {myRole && (
            <Link href="/" className="btn btnGhost" title={`You are ${myRole} of this magazine`}>
              <IconLibrary />
              <span className="hideSm">Library</span>
            </Link>
          )}
          {myRole && <span className={`roleChip role-${myRole}`}>{myRole}</span>}
        </div>
        <div className="topTitle">{book?.title}</div>
        <div className="topActions">
          <span className="pageNav">
            <button
              className="btn"
              title="First page"
              aria-label="First page"
              disabled={!pageCount}
              onClick={() => goToPage(1)}
            >
              <IconFirst />
            </button>
            <span className="pageLabel">{pageLabel}</span>
            <span className="jumpBox">
              <input
                className="pageJump"
                inputMode="numeric"
                pattern="[0-9]*"
                value={jumpPage}
                onChange={(e) => setJumpPage(e.target.value.replace(/[^\d]/g, ""))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submitJump();
                }}
                onBlur={() => setJumpPage(viewPages[0] ? String(viewPages[0]) : "")}
                title="Type a page number and press Enter"
                aria-label="Jump to page"
              />
              {pageCount > 0 && <span className="pageJumpTotal hideSm">/ {pageCount}</span>}
            </span>
            <button
              className="btn"
              title="Last page"
              aria-label="Last page"
              disabled={!pageCount}
              onClick={() => goToPage(pageCount)}
            >
              <IconLast />
            </button>
          </span>
          <button className="btn" aria-label="Previous page" onClick={() => prevNext(-1)}>
            <IconChevronLeft />
            <span className="hideSm">Prev</span>
          </button>
          <button className="btn" aria-label="Next page" onClick={() => prevNext(1)}>
            <span className="hideSm">Next</span>
            <IconChevronRight />
          </button>
          {book && (
            <PresenceBar
              bookId={book.id}
              userId={userIdRef.current}
              email={sessionEmail}
              displayName={profile?.display_name || ""}
              status={profile?.status || "available"}
              currentPage={viewPages[0] || 1}
              onSync={(list) => setPresenceList(list)}
            />
          )}
          {sessionEmail && userIdRef.current && (
            <NotificationBell userId={userIdRef.current} />
          )}
          <button
            className={"btn " + (commentMode ? "btnPrimary" : "")}
            onClick={toggleComments}
          >
            <IconChat />
            <span className="hideSm">{commentMode ? "Comments: ON" : "Comments"}</span>
          </button>
          {book && (
            <button
              className={"btn " + (panelOpen ? "btnPrimary" : "")}
              onClick={() => {
                if (!panelOpen) setPanelFocus(null);
                setPanelOpen(!panelOpen);
              }}
            >
              <IconPeople />
              <span className="hideSm">{panelOpen ? "Hide panel" : "Team panel"}</span>
            </button>
          )}
          {sessionEmail ? (
            <>
              <span className="muted small hideSm">{sessionEmail}</span>
              <button className="btn btnGhost" onClick={signOut}>
                <span className="hideSm">Log out</span>
                <IconClose />
              </button>
            </>
          ) : (
            <button className="btn btnPrimary" onClick={() => setShowLogin(true)}>
              Log in
            </button>
          )}
        </div>
      </header>

      {commentMode && (
        <div className="modeBanner">
          <strong>Comment mode is ON.</strong>
          <span>
            Click any spot on a page to write a comment there. Links are paused
            while commenting.
          </span>
          <button className="btn btnSmall" onClick={toggleComments}>
            Turn off
          </button>
        </div>
      )}

      {!commentMode && editingHere.length > 0 && (
        <div className="modeBanner editingBanner">
          <span>
            {editingHere[0].name} is editing page {editingHere[0].editing_page} right
            now — images may change as you read.
          </span>
        </div>
      )}

      {!commentMode && welcomeBack !== null && (
        <div className="modeBanner welcomeBanner">
          <span>Welcome back! You stopped at page {welcomeBack}.</span>
          <button className="btn btnSmall btnPrimary" onClick={continueReading}>
            Continue reading
          </button>
          <button className="btn btnSmall" onClick={() => setWelcomeBack(null)}>
            Start over
          </button>
        </div>
      )}

      <div className={"readerStage" + (commentMode ? " commentModeOn" : "")} ref={wrapRef}>
        {phase === "loading" && (
          <p className="muted" style={{ color: "#cfd4dc" }}>
            Loading magazine…
          </p>
        )}
        {phase === "error" && (
          <div className="card">
            <h2>Oops</h2>
            <p>{errMsg}</p>
            <Link className="btn" href="/">
              Back to library
            </Link>
          </div>
        )}
        <div className="zoomLayer" ref={zoomLayerRef}>
          <div id="flipbook" ref={flipRef} />
        </div>
        <div className="panShield" ref={shieldRef} />
        {phase === "ready" && (
          <div className="zoomCluster">
            <button
              className="btn"
              aria-label="Zoom out"
              title="Zoom out (-)"
              disabled={zoomPct <= 100}
              onClick={() => zoomTo(zoomRef.current.s / 1.25)}
            >
              <IconMinus />
            </button>
            <span className="zoomPct">{zoomPct}%</span>
            <button
              className="btn"
              aria-label="Zoom in"
              title="Zoom in (+) — drag to pan, double-click to zoom closer"
              disabled={zoomPct >= 300}
              onClick={() => zoomTo(zoomRef.current.s * 1.25)}
            >
              <IconPlus />
            </button>
            {zoomPct > 100 && (
              <button className="btn" title="Reset view (0)" onClick={resetView}>
                <IconTarget />
                <span className="hideSm">Reset</span>
              </button>
            )}
            <span className="zoomSep" />
            <button
              className="btn"
              title="Comment on a screenshot: drag a rectangle over the part of the page you want to capture"
              disabled={shotBusy}
              onClick={startShotSelect}
            >
              <IconCamera />
              <span className="hideSm">{shotBusy ? "Shooting…" : "Screenshot"}</span>
            </button>
          </div>
        )}
      </div>

      {selecting && (
        <>
          <div
            className="shotOverlay"
            onPointerDown={onSelDown}
            onPointerMove={onSelMove}
            onPointerUp={onSelUp}
            onPointerCancel={() => {
              selStartRef.current.active = false;
              setSelRect(null);
            }}
          >
            {selRect && selRect.w > 1 && selRect.h > 1 && (
              <div
                className="shotRect"
                style={{
                  left: selRect.x,
                  top: selRect.y,
                  width: selRect.w,
                  height: selRect.h,
                }}
              />
            )}
          </div>
          <div className="shotHint">
            <span>
              <strong>Screenshot:</strong> drag a rectangle over the part of the
              page you want to capture, then write your comment.
            </span>
            <button className="btn btnSmall" onClick={cancelShotSelect}>
              Cancel (Esc)
            </button>
          </div>
        </>
      )}

      {busyImages > 0 && (
        <div className="readerImgStatus">
          Preparing pages… {busyImages} left
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}

      {composer && (
        <div className="popup" style={{ left: clampLeft(composer.left), top: clampTop(composer.top) }}>
          <div className="popupTitle">New comment - page {composer.page}</div>
          {!sessionEmail && (
            <div className="errorBox">You need to log in to post a comment.</div>
          )}
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={3}
            placeholder="Write your comment…"
            autoFocus
          />
          <div className="popupActions">
            <button className="btn btnSmall btnPrimary" onClick={postComment}>
              Post comment
            </button>
            <button className="btn btnSmall" onClick={() => setComposer(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {panelOpen && book && (
        <CommentsPanel
          slug={book.slug}
          bookId={book.id}
          bookTitle={book.title}
          comments={comments}
          refresh={refreshComments}
          userId={userIdRef.current}
          userEmail={sessionEmail}
          displayName={profile?.display_name || ""}
          viewPages={viewPages}
          pageCount={pageCount}
          focus={panelFocus}
          onGoToPage={goToComment}
          pendingShot={shotAttach}
          onClose={() => {
            setPanelOpen(false);
            setPanelFocus(null);
          }}
        />
      )}

      {showLogin && (
        <div className="modalBack" onClick={() => setShowLogin(false)}>
          <div className="modalCard" onClick={(e) => e.stopPropagation()}>
            <LoginBox
              hint="Accounts are created in Supabase by the magazine owner (Setup Guide, Part 2)."
              onSignedIn={onSignedIn}
              onCancel={() => setShowLogin(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}