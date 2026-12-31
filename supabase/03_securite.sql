-- ============================================================================
-- ASSDCA – Vote électronique de l'AG (version 32.1) : correctifs de l'audit de sécurité.
-- À coller dans Supabase > SQL Editor > New query, puis « Run ». Sans risque si relancé.
-- ============================================================================

-- ---------------------------------------------------------------- outils
-- Adresse internet de l'appareil qui appelle (transmise par Supabase).
create or replace function public._ip() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(nullif(current_setting('request.headers', true), '')::json->>'cf-connecting-ip',
                  split_part(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ',', 1),
                  'inconnue')
$$;

-- Fin de session : 12 heures sans activité, et au plus tard minuit (heure de Paris).
create or replace function public._fin_session() returns timestamptz
language sql stable as $$
  select least(now() + interval '12 hours', ((now() at time zone 'Europe/Paris')::date + 1)::timestamp at time zone 'Europe/Paris')
$$;

-- Point 2 : seules les informations destinées aux adhérents sont publiques.
create or replace function public._cfg_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('titre', data->'titre', 'date_ag', data->'date_ag', 'accueil', data->'accueil', 'lieu', data->'lieu',
    'adresse', data->'adresse', 'odj', data->'odj', 'diner_prix', data->'diner_prix', 'diner_limite', data->'diner_limite',
    'diner_lien', case when data->>'diner_lien' ~ '^https://' then data->'diner_lien' end, 'diner_menu', data->'diner_menu',
    'candidatures', data->'candidatures', 'etat', coalesce(data->'etat', '"preparation"'::jsonb))
  from config where id = 1
$$;

create or replace function public.config_publique() returns jsonb
language sql security definer set search_path = public as $$ select _cfg_public() $$;

create or replace function public.page_membre(j text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  select * into m from membres where jeton = j and actif;
  if not found then return null; end if;
  if m.vu_le is null then update membres set vu_le = now() where id = m.id; end if;
  return jsonb_build_object('prenom', m.prenom, 'nom', m.nom, 'present', m.present, 'config', _cfg_public());
end $$;

-- L'ancien lien d'écran a pu être lu : on en crée un nouveau.
update public.config set data = jsonb_set(data, '{ecran_cle}', to_jsonb(encode(extensions.gen_random_bytes(12), 'hex'))) where id = 1;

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
    'themes', c->'odj', 'config', _cfg_public());
end $$;

-- Point 1 : pendant un vote secret, la régie ne voit que le nombre total de bulletins, pas les compteurs par réponse.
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
        'demandes', cardinality(r.demandes_secret),
        'resultats', case when r.statut = 'clos' or not r.secret then _resultats(r.id) else jsonb_build_object('bulletins', r.bulletins, 'blancs', 0, 'voix_attendues', r.voix_attendues, 'options', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'libelle', o.libelle, 'voix', null) order by o.ordre, o.id), '[]'::jsonb) from options o where o.resolution_id = r.id)) end,
        'restants', case when r.statut = 'ouvert' then (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nom', x.prenom || ' ' || x.nom, 'sans_telephone', x.sans_telephone)), '[]'::jsonb)
             from membres x where x.actif and (x.present or exists (select 1 from membres p where p.id = x.mandataire_id and p.present))
             and not exists (select 1 from participations pa where pa.resolution_id = r.id and pa.membre_id = x.id)) end) order by r.ordre, r.id), '[]'::jsonb) from resolutions r),
    'questions', (select coalesce(jsonb_agg(to_jsonb(q) - 'membre_id' order by q.id), '[]'::jsonb) from questions q where q.statut <> 'retiree'),
    'codes', (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'cree', cree) order by cree), '[]'::jsonb) from codes where membre_id is null and cree > now() - interval '30 minutes'),
    'diapos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ordre', ordre) order by ordre), '[]'::jsonb) from diapos));
end $$;

-- ---------------------------------------------------------------- point 4 : blocage par appareil, mot de passe de 14 caractères
create table if not exists public.admin_echecs (ip text primary key, echecs int not null default 0, bloque_jusqu timestamptz, le timestamptz not null default now());
alter table public.admin_echecs enable row level security;
alter table public.admin_sessions add column if not exists cree timestamptz not null default now();

