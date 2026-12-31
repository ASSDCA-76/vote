-- ============================================================================
-- ASSDCA – Vote électronique de l'assemblée générale (version 31, en ligne)
-- Script d'installation de la base Supabase.
-- À coller une seule fois dans Supabase > SQL Editor > New query, puis « Run ».
--
-- Principe de sécurité : les tables ne sont JAMAIS lisibles directement depuis
-- internet. Tout passe par des fonctions qui vérifient un jeton :
--   * jeton d'administration (après le mot de passe de la régie) ;
--   * jeton personnel de l'adhérent (celui de son QR code), long et aléatoire.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tables
create table if not exists public.config (
  id int primary key default 1 check (id = 1),
  data jsonb not null default '{}'::jsonb
);
insert into public.config (id, data) values (1, jsonb_build_object(
  'titre', 'Assemblée générale ordinaire 2027',
  'date_ag', '2027-02-13T14:00:00+01:00',
  'accueil', '13 h 30',
  'lieu', 'Grand Casino de Dieppe',
  'adresse', '3 boulevard de Verdun – 76200 Dieppe',
  'odj', jsonb_build_array(
    'Rapport moral du Président et approbation',
    'Rapport d’activité 2026 et approbation',
    'Rapport financier 2026 et approbation',
    'Budget prévisionnel 2027 et approbation',
    'Élection des vérificateurs aux comptes 2027',
    'Élection du conseil d’administration',
    'Les projets : projet associatif CAP 2031, ressourcerie d’Envermeu, école de secourisme « Les Cadets de l’ASSDCA »',
    'Questions diverses'),
  'diner_prix', '20 €',
  'diner_limite', '17 janvier 2027 à minuit',
  'diner_lien', 'https://adherent.assdca.fr/collect/description/797861-k-assemblee-generale-2026-le-13-02-2026',
  'diner_menu', jsonb_build_array(
    'Pain de poisson, mayonnaise citronnée et mélange de jeunes pousses',
    'Suprême de volaille crémé au cidre, pomme pochée et riz parfumé',
    'Tarte aux poires et caramel façon grand-mère'),
  'candidatures', '3 février 2027',
  'expediteur', 'contact@assdca.fr',
  'etat', 'preparation'
)) on conflict (id) do nothing;

create table if not exists public.admin (
  id int primary key default 1 check (id = 1),
  hash text not null,
  echecs int not null default 0,
  bloque_jusqu timestamptz
);

create table if not exists public.admin_sessions (
  jeton text primary key,
  expire timestamptz not null
);

create table if not exists public.membres (
  id bigserial primary key,
  nom text not null,
  prenom text not null default '',
  email text,
  ac_id text,                       -- identifiant du contact AssoConnect
  jeton text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  cree_le timestamptz not null default now(),
  convoc_le timestamptz,            -- convocation envoyée (ou imprimée)
  convoc_mode text,                 -- 'email' ou 'papier'
  vu_le timestamptz,                -- première ouverture de sa page personnelle
  present boolean not null default false,
  arrive_le timestamptz,
  signature text,                   -- image de la signature (supprimée à la purge)
  signe_le timestamptz,
  mandataire_id bigint references public.membres(id) on delete set null,
  actif boolean not null default true
);
create index if not exists membres_nom on public.membres (lower(nom), lower(prenom));

create table if not exists public.envois (
  id bigserial primary key,
  le timestamptz not null default now(),
  type text not null,               -- convocation, rappel…
  programme_pour timestamptz,
  nb int not null default 0,
  detail text
);

create table if not exists public.journal (
  id bigserial primary key,
  le timestamptz not null default now(),
  texte text not null
);

alter table public.config enable row level security;
alter table public.admin enable row level security;
alter table public.admin_sessions enable row level security;
alter table public.membres enable row level security;
alter table public.envois enable row level security;
alter table public.journal enable row level security;
-- Aucune règle d'accès : seules les fonctions ci-dessous lisent et écrivent.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- ---------------------------------------------------------------- outils
create or replace function public._noter(t text) returns void
language sql security definer set search_path = public as $$
  insert into journal (texte) values (t);
$$;

