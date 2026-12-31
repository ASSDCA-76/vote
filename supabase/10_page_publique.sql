-- Version 34.4 : la page publique affiche le lien de paiement de la cotisation et l'adresse de contact.
-- À exécuter après 09_diaporama.sql. Le script peut être relancé sans risque.

create or replace function public._cfg_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('titre', data->'titre', 'date_ag', data->'date_ag', 'accueil', data->'accueil', 'lieu', data->'lieu',
    'adresse', data->'adresse', 'odj', data->'odj', 'diner_prix', data->'diner_prix', 'diner_limite', data->'diner_limite',
    'diner_lien', case when data->>'diner_lien' ~ '^https://' then data->'diner_lien' end, 'diner_menu', data->'diner_menu',
    'cotisation_lien', case when data->>'cotisation_lien' ~ '^https://[^\s"<>]+$' then data->'cotisation_lien' end,
    'contact', case when data->>'contact' ~ '^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$' then data->'contact' end,
    'candidatures', data->'candidatures', 'etat', coalesce(data->'etat', '"preparation"'::jsonb))
  from config where id = 1
$$;
revoke all on function public._cfg_public() from public, anon, authenticated;

notify pgrst, 'reload schema';
