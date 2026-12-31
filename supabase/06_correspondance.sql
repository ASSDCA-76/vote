-- ============================================================================
-- Version 33 : vote par correspondance, départage à l'ancienneté, barres de
-- l'élection en direct sur l'écran de la salle.
-- À exécuter une fois dans Supabase : SQL Editor > New query > coller > Run.
-- Peut être exécuté plusieurs fois sans risque.
--
-- Vote par correspondance (projet de règlement intérieur, article 8) :
--   - la régie saisit chaque formulaire reçu au plus tard la veille de l'assemblée ;
--   - le membre ne peut plus voter en séance, être émargé ni donner pouvoir ;
--   - ses choix sont versés dans le décompte à l'ouverture de chaque vote, puis
--     effacés : il ne reste, comme pour les autres votes, que les compteurs.
-- Égalité pour le dernier siège (article 9) : le candidat le plus ancien dans
-- l'association est élu (date d'adhésion de l'export AssoConnect).
-- ============================================================================

alter table public.membres add column if not exists adhesion date;
alter table public.membres add column if not exists correspondance timestamptz;

create table if not exists public.votes_correspondance (
  membre_id bigint not null references public.membres(id) on delete cascade,
  resolution_id bigint not null references public.resolutions(id) on delete cascade,
  choix bigint[] not null default '{}',
  primary key (membre_id, resolution_id)
);
alter table public.votes_correspondance enable row level security;
revoke all on public.votes_correspondance from anon, authenticated;

