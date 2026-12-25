-- Exemple du TD "Gestion des inscriptions BTS" : 4 étudiants, 5 inscriptions
DELETE FROM inscription;
DELETE FROM etudiant;
INSERT INTO etudiant (numEtudiant, nom, prenom, dateNaissance, adresse) VALUES
  (1, 'Alaoui', 'Youssef', '2007-03-14', 'Rabat'),
  (2, 'Bennani', 'Salma', '2006-11-02', 'Salé'),
  (3, 'El Idrissi', 'Omar', '2007-05-21', 'Témara'),
  (4, 'Tazi', 'Imane', '2006-09-08', 'Kénitra');
INSERT INTO inscription (numEtudiant, codeFiliere, codeAnnee, dateInscription, niveau, statut, fraisInscription) VALUES
  (1, 'SRI', 'A2526', '2025-07-10', '1ère année', 'validée', 500),
  (1, 'SRI', 'A2627', '2026-07-08', '2ème année', 'validée', 500),
  (2, 'CG', 'A2627', '2026-07-12', '1ère année', 'validée', 500),
  (3, 'ELT', 'A2627', '2026-07-15', '1ère année', 'en attente', 500),
  (4, 'SRI', 'A2627', '2026-07-20', '1ère année', 'refusée', 500);
