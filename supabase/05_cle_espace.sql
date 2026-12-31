-- Version 32.3 : clé de lecture réservée à l'Espace ASSDCA.
-- L'Espace a besoin de l'ordre du jour (affichage et contrôle des points exigés par les statuts),
-- alors que la page publique ne le montre plus. Avec cette clé, et seulement avec elle,
-- il reçoit les mêmes informations que la page d'un adhérent : jamais d'adhérent, de vote ni d'émargement.
-- La clé se crée dans Administration > Réglages, puis se colle dans l'Espace (page Assemblée).
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run.

-- Créer ou renouveler la clé (équipe connectée uniquement)
create or replace function public.admin_cle_espace(tok text, nouvelle boolean default false) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if nouvelle or coalesce(_cfg()->>'espace_cle', '') = '' then
    perform _cfg_set('espace_cle', to_jsonb(encode(extensions.gen_random_bytes(24), 'hex')));
    perform _noter(case when nouvelle then 'Clé de l’Espace ASSDCA renouvelée' else 'Clé de l’Espace ASSDCA créée' end);
  end if;
  return _cfg()->>'espace_cle';
end $$;

-- Lecture par l'Espace : sans la bonne clé, rien n'est renvoyé
create or replace function public.config_espace(k text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c text := _cfg()->>'espace_cle';
begin
  if k is null or c is null or length(k) < 48 or k <> c then return null; end if;
  return _cfg_public();
end $$;

-- La clé ne peut pas être modifiée par les réglages ordinaires
create or replace function public.admin_config(tok text, nouvelle jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  perform _verifier_admin(tok);
  if nouvelle is not null then
    if coalesce(nouvelle->>'diner_lien', '') <> '' and nouvelle->>'diner_lien' !~ '^https://[^\s"<>]+$' then raise exception 'Le lien de paiement doit commencer par https://'; end if;
    if nouvelle ? 'ecran_cle' or nouvelle ? 'espace_cle' or nouvelle ? 'purge' then raise exception 'Réglage non modifiable ici.'; end if;
    update config set data = data || nouvelle where id = 1;
    perform _noter('Réglages de l’assemblée modifiés');
  end if;
  select data into d from config where id = 1;
  return d - 'espace_cle';
end $$;

revoke all on function public.admin_cle_espace(text, boolean), public.config_espace(text), public.admin_config(text, jsonb) from public;
grant execute on function public.admin_cle_espace(text, boolean), public.config_espace(text), public.admin_config(text, jsonb) to anon, authenticated;

notify pgrst, 'reload schema';
