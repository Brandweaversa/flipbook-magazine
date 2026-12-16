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
  page_number: number;
  user_id: string;
  email: string | null;
  body: string;
  x: number | null;
  y: number | null;
  created_at: string;
}

export interface StateRow {
  id: string;
  book_id: string;
  user_id: string;
  page_number: number;
  updated_at: string;
}
