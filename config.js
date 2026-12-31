// Configuration du vote électronique de l'AG ASSDCA (version 31, en ligne).
// Tant que supabaseUrl est vide, l'application fonctionne en MODE DÉMONSTRATION
// (données fictives, dans le navigateur) : rien n'est enregistré ni envoyé.
window.VOTE_CONFIG = {
  version: "32.10",
  // Supabase > Project Settings > Data API : « Project URL »
  supabaseUrl: "https://akhbpmcutcbuaaixcttr.supabase.co",
  // Supabase > Project Settings > API Keys : clé « publishable » (ou « anon »). Elle est publique par nature.
  supabaseKey: "sb_publishable_5vqxgpu7pvAIrD0hJDONIA_-gzUqG8n",
  // Annuaire Microsoft 365 de l'ASSDCA (Entra ID > Vue d'ensemble)
  tenantId: "f5b9fb83-9922-4855-92a2-fda22aeeb876",
  // Inscription d'application « Vote AG ASSDCA » (Entra ID > Inscriptions d'applications), pour l'envoi des e-mails
  clientId: "9187074a-f430-4c27-bdd3-a07fdf27eff5",
  // Adresse publique de l'application (sert à fabriquer les QR codes)
  base: "https://assdca-76.github.io/vote/"
};
