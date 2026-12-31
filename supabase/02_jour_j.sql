-- ============================================================================
-- ASSDCA – Vote électronique de l'AG (version 32) : le jour de l'assemblée.
-- À coller dans Supabase > SQL Editor > New query, puis « Run ».
-- Peut être exécuté plusieurs fois sans risque (aucune donnée n'est effacée).
--
-- Secret du vote : en scrutin secret, AUCUN bulletin individuel n'est enregistré.
-- Seuls les compteurs par réponse augmentent ; la liste de qui a voté (sans le
-- contenu) sert uniquement à empêcher qu'une même voix vote deux fois.
-- ============================================================================

-- ---------------------------------------------------------------- tables
alter table public.membres add column if not exists demande_arrivee timestamptz;
alter table public.membres add column if not exists sans_telephone boolean not null default false;
alter table public.membres add column if not exists signe_par bigint;

create table if not exists public.codes (
  cle text primary key,
  code text not null,
  membre_id bigint references public.membres(id) on delete cascade,
  cree timestamptz not null default now()
);

create table if not exists public.resolutions (
  id bigserial primary key,
  ordre int not null default 0,
  titre text not null,
  description text not null default '',
  type text not null default 'simple' check (type in ('simple', 'election')),
  nb_choix int not null default 1,
  secret boolean not null default false,
  essai boolean not null default false,
  statut text not null default 'brouillon' check (statut in ('brouillon', 'annonce', 'ouvert', 'clos')),
  ouvert_le timestamptz, clos_le timestamptz,
  voix_attendues int,
  bulletins int not null default 0,
  blancs int not null default 0,
  papier_attendus int not null default 0,
  papier_saisis int not null default 0,
  demandes_secret bigint[] not null default '{}'
);

create table if not exists public.options (
  id bigserial primary key,
  resolution_id bigint not null references public.resolutions(id) on delete cascade,
  ordre int not null default 0,
  libelle text not null,
  voix int not null default 0          -- compteur (seule trace d'un bulletin secret)
);

-- Qui a voté (jamais le contenu) : empêche une voix de voter deux fois.
create table if not exists public.participations (
  resolution_id bigint not null references public.resolutions(id) on delete cascade,
  membre_id bigint not null references public.membres(id) on delete cascade,
  votant_id bigint,
  papier boolean not null default false,
  primary key (resolution_id, membre_id)
);

-- Bulletins nominatifs uniquement (votes non secrets).
create table if not exists public.bulletins_nominatifs (
  resolution_id bigint not null references public.resolutions(id) on delete cascade,
  membre_id bigint not null references public.membres(id) on delete cascade,
  choix bigint[] not null,
  primary key (resolution_id, membre_id)
);

create table if not exists public.questions (
  id bigserial primary key,
  le timestamptz not null default now(),
  membre_id bigint references public.membres(id) on delete set null,
  auteur text not null default '',
  theme text not null default '',
  texte text not null,
  statut text not null default 'attente' check (statut in ('attente', 'parole', 'traitee', 'retiree')),
  reponse text not null default ''
);

create table if not exists public.diapos (
  id bigserial primary key,
  ordre int not null,
  image text not null
);

alter table public.codes enable row level security;
alter table public.resolutions enable row level security;
alter table public.options enable row level security;
alter table public.participations enable row level security;
alter table public.bulletins_nominatifs enable row level security;
alter table public.questions enable row level security;
alter table public.diapos enable row level security;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

update public.config set data = jsonb_build_object(
  'quorum_fraction', 0.5, 'ecran_cle', encode(extensions.gen_random_bytes(12), 'hex'),
  'ecran', jsonb_build_object('vue', 'diapo'), 'diapo', null, 'parole_ouverte', false,
  'emargement_clos', null, 'pv', jsonb_build_object()) || data where id = 1;

-- ---------------------------------------------------------------- outils
create or replace function public._cfg() returns jsonb
language sql stable security definer set search_path = public as $$ select data from config where id = 1 $$;

create or replace function public._cfg_set(k text, v jsonb) returns void
language sql security definer set search_path = public as $$ update config set data = jsonb_set(data, array[k], coalesce(v, 'null'::jsonb)) where id = 1 $$;

create or replace function public._membre(j text) returns public.membres
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  select * into m from membres where jeton = j and actif;
  if not found then raise exception 'QR code inconnu : adressez-vous à l’accueil.' using errcode = '28001'; end if;
  return m;
end $$;

-- Voix attendues : présents + adhérents représentés par un présent.
create or replace function public._voix() returns int
language sql stable security definer set search_path = public as $$
  select (select count(*) from membres where actif and present)::int
       + (select count(*) from membres d join membres p on p.id = d.mandataire_id where d.actif and not d.present and p.present)::int
$$;

create or replace function public._quorum() returns jsonb
language sql stable security definer set search_path = public as $$
  with n as (select count(*)::int total from membres where actif)
  select jsonb_build_object(
    'membres', n.total,
    'presents', (select count(*) from membres where actif and present),
    'representes', (select count(*) from membres d join membres p on p.id = d.mandataire_id where d.actif and not d.present and p.present),
    'voix', _voix(),
    'seuil', floor(n.total * coalesce((_cfg()->>'quorum_fraction')::numeric, 0.5))::int + 1,
    'atteint', _voix() >= floor(n.total * coalesce((_cfg()->>'quorum_fraction')::numeric, 0.5))::int + 1,
    'clos', _cfg()->'emargement_clos')
  from n
$$;

create or replace function public._resultats(rid bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'bulletins', r.bulletins, 'blancs', r.blancs, 'voix_attendues', r.voix_attendues,
    'options', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'libelle', o.libelle, 'voix', o.voix) order by o.ordre, o.id) from options o where o.resolution_id = r.id), '[]'::jsonb))
  from resolutions r where r.id = rid
