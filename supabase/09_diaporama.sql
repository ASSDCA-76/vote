-- Version 34 : diaporama de l'ancienne application.
--  * repères du PowerPoint : [VOTE n], [QUORUM], [ODJ], [CHIFFRES], [CANDIDATS], [RESULTATS], [COMMENT VOTER], [CLOTURE]
--    remplacés à l'écran par des diapositives générées par l'application ;
--  * télécommande : l'écran de la salle peut faire avancer la présentation (navigateur connecté à l'administration) ;
--  * fiches des candidats : photo et présentation, affichées avant et pendant l'élection.
-- À exécuter après 08_pause.sql. Le script peut être relancé sans risque.

alter table public.diapos alter column image drop not null;
alter table public.diapos add column if not exists genre text;
do $$ begin
  alter table public.diapos add constraint diapos_genre_ck check (genre is null or genre in ('vote', 'quorum', 'odj', 'chiffres', 'candidats', 'resultats', 'cloture', 'voter'));
exception when duplicate_object then null; end $$;

-- Fiches des candidats, retrouvées par leur nom (elles survivent à la modification d'une élection).
create table if not exists public.candidats (
  cle text primary key,
  nom text not null,
  photo text,
  presentation text not null default '',
  maj timestamptz not null default now()
);
alter table public.candidats enable row level security;
revoke all on public.candidats from anon, authenticated;

-- Élection présentée par la diapositive [CANDIDATS] : la prochaine élection non close, sinon la dernière.
create or replace function public._election_courante() returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select id from resolutions where type = 'election' and not essai and statut <> 'clos' order by ordre limit 1),
    (select id from resolutions where type = 'election' and not essai order by ordre desc limit 1));
$$;

-- Fiches (sans photo) des candidats d'une élection, par option.
create or replace function public._fiches(rid bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(o.id::text, jsonb_build_object('nom', o.libelle, 'texte', coalesce(c.presentation, ''), 'photo', c.photo is not null)), '{}'::jsonb)
  from options o left join candidats c on c.cle = _norm(o.libelle) where o.resolution_id = rid;
$$;

