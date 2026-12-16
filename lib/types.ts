export interface Book {
  id: string;
  slug: string;
  title: string;
  created_at: string;
}

export interface PageRow {
  id: string;
  book_id: string;
  page_number: number;
  image_path: string;
  created_at: string;
}

export interface LinkRow {
  id: string;
  book_id: string;
  page_number: number;
  label: string | null;
  url: string;
  x: number;
  y: number;
  w: number;
  h: number;
  created_at: string;
}

export interface CommentRow {
  id: string;
  book_id: string;
  page_number: number | null;
  user_id: string;
  email: string | null;
  body: string;
  x: number | null;
  y: number | null;
  created_at: string;
  // collaboration fields (added by supabase/collab-schema.sql)
  parent_id: string | null;
  resolved: boolean;
  resolved_at: string | null;
  resolved_by: string | null;
  mentions: string[] | null;
  attachment_path: string | null;
  updated_at: string;
}

export interface StateRow {
  id: string;
  book_id: string;
  user_id: string;
  page_number: number;
  updated_at: string;
}

export interface ProfileRow {
  id: string;
  email: string | null;
  display_name: string | null;
  color: string | null;
  status: string | null;
  created_at: string;
}

export interface MemberRow {
  id: string;
  book_id: string;
  user_id: string;
  role: string;
  created_at: string;
  // merged in from profiles by getTeam()
  display_name?: string | null;
  email?: string | null;
  color?: string | null;
  status?: string | null;
}

export interface NotificationRow {
  id: string;
  user_id: string;
  actor_id: string | null;
  actor_name: string | null;
  type: string;
  book_id: string | null;
  book_title: string | null;
  slug: string | null;
  page_number: number | null;
  body: string;
  link: string | null;
  read: boolean;
  created_at: string;
}

export interface ActivityRow {
  id: string;
  book_id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  object_type: string;
  page_number: number | null;
  details: string | null;
  created_at: string;
}
