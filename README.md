# Vote électronique de l'assemblée générale – ASSDCA (version 32)

Application en ligne de l'assemblée générale de l'ASSDCA :
convocations par e-mail avec QR code personnel, rappels automatiques, page de l'adhérent avec compte à rebours
et, le jour de l'assemblée, émargement et votes depuis le téléphone.

- **Page de l'assemblée** (adhérents) : https://assdca-76.github.io/vote/
- **Administration** (adhérents, convocations, rappels) : https://assdca-76.github.io/vote/admin.html
- **Le jour J** : accueil (`accueil.html`), régie (`seance.html`), pupitre du président (`pupitre.html`),
  écran de la salle (`ecran.html`, lien donné par la régie), procès-verbal (`pv.html`)
- **Affiche d'entrée** : imprimée depuis l'accueil ; son QR code ouvre `?entree`

## Où sont les données ?

- Ce dépôt ne contient que l'affichage : **aucune donnée d'adhérent**.
- Les adhérents, émargements et votes sont dans la base **Supabase** de l'association (hébergée en Europe).
  Les tables ne sont pas lisibles depuis internet : tout passe par des fonctions qui vérifient un jeton
  (mot de passe de l'administration ou QR code personnel de l'adhérent).
- En scrutin secret, aucun bulletin individuel n'est enregistré : seuls les compteurs par réponse augmentent.
- Les e-mails partent de la boîte **contact@assdca.fr** (Microsoft 365), depuis le navigateur de l'administrateur connecté.

## Installation

1. Supabase : créer le projet (région Europe), coller `supabase/01_installation.sql`, `supabase/02_jour_j.sql`, `supabase/03_securite.sql`, `supabase/04_page_publique.sql`, `supabase/05_cle_espace.sql`, `supabase/06_correspondance.sql`, `supabase/07_diapos_vote.sql`, `supabase/08_pause.sql`, `supabase/09_diaporama.sql` puis `supabase/10_page_publique.sql` dans le SQL Editor et les exécuter.
2. Renseigner `supabaseUrl` et `supabaseKey` (clé publishable) dans `config.js`.
3. Microsoft Entra : inscription d'application « Vote AG ASSDCA » (application monopage,
   adresse de retour `https://assdca-76.github.io/vote/admin.html`, autorisation déléguée `Mail.Send.Shared`),
   puis renseigner `clientId` dans `config.js`.
4. GitHub Pages : branche `main`, dossier racine.

Sans configuration, l'application fonctionne en mode démonstration (données fictives, aucun e-mail envoyé).