$$;

create or replace function public._options(rid bigint) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'libelle', libelle) order by ordre, id), '[]'::jsonb) from options where resolution_id = rid
$$;

-- ---------------------------------------------------------------- téléphone de l'adhérent
create or replace function public.etat_membre(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres; c jsonb := _cfg(); r resolutions; a resolutions; res jsonb := null; ann jsonb := null; q jsonb; presents int;
begin
  m := _membre(j);
  if m.vu_le is null then update membres set vu_le = now() where id = m.id; end if;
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
    'themes', c->'odj', 'config', c - 'expediteur' - 'ecran_cle' - 'rappels' - 'pv');
end $$;

-- Arrivée : le téléphone a scanné le QR code de l'entrée ; l'accueil confirme.
create or replace function public.arrivee(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  m := _membre(j);
  if (_cfg()->>'emargement_clos') is not null then raise exception 'L’émargement est clôturé : adressez-vous à l’accueil.'; end if;
  if not m.present and m.demande_arrivee is null then update membres set demande_arrivee = now() where id = m.id; end if;
  return etat_membre(j);
end $$;

-- Téléphone sans QR personnel : un code à 4 chiffres, que l'accueil relie à l'adhérent.
create or replace function public.demande_code() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare k text := encode(gen_random_bytes(16), 'hex'); c text;
begin
  delete from codes where cree < now() - interval '30 minutes';
  if (select count(*) from codes) > 400 then raise exception 'Trop de demandes en cours : réessayez dans une minute.'; end if;
  loop
    c := lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');
    exit when not exists (select 1 from codes where code = c);
  end loop;
  insert into codes (cle, code) values (k, c);
  return jsonb_build_object('cle', k, 'code', c);
end $$;

create or replace function public.code_statut(k text) returns text
language sql security definer set search_path = public as $$
  select m.jeton from codes c join membres m on m.id = c.membre_id where c.cle = k and c.cree > now() - interval '30 minutes'
$$;

-- Signature de la feuille d'émargement (pour soi, ou pour un adhérent représenté).
create or replace function public.signer(j text, image text, pour_id bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  m := _membre(j);
  if not m.present then raise exception 'Votre présence doit d’abord être confirmée à l’accueil.'; end if;
  if length(coalesce(image, '')) < 100 or length(image) > 300000 or image not like 'data:image/png;base64,%' then raise exception 'Signature invalide : recommencez.'; end if;
  if pour_id is null then
    update membres set signature = image, signe_le = now(), signe_par = null where id = m.id;
  else
    update membres set signature = image, signe_le = now(), signe_par = m.id where id = pour_id and mandataire_id = m.id and not present;
    if not found then raise exception 'Procuration introuvable.'; end if;
  end if;
  return etat_membre(j);
end $$;

create or replace function public.voter(j text, rid bigint, pour_id bigint, choix bigint[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres; cible bigint; r resolutions; n int := coalesce(cardinality(choix), 0);
begin
  m := _membre(j);
  if not m.present then raise exception 'Votre présence doit être confirmée à l’accueil pour voter.'; end if;
  cible := coalesce(pour_id, m.id);
  if cible <> m.id and not exists (select 1 from membres where id = cible and mandataire_id = m.id and not present and actif) then
    raise exception 'Vous ne pouvez pas voter pour cet adhérent.';
  end if;
  select * into r from resolutions where id = rid for update;
  if not found or r.statut <> 'ouvert' then raise exception 'Ce vote est clos.'; end if;
  if n <> (select count(distinct x) from unnest(choix) x) then raise exception 'Choix en double.'; end if;
  if exists (select 1 from unnest(choix) x where x not in (select id from options where resolution_id = rid)) then raise exception 'Choix invalide.'; end if;
  if r.type = 'simple' and n <> 1 then raise exception 'Choisissez une réponse.'; end if;
  if n > r.nb_choix then raise exception 'Vous pouvez choisir au plus % réponse(s).', r.nb_choix; end if;
  insert into participations (resolution_id, membre_id, votant_id) values (rid, cible, m.id) on conflict do nothing;
  if not found then raise exception 'Cette voix a déjà voté.'; end if;
  update resolutions set bulletins = bulletins + 1, blancs = blancs + (case when n = 0 then 1 else 0 end) where id = rid;
  update options set voix = voix + 1 where resolution_id = rid and id = any (choix);
  if not r.secret then insert into bulletins_nominatifs values (rid, cible, choix); end if;
  return etat_membre(j);
end $$;

create or replace function public.demander_secret(j text, rid bigint, oui boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres; r resolutions; presents int;
begin
  m := _membre(j);
  if not m.present then raise exception 'Seuls les membres présents peuvent demander le scrutin secret.'; end if;
  select * into r from resolutions where id = rid for update;
  if not found or r.statut <> 'annonce' then raise exception 'La demande n’est plus possible pour ce vote.'; end if;
  if oui then update resolutions set demandes_secret = array(select distinct unnest(demandes_secret || m.id)) where id = rid;
  else update resolutions set demandes_secret = array_remove(demandes_secret, m.id) where id = rid; end if;
  presents := (select count(*) from membres where actif and present);
  select * into r from resolutions where id = rid;
  if not r.secret and cardinality(r.demandes_secret) >= greatest(1, ceil(presents / 4.0)) then
    update resolutions set secret = true where id = rid;
    perform _noter(format('Scrutin secret de droit pour « %s » : %s demandes pour %s présents (un quart des présents)', r.titre, cardinality(r.demandes_secret), presents));
  end if;
  return etat_membre(j);
end $$;

create or replace function public.poser_question(j text, theme text, texte text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  m := _membre(j);
  if not m.present then raise exception 'Votre présence doit être confirmée pour poser une question.'; end if;
  if coalesce(trim(texte), '') = '' then raise exception 'Écrivez votre question.'; end if;
  if exists (select 1 from questions where membre_id = m.id and statut in ('attente', 'parole')) then raise exception 'Vous avez déjà une question en attente.'; end if;
  insert into questions (membre_id, auteur, theme, texte) values (m.id, m.prenom || ' ' || m.nom, left(coalesce(theme, ''), 200), left(trim(texte), 500));
  return etat_membre(j);
end $$;

create or replace function public.retirer_question(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  m := _membre(j);
  update questions set statut = 'retiree' where membre_id = m.id and statut = 'attente';
  return etat_membre(j);
end $$;

-- ---------------------------------------------------------------- écran de la salle (clé d'écran, sans donnée personnelle sauf la parole)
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
      'resultats', case when r.statut = 'clos' then _resultats(r.id) end);
  end if;
  return jsonb_build_object('vue', vue, 'diapo', c->'diapo', 'titre', c->>'titre', 'date_ag', c->>'date_ag', 'lieu', c->>'lieu',
    'quorum', _quorum(), 'resolution', res, 'parole_ouverte', coalesce((c->>'parole_ouverte')::boolean, false),
    'parole', (select jsonb_build_object('auteur', auteur, 'theme', theme) from questions where statut = 'parole' order by id limit 1),
    'attente', (select count(*) from questions where statut = 'attente'),
    'bilan', case when vue->>'vue' = 'bilan' then (select coalesce(jsonb_agg(jsonb_build_object('ordre', x.ordre, 'titre', x.titre, 'type', x.type, 'nb_choix', x.nb_choix, 'resultats', _resultats(x.id)) order by x.ordre), '[]'::jsonb) from resolutions x where x.statut = 'clos' and not x.essai) end);
end $$;

create or replace function public.ecran_diapo(k text, i bigint) returns text
language plpgsql security definer set search_path = public as $$
begin
  if k is null or k <> _cfg()->>'ecran_cle' then raise exception 'Écran non autorisé.' using errcode = '28000'; end if;
  return (select image from diapos where id = i);
end $$;

-- ---------------------------------------------------------------- régie, accueil et pupitre (mot de passe de l'administration)
create or replace function public.admin_seance(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c jsonb;
begin
  perform _verifier_admin(tok);
  c := _cfg();
  return jsonb_build_object(
    'config', c - 'rappels', 'quorum', _quorum(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'nom', m.nom, 'prenom', m.prenom, 'present', m.present,
        'demande', m.demande_arrivee, 'arrive_le', m.arrive_le, 'signe', m.signe_le is not null, 'mandataire_id', m.mandataire_id,
        'sans_telephone', m.sans_telephone, 'vu', m.vu_le is not null) order by m.nom, m.prenom), '[]'::jsonb) from membres m where m.actif),
    'resolutions', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'ordre', r.ordre, 'titre', r.titre, 'description', r.description,
        'type', r.type, 'nb_choix', r.nb_choix, 'secret', r.secret, 'essai', r.essai, 'statut', r.statut, 'ouvert_le', r.ouvert_le, 'clos_le', r.clos_le,
        'voix_attendues', r.voix_attendues, 'bulletins', r.bulletins, 'papier_attendus', r.papier_attendus, 'papier_saisis', r.papier_saisis,
        'demandes', cardinality(r.demandes_secret), 'resultats', _resultats(r.id),
        'restants', case when r.statut = 'ouvert' then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.prenom || ' ' || x.nom, 'sans_telephone', x.sans_telephone)), '[]'::jsonb)
             from membres x where x.actif and (x.present or exists (select 1 from membres p where p.id = x.mandataire_id and p.present))
             and not exists (select 1 from participations pa where pa.resolution_id = r.id and pa.membre_id = x.id)) end) order by r.ordre, r.id), '[]'::jsonb) from resolutions r),
    'questions', (select coalesce(jsonb_agg(to_jsonb(q) - 'membre_id' order by q.id), '[]'::jsonb) from questions q where q.statut <> 'retiree'),
    'codes', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'cree', cree) order by cree), '[]'::jsonb) from codes where membre_id is null and cree > now() - interval '30 minutes'),
    'diapos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ordre', ordre) order by ordre), '[]'::jsonb) from diapos));
