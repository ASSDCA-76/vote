-- Version 35 : pouvoirs en ligne avant l'AG, reste à voter au pupitre, participation dans le procès-verbal.
-- À exécuter après 10_page_publique.sql. Le script peut être relancé sans risque.

alter table public.membres add column if not exists pouvoir_signature text;
alter table public.membres add column if not exists pouvoir_le timestamptz;
alter table public.membres add column if not exists pouvoir_en_ligne boolean not null default false;
alter table public.membres add column if not exists actif_le timestamptz;
create table if not exists public.pouvoir_essais (membre_id bigint not null, le timestamptz not null default now());
alter table public.pouvoir_essais enable row level security;
revoke all on public.pouvoir_essais from anon, authenticated;

-- Le pouvoir en ligne est ouvert jusqu'au jour de l'assemblée, avant l'ouverture de l'accueil.
create or replace function public._pouvoir_ouvert() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(_cfg()->>'etat', 'preparation') = 'preparation' and (_cfg()->>'emargement_clos') is null
     and now() < coalesce((_cfg()->>'date_ag')::timestamptz, now() + interval '1 day')
$$;

-- Page personnelle avant l'AG : le pouvoir donné, ou ceux reçus.
create or replace function public.page_membre(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres; d membres;
begin
  select * into m from membres where jeton = j and actif;
  if not found then return null; end if;
  if m.vu_le is null then update membres set vu_le = now() where id = m.id; end if;
  if m.mandataire_id is not null then select * into d from membres where id = m.mandataire_id; end if;
  return jsonb_build_object('prenom', m.prenom, 'nom', m.nom, 'present', m.present, 'config', _cfg_public(),
    'pouvoir', jsonb_build_object('ouvert', _pouvoir_ouvert(), 'correspondance', m.correspondance is not null,
      'donne', case when d.id is not null then jsonb_build_object('nom', d.prenom || ' ' || d.nom, 'le', m.pouvoir_le, 'en_ligne', m.pouvoir_en_ligne) end,
      'recus', (select coalesce(jsonb_agg(x.prenom || ' ' || x.nom order by x.nom), '[]'::jsonb) from membres x where x.mandataire_id = m.id and x.actif and not x.present)));
end $$;

-- Recherche du mandataire par son nom exact : la liste des adhérents n'est jamais montrée.
create or replace function public.membre_pouvoir_chercher(j text, nom text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres; q text := trim(_norm(coalesce(nom, ''))); l membres[];
begin
  m := _membre(j);
  if not _pouvoir_ouvert() then raise exception 'Le pouvoir en ligne est fermé : adressez-vous à l’accueil le jour de l’assemblée.'; end if;
  if (select count(*) from pouvoir_essais where membre_id = m.id and le > now() - interval '1 hour') >= 15 then raise exception 'Trop de recherches : réessayez dans une heure.'; end if;
  insert into pouvoir_essais (membre_id) values (m.id);
  if length(q) < 5 or q !~ ' ' then raise exception 'Indiquez le prénom et le nom de votre mandataire.'; end if;
  select array_agg(x) into l from membres x where x.actif and x.id <> m.id
    and q in (trim(_norm(x.prenom || ' ' || x.nom)), trim(_norm(x.nom || ' ' || x.prenom)));
  if coalesce(cardinality(l), 0) <> 1 then return null; end if;
  return jsonb_build_object('id', l[1].id, 'nom', l[1].prenom || ' ' || l[1].nom);
end $$;

drop function if exists public.membre_pouvoir_donner(text, bigint, text);
create or replace function public.membre_pouvoir_donner(j text, mandataire bigint, sig text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres; b membres;
begin
  m := _membre(j);
  if not _pouvoir_ouvert() then raise exception 'Le pouvoir en ligne est fermé : adressez-vous à l’accueil le jour de l’assemblée.'; end if;
  if m.present then raise exception 'Vous êtes déjà émargé(e) : pas de pouvoir.'; end if;
  if m.correspondance is not null then raise exception 'Vous avez voté par correspondance : pas de pouvoir (règlement intérieur, article 8).'; end if;
  if exists (select 1 from membres where mandataire_id = m.id and actif) then raise exception 'Vous portez déjà le pouvoir d’un autre membre : vous ne pouvez pas donner le vôtre.'; end if;
  if sig !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' or length(sig) > 300000 then raise exception 'Signature invalide : signez de nouveau.'; end if;
  select * into b from membres where id = mandataire and actif;
  if not found or b.id = m.id then raise exception 'Mandataire introuvable.'; end if;
  if b.mandataire_id is not null then raise exception '% a lui-même donné pouvoir : choisissez un autre membre.', b.prenom || ' ' || b.nom; end if;
  if b.correspondance is not null then raise exception '% a voté par correspondance : il ne pourra pas voter pour vous.', b.prenom || ' ' || b.nom; end if;
  if (select count(*) from membres where mandataire_id = b.id and id <> m.id and actif) >= 2 then raise exception '% porte déjà 2 pouvoirs (maximum, article 11 des statuts).', b.prenom || ' ' || b.nom; end if;
  update membres set mandataire_id = b.id, pouvoir_en_ligne = true, pouvoir_signature = sig, pouvoir_le = now(), signature = null, signe_le = null, signe_par = null where id = m.id;
  perform _noter(format('Pouvoir donné en ligne : %s à %s', m.prenom || ' ' || m.nom, b.prenom || ' ' || b.nom));
  return page_membre(j);
end $$;

create or replace function public.membre_pouvoir_retirer(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  m := _membre(j);
  if not _pouvoir_ouvert() then raise exception 'Le pouvoir en ligne est fermé : adressez-vous à l’accueil.'; end if;
  if m.mandataire_id is null then return page_membre(j); end if;
  update membres set mandataire_id = null, pouvoir_en_ligne = false, pouvoir_signature = null, pouvoir_le = null where id = m.id;
  perform _noter('Pouvoir en ligne retiré : ' || m.prenom || ' ' || m.nom);
  return page_membre(j);
end $$;

create or replace function public.etat_membre(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres; c jsonb := _cfg(); r resolutions; a resolutions; res jsonb := null; ann jsonb := null; q jsonb; presents int;
begin
  m := _membre(j);
  if m.vu_le is null then update membres set vu_le = now() where id = m.id; end if;
  if m.actif_le is null or m.actif_le < now() - interval '8 seconds' then update membres set actif_le = now() where id = m.id; end if;
  select * into r from resolutions where statut = 'ouvert' order by ordre limit 1;
  if found and m.present then
    res := jsonb_build_object('id', r.id, 'titre', r.titre, 'description', r.description, 'type', r.type, 'nb_choix', r.nb_choix,
      'secret', r.secret, 'essai', r.essai, 'options', _options(r.id),
      'voix', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.prenom || ' ' || x.nom, 'moi', x.id = m.id,
                  'a_vote', exists (select 1 from participations p where p.resolution_id = r.id and p.membre_id = x.id)) order by x.id <> m.id, x.nom), '[]'::jsonb)
               from membres x where x.id = m.id or (x.mandataire_id = m.id and not x.present and x.actif)));
  end if;
  select * into a from resolutions where statut = 'annonce' order by ordre limit 1;
  if found and m.present then
    presents := (select count(*) from membres where actif and present);
    ann := jsonb_build_object('id', a.id, 'titre', a.titre, 'secret', a.secret, 'demandes', cardinality(a.demandes_secret),
      'seuil', greatest(1, ceil(presents / 4.0))::int, 'a_demande', m.id = any (a.demandes_secret));
  end if;
  select jsonb_build_object('id', x.id, 'statut', x.statut, 'theme', x.theme, 'texte', x.texte,
      'rang', (select count(*) from questions y where y.statut = 'attente' and y.id <= x.id)) into q
    from questions x where x.membre_id = m.id and x.statut in ('attente', 'parole') order by x.id desc limit 1;
  return jsonb_build_object(
    'etat', c->>'etat', 'prenom', m.prenom, 'nom', m.nom, 'present', m.present, 'sans_telephone', m.sans_telephone,
    'demande', m.demande_arrivee is not null and not m.present, 'signe', m.signe_le is not null,
    'emargement_clos', (c->>'emargement_clos') is not null,
    'mandants', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'nom', d.prenom || ' ' || d.nom, 'signe', d.signe_le is not null) order by d.nom), '[]'::jsonb)
                 from membres d where d.mandataire_id = m.id and d.actif and not d.present),
    'resolution', res, 'annonce', ann, 'question', q, 'parole_ouverte', coalesce((c->>'parole_ouverte')::boolean, false),
    'themes', c->'odj', 'config', _cfg_public());