-- Données des diapositives générées, selon la vue affichée.
create or replace function public._ecran_extra(v text, rid bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c jsonb := _cfg(); e bigint;
begin
  if v = 'odj' then
    return jsonb_build_object('odj', coalesce(c->'odj', '[]'::jsonb), 'resolutions', (select coalesce(jsonb_agg(jsonb_build_object('ordre', ordre, 'titre', titre, 'statut', statut, 'type', type) order by ordre), '[]'::jsonb) from resolutions where not essai));
  elsif v = 'chiffres' then
    return jsonb_build_object('titre', coalesce(c->>'chiffres_titre', 'L’ASSDCA en chiffres'), 'texte', coalesce(c->>'chiffres', ''));
  elsif v = 'cloture' then
    return jsonb_build_object('texte', coalesce(c->>'merci_texte', 'Merci de votre présence et de votre engagement à nos côtés.'),
      'lien_don', case when coalesce(c->>'lien_don', '') ~ '^https://[^\s"<>]+$' then c->>'lien_don' end);
  elsif v = 'candidats' then
    e := _election_courante();
    if e is null then return null; end if;
    return (select jsonb_build_object('id', r.id, 'ordre', r.ordre, 'titre', r.titre, 'nb_choix', r.nb_choix, 'options', _options(r.id), 'fiches', _fiches(r.id)) from resolutions r where r.id = e);
  elsif rid is not null and exists (select 1 from resolutions where id = rid and type = 'election') then
    return jsonb_build_object('fiches', _fiches(rid));
  end if;
  return null;
end $$;

-- Photos des candidats d'une élection (chargées une fois par l'écran, pas à chaque rafraîchissement).
create or replace function public.ecran_photos(k text, rid bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k <> _cfg()->>'ecran_cle' then raise exception 'Écran non autorisé.' using errcode = '28000'; end if;
  return (select coalesce(jsonb_object_agg(o.id::text, c.photo), '{}'::jsonb) from options o join candidats c on c.cle = _norm(o.libelle)
    where o.resolution_id = coalesce(rid, _election_courante()) and c.photo is not null);
end $$;

-- Fiche d'un candidat : photo (null = inchangée, '' = supprimée) et présentation.
create or replace function public.admin_candidat(tok text, nom text, photo text, presentation text) returns void
language plpgsql security definer set search_path = public as $$
declare k text := _norm(nom);
begin
  perform _verifier_admin(tok);
  if coalesce(k, '') = '' then raise exception 'Nom du candidat manquant.'; end if;
  if photo is not null and photo <> '' and (photo !~ '^data:image/jpeg;base64,[A-Za-z0-9+/]+={0,2}$' or length(photo) > 400000) then raise exception 'Photo invalide (JPEG de moins de 300 Ko).'; end if;
  if length(coalesce(presentation, '')) > 400 then raise exception 'Présentation trop longue (400 caractères au plus).'; end if;
  insert into candidats (cle, nom, photo, presentation) values (k, nom, nullif(photo, ''), coalesce(presentation, ''))
  on conflict (cle) do update set nom = excluded.nom, presentation = excluded.presentation, maj = now(),
    photo = case when admin_candidat.photo is null then candidats.photo when admin_candidat.photo = '' then null else admin_candidat.photo end;
end $$;

create or replace function public.admin_candidats(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return (select coalesce(jsonb_object_agg(cle, jsonb_build_object('nom', nom, 'photo', photo, 'presentation', presentation)), '{}'::jsonb) from candidats);
end $$;

-- Diapositive générée par l'application (pas d'image) : repère du PowerPoint.
create or replace function public.admin_diapo_generee(tok text, ordre int, genre text, rid bigint default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare i bigint;
begin
  perform _verifier_admin(tok);
  if genre not in ('vote', 'quorum', 'odj', 'chiffres', 'candidats', 'resultats', 'cloture', 'voter') then raise exception 'Repère inconnu.'; end if;
  if rid is not null and not exists (select 1 from resolutions where id = rid) then raise exception 'Résolution introuvable.'; end if;
  insert into diapos (ordre, image, genre, resolution_id) values (admin_diapo_generee.ordre, null, genre, rid) returning id into i;
  return i;
end $$;

-- Affiche une diapositive. Une diapositive générée affiche la vue correspondante ; un repère [VOTE n] annonce le vote.
create or replace function public.admin_diapo(tok text, i bigint) returns void
language plpgsql security definer set search_path = public as $$
declare d diapos; r resolutions;
begin
  perform _verifier_admin(tok);
  if jsonb_typeof(_cfg()->'pause') = 'object' then raise exception 'La séance est suspendue : reprenez-la avant de changer de diapositive.'; end if;
  select * into d from diapos where id = i;
  if not found then raise exception 'Diapositive introuvable.'; end if;
  perform _cfg_set('diapo', to_jsonb(i));
  if d.genre = 'vote' and d.resolution_id is not null then
    select * into r from resolutions where id = d.resolution_id;
    if r.statut = 'brouillon' and not exists (select 1 from resolutions where statut = 'ouvert') then
      update resolutions set statut = 'annonce' where id = r.id;
      update resolutions set statut = 'brouillon' where id <> r.id and statut = 'annonce';
    end if;
    perform _cfg_set('ecran', jsonb_build_object('vue', case when r.statut = 'clos' then 'resultat' else 'vote' end, 'resolution_id', r.id));
  elsif d.genre is not null and d.genre <> 'vote' then
    perform _cfg_set('ecran', jsonb_build_object('vue', case d.genre when 'quorum' then 'quorum' when 'resultats' then 'bilan' else d.genre end));
  else
    perform _cfg_set('ecran', '{"vue":"diapo"}'::jsonb);
  end if;
end $$;

-- Télécommande : diapositive suivante (pas = 1) ou précédente (pas = -1). Après la dernière : le bilan des votes.
create or replace function public.admin_avancer(tok text, pas int) returns void
language plpgsql security definer set search_path = public as $$
declare c jsonb := _cfg(); cur bigint := (c->>'diapo')::bigint; ids bigint[]; n int; p int;
begin
  perform _verifier_admin(tok);
  if jsonb_typeof(c->'pause') = 'object' then raise exception 'La séance est suspendue.'; end if;
  if exists (select 1 from resolutions where statut = 'ouvert') then raise exception 'Un vote est ouvert : clôturez-le d’abord.'; end if;
  select array_agg(id order by ordre, id) into ids from diapos;
  n := coalesce(cardinality(ids), 0);
  if n = 0 then raise exception 'Aucune diapositive chargée.'; end if;
  if c->'ecran'->>'vue' = 'bilan' and cur = ids[n] then
    if pas < 0 then perform admin_diapo(tok, ids[n]); end if;
    return;
  end if;
  p := coalesce(array_position(ids, cur), 0);
  if pas > 0 and p = n then perform _cfg_set('ecran', '{"vue":"bilan"}'::jsonb); return; end if;
  perform admin_diapo(tok, ids[greatest(1, least(n, p + sign(pas)::int))]);
end $$;

-- Régie et pupitre : les diapositives indiquent leur genre.
create or replace function public.admin_seance(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c jsonb;
begin
  perform _verifier_admin(tok);
  c := _cfg();
  return jsonb_build_object(
    'config', c - 'rappels' - 'espace_cle', 'quorum', _quorum(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nom', m.nom, 'prenom', m.prenom, 'present', m.present,
        'demande', m.demande_arrivee, 'arrive_le', m.arrive_le, 'signe', m.signe_le is not null, 'mandataire_id', m.mandataire_id,
        'sans_telephone', m.sans_telephone, 'vu', m.vu_le is not null, 'correspondance', m.correspondance is not null) order by m.nom, m.prenom), '[]'::jsonb) from membres m where m.actif),
    'resolutions', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'ordre', r.ordre, 'titre', r.titre, 'description', r.description,
        'type', r.type, 'nb_choix', r.nb_choix, 'secret', r.secret, 'essai', r.essai, 'statut', r.statut, 'ouvert_le', r.ouvert_le, 'clos_le', r.clos_le,
        'voix_attendues', r.voix_attendues, 'bulletins', r.bulletins, 'papier_attendus', r.papier_attendus, 'papier_saisis', r.papier_saisis,
        'demandes', cardinality(r.demandes_secret),
        'resultats', case when r.statut = 'clos' or not r.secret or r.type = 'election' then _resultats(r.id) else jsonb_build_object('bulletins', r.bulletins, 'blancs', 0, 'voix_attendues', r.voix_attendues, 'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'libelle', o.libelle, 'voix', null) order by o.ordre, o.id), '[]'::jsonb) from options o where o.resolution_id = r.id)) end,
        'restants', case when r.statut = 'ouvert' then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.prenom || ' ' || x.nom, 'sans_telephone', x.sans_telephone)), '[]'::jsonb)
             from membres x where x.actif and (x.present or exists (select 1 from membres p where p.id = x.mandataire_id and p.present))
             and x.correspondance is null and not exists (select 1 from participations pa where pa.resolution_id = r.id and pa.membre_id = x.id)) end) order by r.ordre, r.id), '[]'::jsonb) from resolutions r),
    'questions', (select coalesce(jsonb_agg(to_jsonb(q) - 'membre_id' order by q.id), '[]'::jsonb) from questions q where q.statut <> 'retiree'),
    'codes', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'cree', cree) order by cree), '[]'::jsonb) from codes where membre_id is null and cree > now() - interval '30 minutes'),
    'diapos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ordre', ordre, 'resolution_id', resolution_id, 'genre', genre) order by ordre), '[]'::jsonb) from diapos));