end $$;

create or replace function public.admin_valider_arrivee(tok text, i bigint, sans_tel boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform _verifier_admin(tok);
  if (_cfg()->>'emargement_clos') is not null then raise exception 'L’émargement est clôturé : rouvrez-le d’abord.'; end if;
  if exists (select 1 from participations where membre_id = i) then raise exception 'Cet adhérent a déjà voté par procuration : il ne peut plus être émargé.'; end if;
  update membres set present = true, arrive_le = coalesce(arrive_le, now()), demande_arrivee = null, sans_telephone = sans_tel, mandataire_id = null
    where id = i and actif returning prenom || ' ' || nom into n;
  if n is null then raise exception 'Adhérent introuvable.'; end if;
  perform _noter('Présent : ' || n || case when sans_tel then ' (sans téléphone, bulletins papier)' else '' end);
end $$;

create or replace function public.admin_annuler_presence(tok text, i bigint) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform _verifier_admin(tok);
  if (_cfg()->>'emargement_clos') is not null then raise exception 'L’émargement est clôturé : rouvrez-le d’abord.'; end if;
  if exists (select 1 from participations where membre_id = i or votant_id = i) then raise exception 'Cet adhérent a déjà voté : sa présence ne peut plus être annulée.'; end if;
  update membres set present = false, arrive_le = null, demande_arrivee = null, signature = null, signe_le = null, signe_par = null where id = i returning prenom || ' ' || nom into n;
  update membres set mandataire_id = null where mandataire_id = i;
  perform _noter('Présence annulée : ' || coalesce(n, '?'));
end $$;

create or replace function public.admin_lier_code(tok text, code text, i bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  update codes set membre_id = i where codes.code = admin_lier_code.code and membre_id is null and cree > now() - interval '30 minutes';
  if not found then raise exception 'Code inconnu ou expiré : demandez à l’adhérent de recharger sa page.'; end if;
  perform admin_valider_arrivee(tok, i, false);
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
  if a.present then raise exception '% est présent(e) : pas de procuration.', a.prenom || ' ' || a.nom; end if;
  select * into b from membres where id = mandataire and actif;
  if not found or not b.present then raise exception 'Le mandataire doit être présent et émargé.'; end if;
  if b.mandataire_id is not null then raise exception 'Le mandataire ne peut pas être lui-même représenté.'; end if;
  if (select count(*) from membres where mandataire_id = mandataire and id <> mandant) >= 2 then raise exception '% détient déjà 2 pouvoirs (maximum, article 11 des statuts).', b.prenom || ' ' || b.nom; end if;
  update membres set mandataire_id = mandataire, signature = null, signe_le = null, signe_par = null where id = mandant;
  perform _noter(format('Procuration : %s représenté(e) par %s', a.prenom || ' ' || a.nom, b.prenom || ' ' || b.nom));
end $$;

create or replace function public.admin_emargement(tok text, clore boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if clore then
    perform _cfg_set('emargement_clos', to_jsonb(now()));
    update membres set demande_arrivee = null where demande_arrivee is not null;
    perform _noter(format('Émargement clôturé : %s présents, %s représentés, %s voix', (_quorum()->>'presents'), (_quorum()->>'representes'), (_quorum()->>'voix')));
  else
    perform _cfg_set('emargement_clos', 'null'::jsonb);
    perform _noter('Émargement rouvert');
  end if;
  return _quorum();
end $$;

create or replace function public.admin_etat_seance(tok text, etat text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if etat not in ('preparation', 'accueil', 'seance', 'cloture') then raise exception 'État inconnu.'; end if;
  perform _cfg_set('etat', to_jsonb(etat));
  perform _noter('État de l’assemblée : ' || etat);
end $$;

create or replace function public.admin_resolution_enregistrer(tok text, r jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare i bigint := nullif(r->>'id', '')::bigint; t text := coalesce(r->>'type', 'simple'); x text; k int := 0; st text;
begin
  perform _verifier_admin(tok);
  if coalesce(trim(r->>'titre'), '') = '' then raise exception 'Le titre est obligatoire.'; end if;
  if i is not null then
    select statut into st from resolutions where id = i;
    if st is distinct from 'brouillon' then raise exception 'Seul un vote pas encore ouvert peut être modifié.'; end if;
    update resolutions set titre = trim(r->>'titre'), description = coalesce(r->>'description', ''), type = t,
      nb_choix = case when t = 'simple' then 1 else greatest(1, coalesce((r->>'nb_choix')::int, 1)) end,
      secret = coalesce((r->>'secret')::boolean, false), ordre = coalesce((r->>'ordre')::int, ordre) where id = i;
    delete from options where resolution_id = i;
  else
    insert into resolutions (ordre, titre, description, type, nb_choix, secret, essai)
      values (coalesce((r->>'ordre')::int, (select coalesce(max(ordre), 0) + 1 from resolutions)), trim(r->>'titre'), coalesce(r->>'description', ''), t,
        case when t = 'simple' then 1 else greatest(1, coalesce((r->>'nb_choix')::int, 1)) end, coalesce((r->>'secret')::boolean, false), coalesce((r->>'essai')::boolean, false))
      returning id into i;
  end if;
  if t = 'simple' then
    insert into options (resolution_id, ordre, libelle) values (i, 1, 'Pour'), (i, 2, 'Contre'), (i, 3, 'Abstention');
  else
    for x in select jsonb_array_elements_text(coalesce(r->'candidats', '[]'::jsonb)) loop
      if trim(x) <> '' then k := k + 1; insert into options (resolution_id, ordre, libelle) values (i, k, trim(x)); end if;
    end loop;
    if k = 0 then raise exception 'Indiquez au moins un candidat.'; end if;
  end if;
  return i;
end $$;

create or replace function public.admin_resolution_supprimer(tok text, i bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  delete from resolutions where id = i and statut = 'brouillon';
  if not found then raise exception 'Seul un vote pas encore ouvert peut être supprimé.'; end if;
end $$;

create or replace function public.admin_resolution_secret(tok text, i bigint, secret boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  perform _verifier_admin(tok);
  update resolutions set secret = admin_resolution_secret.secret where id = i and statut in ('brouillon', 'annonce') returning titre into t;
  if t is null then raise exception 'Le mode de scrutin ne peut plus changer une fois le vote ouvert.'; end if;
  perform _noter(format('« %s » : %s (décision du président de séance)', t, case when secret then 'scrutin secret' else 'vote nominatif' end));
end $$;

-- annonce (demande de secret possible) → ouvert → clos ; « brouillon » remet le vote à zéro.
create or replace function public.admin_resolution_statut(tok text, i bigint, statut text) returns void
language plpgsql security definer set search_path = public as $$
declare r resolutions;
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
    perform _cfg_set('ecran', jsonb_build_object('vue', 'vote', 'resolution_id', i));
    perform _noter(format('Vote ouvert : « %s » (%s, %s voix attendues)', r.titre, case when r.secret then 'scrutin secret' else 'vote nominatif' end, _voix()));
  elsif statut = 'clos' then
    if r.statut <> 'ouvert' then raise exception 'Ce vote n’est pas ouvert.'; end if;
    update resolutions set statut = 'clos', clos_le = now() where id = i;
    perform _cfg_set('ecran', jsonb_build_object('vue', 'resultat', 'resolution_id', i));
    perform _noter(format('Vote clos : « %s » (%s bulletins sur %s voix)', r.titre, r.bulletins, r.voix_attendues));
  elsif statut = 'brouillon' then
    delete from participations where resolution_id = i;
    delete from bulletins_nominatifs where resolution_id = i;
    update options set voix = 0 where resolution_id = i;
    update resolutions set statut = 'brouillon', ouvert_le = null, clos_le = null, voix_attendues = null, bulletins = 0, blancs = 0,
      papier_attendus = 0, papier_saisis = 0, demandes_secret = '{}' where id = i;
    perform _noter(format('Vote remis à zéro : « %s »', r.titre));
  else raise exception 'Statut inconnu.'; end if;
end $$;

-- Bulletins papier, vote nominatif : la régie saisit le choix de l'adhérent.
create or replace function public.admin_papier_nominatif(tok text, rid bigint, i bigint, choix bigint[]) returns void
language plpgsql security definer set search_path = public as $$
declare r resolutions; n int := coalesce(cardinality(choix), 0);
begin
  perform _verifier_admin(tok);
  select * into r from resolutions where id = rid for update;
  if r.statut <> 'ouvert' then raise exception 'Ce vote n’est pas ouvert.'; end if;
  if r.secret then raise exception 'Scrutin secret : utilisez la saisie anonyme.'; end if;
  if exists (select 1 from unnest(choix) x where x not in (select id from options where resolution_id = rid)) or n > r.nb_choix or (r.type = 'simple' and n <> 1) then raise exception 'Choix invalide.'; end if;
  insert into participations (resolution_id, membre_id, votant_id, papier) values (rid, i, null, true) on conflict do nothing;
  if not found then raise exception 'Cette voix a déjà voté.'; end if;
  update resolutions set bulletins = bulletins + 1, blancs = blancs + (case when n = 0 then 1 else 0 end) where id = rid;
  update options set voix = voix + 1 where resolution_id = rid and id = any (choix);
  insert into bulletins_nominatifs values (rid, i, choix);
end $$;

-- Bulletins papier, scrutin secret : 1) on coche qui a déposé un bulletin ; 2) on saisit chaque bulletin, sans nom.
create or replace function public.admin_papier_deposants(tok text, rid bigint, ids bigint[]) returns int
language plpgsql security definer set search_path = public as $$
declare r resolutions; x bigint; n int := 0;
begin
  perform _verifier_admin(tok);
  select * into r from resolutions where id = rid for update;
  if r.statut <> 'ouvert' or not r.secret then raise exception 'Réservé à un scrutin secret ouvert.'; end if;
  foreach x in array ids loop
    insert into participations (resolution_id, membre_id, votant_id, papier) values (rid, x, null, true) on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  update resolutions set papier_attendus = papier_attendus + n where id = rid;
  return n;
end $$;

create or replace function public.admin_papier_bulletin(tok text, rid bigint, choix bigint[]) returns void
language plpgsql security definer set search_path = public as $$
declare r resolutions; n int := coalesce(cardinality(choix), 0);
begin
  perform _verifier_admin(tok);
  select * into r from resolutions where id = rid for update;
  if r.statut <> 'ouvert' or not r.secret then raise exception 'Réservé à un scrutin secret ouvert.'; end if;
  if r.papier_saisis >= r.papier_attendus then raise exception 'Tous les bulletins papier attendus ont déjà été saisis.'; end if;
  if exists (select 1 from unnest(choix) x where x not in (select id from options where resolution_id = rid)) or n > r.nb_choix or (r.type = 'simple' and n <> 1) then raise exception 'Choix invalide.'; end if;
  update resolutions set bulletins = bulletins + 1, papier_saisis = papier_saisis + 1, blancs = blancs + (case when n = 0 then 1 else 0 end) where id = rid;
  update options set voix = voix + 1 where resolution_id = rid and id = any (choix);
end $$;

create or replace function public.admin_question(tok text, i bigint, statut text, reponse text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if statut = 'parole' then
    if not coalesce((_cfg()->>'parole_ouverte')::boolean, false) then raise exception 'La parole n’est pas encore ouverte (diapositive « Questions diverses »).'; end if;
    update questions set statut = 'traitee' where questions.statut = 'parole';
  end if;
  update questions set statut = coalesce(admin_question.statut, questions.statut), reponse = coalesce(admin_question.reponse, questions.reponse) where id = i;
end $$;

create or replace function public.admin_question_ajouter(tok text, auteur text, theme text, texte text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if coalesce(trim(texte), '') = '' then raise exception 'Écrivez la question.'; end if;
  insert into questions (auteur, theme, texte) values (coalesce(trim(auteur), ''), coalesce(theme, ''), trim(texte));
end $$;

create or replace function public.admin_parole(tok text, ouverte boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  perform _cfg_set('parole_ouverte', to_jsonb(ouverte));
  if ouverte then perform _cfg_set('ecran', '{"vue":"questions"}'::jsonb); end if;
  perform _noter(case when ouverte then 'Questions diverses : parole ouverte' else 'Questions diverses : parole fermée' end);
end $$;

create or replace function public.admin_ecran(tok text, vue jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  perform _cfg_set('ecran', vue);
end $$;

create or replace function public.admin_ecran_cle(tok text, nouvelle boolean default false) returns text
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _verifier_admin(tok);
  if nouvelle or _cfg()->>'ecran_cle' is null then perform _cfg_set('ecran_cle', to_jsonb(encode(gen_random_bytes(12), 'hex'))); end if;
  return _cfg()->>'ecran_cle';
end $$;

create or replace function public.admin_diapos_vider(tok text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  delete from diapos; perform _cfg_set('diapo', 'null'::jsonb);
end $$;

create or replace function public.admin_diapo_ajouter(tok text, ordre int, image text) returns bigint
language plpgsql security definer set search_path = public as $$
declare i bigint;
begin
  perform _verifier_admin(tok);
  if image not like 'data:image/%' or length(image) > 2500000 then raise exception 'Image de diapositive invalide.'; end if;
  insert into diapos (ordre, image) values (admin_diapo_ajouter.ordre, image) returning id into i;
  return i;
end $$;

create or replace function public.admin_diapo(tok text, i bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  perform _cfg_set('diapo', to_jsonb(i));
  perform _cfg_set('ecran', '{"vue":"diapo"}'::jsonb);
end $$;

create or replace function public.admin_diapo_image(tok text, i bigint) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return (select image from diapos where id = i);
end $$;

-- Procès-verbal et feuille d'émargement (signatures incluses).
create or replace function public.admin_pv(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  return jsonb_build_object('config', _cfg() - 'rappels' - 'ecran_cle', 'quorum', _quorum(),
    'membres', (select coalesce(jsonb_agg(jsonb_build_object('nom', m.nom, 'prenom', m.prenom, 'present', m.present, 'sans_telephone', m.sans_telephone,
        'signature', m.signature, 'signe_le', m.signe_le,
        'mandataire', (select p.prenom || ' ' || p.nom from membres p where p.id = m.mandataire_id and p.present)) order by m.nom, m.prenom), '[]'::jsonb)
      from membres m where m.actif and (m.present or m.mandataire_id is not null)),
    'resolutions', (select coalesce(jsonb_agg(jsonb_build_object('ordre', r.ordre, 'titre', r.titre, 'description', r.description, 'type', r.type, 'nb_choix', r.nb_choix,
        'secret', r.secret, 'ouvert_le', r.ouvert_le, 'clos_le', r.clos_le, 'voix_attendues', r.voix_attendues, 'resultats', _resultats(r.id)) order by r.ordre), '[]'::jsonb)
      from resolutions r where r.statut = 'clos' and not r.essai),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('auteur', q.auteur, 'theme', q.theme, 'texte', q.texte, 'reponse', q.reponse) order by q.id), '[]'::jsonb)
      from questions q where q.statut in ('traitee', 'parole', 'attente')));
end $$;

create or replace function public.admin_pv_enregistrer(tok text, pv jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  perform _cfg_set('pv', pv);
end $$;

-- Répétition : remet la séance à zéro (présences, votes, questions), sans toucher aux adhérents ni aux résolutions.
create or replace function public.admin_reinitialiser_seance(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'REMETTRE A ZERO' then raise exception 'Tapez REMETTRE A ZERO pour confirmer.'; end if;
  delete from participations; delete from bulletins_nominatifs; delete from questions; delete from codes;
  update options set voix = 0;
  update resolutions set statut = 'brouillon', ouvert_le = null, clos_le = null, voix_attendues = null, bulletins = 0, blancs = 0, papier_attendus = 0, papier_saisis = 0, demandes_secret = '{}';
  update membres set present = false, arrive_le = null, demande_arrivee = null, signature = null, signe_le = null, signe_par = null, mandataire_id = null, sans_telephone = false;
  perform _cfg_set('emargement_clos', 'null'::jsonb); perform _cfg_set('parole_ouverte', 'false'::jsonb); perform _cfg_set('ecran', '{"vue":"diapo"}'::jsonb);
  perform _noter('Séance remise à zéro (répétition)');
end $$;

-- Après l'AG et l'archivage du procès-verbal : effacement des données personnelles.
create or replace function public.admin_purger(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'PURGER' then raise exception 'Tapez PURGER pour confirmer.'; end if;
  if exists (select 1 from resolutions where statut = 'ouvert') then raise exception 'Un vote est encore ouvert.'; end if;
  delete from bulletins_nominatifs; delete from participations; delete from codes;
  update questions set membre_id = null;
  update membres set signature = null, email = null, ac_id = null, demande_arrivee = null, jeton = encode(gen_random_bytes(18), 'hex');
  perform _cfg_set('purge', to_jsonb(now()));
  perform _noter('Données personnelles effacées après archivage : signatures, e-mails, liens personnels, votes nominatifs');
end $$;

-- ---------------------------------------------------------------- droits
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.admin_etat(), public.admin_initialiser(text), public.admin_connexion(text), public.admin_changer_mdp(text, text, text), public.admin_deconnexion(text),
  public.admin_config(text, jsonb), public.admin_membres(text), public.admin_importer(text, jsonb, boolean), public.admin_membre_enregistrer(text, jsonb),
  public.admin_membre_supprimer(text, bigint), public.admin_membre_nouveau_jeton(text, bigint), public.admin_marquer_convoque(text, bigint[], text),
  public.admin_noter_envoi(text, text, timestamptz, int, text), public.admin_envois(text), public.admin_journal(text), public.config_publique(), public.page_membre(text),
  public.etat_membre(text), public.arrivee(text), public.demande_code(), public.code_statut(text), public.signer(text, text, bigint),
  public.voter(text, bigint, bigint, bigint[]), public.demander_secret(text, bigint, boolean), public.poser_question(text, text, text), public.retirer_question(text),
  public.ecran_etat(text), public.ecran_diapo(text, bigint),
  public.admin_seance(text), public.admin_valider_arrivee(text, bigint, boolean), public.admin_annuler_presence(text, bigint), public.admin_lier_code(text, text, bigint),
  public.admin_procuration(text, bigint, bigint), public.admin_emargement(text, boolean), public.admin_etat_seance(text, text),
  public.admin_resolution_enregistrer(text, jsonb), public.admin_resolution_supprimer(text, bigint), public.admin_resolution_secret(text, bigint, boolean),
  public.admin_resolution_statut(text, bigint, text), public.admin_papier_nominatif(text, bigint, bigint, bigint[]), public.admin_papier_deposants(text, bigint, bigint[]),
  public.admin_papier_bulletin(text, bigint, bigint[]), public.admin_question(text, bigint, text, text), public.admin_question_ajouter(text, text, text, text),
  public.admin_parole(text, boolean), public.admin_ecran(text, jsonb), public.admin_ecran_cle(text, boolean), public.admin_diapos_vider(text),
  public.admin_diapo_ajouter(text, int, text), public.admin_diapo(text, bigint), public.admin_diapo_image(text, bigint), public.admin_pv(text),
  public.admin_pv_enregistrer(text, jsonb), public.admin_reinitialiser_seance(text, text), public.admin_purger(text, text)
  to anon;
