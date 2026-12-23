# Studio de ré-arrangement

Un studio en ligne pour les audiophiles : on dépose un morceau, il est séparé en 15 pistes par IA, et on le remixe comme sur une console de studio.

| Dossier | Contenu |
|---|---|
| [`studio/`](studio/README.md) | L'application : front Next.js (port 3000) et API Python FastAPI (port 8770). |
| [`spike/`](spike/README.md) | Le banc d'écoute qui a servi à choisir les modèles de séparation (page sur le port 8765). |
| [`PROJET_AUDIO_IA_v0.3.md`](PROJET_AUDIO_IA_v0.3.md) | La spécification du projet. |

Ne sont pas dans le dépôt : les modèles (retéléchargés au premier calcul), les morceaux et leurs pistes séparées, les environnements Python et Node, et les clés Clerk (`studio/frontend/.env.local`).
