# Moteur de séparation instrumentale et de reconstruction audio sans perte

**Document de cadrage technique — v0.3**  
**Destinataires :** agents de développement, d’architecture et d’évaluation IA.  
**Statut :** spécification initiale ; choix de modèles et performances à valider expérimentalement.

## 1. Vision et objectifs

Construire un moteur audio local, modulaire et automatisé capable de décomposer un morceau musical déjà mixé en un maximum de pistes instrumentales réellement exploitables, puis de reconstruire exactement son signal PCM original lorsque toutes les pistes sont réunies sans modification.

Le système doit fonctionner sans intervention humaine pour identifier et extraire les instruments. Il doit privilégier la qualité sonore plutôt que le nombre brut de pistes. Il doit fonctionner sur CPU, avec accélération GPU facultative. Le projet vise à terme un outil de remixage Hi-Fi assisté par IA, mais la première phase concerne uniquement le moteur et sa validation.

### Priorités, dans cet ordre

1. Garantir une reconstruction PCM bit-perfect du signal source.
2. Maximiser le nombre d’instruments distincts correctement isolés, sans produire de fausses pistes ni dégrader inutilement les sources.
3. Automatiser la détection, la sélection des modèles et la validation des extractions.
4. Exploiter le GPU du M4 Pro en développement lorsque compatible et permettre l’exécution sur un serveur classique sans GPU, avec consommation de ressources mesurable.
5. Préparer le remixage indépendant des pistes et une future interface graphique.

### Périmètre instrumental obligatoire dès P1

Extraire automatiquement six pistes candidates : voix, batterie, basse, guitare, piano et autres instruments, auxquelles s’ajoute le résidu exact. La guitare doit être une piste indépendante dès la première version, sans sélection manuelle. La distinction guitare acoustique/électrique pourra être ajoutée ultérieurement. Une piste absente ou peu fiable doit être signalée ; ne pas inventer une présence instrumentale.

### Hors périmètre initial

Interface React, API publique, entraînement de nouveaux modèles, mastering automatique, streaming temps réel, intégration aux services musicaux et commercialisation. Ne pas développer ces fonctionnalités avant validation du moteur.

## 2. Contrat de qualité et limites fondamentales

La séparation de sources est un problème inverse sous-déterminé : un mixage stéréo ne permet pas de retrouver avec certitude les pistes originales du studio. Les modèles produisent des estimations. Une reconstruction parfaite ne prouve donc pas une séparation parfaite.

Le système doit distinguer deux garanties :

- **Reconstruction exacte :** garantie déterministe, vérifiable échantillon par échantillon.
- **Isolation instrumentale :** objectif statistique et perceptif, à mesurer sur des données de référence et par écoute.

Les artefacts peuvent s’annuler dans le mixage complet et réapparaître lorsque l’utilisateur mute ou amplifie une piste. La piste résiduelle peut contenir des instruments non identifiés, des fuites, des effets, des hautes fréquences ou des corrections de phase. Ne jamais la présenter comme une piste musicalement pure.

## 3. Reconstruction mathématique et stockage

Soit `x` le PCM original entier signé, et `s_i` les pistes estimées, alignées et quantifiées dans la même unité PCM. Calculer :

```text
r = x - somme(s_i)
x_reconstruit = somme(s_i) + r
```

### Implémentation obligatoire

- Décoder les FLAC/WAV PCM entiers et conserver la fréquence, le nombre de canaux, le nombre d’échantillons et la profondeur d’origine. Conserver également le fichier source et ses métadonnées.
- Utiliser des buffers float32/float64 pour les modèles et le DSP, mais pas comme unique mécanisme de garantie bit-perfect.
- Ramener chaque sortie sur la grille temporelle originale : rééchantillonnage, correction de latence, longueur exacte, ordre des canaux et amplitude cohérente.
- Quantifier chaque piste estimée une seule fois dans l’unité du PCM source, avec une règle déterministe documentée. Ne pas écrêter ni normaliser automatiquement.
- Accumuler les pistes et calculer le résidu en `int64`, après contrôle des bornes d’amplitude et de somme pour éviter tout débordement. Vérifier également l’absence de NaN et d’infini avant conversion.
- Stocker les pistes canoniques et le résidu en tableaux entiers sans perte (NPY int64, éventuellement conteneur compressé sans perte). Des exports WAV/FLAC peuvent être proposés si leur représentation est exacte et dans les bornes du format ; ils ne sont pas la source de vérité par défaut. Un résidu peut dépasser la profondeur PCM originale.
- Reconstruire depuis les pistes réellement sauvegardées puis rechargées, et non depuis une copie du fichier source. Vérifier les bornes du résultat avant export à la profondeur originale.
- Comparer le PCM reconstruit au PCM original et refuser le statut « bit-perfect » au moindre écart.

