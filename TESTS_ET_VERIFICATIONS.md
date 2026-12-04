# Contrôles effectués sur la livraison

- `node --check server.js` : réussi.
- Extraction du JavaScript intégré à `public/index.html`, puis `node --check` : réussi.
- Vérification manuelle des règles de calcul comparées à l'interface source : coefficients, moyenne pondérée arrondie à 2 décimales, seuil d'admission 10/20, appréciations, rangs ex æquo et non-classement si une matière obligatoire manque.
- Vérification des contrôles côté serveur : authentification par rôle, code enseignant haché, accès aux seules attributions, validation 0–20, verrouillage après soumission, édition administrative avec journalisation.
- Le service n'a pas été démarré contre une base PostgreSQL dans cet environnement. La migration SQL, les transactions et les scénarios multi-comptes doivent encore être testés sur une base Neon de test avant la mise en production.
