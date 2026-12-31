-- Version 33.6 : suspension de séance depuis le pupitre.
-- L'écran affiche « Séance suspendue » ; les heures de suspension et de reprise vont au journal et au procès-verbal.
-- À exécuter après 07_diapos_vote.sql. Le script peut être relancé sans risque.

create or replace function public._heure(t timestamptz) returns text
language sql immutable set search_path = public as $$
  select ltrim(to_char(t at time zone 'Europe/Paris', 'HH24'), '0') || ' h ' || to_char(t at time zone 'Europe/Paris', 'MI');
$$;

-- Suspend la séance, pour une durée prévue en minutes (facultative).
create or replace function public.admin_pause(tok text, duree int default null) returns void
language plpgsql security definer set search_path = public as $$
declare d timestamptz := now();
begin
  perform _verifier_admin(tok);
  if _cfg()->'pause' is not null and jsonb_typeof(_cfg()->'pause') = 'object' then raise exception 'La séance est déjà suspendue.'; end if;
  if exists (select 1 from resolutions where statut = 'ouvert') then raise exception 'Un vote est ouvert : clôturez-le avant de suspendre la séance.'; end if;
  if duree is not null and (duree < 1 or duree > 240) then raise exception 'Durée de suspension invalide.'; end if;
  perform _cfg_set('pause', jsonb_build_object('debut', d, 'duree', duree));
  perform _cfg_set('ecran', jsonb_build_object('vue', 'pause', 'debut', d, 'duree', duree));
  perform _noter(format('Séance suspendue à %s%s', _heure(d), case when duree is not null then format(' (reprise prévue à %s)', _heure(d + make_interval(mins => duree))) else '' end));
end $$;

-- Reprend la séance : la suspension est enregistrée pour le procès-verbal, l'écran revient aux diapositives.
create or replace function public.admin_reprise(tok text) returns void
language plpgsql security definer set search_path = public as $$
declare p jsonb := _cfg()->'pause'; d timestamptz; f timestamptz := now();
begin
  perform _verifier_admin(tok);
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'La séance n’est pas suspendue.'; end if;
  d := (p->>'debut')::timestamptz;
  perform _cfg_set('suspensions', coalesce(_cfg()->'suspensions', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('debut', d, 'fin', f)));
  perform _cfg_set('pause', 'null'::jsonb);
  perform _cfg_set('ecran', '{"vue":"diapo"}'::jsonb);
  perform _noter(format('Séance reprise à %s (suspension de %s min)', _heure(f), greatest(1, round(extract(epoch from f - d) / 60))::int));
end $$;

-- Répétition : la remise à zéro efface aussi les suspensions.
create or replace function public.admin_reinitialiser_seance(tok text, confirmation text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if confirmation <> 'REMETTRE A ZERO' then raise exception 'Tapez REMETTRE A ZERO pour confirmer.'; end if;
  delete from participations; delete from bulletins_nominatifs; delete from questions; delete from codes; delete from votes_correspondance;
  update options set voix = 0;
  update resolutions set statut = 'brouillon', ouvert_le = null, clos_le = null, voix_attendues = null, bulletins = 0, blancs = 0, papier_attendus = 0, papier_saisis = 0, demandes_secret = '{}';
  update membres set present = false, arrive_le = null, demande_arrivee = null, signature = null, signe_le = null, signe_par = null, mandataire_id = null, sans_telephone = false, correspondance = null;
  perform _cfg_set('emargement_clos', 'null'::jsonb); perform _cfg_set('parole_ouverte', 'false'::jsonb); perform _cfg_set('ecran', '{"vue":"diapo"}'::jsonb); perform _cfg_set('pause', 'null'::jsonb); perform _cfg_set('suspensions', '[]'::jsonb);
  perform _noter('Séance remise à zéro (répétition), votes par correspondance compris');
end $$;

revoke all on function public._heure(timestamptz) from public, anon, authenticated;
revoke all on function public.admin_pause(text, int), public.admin_reprise(text) from public;
grant execute on function public.admin_pause(text, int), public.admin_reprise(text) to anon, authenticated;

notify pgrst, 'reload schema';
