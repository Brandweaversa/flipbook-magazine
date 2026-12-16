"use client";

import { createClient, SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseReady = Boolean(url && anonKey);

export const supabase: SupabaseClient | null = supabaseReady
  ? createClient(url as string, anonKey as string)
  : null;

export const PAGES_BUCKET = "magazine-pages";