create or replace function public.admin_connexion(mdp text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare a admin; e admin_echecs; t text; v_ip text := _ip();
begin
  select * into a from admin where id = 1;
  if not found then raise exception 'Mot de passe pas encore défini.'; end if;
  delete from admin_echecs where le < now() - interval '1 day';
  select * into e from admin_echecs where admin_echecs.ip = _ip();
  if e.bloque_jusqu is not null and e.bloque_jusqu > now() then
    raise exception 'Trop d’essais depuis cet appareil : réessayez après %.', to_char(e.bloque_jusqu at time zone 'Europe/Paris', 'HH24:MI');
  end if;
  if a.hash <> crypt(coalesce(mdp, ''), a.hash) then
    insert into admin_echecs (ip, echecs, le) values (v_ip, 1, now())
      on conflict (ip) do update set echecs = admin_echecs.echecs + 1, le = now(),
        bloque_jusqu = case when admin_echecs.echecs + 1 >= 5 then now() + interval '15 minutes' end;
    update admin_echecs set echecs = 0 where admin_echecs.ip = _ip() and bloque_jusqu > now();
    return null;
  end if;
  delete from admin_echecs where admin_echecs.ip = _ip();
  t := encode(gen_random_bytes(24), 'hex');
  insert into admin_sessions (jeton, expire) values (t, _fin_session());
  return t;
end $$;

create or replace function public.admin_initialiser(mdp text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t text;
begin
  if exists (select 1 from admin) then raise exception 'Le mot de passe a déjà été défini.'; end if;
  if length(coalesce(mdp, '')) < 14 then raise exception 'Choisissez un mot de passe d’au moins 14 caractères.'; end if;
  insert into admin (hash) values (crypt(mdp, gen_salt('bf', 10)));
  t := encode(gen_random_bytes(24), 'hex');
  insert into admin_sessions (jeton, expire) values (t, _fin_session());
  perform _noter('Mot de passe d’administration défini');
  return t;
end $$;

create or replace function public.admin_changer_mdp(tok text, ancien text, nouveau text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform _verifier_admin(tok);
  if not exists (select 1 from admin where hash = crypt(coalesce(ancien, ''), hash)) then raise exception 'Ancien mot de passe incorrect.'; end if;
  if length(coalesce(nouveau, '')) < 14 then raise exception 'Choisissez un mot de passe d’au moins 14 caractères.'; end if;
  update admin set hash = crypt(nouveau, gen_salt('bf', 10));
  delete from admin_sessions where jeton <> tok;
  perform _noter('Mot de passe d’administration modifié');
end $$;

-- Point 5 : session limitée à minuit.
create or replace function public._verifier_admin(tok text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from admin_sessions where expire < now();
  if tok is null or not exists (select 1 from admin_sessions where jeton = tok) then
    raise exception 'Session expirée : reconnectez-vous.' using errcode = '28000';
  end if;
  update admin_sessions set expire = _fin_session() where jeton = tok;
end $$;
update public.admin_sessions set expire = least(expire, _fin_session());

-- ---------------------------------------------------------------- point 3 : images strictement contrôlées
create or replace function public.signer(j text, image text, pour_id bigint default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m membres;
begin
  m := _membre(j);
  if not m.present then raise exception 'Votre présence doit d’abord être confirmée à l’accueil.'; end if;
  if length(coalesce(image, '')) < 100 or length(image) > 300000 or image !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$' then raise exception 'Signature invalide : recommencez.'; end if;
  if pour_id is null then
    update membres set signature = image, signe_le = now(), signe_par = null where id = m.id;
  else
    update membres set signature = image, signe_le = now(), signe_par = m.id where id = pour_id and mandataire_id = m.id and not present;
    if not found then raise exception 'Procuration introuvable.'; end if;
  end if;
  return etat_membre(j);
end $$;

create or replace function public.admin_diapo_ajouter(tok text, ordre int, image text) returns bigint
language plpgsql security definer set search_path = public as $$
declare i bigint;
begin
  perform _verifier_admin(tok);
  if image !~ '^data:image/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$' or length(image) > 2500000 then raise exception 'Image de diapositive invalide.'; end if;
  insert into diapos (ordre, image) values (admin_diapo_ajouter.ordre, image) returning id into i;
  return i;
end $$;

-- Nettoyage d'éventuelles images non conformes déjà enregistrées.
update public.membres set signature = null where signature is not null and signature !~ '^data:image/png;base64,[A-Za-z0-9+/]+={0,2}$';
delete from public.diapos where image !~ '^data:image/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$';

-- ---------------------------------------------------------------- point 11 : lien de paiement en https uniquement
create or replace function public.admin_config(tok text, nouvelle jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  perform _verifier_admin(tok);
  if nouvelle is not null then
    if coalesce(nouvelle->>'diner_lien', '') <> '' and nouvelle->>'diner_lien' !~ '^https://[^\s"<>]+$' then raise exception 'Le lien de paiement doit commencer par https://'; end if;
    if nouvelle ? 'ecran_cle' or nouvelle ? 'purge' then raise exception 'Réglage non modifiable ici.'; end if;
    update config set data = data || nouvelle where id = 1;
    perform _noter('Réglages de l’assemblée modifiés');
  end if;
  select data into d from config where id = 1;
  return d;
end $$;

-- ---------------------------------------------------------------- point 8 : codes à 4 chiffres limités par appareil
alter table public.codes add column if not exists ip text;
create or replace function public.demande_code() returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare k text := encode(gen_random_bytes(16), 'hex'); c text; v_ip text := _ip();
begin
  delete from codes where cree < now() - interval '30 minutes';
  if (select count(*) from codes where codes.ip = _ip() and membre_id is null) >= 3 then raise exception 'Trop de codes demandés depuis ce téléphone : présentez-vous à l’accueil.'; end if;
  if (select count(*) from codes) > 1500 then raise exception 'Trop de demandes en cours : réessayez dans une minute.'; end if;
  loop
    c := lpad((floor(random() * 9000) + 1000)::int::text, 4, '0');
    exit when not exists (select 1 from codes where code = c);
  end loop;
  insert into codes (cle, code, ip) values (k, c, v_ip);
  return jsonb_build_object('cle', k, 'code', c);
end $$;

-- ---------------------------------------------------------------- point 7 : effacement complet après l'AG
create or replace function public.admin_purger(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'PURGER' then raise exception 'Tapez PURGER pour confirmer.'; end if;
  if exists (select 1 from resolutions where statut = 'ouvert') then raise exception 'Un vote est encore ouvert.'; end if;
  delete from bulletins_nominatifs; delete from participations; delete from codes; delete from admin_echecs;
  update questions set membre_id = null, auteur = '';
  delete from membres;                       -- la liste sera réimportée pour l'AG suivante
  delete from journal;
  delete from envois;
  perform _cfg_set('purge', to_jsonb(now()));
  perform _noter('Données personnelles effacées après archivage du procès-verbal : adhérents, signatures, e-mails, liens personnels, votes nominatifs, noms du journal et des questions');
end $$;

-- ---------------------------------------------------------------- droits
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on function public._ip(), public._fin_session(), public._cfg_public() from public, anon, authenticated;