end $$;

create or replace function public.admin_valider_arrivee(tok text, i bigint, sans_tel boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare n text; pl boolean;
begin
  perform _verifier_admin(tok);
  if (_cfg()->>'emargement_clos') is not null then raise exception 'L’émargement est clôturé : rouvrez-le d’abord.'; end if;
  if exists (select 1 from membres where id = i and correspondance is not null) then raise exception 'Cet adhérent a voté par correspondance : il ne peut plus voter en séance (règlement intérieur, article 8).'; end if;
  if exists (select 1 from participations where membre_id = i) then raise exception 'Cet adhérent a déjà voté par procuration : il ne peut plus être émargé.'; end if;
  select pouvoir_en_ligne and mandataire_id is not null into pl from membres where id = i;
  update membres set pouvoir_en_ligne = false, pouvoir_signature = null, pouvoir_le = null, present = true, arrive_le = coalesce(arrive_le, now()), demande_arrivee = null, sans_telephone = sans_tel, mandataire_id = null
    where id = i and actif returning prenom || ' ' || nom into n;
  if n is null then raise exception 'Adhérent introuvable.'; end if;
  if pl then perform _noter('Pouvoir en ligne annulé : ' || n || ' est venu(e) en personne'); end if;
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
    update membres set mandataire_id = null, signature = null, signe_le = null, signe_par = null, pouvoir_en_ligne = false, pouvoir_signature = null, pouvoir_le = null where id = mandant;
    perform _noter('Procuration retirée : ' || a.prenom || ' ' || a.nom);
    return;
  end if;
  if a.correspondance is not null then raise exception '% a voté par correspondance : pas de procuration (règlement intérieur, article 8).', a.prenom || ' ' || a.nom; end if;
  if a.present then raise exception '% est présent(e) : pas de procuration.', a.prenom || ' ' || a.nom; end if;
  select * into b from membres where id = mandataire and actif;
  if not found or not b.present then raise exception 'Le mandataire doit être présent et émargé.'; end if;
  if b.mandataire_id is not null then raise exception 'Le mandataire ne peut pas être lui-même représenté.'; end if;
  if (select count(*) from membres where mandataire_id = mandataire and id <> mandant) >= 2 then raise exception '% détient déjà 2 pouvoirs (maximum, article 11 des statuts).', b.prenom || ' ' || b.nom; end if;
  update membres set mandataire_id = mandataire, signature = null, signe_le = null, signe_par = null, pouvoir_en_ligne = false, pouvoir_signature = null, pouvoir_le = null where id = mandant;
  perform _noter(format('Procuration : %s représenté(e) par %s', a.prenom || ' ' || a.nom, b.prenom || ' ' || b.nom));
end $$;

create or replace function public.admin_reinitialiser_seance(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'REMETTRE A ZERO' then raise exception 'Tapez REMETTRE A ZERO pour confirmer.'; end if;
  delete from participations; delete from bulletins_nominatifs; delete from questions; delete from codes; delete from votes_correspondance;
  update options set voix = 0;
  update resolutions set statut = 'brouillon', ouvert_le = null, clos_le = null, voix_attendues = null, bulletins = 0, blancs = 0, papier_attendus = 0, papier_saisis = 0, demandes_secret = '{}';
  update membres set present = false, arrive_le = null, demande_arrivee = null, signature = null, signe_le = null, signe_par = null, mandataire_id = case when pouvoir_en_ligne then mandataire_id end, sans_telephone = false, correspondance = null;
  perform _cfg_set('emargement_clos', 'null'::jsonb); perform _cfg_set('parole_ouverte', 'false'::jsonb); perform _cfg_set('ecran', '{"vue":"diapo"}'::jsonb); perform _cfg_set('pause', 'null'::jsonb); perform _cfg_set('suspensions', '[]'::jsonb);
  perform _noter('Séance remise à zéro (répétition), votes par correspondance compris, pouvoirs donnés en ligne gardés');
end $$;

create or replace function public.admin_purger(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'PURGER' then raise exception 'Tapez PURGER pour confirmer.'; end if;
  if exists (select 1 from resolutions where statut = 'ouvert') then raise exception 'Un vote est encore ouvert.'; end if;
  delete from votes_correspondance; delete from bulletins_nominatifs; delete from participations; delete from codes;
  update questions set membre_id = null, auteur = '';
  delete from candidats; delete from pouvoir_essais; delete from envois; delete from admin_echecs; delete from membres; delete from journal;
  perform _cfg_set('purge', to_jsonb(now()));
  perform _noter('Données personnelles effacées après archivage : liste des adhérents, signatures, votes par correspondance, votes nominatifs, photos des candidats, historique des envois');
end $$;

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
        'sans_telephone', m.sans_telephone, 'vu', m.vu_le is not null, 'correspondance', m.correspondance is not null, 'pouvoir_en_ligne', m.pouvoir_en_ligne and m.mandataire_id is not null) order by m.nom, m.prenom), '[]'::jsonb) from membres m where m.actif),
    'resolutions', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'ordre', r.ordre, 'titre', r.titre, 'description', r.description,
        'type', r.type, 'nb_choix', r.nb_choix, 'secret', r.secret, 'essai', r.essai, 'statut', r.statut, 'ouvert_le', r.ouvert_le, 'clos_le', r.clos_le,
        'voix_attendues', r.voix_attendues, 'bulletins', r.bulletins, 'papier_attendus', r.papier_attendus, 'papier_saisis', r.papier_saisis,
        'demandes', cardinality(r.demandes_secret),
        'resultats', case when r.statut = 'clos' or not r.secret or r.type = 'election' then _resultats(r.id) else jsonb_build_object('bulletins', r.bulletins, 'blancs', 0, 'voix_attendues', r.voix_attendues, 'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'libelle', o.libelle, 'voix', null) order by o.ordre, o.id), '[]'::jsonb) from options o where o.resolution_id = r.id)) end,
        'restants', case when r.statut = 'ouvert' then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.prenom || ' ' || x.nom, 'sans_telephone', coalesce(v.sans_telephone, x.sans_telephone),
               'votant', case when v.id <> x.id then v.prenom || ' ' || v.nom end, 'inactif', not coalesce(v.sans_telephone, false) and (v.actif_le is null or v.actif_le < now() - interval '20 seconds')) order by v.nom, x.nom), '[]'::jsonb)
             from membres x left join membres v on v.id = case when x.present then x.id else x.mandataire_id end where x.actif and (x.present or exists (select 1 from membres p where p.id = x.mandataire_id and p.present))
             and x.correspondance is null and not exists (select 1 from participations pa where pa.resolution_id = r.id and pa.membre_id = x.id)) end) order by r.ordre, r.id), '[]'::jsonb) from resolutions r),
    'questions', (select coalesce(jsonb_agg(to_jsonb(q) - 'membre_id' order by q.id), '[]'::jsonb) from questions q where q.statut <> 'retiree'),
    'codes', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'cree', cree) order by cree), '[]'::jsonb) from codes where membre_id is null and cree > now() - interval '30 minutes'),
    'diapos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ordre', ordre, 'resolution_id', resolution_id, 'genre', genre) order by ordre), '[]'::jsonb) from diapos));
