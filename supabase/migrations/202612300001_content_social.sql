-- YouTube-style social layer for watch pages:
-- title reactions (like / dislike / repost), comment likes, comment timecodes,
-- and notifications for @mentions in comments.

-- 1. Comment timecode: playback second the comment refers to (nullable).
ALTER TABLE public.comments
  ADD COLUMN IF NOT EXISTS seconds INTEGER;

-- 2. Reactions per title/episode. Everyone can read counts; only the owner writes.
CREATE TABLE IF NOT EXISTS public.content_reactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('movie', 'tv')),
  tmdb_id INTEGER NOT NULL,
  season INTEGER NOT NULL DEFAULT 0,
  episode INTEGER NOT NULL DEFAULT 0,
  reaction TEXT NOT NULL CHECK (reaction IN ('like', 'dislike', 'repost')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, kind, tmdb_id, season, episode, reaction)
);

CREATE INDEX IF NOT EXISTS idx_content_reactions_title
  ON public.content_reactions (kind, tmdb_id, season, episode);

ALTER TABLE public.content_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "content_reactions_public_select" ON public.content_reactions;
CREATE POLICY "content_reactions_public_select"
  ON public.content_reactions FOR SELECT USING (true);

DROP POLICY IF EXISTS "content_reactions_insert_own" ON public.content_reactions;
CREATE POLICY "content_reactions_insert_own"
  ON public.content_reactions FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "content_reactions_delete_own" ON public.content_reactions;
CREATE POLICY "content_reactions_delete_own"
  ON public.content_reactions FOR DELETE USING (auth.uid() = user_id);

-- 3. Likes on individual comments.
CREATE TABLE IF NOT EXISTS public.comment_likes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id UUID REFERENCES public.comments(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comment_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_comment_likes_comment
  ON public.comment_likes (comment_id);

ALTER TABLE public.comment_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "comment_likes_public_select" ON public.comment_likes;
CREATE POLICY "comment_likes_public_select"
  ON public.comment_likes FOR SELECT USING (true);

DROP POLICY IF EXISTS "comment_likes_insert_own" ON public.comment_likes;
CREATE POLICY "comment_likes_insert_own"
  ON public.comment_likes FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "comment_likes_delete_own" ON public.comment_likes;
CREATE POLICY "comment_likes_delete_own"
  ON public.comment_likes FOR DELETE USING (auth.uid() = user_id);

-- 4. Allow notifying a mentioned user: you may insert a notification row about
-- yourself addressed to another user. The author column differs between
-- environments (related_user_id in the original schema, actor_id in prod),
-- so pick whichever exists.
DO $$
DECLARE
  author_column text;
BEGIN
  SELECT column_name INTO author_column
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'notifications'
    AND column_name IN ('related_user_id', 'actor_id')
  ORDER BY CASE column_name WHEN 'related_user_id' THEN 0 ELSE 1 END
  LIMIT 1;

  IF author_column IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "Users can notify via mentions" ON public.notifications';
    EXECUTE format(
      'CREATE POLICY "Users can notify via mentions" ON public.notifications FOR INSERT WITH CHECK (auth.uid() = %I)',
      author_column
    );
  END IF;
END $$;