Exemple de noyau (pseudo-code Python, contrôles de bornes omis ici mais obligatoires) :

```python
x = decode_integer_pcm(source).astype(np.int64)
stems = [quantize_to_source_units(align(y, x)) for y in estimates]
residual = x - np.sum(stems, axis=0, dtype=np.int64)
save_lossless(stems, residual)
loaded_stems, loaded_residual = load_lossless()
reconstructed = np.sum(loaded_stems, axis=0, dtype=np.int64) + loaded_residual
assert np.array_equal(x, reconstructed)
```

Documenter explicitement la convention de décodage (notamment le PCM 24 bits, parfois aligné à gauche dans un conteneur int32). L’égalité porte sur les échantillons PCM décodés, pas sur les octets du conteneur FLAC ou ses métadonnées. Le remixage avec gains, panoramique ou effets ne bénéficie plus de cette garantie d’identité ; il doit être évalué séparément.

## 4. Architecture fonctionnelle

```mermaid
flowchart TD
  A[FLAC ou WAV original] --> B[Décodage PCM et analyse]
  B --> C[Détection instrumentale]
  B --> D[Séparation généraliste]
  C --> E[Orchestrateur]
  D --> E
  E --> F[Extracteurs spécialisés]
  F --> G[Alignement et contrôle qualité]
  G --> H{Extraction acceptable ?}
  H -->|Oui| I[Enregistrer la piste et mettre à jour le reste]
  H -->|Non| J[Conserver la source dans le reste]
  I --> K{Budget et candidats restants ?}
  J --> K
  K -->|Oui| E
  K -->|Non| L[Résidu exact et stockage canonique]
  L --> M[Reconstruction et null test]
  M --> N[Manifeste, métriques et exports]
```

### 4.1 Entrée et analyse

Supporter initialement WAV PCM et FLAC mono/stéréo, 16 et 24 bits, fréquences usuelles de 44,1 à 192 kHz. Tester les fréquences élevées même si les modèles nécessitent une fréquence inférieure. Signaler explicitement les formats non pris en charge. Calculer durée, caractéristiques audio et empreinte PCM canonique. Ne jamais altérer l’original.

### 4.2 Détection automatique

Détecter les familles d’instruments et leurs probabilités de présence sur plusieurs segments temporels, puis agréger les résultats. Un classifieur audio multi-label tel que PaSST/PANNs est un candidat, sous réserve de vérifier sa taxonomie et ses performances musicales. Une absence de détection ne garantit pas une absence d’instrument. Conserver une catégorie inconnue. Les scores doivent être calibrés sur des données de référence ; ne pas assimiler un score de présence à un score de qualité d’isolation.

### 4.3 Séparation généraliste et spécialisée

Commencer avec Demucs `htdemucs_6s` (voix, batterie, basse, guitare, piano, autres) sur macOS ARM64, avec MPS si compatible et CPU comme référence. La séparation de la guitare est obligatoire dès P1. `htdemucs` et `htdemucs_ft` peuvent servir de comparateurs mais ne satisfont pas seuls le périmètre initial. Si la qualité de la guitare est insuffisante, évaluer un extracteur spécialisé dès P1, sans reporter cette fonctionnalité. Prévoir des adaptateurs interchangeables :

| Candidat | Usage envisagé | Vérification préalable |
|---|---|---|
| Demucs | Séparation généraliste | CPU, poids, dépendances, licence |
| BS-RoFormer / Mel-Band RoFormer | Séparation alternative | Modèle entraîné et cibles disponibles |
| DrumSep | Sous-pistes de batterie | Dépôt, poids et catégories exactes |
| AudioSep | Extraction conditionnée par texte | Qualité musicale et coût CPU |
| Banquet | Extraction guidée par exemple audio | Disponibilité de références instrumentales |
| SAM Audio | Extraction guidée | Licence, poids, contraintes matérielles |

