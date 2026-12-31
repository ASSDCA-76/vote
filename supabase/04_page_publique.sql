-- Version 32.2 : l'ordre du jour n'apparaît plus sur la page publique.
-- Il reste visible sur la page personnelle de chaque adhérent (lien de sa convocation).
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run.

create or replace function public.config_publique() returns jsonb
language sql security definer set search_path = public as $$ select _cfg_public() - 'odj' $$;

revoke all on function public.config_publique() from public;
grant execute on function public.config_publique() to anon, authenticated;

notify pgrst, 'reload schema';