-- ---------------------------------------------------------------- import : date d'adhésion
create or replace function public.admin_importer(tok text, rows jsonb, desactiver_absents boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; m membres; ajoutes int := 0; maj int := 0; vus bigint[] := '{}'; desact int := 0;
  v_nom text; v_prenom text; v_email text; v_ac text; v_adh date;
begin
  perform _verifier_admin(tok);
  for r in select * from jsonb_array_elements(rows) loop
    v_nom := nullif(trim(r->>'nom'), ''); v_prenom := coalesce(trim(r->>'prenom'), '');
    v_email := nullif(lower(trim(r->>'email')), ''); v_ac := nullif(trim(r->>'ac_id'), '');
    v_adh := case when coalesce(r->>'adhesion', '') ~ '^\d{4}-\d{2}-\d{2}$' then (r->>'adhesion')::date end;
    continue when v_nom is null;
    m := null;
    if v_ac is not null then select * into m from membres where ac_id = v_ac limit 1; end if;
    if m.id is null and v_email is not null then select * into m from membres where lower(email) = v_email limit 1; end if;
    if m.id is null then select * into m from membres where lower(nom) = lower(v_nom) and lower(prenom) = lower(v_prenom) limit 1; end if;
    if m.id is null then
      insert into membres (nom, prenom, email, ac_id, adhesion) values (upper(v_nom), v_prenom, v_email, v_ac, v_adh) returning * into m;
      ajoutes := ajoutes + 1;
    else
      update membres set nom = upper(v_nom), prenom = v_prenom, email = coalesce(v_email, email), ac_id = coalesce(v_ac, ac_id),
        adhesion = coalesce(v_adh, adhesion), actif = true where id = m.id;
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

-- ---------------------------------------------------------------- voix et quorum : les votes par correspondance comptent
create or replace function public._correspondants() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from membres where actif and correspondance is not null and not present and mandataire_id is null
$$;

create or replace function public._voix() returns int
language sql stable security definer set search_path = public as $$
  select (select count(*) from membres where actif and present)::int
       + (select count(*) from membres d join membres p on p.id = d.mandataire_id where d.actif and not d.present and p.present)::int
       + _correspondants()
$$;

create or replace function public._quorum() returns jsonb
language sql stable security definer set search_path = public as $$
  with n as (select count(*)::int total from membres where actif)
  select jsonb_build_object(
    'membres', n.total,
    'presents', (select count(*) from membres where actif and present),
    'representes', (select count(*) from membres d join membres p on p.id = d.mandataire_id where d.actif and not d.present and p.present),
    'correspondance', _correspondants(),
    'voix', _voix(),
    'seuil', floor(n.total * coalesce((_cfg()->>'quorum_fraction')::numeric, 0.5))::int + 1,
    'atteint', _voix() >= floor(n.total * coalesce((_cfg()->>'quorum_fraction')::numeric, 0.5))::int + 1,
    'clos', _cfg()->'emargement_clos')
  from n
$$;

-- ---------------------------------------------------------------- résultats : ancienneté des candidats (pour l'égalité)
-- Le candidat est retrouvé parmi les adhérents par son nom affiché (« Prénom NOM » ou « NOM Prénom »).
create or replace function public._norm(t text) returns text
language sql immutable as $$
  select regexp_replace(translate(lower(coalesce(t, '')), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿœæ-''', 'aaaaaaceeeeiiiinooooouuuuyyoa  '), '\s+', ' ', 'g')
$$;

create or replace function public._resultats(rid bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'bulletins', r.bulletins, 'blancs', r.blancs, 'voix_attendues', r.voix_attendues,
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'libelle', o.libelle, 'voix', o.voix,
        'adhesion', case when r.type = 'election' then (select min(m.adhesion) from membres m where m.adhesion is not null
          and trim(_norm(o.libelle)) in (trim(_norm(m.prenom || ' ' || m.nom)), trim(_norm(m.nom || ' ' || m.prenom)))) end)
      order by o.ordre, o.id) from options o where o.resolution_id = r.id), '[]'::jsonb))
  from resolutions r where r.id = rid
$$;

-- ---------------------------------------------------------------- saisie des votes par correspondance (régie)
-- votes : [{"rid": 3, "choix": [12]}, ...] ; un vote absent de la liste = le membre ne s'est pas exprimé sur ce point.
create or replace function public.admin_correspondance(tok text, i bigint, votes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m membres; v jsonb; r resolutions; c bigint[]; n int;
begin
  perform _verifier_admin(tok);
  select * into m from membres where id = i and actif;
  if not found then raise exception 'Adhérent introuvable.'; end if;
  if m.present then raise exception '% est présent(e) : il ou elle vote en séance.', m.prenom || ' ' || m.nom; end if;
  if m.mandataire_id is not null then raise exception '% a donné pouvoir : retirez d’abord la procuration.', m.prenom || ' ' || m.nom; end if;
  if exists (select 1 from participations where membre_id = i) then raise exception 'Les votes de % ont déjà été versés dans un décompte : ils ne peuvent plus être modifiés.', m.prenom || ' ' || m.nom; end if;
  delete from votes_correspondance where membre_id = i;
  for v in select * from jsonb_array_elements(coalesce(votes, '[]'::jsonb)) loop
    select * into r from resolutions where id = (v->>'rid')::bigint;
    if not found then raise exception 'Vote introuvable.'; end if;
    if r.essai then continue; end if;
    if r.statut not in ('brouillon', 'annonce') then raise exception '« % » est déjà ouvert ou clos : le vote par correspondance n’est plus possible pour ce point.', r.titre; end if;
    c := array(select jsonb_array_elements_text(coalesce(v->'choix', '[]'::jsonb))::bigint);
    n := coalesce(cardinality(c), 0);
    if n <> (select count(distinct x) from unnest(c) x) then raise exception 'Choix en double pour « % ».', r.titre; end if;
    if exists (select 1 from unnest(c) x where x not in (select id from options where resolution_id = r.id)) then raise exception 'Choix invalide pour « % ».', r.titre; end if;
    if r.type = 'simple' and n <> 1 then raise exception 'Une réponse est attendue pour « % ».', r.titre; end if;
    if n > r.nb_choix then raise exception 'Au plus % choix pour « % ».', r.nb_choix, r.titre; end if;
    insert into votes_correspondance (membre_id, resolution_id, choix) values (i, r.id, c);
  end loop;
  update membres set correspondance = coalesce(correspondance, now()), demande_arrivee = null where id = i;
  perform _noter('Vote par correspondance enregistré : ' || m.prenom || ' ' || m.nom);
end $$;

create or replace function public.admin_correspondance_retirer(tok text, i bigint) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform _verifier_admin(tok);
  if exists (select 1 from participations where membre_id = i) then raise exception 'Ces votes ont déjà été versés dans un décompte : ils ne peuvent plus être retirés.'; end if;
  delete from votes_correspondance where membre_id = i;
  update membres set correspondance = null where id = i returning prenom || ' ' || nom into n;
  perform _noter('Vote par correspondance retiré : ' || coalesce(n, '?'));
end $$;

-- Liste pour la régie : qui a voté par correspondance, et sur quels points (sans le contenu des scrutins secrets).
create or replace function public.admin_correspondances(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nom', m.prenom || ' ' || m.nom, 'le', m.correspondance,
      'points', (select count(*) from votes_correspondance v where v.membre_id = m.id),
      'verses', (select count(*) from participations p where p.membre_id = m.id)) order by m.nom, m.prenom), '[]'::jsonb)
    from membres m where m.actif and m.correspondance is not null);
end $$;

-- ---------------------------------------------------------------- en séance : refus pour un membre ayant voté par correspondance
create or replace function public.arrivee(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  m := _membre(j);
  if m.correspondance is not null then raise exception 'Vous avez voté par correspondance : vos votes sont déjà pris en compte.'; end if;
  if (_cfg()->>'emargement_clos') is not null then raise exception 'L’émargement est clôturé : adressez-vous à l’accueil.'; end if;
  if not m.present and m.demande_arrivee is null then update membres set demande_arrivee = now() where id = m.id; end if;
  return etat_membre(j);
end $$;

create or replace function public.admin_valider_arrivee(tok text, i bigint, sans_tel boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform _verifier_admin(tok);
  if (_cfg()->>'emargement_clos') is not null then raise exception 'L’émargement est clôturé : rouvrez-le d’abord.'; end if;
  if exists (select 1 from membres where id = i and correspondance is not null) then raise exception 'Cet adhérent a voté par correspondance : il ne peut plus voter en séance (règlement intérieur, article 8).'; end if;
  if exists (select 1 from participations where membre_id = i) then raise exception 'Cet adhérent a déjà voté par procuration : il ne peut plus être émargé.'; end if;
  update membres set present = true, arrive_le = coalesce(arrive_le, now()), demande_arrivee = null, sans_telephone = sans_tel, mandataire_id = null
    where id = i and actif returning prenom || ' ' || nom into n;
  if n is null then raise exception 'Adhérent introuvable.'; end if;
  perform _noter('Présent : ' || n || case when sans_tel then ' (sans téléphone, bulletins papier)' else '' end);
end $$;

create or replace function public.admin_procuration(tok text, mandant bigint, mandataire bigint) returns void
language plpgsql security definer set search_path = public as $$
declare a membres; b membres;
begin
  perform _verifier_admin(tok);
  if (_cfg()->>'emargement_clos') is not null then raise exception 'L’émargement est clôturé : rouvrez-le d’abord.'; end if;
  select * into a from membres where id = mandant and actif;
  if not found then raise exception 'Adhérent introuvable.'; end if;
  if exists (select 1 from participations where membre_id = mandant) then raise exception 'Cette procuration a déjà servi à voter : elle ne peut plus être modifiée.'; end if;
  if mandataire is null then
    update membres set mandataire_id = null, signature = null, signe_le = null, signe_par = null where id = mandant;
    perform _noter('Procuration retirée : ' || a.prenom || ' ' || a.nom);
    return;
  end if;
  if a.correspondance is not null then raise exception '% a voté par correspondance : pas de procuration (règlement intérieur, article 8).', a.prenom || ' ' || a.nom; end if;
  if a.present then raise exception '% est présent(e) : pas de procuration.', a.prenom || ' ' || a.nom; end if;
  select * into b from membres where id = mandataire and actif;
  if not found or not b.present then raise exception 'Le mandataire doit être présent et émargé.'; end if;
  if b.mandataire_id is not null then raise exception 'Le mandataire ne peut pas être lui-même représenté.'; end if;
  if (select count(*) from membres where mandataire_id = mandataire and id <> mandant) >= 2 then raise exception '% détient déjà 2 pouvoirs (maximum, article 11 des statuts).', b.prenom || ' ' || b.nom; end if;
  update membres set mandataire_id = mandataire, signature = null, signe_le = null, signe_par = null where id = mandant;
  perform _noter(format('Procuration : %s représenté(e) par %s', a.prenom || ' ' || a.nom, b.prenom || ' ' || b.nom));
end $$;

-- ---------------------------------------------------------------- ouverture d'un vote : versement des votes par correspondance
create or replace function public.admin_resolution_statut(tok text, i bigint, statut text) returns void
language plpgsql security definer set search_path = public as $$
declare r resolutions; v votes_correspondance; n int; k int := 0;
begin
  perform _verifier_admin(tok);
  select * into r from resolutions where id = i for update;
  if not found then raise exception 'Vote introuvable.'; end if;
  if statut = 'annonce' then
    if r.statut <> 'brouillon' then raise exception 'Ce vote a déjà été annoncé ou ouvert.'; end if;
    update resolutions set statut = 'annonce' where id = i and resolutions.statut = 'brouillon';
    update resolutions set statut = 'brouillon' where id <> i and resolutions.statut = 'annonce';
  elsif statut = 'ouvert' then
    if r.statut not in ('brouillon', 'annonce') then raise exception 'Ce vote a déjà été ouvert.'; end if;
    if exists (select 1 from resolutions where resolutions.statut = 'ouvert') then raise exception 'Un autre vote est déjà ouvert : clôturez-le d’abord.'; end if;
    update resolutions set statut = 'ouvert', ouvert_le = now(), voix_attendues = _voix() where id = i;
    if not r.essai then
      for v in select * from votes_correspondance where resolution_id = i loop
        n := coalesce(cardinality(v.choix), 0);
        insert into participations (resolution_id, membre_id, votant_id, papier) values (i, v.membre_id, null, true) on conflict do nothing;
        if found then
          update resolutions set bulletins = bulletins + 1, blancs = blancs + (case when n = 0 then 1 else 0 end) where id = i;
          update options set voix = voix + 1 where resolution_id = i and id = any (v.choix);
          if not r.secret then insert into bulletins_nominatifs values (i, v.membre_id, v.choix) on conflict do nothing; end if;
          k := k + 1;
        end if;
      end loop;
      delete from votes_correspondance where resolution_id = i;
    end if;
    perform _cfg_set('ecran', jsonb_build_object('vue', 'vote', 'resolution_id', i));
    perform _noter(format('Vote ouvert : « %s » (%s, %s voix attendues%s)', r.titre, case when r.secret then 'scrutin secret' else 'vote nominatif' end, _voix(),
      case when k > 0 then format(', %s vote(s) par correspondance versé(s)', k) else '' end));
  elsif statut = 'clos' then
    if r.statut <> 'ouvert' then raise exception 'Ce vote n’est pas ouvert.'; end if;
    update resolutions set statut = 'clos', clos_le = now() where id = i;
    perform _cfg_set('ecran', jsonb_build_object('vue', 'resultat', 'resolution_id', i));
    perform _noter(format('Vote clos : « %s » (%s bulletins sur %s voix)', r.titre, r.bulletins, r.voix_attendues));
  elsif statut = 'brouillon' then
    if exists (select 1 from participations p join membres m on m.id = p.membre_id where p.resolution_id = i and m.correspondance is not null) then
      perform _noter(format('Attention : les votes par correspondance déjà versés pour « %s » sont effacés avec la remise à zéro ; ressaisissez-les avant de rouvrir ce vote.', r.titre));
    end if;
    delete from participations where resolution_id = i;
    delete from bulletins_nominatifs where resolution_id = i;
    update options set voix = 0 where resolution_id = i;
    update resolutions set statut = 'brouillon', ouvert_le = null, clos_le = null, voix_attendues = null, bulletins = 0, blancs = 0,
      papier_attendus = 0, papier_saisis = 0, demandes_secret = '{}' where id = i;
    perform _noter(format('Vote remis à zéro : « %s »', r.titre));
  else raise exception 'Statut inconnu.'; end if;
end $$;

-- ---------------------------------------------------------------- écran de la salle : barres de l'élection en direct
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
    'bilan', case when vue->>'vue' = 'bilan' then (select coalesce(jsonb_agg(jsonb_build_object('ordre', x.ordre, 'titre', x.titre, 'type', x.type, 'nb_choix', x.nb_choix, 'resultats', _resultats(x.id)) order by x.ordre), '[]'::jsonb) from resolutions x where x.statut = 'clos' and not x.essai) end);
end $$;

-- ---------------------------------------------------------------- régie : qui a voté par correspondance ; élection visible en direct comme sur l'écran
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
    'diapos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ordre', ordre) order by ordre), '[]'::jsonb) from diapos));
end $$;

-- ---------------------------------------------------------------- procès-verbal, répétition et purge
create or replace function public.admin_pv(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return jsonb_build_object('config', _cfg() - 'rappels' - 'ecran_cle' - 'espace_cle', 'quorum', _quorum(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('nom', m.nom, 'prenom', m.prenom, 'present', m.present, 'sans_telephone', m.sans_telephone,
        'signature', m.signature, 'signe_le', m.signe_le, 'correspondance', m.correspondance is not null,
        'mandataire', (select p.prenom || ' ' || p.nom from membres p where p.id = m.mandataire_id and p.present)) order by m.nom, m.prenom), '[]'::jsonb)
      from membres m where m.actif and (m.present or m.mandataire_id is not null or m.correspondance is not null)),
    'resolutions', (select coalesce(jsonb_agg(jsonb_build_object('ordre', r.ordre, 'titre', r.titre, 'description', r.description, 'type', r.type, 'nb_choix', r.nb_choix,
        'secret', r.secret, 'ouvert_le', r.ouvert_le, 'clos_le', r.clos_le, 'voix_attendues', r.voix_attendues, 'resultats', _resultats(r.id)) order by r.ordre), '[]'::jsonb)
      from resolutions r where r.statut = 'clos' and not r.essai),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('auteur', q.auteur, 'theme', q.theme, 'texte', q.texte, 'reponse', q.reponse) order by q.id), '[]'::jsonb)
      from questions q where q.statut in ('traitee', 'parole', 'attente')));
end $$;

-- La répétition efface aussi les votes par correspondance : ils se saisissent après la répétition.
create or replace function public.admin_reinitialiser_seance(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'REMETTRE A ZERO' then raise exception 'Tapez REMETTRE A ZERO pour confirmer.'; end if;
  delete from participations; delete from bulletins_nominatifs; delete from questions; delete from codes; delete from votes_correspondance;
  update options set voix = 0;
  update resolutions set statut = 'brouillon', ouvert_le = null, clos_le = null, voix_attendues = null, bulletins = 0, blancs = 0, papier_attendus = 0, papier_saisis = 0, demandes_secret = '{}';
  update membres set present = false, arrive_le = null, demande_arrivee = null, signature = null, signe_le = null, signe_par = null, mandataire_id = null, sans_telephone = false, correspondance = null;
  perform _cfg_set('emargement_clos', 'null'::jsonb); perform _cfg_set('parole_ouverte', 'false'::jsonb); perform _cfg_set('ecran', '{"vue":"diapo"}'::jsonb);
  perform _noter('Séance remise à zéro (répétition), votes par correspondance compris');
end $$;

create or replace function public.admin_purger(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'PURGER' then raise exception 'Tapez PURGER pour confirmer.'; end if;
  if exists (select 1 from resolutions where statut = 'ouvert') then raise exception 'Un vote est encore ouvert.'; end if;
  delete from votes_correspondance; delete from bulletins_nominatifs; delete from participations; delete from codes;
  update questions set membre_id = null, auteur = '';
  delete from envois; delete from admin_echecs; delete from membres; delete from journal;
  perform _cfg_set('purge', to_jsonb(now()));
  perform _noter('Données personnelles effacées après archivage : liste des adhérents, signatures, votes par correspondance, votes nominatifs, historique des envois');
end $$;

-- ---------------------------------------------------------------- droits
revoke all on function public._correspondants(), public._norm(text) from public, anon, authenticated;
revoke all on function public.admin_correspondance(text, bigint, jsonb), public.admin_correspondance_retirer(text, bigint), public.admin_correspondances(text) from public;
grant execute on function public.admin_correspondance(text, bigint, jsonb), public.admin_correspondance_retirer(text, bigint), public.admin_correspondances(text) to anon, authenticated;

notify pgrst, 'reload schema';
