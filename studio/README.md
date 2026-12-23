# Studio de ré-arrangement — v1 locale

Une application web qui sépare un morceau en 15 pistes et les mixe comme sur une console de studio. Elle tourne sur ce Mac. Elle est construite comme le futur service en ligne, mais ce n'en est pas encore un : voir « Ce qui manque pour la mise en ligne ».

- **Front** : React 19 et Next.js 16 (TypeScript), dans `frontend/`, sur le port 3000.
- **API** : Python (FastAPI), dans `app/`, sur le port 8770. Elle porte la séparation par IA, la file de calcul et le rendu audio.

Le navigateur ne parle qu'au front. Celui-ci relaie `/api/*` vers l'API Python (réglage `rewrites` de `next.config.ts`, adresse modifiable avec `STUDIO_API_URL`).

## Installer

Il faut Python 3.11, [uv](https://docs.astral.sh/uv/) et Node 22.

```sh
cd records/studio
uv venv --python 3.11 .venv
uv pip install --python .venv -r requirements.lock.txt
cd frontend && npm ci
```

Puis les clés Clerk dans `frontend/.env.local` (voir « Comptes » plus bas). Les trois modèles de séparation (environ 2,7 Go) sont téléchargés dans `models/` au premier morceau séparé.

## Lancer

```sh
cd records/studio
./run.sh            # API + front compilé       → http://127.0.0.1:3000
./run.sh dev        # API + front en développement (rechargement à chaud)
```

Pour lancer les deux séparément : `.venv/bin/python -m app.server`, puis `cd frontend && npm run dev`.

La page d'écoute du spike (port 8765) est indépendante et reste utilisable en même temps.

Pour réimporter les morceaux du spike (leurs pistes sont lues sur place, sans être copiées ni modifiées) :

```sh
.venv/bin/python -m app.cli import-spike
```

## Comptes (Clerk)

Les comptes sont gérés par [Clerk](https://clerk.com) : connexion avec Google ou par e-mail, inscription, mot de passe oublié, page « Mon compte ». Le studio ne stocke ni mot de passe ni e-mail.

**Mise en route, une seule fois :**
1. Sur [dashboard.clerk.com](https://dashboard.clerk.com), crée une application, avec **Google** et **E-mail** comme moyens de connexion.
2. Dans **Configure → API keys**, copie les deux clés dans `frontend/.env.local` :
   ```
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_…
   CLERK_SECRET_KEY=sk_test_…
   ```
3. Relance `./run.sh` : le front doit redémarrer pour lire les clés, même en mode `dev`.

Tant que ces clés manquent, le site affiche ces mêmes instructions à la place des pages.

**Comment c'est vérifié.** Le front envoie le jeton de session Clerk avec chaque appel (`Authorization: Bearer …`). L'API Python le vérifie elle-même (`app/auth.py`) :
- signature RS256, avec les clés publiques de l'instance Clerk ;
- émetteur, expiration et origine.

L'API n'a besoin que de la clé publique, qu'elle lit dans `frontend/.env.local`. La clé secrète reste du côté de Next.js. Il n'y a pas de middleware Clerk (`proxy.ts`) : rien n'est rendu côté serveur à partir de la session, et le middleware bloquait toutes les pages sous `next dev` (voir `frontend/src/lib/clerk.ts`).

**Chacun ne voit que ses morceaux.** Chaque morceau porte son propriétaire, et le morceau d'un autre répond 404 (fiche, extraits audio, mixes, export, suppression). Seul `/api/health` est public.

**Le premier compte qui se connecte** devient le propriétaire de la machine et récupère les morceaux sans propriétaire, c'est-à-dire ceux du spike (noté dans `data/owner.json`). Les comptes suivants démarrent avec une bibliothèque vide. Pour rattacher plus tard des morceaux sans propriétaire à un compte :

```sh
.venv/bin/python -m app.cli claim user_…      # l'identifiant est affiché dans le journal de l'API
```

| Page | Accès |
|---|---|
| `/` | accueil du projet, public |
| `/sign-in`, `/sign-up` | connexion et inscription (écrans Clerk, en français) |
| `/library` | mes morceaux : dépôt et séparations |
| `/studio/[id]` | la console |
| `/account` | mon compte : profil, e-mails, comptes liés, sécurité, déconnexion |

**Pochettes.** Quand le fichier déposé contient une image (bloc image FLAC, ID3, MP4), elle devient la pochette du morceau. Sinon, ou pour la changer, le bouton image d'une carte de la bibliothèque permet d'en choisir une (JPEG, PNG, WebP ; ramenée à 1000 px). Sans image, le studio dessine une pochette à partir du nom : 15 barres, une par piste.

**Aperçu du design sans compte.** `NEXT_PUBLIC_STUDIO_PREVIEW=1` affiche les pages réservées sans session. Cela n'ouvre aucune donnée : l'API exige toujours une session valide. Les images de l'accueil (`frontend/src/assets/*.webp` : console, solo, boucle, A/B, export) sont des captures du vrai studio, faites sur un morceau sans piste écrêtée. L'animation du haut de page (`split-demo.json`, rendue par `SplitDemo.tsx`, en CSS seul) reprend les formes d'onde réelles d'environ 70 secondes d'un morceau ; elle reste dépliée pour qui a demandé à réduire les animations.

## Ce que fait la v1

- **Bibliothèque**
  - Dépôt de fichiers (FLAC, WAV, AIFF, MP3…) par glisser-déposer.
  - La séparation passe dans une file d'attente, avec l'étape en cours, le pourcentage et le temps restant.
  - Tout morceau reçoit la séparation complète en 15 pistes ; il n'y a pas d'option.
  - Une séparation interrompue par un redémarrage reprend toute seule.
- **Séparation**, avec les modèles retenus par le spike :
  - BS-RoFormer SW donne 6 pistes ;
  - DrumSep découpe la batterie en 6 éléments ;
  - le karaoké sépare voix lead et chœurs.
  - À chaque niveau, un résidu exact garantit que **les pistes à zéro redonnent l'original** :
    - 8 des 10 morceaux du spike sont reconstruits bit pour bit ;
    - les deux morceaux hi-res le sont au dernier bit du 24 bits près.
- **Console**
  - 15 tranches, chacune avec panoramique, mute, solo (Alt+clic pour un solo exclusif), fader de +12 dB à −∞ et vu-mètre.
  - Un bus par groupe : voix, batterie, instruments.
  - Un master stéréo avec crête et témoins de saturation.
  - Un badge « vide » sur les pistes silencieuses du morceau, et « écrête » sur celles saturées à la séparation.
- **Vue Pistes** : la forme d'onde de chaque piste sur la durée du morceau.
- **Transport**
  - Lecture, ±5 s, et boucle (fais glisser la souris sur la forme d'onde pour la définir).
  - Comparaison A/B avec l'original (touche O).
- **Mixes** : enregistrés par morceau sur le serveur. Le dernier réglage est aussi gardé dans le navigateur.
- **Export**
  - Le mix est calculé sur le serveur, sans perte, en FLAC 24 bits, WAV 24 bits ou WAV 32 bits flottant (qui ne sature jamais).
  - On peut exporter le morceau entier ou seulement la boucle.
  - Un mix neutre exporte l'original bit pour bit, ce qui a été vérifié.

## Comment c'est construit

| Partie | Fichier | Rôle |
|---|---|---|
| API | `app/server.py` | FastAPI : morceaux, dépôt, extraits audio, mixes, export (documentation sur `/api/docs`) |
| File de calcul | `app/jobs.py` | un seul calcul à la fois (ils partagent le GPU), avancement et temps restant |
| Séparation | `app/engine/pipeline.py` | décodage, rééchantillonnage à 44,1 kHz, les 3 modèles, les résidus |
| Console | `app/engine/layout.py` | quelle piste alimente quelle tranche |
| Audio | `app/engine/audio.py` | mesures, formes d'onde, extraits FLAC, rendu du mix |
| Lecteur | `frontend/src/lib/engine.ts` | Web Audio : chaque piste arrive en extraits de 10 s, calés à l'échantillon près |
| Mix | `frontend/src/lib/mix.ts` | état du mix (reducer), mute, solo, gains envoyés au rendu |
| Studio | `frontend/src/components/studio/` | transport, forme d'onde, console, vue Pistes, mixes, export |
| Bibliothèque | `frontend/src/components/library/` | dépôt, suivi des séparations, morceaux |
| Comptes | `app/auth.py`, `frontend/src/components/site/` | vérification du jeton Clerk ; barre de compte, accès réservé aux connectés |
| Pages | `frontend/src/app/` | accueil, connexion, inscription, compte, bibliothèque, studio |

Les vu-mètres, les têtes de lecture et le compteur de temps se redessinent à chaque image sans passer par React : ils s'abonnent à une boucle d'animation unique (`components/studio/context.tsx`). Next.js 16 garde les pages quittées montées en arrière-plan ; le moteur audio s'ouvre et se ferme donc avec les effets de la page, et la lecture s'arrête quand on la quitte.

**Le navigateur ne charge jamais un morceau entier.** Il reçoit chaque piste par extraits de 10 s et garde environ 30 s d'avance. La mémoire reste donc faible quels que soient la durée et le nombre de pistes. Des tests automatisés ont vérifié deux choses :
- les extraits s'enchaînent sans un échantillon de trou ni de chevauchement ;
- les 16 sources (15 pistes et l'original) démarrent ensemble.

**Le rendu du serveur** calcule `original + Σ (pan(gain × piste) − piste)`. Il reproduit exactement le panoramique du navigateur, et un mix neutre redonne donc l'original à l'identique.

## Ce qui manque pour la mise en ligne

Ce sont des décisions à prendre, pas seulement du code à écrire :

- **Droits d'auteur.** Les utilisateurs déposeraient de la musique commerciale. Il faut choisir le cadre : usage privé, catalogue sous licence, ou partenariats.
- **Licences des modèles.** Il y a trois modèles de trois auteurs, et l'usage commercial de chacun est à vérifier.
- **Calcul GPU.** Sur le M4 Pro, il faut environ 2,5 fois la durée du morceau avec toutes les options. En ligne, il faudra des serveurs GPU, dont le coût par morceau est à chiffrer.
- **Stockage, quotas, paiement.** Les comptes et l'isolation entre utilisateurs sont en place (Clerk). Il manque les quotas et le paiement. Le stockage est local, à raison d'environ 0,5 Go par morceau séparé. Pour la mise en ligne, il faudra aussi passer l'application Clerk en production : clés `pk_live`/`sk_live`, domaine, et identifiants Google OAuth propres.
- **Bande passante.** La lecture envoie 16 flux FLAC 24 bits, soit environ 20 à 25 Mbit/s. En local, ce n'est pas un problème ; en ligne, c'est à prévoir.
- **Hi-res.** Tout est ramené à 44,1 kHz, la fréquence des modèles. L'original 96 kHz n'est pas conservé.
- **Musique classique.** Elle n'est pas séparée : l'orchestre entier part dans « Autres » (voir le spike). Il faudrait des modèles orchestraux.
