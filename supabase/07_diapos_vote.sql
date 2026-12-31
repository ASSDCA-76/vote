-- Version 34 : diapositives de vote et diapositive de bilan finale.
-- Chaque diapositive peut être reliée à une résolution : en arrivant dessus, le pupitre propose d'ouvrir ce vote.
-- À exécuter après 06_correspondance.sql. Le script peut être relancé sans risque.

alter table public.diapos add column if not exists resolution_id bigint references public.resolutions(id) on delete set null;

-- Relie (ou détache, si rid est vide) une diapositive à une résolution.
create or replace function public.admin_diapo_lier(tok text, i bigint, rid bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _verifier_admin(tok);
  if not exists (select 1 from diapos where id = i) then raise exception 'Diapositive introuvable.'; end if;
  if rid is not null and not exists (select 1 from resolutions where id = rid) then raise exception 'Résolution introuvable.'; end if;
  update diapos set resolution_id = rid where id = i;
end $$;

-- Régie et pupitre : la liste des diapositives indique désormais la résolution reliée.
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
    'diapos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'ordre', ordre, 'resolution_id', resolution_id) order by ordre), '[]'::jsonb) from diapos));
end $$;

revoke all on function public.admin_diapo_lier(text, bigint, bigint) from public;
grant execute on function public.admin_diapo_lier(text, bigint, bigint), public.admin_seance(text) to anon, authenticated;

notify pgrst, 'reload schema';
