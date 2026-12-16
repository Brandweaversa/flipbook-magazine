"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase, supabaseReady } from "@/lib/supabase";
import { Book, PageRow } from "@/lib/types";
import { IconGear } from "./icons";

export default function HomeBooks() {
  const [loading, setLoading] = useState(true);
  const [books, setBooks] = useState<Book[]>([]);
  const [covers, setCovers] = useState<Record<string, { url: string; count: number }>>({});
  const [loggedIn, setLoggedIn] = useState(false);
  const [setupProblem, setSetupProblem] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!supabase) {
        setSetupProblem(true);
        setLoading(false);
        return;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      if (!cancelled) setLoggedIn(Boolean(sessionData?.session));

      const { data: bookRows } = await supabase
        .from("books")
        .select("*")
        .order("created_at", { ascending: true });
      const { data: pageRows } = await supabase
        .from("pages")
        .select("*")
        .order("page_number", { ascending: true });
      if (cancelled) return;

      const bk = (bookRows as Book[]) || [];
      const pg = (pageRows as PageRow[]) || [];
      const map: Record<string, { url: string; count: number }> = {};
      for (const b of bk) {
        const pagesOfBook = pg.filter((p) => p.book_id === b.id);
        map[b.id] = {
          url: pagesOfBook.length
            ? supabase!.storage.from("magazine-pages").getPublicUrl(pagesOfBook[0].image_path).data.publicUrl
            : "",
          count: pagesOfBook.length,
        };
      }
      setBooks(bk);
      setCovers(map);
      setLoading(false);
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (setupProblem) {
    return (
      <div className="pageWrap">
        <div className="card">
          <h2>Setup incomplete</h2>
          <p>
            The app is missing its database settings. In Vercel, add the two
            environment variables <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, then redeploy. See your
            Setup Guide (Part 4).
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="pageWrap">
      <header className="topbar">
        <div className="brand">Flipbook Library</div>
        <div className="topActions">
          {loggedIn && <span className="muted small">You are logged in</span>}
          <Link className="btn btnPrimary" href="/admin">
            <IconGear />
            Admin
          </Link>
        </div>
      </header>

      <main>
        <h1>Your magazines</h1>
        {!loggedIn && (
          <p className="muted">
            Readers can start reading right away. To upload magazine pages or
            manage everything, log in through the Admin button.
          </p>
        )}

        {loading && <p className="muted">Loading…</p>}

        {!loading && books.length === 0 && (
          <div className="card">
            <h2>No magazines yet</h2>
            <p>
              Click <strong>Admin</strong> at the top right, log in, create your
              first magazine and upload your page images. Full instructions are
              in your Setup Guide (Part 5).
            </p>
          </div>
        )}

        <div className="bookGrid">
          {books.map((b) => (
            <Link key={b.id} href={`/read/${b.slug}`} className="bookCard">
              <div className="cover">
                {covers[b.id]?.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={covers[b.id].url} alt={b.title} loading="lazy" />
                ) : (
                  <div className="coverEmpty">No pages yet</div>
                )}
              </div>
              <div className="bookMeta">
                <div className="bookTitle">{b.title}</div>
                <div className="muted small">{covers[b.id]?.count ?? 0} pages</div>
              </div>
              <div className="readBtn">Read</div>
            </Link>
          ))}
        </div>
      </main>
    </div>
  );
}