Ces candidats ne constituent pas une sélection validée. Ne pas présumer que leurs poids sont disponibles, compatibles CPU ou utilisables commercialement. Vérifier les dépôts, versions, licences et modèles avant intégration.

Taxonomie cible progressive : voix principale/chœurs ; basse ; batterie et éléments (kick, snare, hi-hat, toms, cymbales) ; guitares acoustique/électrique ; piano, orgue, synthétiseurs ; cordes frottées ; cuivres et bois ; percussions ; autres/inconnus. Ne pas promettre que chaque catégorie pourra être isolée.

### 4.4 Orchestration et prévention des doublons

Comparer trois stratégies sur les mêmes données : extraction directe depuis le mixage original, séparation hiérarchique depuis un stem parent, et extraction itérative depuis le reste.

- Une piste parent et ses sous-pistes ne doivent jamais être additionnées ensemble dans le mixage final. Les parents deviennent des groupes logiques ; seuls leurs enfants et leur résidu participent à la somme.
- Pour des modèles concurrents visant la même source, sélectionner une estimation ou appliquer une fusion validée ; ne pas additionner naïvement les sorties.
- Utiliser des identifiants de source uniques, une taxonomie hiérarchique et un arbre de provenance.
- Vérifier les fuites, la redondance, les transitoires, l’énergie de la piste et les incohérences temporelles. Une faible énergie résiduelle ne prouve pas une bonne séparation.
- Arrêter la récursion lorsque le budget CPU, le nombre maximal d’itérations, l’absence de candidats ou les critères de qualité l’imposent. Fixer ces seuils via benchmarks et exposer leur configuration.
- Conserver les candidats rejetés uniquement en mode diagnostic ; ne pas les intégrer au mixage canonique.

## 5. Architecture logicielle proposée

Python natif ARM64, NumPy, PyTorch (MPS et CPU), SoundFile/libsndfile, FFmpeg si nécessaire, pytest. Utiliser un rééchantillonneur de qualité (p. ex. libsoxr), après validation. Environnement Python natif sur macOS pour accéder à Metal ; Docker pour la reproductibilité du déploiement CPU Linux, FastAPI et React seulement dans une phase ultérieure. Aucun service externe obligatoire. Pas de LLM nécessaire dans le chemin de traitement initial.

```text
project/
  pyproject.toml
  README.md
  AGENTS.md
  src/audio_engine/
    audio_io.py          # PCM, métadonnées, empreintes
    alignment.py         # resampling, longueur, canaux
    detector/           # détection multi-label
    models/             # adaptateurs de séparation
    orchestration/      # planification, budget, provenance
    consistency.py      # quantification, résidu, reconstruction
    storage.py          # artefacts canoniques sans perte
    evaluation/         # métriques et benchmarks
    cli.py
  tests/
    unit/
    integration/
    fixtures/
  benchmarks/
  docs/
  configs/
```

Contrat d’un adaptateur : nom/version/hash des poids, cibles disponibles, fréquences et canaux acceptés, device, méthode `separate(audio, targets, config)` renvoyant estimations et métadonnées. L’orchestrateur ne doit pas dépendre directement d’un modèle particulier. Les entrées/sorties doivent documenter dimensions, dtype, fréquence et convention d’amplitude.

### CLI proposée

```bash
# Interface à implémenter, non existante à ce stade
audio-engine separate input.flac --device auto --output ./job --profile standard
audio-engine reconstruct ./job --output reconstructed.flac
audio-engine verify ./job --reference input.flac
audio-engine benchmark --dataset /data/reference --config configs/cpu.yaml
audio-engine benchmark --dataset /data/reference --config configs/mps.yaml
```

Chaque job produit un manifeste JSON versionné avec : source et hash PCM ; dimensions et profondeur ; pistes, parents, rôle actif/inactif, chemins et hashes ; résidu ; modèles, versions, paramètres, scores et avertissements ; durée et mémoire du traitement ; résultat du null test. Écriture atomique, reprise après échec et cache des étapes coûteuses. Ne pas télécharger de poids depuis une source non vérifiée.

## 6. Évaluation et tests

### Reconstruction — critères bloquants

