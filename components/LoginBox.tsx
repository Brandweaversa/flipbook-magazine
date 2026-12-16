"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

interface Props {
  hint?: string;
  onSignedIn?: (email: string, userId: string) => void;
  onCancel?: () => void;
}

export default function LoginBox({ hint, onSignedIn, onCancel }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setError("");
    setBusy(true);
    const { data, error: err } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (err) {
      if (err.message.includes("Invalid login credentials")) {
        setError("Wrong email or password. Check them and try again.");
      } else if (err.message.includes("Email not confirmed")) {
        setError("This account has not been confirmed. In Supabase > Authentication > Users, edit the user and confirm their email.");
      } else {
        setError(err.message);
      }
      return;
    }
    if (data?.user) {
      onSignedIn?.(data.user.email || email, data.user.id);
    }
  }

  return (
    <form className="loginBox" onSubmit={submit}>
      <h2>Log in</h2>
      {hint && <p className="muted small">{hint}</p>}
      <label>Email</label>
      <input
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="you@example.com"
        required
      />
      <label>Password</label>
      <input
        type="password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Your password"
        required
      />
      {error && <div className="errorBox">{error}</div>}
      <div className="popupActions">
        <button className="btn btnPrimary" type="submit" disabled={busy}>
          {busy ? "Checking…" : "Log in"}
        </button>
        {onCancel && (
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
