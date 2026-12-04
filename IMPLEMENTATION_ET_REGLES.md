# Cahier d'implémentation — version 1

## Identifiants
- L'identifiant enseignant est son nom complet, sans distinction de casse.
- Son mot de passe est un code unique de la forme `u24a001`, `u24a002`, etc.
- Le lien web est commun et permanent ; le code reste personnel.
- Les codes sont hachés avec bcrypt et ne sont pas récupérables en clair ; l'administrateur peut en attribuer un nouveau.

## Anonymat
- Table d'identité `candidates` réservée aux opérations administratives.
- Association candidat / numéro de table par examen dans `exam_candidates`.
- Les routes de saisie enseignant renvoient uniquement `table_number`, note et statut.

## Saisie et validation
- Note numérique comprise entre 0 et 20 inclusivement, décimales acceptées.
- Sauvegarde en brouillon ; soumission seulement lorsque toutes les notes attendues de la matière/classe sont présentes.
- Après soumission, modification impossible pour l'enseignant.
- Toute modification par l'administrateur est inscrite au journal d'audit.

## Échéances
- Échéance définie pour chaque examen, classe et matière.
- Rapport agrégé par enseignant et attribution.
- Événement administrateur généré dès que l'échéance est à 48 heures ou moins et qu'il reste des notes non soumises ; événements de retard ensuite.

## Résultats
- Les coefficients sont ceux de la version initiale du fichier HTML.
- Moyenne pondérée arrondie à 2 décimales ; admission à 10/20.
- Appréciations et rangs ex æquo conformes à l'interface initiale.
- Une note manquante entraîne le statut NON CLASSÉ ; aucune moyenne partielle n'est utilisée pour classer.