- Égalité stricte de tous les échantillons après sauvegarde, relecture et reconstruction.
- `max_abs_error_lsb = 0`, `mismatch_count = 0`, SHA-256 du PCM canonique identique. Le hash doit encoder une convention stable (ordre des canaux, format entier, endianness) et les métadonnées audio essentielles doivent être comparées séparément.
- Cas de test : mono/stéréo, 16/24 bits, 44,1/48/96/192 kHz, silence, impulsion, pleine échelle positive/négative, morceaux très courts, longueurs non multiples des blocs, résidus hors plage PCM source, plusieurs pistes et round-trip sur disque.
- Tester également un export FLAC re-décodé et comparer à la source. Une reconstruction par copie de l’original ne satisfait pas le test.

### Isolation — benchmark scientifique

Utiliser des pistes de référence réellement disponibles : MUSDB18-HQ pour la comparaison à quatre stems, MoisesDB et MedleyDB dès P1 pour les références guitare et piano et pour les catégories plus fines, sous réserve de licences et d’accès. Séparer les morceaux de calibration et de test ; vérifier que les références de test n’ont pas servi à l’entraînement lorsque cette information est disponible. Ne pas intégrer d’audio sous droits non autorisés dans le dépôt.

Mesurer SDR/SI-SDR, fuites inter-sources, erreurs de détection (precision/recall/F1 par instrument), nombre de pistes valides, temps CPU, pic RAM et facteur temps réel (temps de traitement/durée audio). Documenter les limites des métriques et compléter avec des écoutes à l’aveugle : solo, mute, variation de gain, transitoires, réverbération, image stéréo. Les métriques de référence nécessitent de vraies pistes isolées ; les scores sans référence ne doivent pas être présentés comme des SDR mesurés.

Dès P1, mesurer séparément l’isolation de la guitare sur des morceaux avec et sans guitare, notamment acoustique et électrique : SDR/SI-SDR sur références disponibles, fuites et écoutes solo/mute. Documenter les résultats et les cas d’échec ; définir un seuil d’acceptation sur un corpus de calibration avant validation. Une reconstruction exacte seule ne valide pas cette exigence.

Comparer les nouvelles méthodes à Demucs seul, sur un corpus identique et avec configurations reproductibles. Ne pas fixer de seuil SDR arbitraire avant la baseline. Publier les résultats par catégorie, pas seulement une moyenne globale.

## 7. Contraintes d’exploitation

### Plateforme principale de développement : Apple M4 Pro, 24 Go

- macOS ARM64, mémoire unifiée de 24 Go partagée par le système, le CPU et le GPU. Utiliser Python ARM64 natif, sans Rosetta.
- Exploiter le GPU Apple via Metal et le backend PyTorch MPS (`torch.backends.mps.is_available()`). CUDA n’est pas disponible sur cette plateforme. Ne pas imposer de dépendance CUDA pour le moteur.
- Prévoir `--device auto|mps|cpu` : auto privilégie MPS pour les modèles validés, sinon CPU. Un choix explicite MPS incompatible doit produire une erreur claire ; tout repli automatique doit être journalisé dans le manifeste. Vérifier les opérations non prises en charge (notamment FFT, tenseurs complexes ou types numériques selon les modèles et versions), sans supposer la compatibilité de Demucs 6s.
- Garder le contrat PCM et le calcul du résidu entier sur CPU ; le GPU sert à l’inférence. Ne pas imposer Float64 sur MPS. Les estimations CPU et MPS peuvent différer, mais chacune doit reconstruire exactement le PCM original.
- Exécuter un modèle à la fois par défaut, libérer les allocations intermédiaires, ajuster la segmentation et le batch après mesure. Ne pas assimiler 24 Go de mémoire unifiée à 24 Go de VRAM dédiée.
- Exécuter les benchmarks à froid et à chaud sur CPU et MPS : durée, facteur temps réel, mémoire, qualité d’isolation (notamment guitare), opérations en repli et null test. Documenter les versions de macOS, Python, PyTorch et modèles.
- Développer et tester MPS en natif sur macOS : Docker Desktop ne doit pas être considéré comme un moyen d’accéder au GPU Metal pour PyTorch MPS. Maintenir une image Linux CPU distincte pour le futur serveur sans GPU.
- En P0, produire une matrice de compatibilité réelle par modèle et backend ; aucun gain de vitesse ni compatibilité MPS ne sont présumés avant mesure.

### Cible de déploiement secondaire : serveur Linux CPU

