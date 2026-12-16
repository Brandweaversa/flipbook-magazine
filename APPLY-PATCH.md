# Collaboration Upgrade - Easy Install (5 steps, about 10 minutes)

This patch adds teamwork features to your flipbook magazine and keeps all the
speed fixes you already have. You need: this folder, your Supabase project
(open in a browser tab), and your repo open in VS Code / GitHub Desktop.

---

## STEP 1 - Run the database upgrade (do this first, takes 2 minutes)

1. Open your project at  https://supabase.com/dashboard  (the
   `ofendjfxjcplaldqypdd` project you already use).
2. In the left sidebar click  **SQL Editor**.
3. Click  **New query**.
4. Open the file  `supabase/collab-schema.sql`  from this folder, select ALL
   of its text, copy it, and paste it into the query box.
5. Click the  **RUN**  button.
6. You should see  **"Success. No rows returned"**. That is success.
   (It is safe to run this file twice - nothing will duplicate.)

## STEP 2 - Copy the patch files into your repo

1. Unzip `flipbook-collab-patch.zip` anywhere (Desktop is fine).
2. You get a folder with `app/`, `components/`, `lib/`, `supabase/` and this
   file. Select ALL of those folders and files, Copy.
3. Paste them into your repo folder  `C:\Users\User\Documents\flipbook-magazine`
4. When Windows asks about replacing files, click  **Replace the files in the
   destination**. The folders merge themselves - you are doing it right.

## STEP 3 - Check it in VS Code

Open VS Code (your repo). Press  Ctrl+Shift+G  (Source Control). You should
see changed files like `Reader.tsx`, `AdminApp.tsx`, `globals.css` and new
files like `CommentsPanel.tsx`, `TeamPanel.tsx`, `collab-schema.sql`.
Nothing else to do here - just a visual check.

## STEP 4 - Commit and Push with GitHub Desktop

1. Open GitHub Desktop. It will show all the changes.
2. In the box at the bottom-left type:  `Collaboration features`
3. Click  **Commit to main**.
4. Click  **Push origin**  (top bar).
5. Wait about 1 minute. Vercel redeploys your site automatically.

## STEP 5 - Try it out

- Open your live magazine:  https://flipbook-magazine-chi.vercel.app/read/asambe-v7
- Top bar now shows **coloured avatar dots** (everyone viewing right now)
  and a **bell** (your notifications) when you are logged in.
- Click **Team panel** for page comments, the team **Discussion**, and the
  live **Activity** feed.
- In **Admin area** (log in) you now get: a **Team on this magazine** panel
  (assign people + roles + availability), the notification bell, and the
  live presence dots. Replacing or uploading pages now notifies teammates
  and writes to the activity feed automatically.

---

## Where each feature lives

| Feature | Where you find it |
| --- | --- |
| Assign team members to magazines | Admin area > "Team on this magazine" |
| Real-time activity indicators | Avatar dots in reader + admin top bars |
| Who is working on a magazine now | Presence dots ("N online") in the top bar |
| Who is editing a particular page | Gold ring on their dot + yellow banner on that page (admin is "editing" while a page is selected in the link editor) |
| Live comments & discussions | Team panel drawer, updates instantly |
| Page-specific comments | Pin comments on pages + "This page" tab |
| @mention teammates | Type @ in the panel composer, pick a person |
| Reply to comments | "Reply" button on any thread |
| Resolve / Reopen comments | "Resolve" / "Reopen" buttons on a thread |
| Attach reference images | "Attach image" next to Post (auto-shrunk) |
| Internal team discussions | "Discussion" tab (only visible logged-in) |
| Notifications of changes | The bell: mentions, replies, resolutions, page changes, assignments |
| Collaboration activity feed | "Activity" tab + same feed style events |
| Availability indicators | Availability dropdown in admin; dot outline in presence |

## Notes

- Notifications about page changes go to people you **assigned to the
  magazine** in the Team panel (not to the whole internet).
- The public web link still works for readers without accounts. They show
  as "Guest" dots and cannot see the internal discussion or the activity
  feed.
- All new images (pages and comment attachments) are automatically resized
  in your browser before upload, so the magazine stays fast.
- Speed fixes from the earlier patch (instant open, shimmer pages, lazy
  loading, Replace button) are untouched and still in place.