create or replace function public._verifier_admin(tok text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from admin_sessions where expire < now();
  if tok is null or not exists (select 1 from admin_sessions where jeton = tok) then
    raise exception 'Session expirée : reconnectez-vous.' using errcode = '28000';
  end if;
  update admin_sessions set expire = now() + interval '12 hours' where jeton = tok;
end $$;

-- ---------------------------------------------------------------- administration : accès
create or replace function public.admin_etat() returns jsonb
language sql security definer set search_path = public as $$
  select jsonb_build_object('initialise', exists (select 1 from admin));
$$;

create or replace function public.admin_initialiser(mdp text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t text;
begin
  if exists (select 1 from admin) then raise exception 'Le mot de passe a déjà été défini.'; end if;
  if length(coalesce(mdp, '')) < 10 then raise exception 'Choisissez un mot de passe d’au moins 10 caractères.'; end if;
  insert into admin (hash) values (crypt(mdp, gen_salt('bf', 10)));
  t := encode(gen_random_bytes(24), 'hex');
  insert into admin_sessions values (t, now() + interval '12 hours');
  perform _noter('Mot de passe d’administration défini');
  return t;
end $$;

create or replace function public.admin_connexion(mdp text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare a admin; t text;
begin
  select * into a from admin where id = 1;
  if not found then raise exception 'Mot de passe pas encore défini.'; end if;
  if a.bloque_jusqu is not null and a.bloque_jusqu > now() then
    raise exception 'Trop d’essais : réessayez après %.', to_char(a.bloque_jusqu at time zone 'Europe/Paris', 'HH24:MI');
  end if;
  if a.hash <> crypt(coalesce(mdp, ''), a.hash) then
    update admin set
      bloque_jusqu = case when echecs + 1 >= 5 then now() + interval '15 minutes' else null end,
      echecs = case when echecs + 1 >= 5 then 0 else echecs + 1 end where id = 1;
    return null;  -- pas d'exception : l'échec doit être enregistré (une exception annulerait le compteur)
  end if;
  update admin set echecs = 0, bloque_jusqu = null where id = 1;
  t := encode(gen_random_bytes(24), 'hex');
  insert into admin_sessions values (t, now() + interval '12 hours');
  return t;
end $$;

create or replace function public.admin_changer_mdp(tok text, ancien text, nouveau text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _verifier_admin(tok);
  if not exists (select 1 from admin where hash = crypt(coalesce(ancien, ''), hash)) then raise exception 'Ancien mot de passe incorrect.'; end if;
  if length(coalesce(nouveau, '')) < 10 then raise exception 'Choisissez un mot de passe d’au moins 10 caractères.'; end if;
  update admin set hash = crypt(nouveau, gen_salt('bf', 10));
  delete from admin_sessions where jeton <> tok;
  perform _noter('Mot de passe d’administration modifié');
end $$;

create or replace function public.admin_deconnexion(tok text) returns void
language sql security definer set search_path = public as $$
  delete from admin_sessions where jeton = tok;
$$;

-- ---------------------------------------------------------------- administration : réglages
create or replace function public.admin_config(tok text, nouvelle jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  perform _verifier_admin(tok);
  if nouvelle is not null then
    update config set data = data || nouvelle where id = 1;
    perform _noter('Réglages de l’assemblée modifiés');
  end if;
  select data into d from config where id = 1;
  return d;
end $$;

-- ---------------------------------------------------------------- administration : adhérents
create or replace function public.admin_membres(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', m.id, 'nom', m.nom, 'prenom', m.prenom, 'email', m.email, 'ac_id', m.ac_id, 'jeton', m.jeton,
      'convoc_le', m.convoc_le, 'convoc_mode', m.convoc_mode, 'vu_le', m.vu_le, 'present', m.present,
      'mandataire_id', m.mandataire_id, 'actif', m.actif)
    order by lower(m.nom), lower(m.prenom)) from membres m), '[]'::jsonb);
end $$;

-- Import du fichier exporté d'AssoConnect : rows = [{nom, prenom, email, ac_id}, …]
-- Rapprochement : identifiant AssoConnect, sinon e-mail, sinon nom + prénom.
-- Les adhérents déjà présents gardent leur jeton (leur QR code reste valable).
create or replace function public.admin_importer(tok text, rows jsonb, desactiver_absents boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; m membres; ajoutes int := 0; maj int := 0; vus bigint[] := '{}'; desact int := 0;
  v_nom text; v_prenom text; v_email text; v_ac text;
begin
  perform _verifier_admin(tok);
  for r in select * from jsonb_array_elements(rows) loop
    v_nom := nullif(trim(r->>'nom'), ''); v_prenom := coalesce(trim(r->>'prenom'), '');
    v_email := nullif(lower(trim(r->>'email')), ''); v_ac := nullif(trim(r->>'ac_id'), '');
    continue when v_nom is null;
    m := null;
    if v_ac is not null then select * into m from membres where ac_id = v_ac limit 1; end if;
    if m.id is null and v_email is not null then select * into m from membres where lower(email) = v_email limit 1; end if;
    if m.id is null then select * into m from membres where lower(nom) = lower(v_nom) and lower(prenom) = lower(v_prenom) limit 1; end if;
    if m.id is null then
      insert into membres (nom, prenom, email, ac_id) values (upper(v_nom), v_prenom, v_email, v_ac) returning * into m;
      ajoutes := ajoutes + 1;
    else
      update membres set nom = upper(v_nom), prenom = v_prenom, email = coalesce(v_email, email), ac_id = coalesce(v_ac, ac_id), actif = true
        where id = m.id;
      maj := maj + 1;
    end if;
    vus := vus || m.id;
  end loop;
  if desactiver_absents then
    update membres set actif = false where actif and not (id = any (vus));
    get diagnostics desact = row_count;
  end if;
  perform _noter(format('Import AssoConnect : %s ajouté(s), %s mis à jour, %s retiré(s) de la liste', ajoutes, maj, desact));
  return jsonb_build_object('ajoutes', ajoutes, 'maj', maj, 'desactives', desact);
end $$;

create or replace function public.admin_membre_enregistrer(tok text, m jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare i bigint := nullif(m->>'id', '')::bigint;
begin
  perform _verifier_admin(tok);
  if coalesce(trim(m->>'nom'), '') = '' then raise exception 'Le nom est obligatoire.'; end if;
  if i is null then
    insert into membres (nom, prenom, email) values (upper(trim(m->>'nom')), coalesce(trim(m->>'prenom'), ''), nullif(lower(trim(m->>'email')), '')) returning id into i;
    perform _noter('Adhérent ajouté à la main : ' || upper(trim(m->>'nom')) || ' ' || coalesce(m->>'prenom', ''));
  else
    update membres set nom = upper(trim(m->>'nom')), prenom = coalesce(trim(m->>'prenom'), ''), email = nullif(lower(trim(m->>'email')), ''),
      actif = coalesce((m->>'actif')::boolean, actif) where id = i;
  end if;
  return i;
end $$;

create or replace function public.admin_membre_supprimer(tok text, i bigint) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform _verifier_admin(tok);
  select nom || ' ' || prenom into n from membres where id = i;
  delete from membres where id = i;
  perform _noter('Adhérent supprimé : ' || coalesce(n, '?'));
end $$;

-- Nouveau QR code pour un adhérent (en cas de perte ou de transfert du mail) : l'ancien ne marche plus.
create or replace function public.admin_membre_nouveau_jeton(tok text, i bigint) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t text := encode(gen_random_bytes(18), 'hex');
begin
  perform _verifier_admin(tok);
  update membres set jeton = t where id = i;
  perform _noter('Nouveau QR code personnel pour l’adhérent n° ' || i);
  return t;
end $$;

create or replace function public.admin_marquer_convoque(tok text, ids bigint[], mode text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform _verifier_admin(tok);
  update membres set convoc_le = now(), convoc_mode = mode where id = any (ids);
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.admin_noter_envoi(tok text, type text, programme_pour timestamptz, nb int, detail text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  insert into envois (type, programme_pour, nb, detail) values (type, programme_pour, nb, detail);
  perform _noter(format('%s : %s e-mail(s)%s', type, nb,
    case when programme_pour is null then ' envoyé(s)' else ' programmé(s) pour le ' || to_char(programme_pour at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24:MI') end));
end $$;

create or replace function public.admin_envois(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return coalesce((select jsonb_agg(to_jsonb(e) order by e.le desc) from envois e), '[]'::jsonb);
end $$;

create or replace function public.admin_journal(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return coalesce((select jsonb_agg(jsonb_build_object('le', j.le, 'texte', j.texte) order by j.id desc)
    from (select * from journal order by id desc limit 300) j), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------- public
-- Informations générales (page sans QR personnel, compte à rebours).
create or replace function public.config_publique() returns jsonb
language sql security definer set search_path = public as $$
  select data - 'expediteur' from config where id = 1;
$$;

-- Page personnelle de l'adhérent : son jeton suffit, rien d'autre n'est exposé.
create or replace function public.page_membre(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  select * into m from membres where jeton = j and actif;
  if not found then return null; end if;
  if m.vu_le is null then update membres set vu_le = now() where id = m.id; end if;
  return jsonb_build_object(
    'prenom', m.prenom, 'nom', m.nom, 'present', m.present,
    'config', (select data - 'expediteur' from config where id = 1));
end $$;

-- ---------------------------------------------------------------- droits
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.admin_etat(), public.admin_initialiser(text), public.admin_connexion(text),
  public.admin_changer_mdp(text, text, text), public.admin_deconnexion(text), public.admin_config(text, jsonb),
  public.admin_membres(text), public.admin_importer(text, jsonb, boolean), public.admin_membre_enregistrer(text, jsonb),
  public.admin_membre_supprimer(text, bigint), public.admin_membre_nouveau_jeton(text, bigint),
  public.admin_marquer_convoque(text, bigint[], text), public.admin_noter_envoi(text, text, timestamptz, int, text),
  public.admin_envois(text), public.admin_journal(text), public.config_publique(), public.page_membre(text)
  to anon;