end $$;

-- Écran de la salle : données des diapositives générées.
create or replace function public.ecran_etat(k text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c jsonb := _cfg(); r resolutions; res jsonb := null; vue jsonb;
begin
  if k is null or k <> c->>'ecran_cle' then raise exception 'Écran non autorisé.' using errcode = '28000'; end if;
  vue := coalesce(c->'ecran', '{"vue":"diapo"}'::jsonb);
  if vue->>'resolution_id' is not null then select * into r from resolutions where id = (vue->>'resolution_id')::bigint; end if;
  if r.id is null then select * into r from resolutions where statut in ('ouvert', 'annonce') order by ordre limit 1; end if;
  if r.id is not null then
    res := jsonb_build_object('id', r.id, 'ordre', r.ordre, 'titre', r.titre, 'description', r.description, 'type', r.type, 'nb_choix', r.nb_choix,
      'secret', r.secret, 'essai', r.essai, 'statut', r.statut, 'bulletins', r.bulletins, 'voix_attendues', coalesce(r.voix_attendues, _voix()),
      'options', _options(r.id), 'demandes', cardinality(r.demandes_secret),
      'seuil', greatest(1, ceil((select count(*) from membres where actif and present) / 4.0))::int,
      'resultats', case when r.statut = 'clos' or (r.statut = 'ouvert' and r.type = 'election') then _resultats(r.id) end);
  end if;
  return jsonb_build_object('vue', vue, 'diapo', c->'diapo', 'titre', c->>'titre', 'date_ag', c->>'date_ag', 'lieu', c->>'lieu',
    'quorum', _quorum(), 'resolution', res, 'parole_ouverte', coalesce((c->>'parole_ouverte')::boolean, false),
    'parole', (select jsonb_build_object('auteur', auteur, 'theme', theme) from questions where statut = 'parole' order by id limit 1),
    'attente', (select count(*) from questions where statut = 'attente'),
    'extra', _ecran_extra(vue->>'vue', r.id),
    'bilan', case when vue->>'vue' = 'bilan' then (select coalesce(jsonb_agg(jsonb_build_object('ordre', x.ordre, 'titre', x.titre, 'type', x.type, 'nb_choix', x.nb_choix, 'resultats', _resultats(x.id)) order by x.ordre), '[]'::jsonb) from resolutions x where x.statut = 'clos' and not x.essai) end);
end $$;

-- Effacement des données personnelles : les photos des candidats aussi.
create or replace function public.admin_purger(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'PURGER' then raise exception 'Tapez PURGER pour confirmer.'; end if;
  if exists (select 1 from resolutions where statut = 'ouvert') then raise exception 'Un vote est encore ouvert.'; end if;
  delete from votes_correspondance; delete from bulletins_nominatifs; delete from participations; delete from codes;
  update questions set membre_id = null, auteur = '';
  delete from candidats; delete from envois; delete from admin_echecs; delete from membres; delete from journal;
  perform _cfg_set('purge', to_jsonb(now()));
  perform _noter('Données personnelles effacées après archivage : liste des adhérents, signatures, votes par correspondance, votes nominatifs, photos des candidats, historique des envois');
end $$;

revoke all on function public._election_courante(), public._fiches(bigint), public._ecran_extra(text, bigint) from public, anon, authenticated;
revoke all on function public.admin_candidat(text, text, text, text), public.admin_candidats(text), public.admin_diapo_generee(text, int, text, bigint),
  public.admin_avancer(text, int), public.ecran_photos(text, bigint) from public;
grant execute on function public.admin_candidat(text, text, text, text), public.admin_candidats(text), public.admin_diapo_generee(text, int, text, bigint),
  public.admin_avancer(text, int), public.ecran_photos(text, bigint), public.admin_diapo(text, bigint), public.admin_seance(text), public.ecran_etat(text), public.admin_purger(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
