-- Allow game reactions in content_reactions.kind (202612300001 created the
-- table with kind IN ('movie','tv')). Games reuse tmdb_id as the game id.
-- Apply after 202612300001: Supabase Dashboard → SQL Editor → Run.

DO $$
DECLARE
  con text;
BEGIN
  SELECT conname INTO con
  FROM pg_constraint
  WHERE conrelid = 'public.content_reactions'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%kind%';
  IF con IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.content_reactions DROP CONSTRAINT ' || quote_ident(con);
  END IF;
END $$;

ALTER TABLE public.content_reactions
  ADD CONSTRAINT content_reactions_kind_check
  CHECK (kind IN ('movie', 'tv', 'game'));