Cible de déploiement indicative : Linux x86-64, 4 à 8 vCPU, 8 à 16 Go RAM, SSD, aucun GPU. Ce n’est pas une garantie de performance. Mesurer le temps réel sur la machine cible, limiter les threads et le parallélisme, traiter par segments si nécessaire avec recouvrement adapté et éviter les ruptures audibles. Les modèles incompatibles CPU restent facultatifs et ne doivent pas empêcher le fonctionnement du périmètre obligatoire sur le serveur. Le profil GPU doit produire les mêmes garanties de reconstruction, pas nécessairement les mêmes estimations instrumentales.

Prévoir des profils `fast`, `standard`, `quality` configurables par budget de temps, mémoire et modèles autorisés. Ne pas inventer de performances avant mesure. Conserver localement les fichiers audio ; sécuriser les chemins, limiter la taille des entrées et nettoyer les temporaires sans supprimer les sources ni les artefacts canoniques.

## 8. Roadmap et critères de sortie

| Phase | Livrable | Critère de sortie |
|---|---|---|
| P0 | Audit technique des modèles, licences et datasets | Matrice MPS/CPU vérifiée, versions épinglées, risques documentés |
| P1 | CLI Demucs 6s MPS/CPU + guitare indépendante + stockage + résidu | Reconstruction exacte, isolation guitare validée sur références et écoute, rapport MPS/CPU et mémoire |
| P2 | Détection automatique | Rapport multi-label par instrument et calibration des seuils |
| P3 | Adaptateurs et extraction spécialisée | Comparaison directe/hiérarchique/itérative ; pas de doublons actifs |
| P4 | Orchestration et contrôle qualité | Gain démontré en pistes valides face à la baseline, reconstruction toujours exacte |
| P5 | Optimisation MPS/CPU, profils et robustesse | Benchmarks reproductibles, reprise sur erreur et documentation |
| P6 | API et studio de mixage | À lancer après validation explicite du moteur |

## 9. Consignes aux agents de développement

- Agent architecture : formaliser les contrats PCM, adaptateurs, manifeste et décisions dans des ADR courts.
- Agent audio/DSP : implémenter décodage, alignement, quantification, résidu entier et reconstruction exacte ; produire les tests de round-trip.
- Agent ML/recherche : vérifier les candidats, licences, poids, compatibilité MPS/CPU, taxonomies et benchmarks ; proposer l’ordre d’intégration sur preuves.
- Agent orchestration : implémenter le graphe de provenance, la sélection des candidats, les budgets et la prévention des doublons.
- Agent QA : définir et exécuter les tests indépendants, notamment les cas limites PCM et les écoutes de remixage ; refuser les affirmations non mesurées.

Chaque agent doit livrer code, tests, commande de reproduction, résultats mesurés et limites. Ne pas modifier le contrat bit-perfect sans décision documentée. Ne pas masquer les échecs en réutilisant directement le fichier source. Ne pas inventer de capacités de modèles ou de résultats de benchmarks. Travailler par petites étapes vérifiables et éviter les dépendances inutiles.

### Première tâche à exécuter

Créer le dépôt et son squelette, rédiger le contrat PCM, intégrer un adaptateur Demucs `htdemucs_6s` MPS/CPU avec piste guitare indépendante et piano, implémenter le résidu entier et le stockage sans perte, puis démontrer un round-trip exact sur un morceau autorisé et sur des fixtures synthétiques. Fournir un README avec installation, commandes, tests, temps CPU/MPS, mémoire maximale et limites. Ne commencer la détection fine qu’après validation de cette étape, y compris les tests d’isolation de la guitare. Si nécessaire, intégrer un extracteur complémentaire dès P1.

## 10. Références de départ à auditer

- PyTorch MPS : https://docs.pytorch.org/docs/stable/notes/mps.html

- Demucs : https://github.com/facebookresearch/demucs
- AudioSep : https://github.com/audio-agi/audiosep
- SAM Audio : https://github.com/facebookresearch/sam-audio
- MoisesDB : https://github.com/moises-ai/moises-db
- MUSDB18 : https://sigsep.github.io/datasets/musdb.html
- MedleyDB : https://medleydb.weebly.com/

Les références sont des points de départ, pas un audit de disponibilité, de licence ou de performance. Le projet privilégie des composants open source et des poids réutilisables, avec validation distincte des licences de code, de modèles et de données.
