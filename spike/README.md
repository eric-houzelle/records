# Spike de séparation : écouter avant de construire

Faire tourner des modèles de séparation existants sur de vrais morceaux et noter le résultat à l'oreille, avant d'écrire le moteur décrit dans `../PROJET_AUDIO_IA_v0.3.md`.

## Ce qui tourne

| Clé | Modèle | Entrée | Pistes | Processeur |
|---|---|---|---|---|
| `demucs6` | Demucs `htdemucs_6s` | mix | voix, batterie, basse, guitare, piano, autres | **CPU** (faux sur MPS, voir plus bas) |
| `sw6` | BS-RoFormer SW (jarredou) | mix | les mêmes 6 | MPS |
| `drumsep` | MDX23C DrumSep | batterie de `sw6` | grosse caisse, caisse claire, toms, charleston, ride, crash | MPS |
| `karaoke` | Mel-RoFormer karaoke (becruily) | voix de `sw6` | voix principale, chœurs | MPS |

Chaque jeu de pistes a son **résidu exact** (`residual.flac` = référence − somme des pistes) : avec le résidu, toutes les pistes réunies redonnent le mix. Tout est calculé à 44,1 kHz, la fréquence des modèles.

## Commandes

```bash
.venv/bin/python run_spike.py separate tracks/          # tous les FLAC du dossier (reprend où il en était)
.venv/bin/python run_spike.py bench tracks/x.flac       # temps CPU vs GPU sur un extrait de 30 s
.venv/bin/python serve.py                               # page d'écoute : http://127.0.0.1:8765
```

Les notes données dans la page sont enregistrées dans `ratings.json`.

## Constats déjà mesurés (14/12/2026)

- **Demucs `htdemucs_6s` est faux sur MPS** (torch 2.15, audio-separator 0.49.1). Ses pistes n'ont presque rien à voir avec celles du CPU, et leur somme s'écarte du mix (−2 dB contre −19 dB sur CPU). Il est forcé sur CPU.
- **Les trois autres modèles donnent la même chose sur MPS et sur CPU**, à l'arrondi flottant près (écart de 88 à 125 dB).
- **Le résidu contient du vrai signal**, pas seulement du bruit : les pistes se somment au mix à environ −20 dB près.
- La normalisation par défaut d'audio-separator (`--normalization 0.9`) change le volume des pistes, qui ne se somment alors plus au mix. `sep.py` la neutralise.

Temps sur un extrait de 20 s (chargement du modèle compris) :

| Modèle | GPU (MPS) | CPU |
|---|---|---|
| demucs6 | 4,0 s (faux) | 10,4 s |
| sw6 | 13,7 s | 15,3 s |
| drumsep | 6,5 s | 17,1 s |
| karaoke | 22,1 s | 31,2 s |

## Constats du passage complet sur 10 morceaux (14/12/2026)

Les 10 morceaux font 44,6 min d'audio. Il a fallu 2 h 07 de calcul, soit 2,8 fois la durée des morceaux :

| Étape | Temps | × temps réel |
|---|---|---|
| Demucs (CPU) | 18,8 min | 0,42 |
| BS-RoFormer SW (MPS) | 22,9 min | 0,51 |
| DrumSep (MPS) | 9,5 min | 0,21 |
| Karaoké (MPS) | 75,5 min | 1,70 |

- **Le karaoké (voix principale / chœurs) prend 60 % du temps.** Il faut en faire une option, pas une étape systématique.
- **Le résidu de BS-RoFormer est 10 à 15 dB plus bas que celui de Demucs** : de −28 à −40 dB contre −15 à −25 dB (−58 dB sur Vivaldi).
- **Silence sur les morceaux pièges.** BS-RoFormer laisse les pistes absentes à environ −90/−100 dB (Adele, Vivaldi), Demucs à environ −55 dB.
- **Les modèles séparent par timbre, pas par instrument joué.**
  - Royal Blood : la basse, jouée dans des amplis guitare, donne une piste « guitare » à −5 dB.
  - White Stripes : la guitare transposée à l'octave grave donne une piste « basse » à −6 dB.
  - Keane : une piste « guitare » à −25 dB alors que le groupe n'a pas de guitariste.
- **Le classique n'est pas séparé du tout.** Sur Vivaldi, tout l'orchestre part dans « autres » (−0 dB). Il faudra des modèles orchestraux (cordes, vents…) si le classique est une cible.
- **Les pistes ont besoin de marge.** Les masters forts écrêtent les pistes de BS-RoFormer :
  - Get Lucky : 13 671 échantillons
  - Royal Blood : 8 502
  - Rehab : 4 216
  - Pink Floyd et White Stripes : 0
- **Les mesures sur des pistes vides ne veulent rien dire.** DrumSep ou le karaoké appliqués à une piste vide (la batterie d'Adele, la voix de Vivaldi) donnent des chiffres sans signification.