end $$;

-- Procès-verbal : participation par canal, pouvoirs donnés en ligne.
create or replace function public.admin_pv(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return jsonb_build_object('config', _cfg() - 'rappels' - 'ecran_cle' - 'espace_cle', 'quorum', _quorum(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('nom', m.nom, 'prenom', m.prenom, 'present', m.present, 'sans_telephone', m.sans_telephone,
        'signature', m.signature, 'signe_le', m.signe_le, 'correspondance', m.correspondance is not null,
        'mandataire', (select p.prenom || ' ' || p.nom from membres p where p.id = m.mandataire_id and p.present),
        'pouvoir_en_ligne', m.pouvoir_en_ligne, 'pouvoir_le', m.pouvoir_le, 'pouvoir_signature', m.pouvoir_signature) order by m.nom, m.prenom), '[]'::jsonb)
      from membres m where m.actif and (m.present or exists (select 1 from membres p where p.id = m.mandataire_id and p.present) or m.correspondance is not null)),
    'resolutions', (select coalesce(jsonb_agg(jsonb_build_object('ordre', r.ordre, 'titre', r.titre, 'description', r.description, 'type', r.type, 'nb_choix', r.nb_choix,
        'secret', r.secret, 'ouvert_le', r.ouvert_le, 'clos_le', r.clos_le, 'voix_attendues', r.voix_attendues, 'resultats', _resultats(r.id),
        'participation', (select jsonb_build_object(
            'telephone', count(*) filter (where not p.papier and p.votant_id = p.membre_id),
            'procuration', count(*) filter (where not p.papier and p.votant_id is not null and p.votant_id <> p.membre_id),
            'papier', count(*) filter (where p.papier and mb.correspondance is null),
            'correspondance', count(*) filter (where p.papier and mb.correspondance is not null),
            'total', count(*))
          from participations p left join membres mb on mb.id = p.membre_id where p.resolution_id = r.id)) order by r.ordre), '[]'::jsonb)
      from resolutions r where r.statut = 'clos' and not r.essai),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('auteur', q.auteur, 'theme', q.theme, 'texte', q.texte, 'reponse', q.reponse) order by q.id), '[]'::jsonb)
      from questions q where q.statut in ('traitee', 'parole', 'attente')));
end $$;

revoke all on function public._pouvoir_ouvert() from public, anon, authenticated;
revoke all on function public.membre_pouvoir_chercher(text, text), public.membre_pouvoir_donner(text, bigint, text), public.membre_pouvoir_retirer(text) from public;
grant execute on function public.membre_pouvoir_chercher(text, text), public.membre_pouvoir_donner(text, bigint, text), public.membre_pouvoir_retirer(text),
  public.page_membre(text), public.etat_membre(text), public.admin_seance(text), public.admin_pv(text) to anon, authenticated;

notify pgrst, 'reload schema';
