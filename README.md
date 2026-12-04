# Gestion des examens anonymes — première implémentation

Cette version transforme l'interface locale du fichier initial en application web multi-utilisateurs avec API Node.js/Express et PostgreSQL. Elle conserve les barèmes, coefficients et règles de calcul présents dans `reference/ancienne-interface.html`.

## Fonctionnalités implémentées

- Connexion par nom complet et code personnel attribué par l'administrateur (`u24a001`, `u24a002`, etc.).
- Un seul lien web permanent pour tous les enseignants ; le lien n'est pas une autorisation d'accès sans identifiants.
- Comptes enseignants individuels, code stocké sous forme bcrypt, limitation des essais par identifiant, désactivation immédiate du compte.
- Rôles administrateur / enseignant et contrôle des droits côté serveur.
- Classes, séries, matières et coefficients de la version source préchargés.
- Création d'examens, import de candidats, génération de numéros de table aléatoires à quatre chiffres et liste administrative alphabétique.
- La vue enseignant n'expose ni les noms ni les numéros d'identité : elle ne renvoie que les numéros de table des candidats de ses classes/matières attribuées.
- Notes de 0 à 20, contrôlées dans l'interface et dans l'API ; brouillons, soumission et verrouillage ; édition administrative auditée.
- Échéance par examen/classe/matière ; contrôle automatique périodique ; alerte administrateur à partir de 48 h avant l'échéance et signalement après échéance.
- Rapport des enseignants, matières et classes : non commencé, partiel, soumis, notes saisies/soumises/attendues.
- Moyenne pondérée selon les coefficients de la source, arrondie à deux décimales ; seuil d'admission 10/20 ; appréciations et rangs avec ex æquo conservés.
- Un candidat n'est classé que si toutes les matières actives obligatoires ont une note.
- Statistiques par matière (moyenne, maximum, minimum), par classe et par série ; liste des non-classés et matières manquantes.
- Feuille de résultats alphabétique imprimable / PDF via le navigateur ; admis mis en évidence ; logo et remarques administratives.
- Journal d'audit et migrations SQL additives au démarrage.

## Déploiement (Render + Neon)

1. Créer une base PostgreSQL Neon dédiée et copier sa chaîne `DATABASE_URL` avec SSL.
2. Déployer ce dossier dans un dépôt GitHub. Sur Render, créer un Web Service lié au dépôt.
3. Build command : `npm install`
4. Start command : `npm start`
5. Définir dans Render les variables :
   - `DATABASE_URL` : chaîne Neon complète ;
   - `JWT_SECRET` : secret aléatoire d'au moins 32 caractères ;
   - `ADMIN_NAME` : nom complet du compte administrateur ;
   - `ADMIN_PASSWORD` : mot de passe initial de l'administrateur ;
   - `NODE_ENV=production`.
6. Déployer. Les tables et les matières initiales sont créées automatiquement. Les migrations ne suppriment aucune table existante.
7. Ouvrir l'URL Render : c'est le lien commun permanent à communiquer aux enseignants.

**Important :** le premier démarrage crée l'administrateur uniquement si `ADMIN_NAME` et `ADMIN_PASSWORD` sont définis et que le nom d'utilisateur interne `admin` n'existe pas déjà. Conservez le mot de passe administrateur dans un gestionnaire sûr.

## Utilisation

1. L'administrateur se connecte avec son nom complet et le mot de passe défini dans `ADMIN_PASSWORD`.
2. Il crée les enseignants. Chaque création affiche une seule fois le code personnel à transmettre à l'intéressé. Exemple : `u24a001`.
3. Il crée un examen, importe les candidats par lignes au format `Nom et prénom;M ou F;Numéro d'identité facultatif`, attribue les matières et fixe les échéances.
4. Chaque enseignant ouvre le même lien, saisit son nom complet et son code, puis saisit uniquement les notes de ses attributions.
5. Il enregistre ses brouillons, puis soumet définitivement. Après soumission, ses notes sont verrouillées.
6. L'administrateur consulte le rapport de progression et les résultats, corrige si nécessaire, ajoute les remarques et imprime les feuilles.

## Règles de calcul conservées de la source

- Moyenne = somme(note × coefficient) / somme des coefficients ; arrondi à 2 décimales.
- Admission à partir de 10/20.
- Appréciations : ≥16 Très Bien ; ≥14 Bien ; ≥12 Assez Bien ; ≥10 Passable ; sinon Insuffisant.
- Non classé si au moins une matière active n'a pas de note.
- Le rang est partagé en cas d'égalité de moyenne.

## Limites de cette première livraison

- Les alertes sont affichées dans le tableau de bord administrateur. Aucun SMS, WhatsApp ou e-mail automatique n'est configuré.
- Le contrôle périodique des échéances s'exécute dans le processus Node.js. Pour garantir les alertes à l'heure près, héberger le service sur une instance toujours active ; une instance gratuite qui s'endort peut retarder le traitement.
- Le logo est stocké dans PostgreSQL comme image encodée. Pour un usage à grande échelle, prévoir un stockage d'objets.
- L'import des candidats se fait en texte CSV simple ; l'import automatique des anciennes sauvegardes JSON du navigateur n'est pas inclus.
- Les règles non encore décidées (coefficients modifiés au niveau d'un examen, cas d'absence/dispense, seuils spécifiques par examen, mentions particulières) restent à valider avant exploitation officielle.
- Le code a passé les contrôles syntaxiques JavaScript. Un test d'intégration réel exige une base Neon de test et les variables d'environnement configurées ; ne pas considérer le service comme prêt à recevoir les notes réelles avant ce test.

## Sécurité et données

- Ne publiez jamais `.env` et ne placez pas les secrets dans GitHub.
- Utilisez HTTPS.
- Faites des sauvegardes PostgreSQL avant toute mise à jour.
- Les suppressions de comptes enseignants sont traitées comme archivage/désactivation afin de conserver les notes et journaux. Une matière déjà utilisée ne peut pas être supprimée physiquement.
- Les tables d'identité et les résultats complets sont réservés à l'administrateur. Les enseignants n'obtiennent que les numéros de table et leurs notes attribuées.
