import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import { HomeActions } from "@/components/site/HomeActions";
import { SplitDemo } from "@/components/site/SplitDemo";
import { GROUPS, type GroupKey } from "@/lib/types";
import consoleShot from "@/assets/console.webp";
import soloShot from "@/assets/solo.webp";
import loopShot from "@/assets/loop.webp";
import abShot from "@/assets/ab.webp";
import exportShot from "@/assets/export.webp";

/** The 15 tracks, in console order, with what each one holds. */
const STEMS: { group: GroupKey; tracks: [string, string?][] }[] = [
  { group: "vox", tracks: [
    ["Voix lead", "La voix principale, seule."],
    ["Chœurs", "Les voix d'accompagnement et les harmonies."],
    ["Voix · reste", "Ce que la voix lead et les chœurs n'ont pas pris."],
  ] },
  { group: "drums", tracks: [
    ["Grosse caisse"], ["Caisse claire"], ["Toms"], ["Charleston"], ["Ride"], ["Crash"],
    ["Batterie · reste", "Percussions et tout ce qui reste de la batterie."],
  ] },
  { group: "inst", tracks: [
    ["Basse"], ["Guitare"], ["Piano · claviers"],
    ["Autres", "Cuivres, cordes, synthés, tout le reste."],
  ] },
  { group: "rest", tracks: [
    ["Reste", "Ce que les modèles n'ont attribué à aucune piste. Avec elle, la somme des 15 redonne l'original."],
  ] },
];

/** Each group's first track number, for the 01 to 15 numbering. */
const FIRST = STEMS.map((_, i) => STEMS.slice(0, i).reduce((sum, g) => sum + g.tracks.length, 1));

const USES = [
  ["Jouer par-dessus le disque", "Coupe la basse et joue ta partie avec le vrai groupe. Même chose pour la guitare, le piano ou toute la batterie."],
  ["Chanter", "Coupe la voix lead et garde les chœurs : tu as une version karaoké qui sonne comme le disque."],
  ["Comprendre un mix", "Écoute la charleston seule, puis la ride. Tu entends ce que faisait le batteur, et où chaque instrument est placé."],
  ["Réentendre un disque", "Remonte une ligne de piano que tu n'avais jamais remarquée, ramène au centre une guitare placée trop loin."],
];

const SPECS = [
  ["Formats acceptés", "FLAC, WAV, AIFF, ALAC, WavPack, MP3, Ogg, M4A"],
  ["Taille maximale", "1 Go par fichier"],
  ["Traitement", "44,1 kHz, 24 bits. Les fichiers en 48, 96 ou 192 kHz sont convertis en 44,1 kHz, la fréquence des modèles."],
  ["Séparation", "Environ 2,5 fois la durée du morceau, soit une dizaine de minutes pour un titre de 4 minutes"],
  ["Pistes", "15, plus l'original"],
  ["Export", "FLAC 24 bits, WAV 24 bits, WAV 32 bits flottant ; morceau entier ou boucle"],
  ["Où", "Dans le navigateur, sur ordinateur. Rien à installer."],
];

const FAQ = [
  ["Combien ça coûte ?",
    "Rien. Le studio est gratuit, sans abonnement ni carte bancaire."],
  ["Qui peut écouter mes morceaux ?",
    "Toi seul. Chaque morceau, ses pistes et tes mixes sont rattachés à ton compte, et le serveur refuse de les servir à quelqu'un d'autre."],
  ["Quels morceaux ai-je le droit de déposer ?",
    "Le studio sert à l'écoute et au travail personnels. Ne dépose que des morceaux que tu as le droit d'utiliser, et ne diffuse pas les pistes d'un morceau dont tu n'as pas les droits."],
  ["Je peux fermer la page pendant la séparation ?",
    "Oui. La séparation tourne sur le serveur ; le morceau t'attend dans ta bibliothèque quand elle est finie."],
  ["Comment supprimer un morceau ?",
    "Depuis ta bibliothèque, à tout moment. Le fichier, ses 15 pistes et tes mixes enregistrés sont effacés."],
  ["Et la pochette ?",
    "Si ton fichier contient sa pochette, elle est reprise. Sinon, tu peux en choisir une depuis la bibliothèque."],
  ["Comment je me connecte ?",
    "Avec ton compte Google ou une adresse e-mail. La connexion est gérée par Clerk : le studio ne voit jamais ton mot de passe."],
];

function Shot({ src, alt, sizes, className }: { src: StaticImageData; alt: string; sizes: string; className?: string }) {
  return <Image src={src} alt={alt} sizes={sizes} placeholder="blur" className={className ? `shot-img ${className}` : "shot-img"} />;
}

function Feature({ eyebrow, title, flip, children, shot }: {
  eyebrow: string; title: string; flip?: boolean; children: React.ReactNode; shot: React.ReactNode;
}) {
  return (
    <div className={flip ? "feature flip" : "feature"}>
      <div className="feature-text">
        <div className="eyebrow">{eyebrow}</div>
        <h3>{title}</h3>
        {children}
      </div>
      <div className="feature-shot">{shot}</div>
    </div>
  );
}

export default function Home() {
  return (
    <div className="home">
      <section className="hero">
        <div className="hero-text">
          <h1>Tu déposes un morceau. Tu récupères ses 15 pistes.</h1>
          <p className="lead">
            La voix, les chœurs, chaque élément de la batterie, la basse, la guitare, le piano.
            Tu les mixes sur une console de studio, tu compares avec l&apos;original, tu exportes en FLAC.
          </p>
          <HomeActions tour />
          <p className="hero-note">Gratuit. Connexion avec Google ou une adresse e-mail. Rien à installer.</p>
        </div>
        <figure className="hero-demo">
          <SplitDemo />
          <figcaption>Un morceau de la bibliothèque et ses 15 pistes, telles que le studio les a séparées.</figcaption>
        </figure>
      </section>

      <section className="band" id="pistes">
        <header className="sec-head">
          <div className="eyebrow">Les pistes</div>
          <h2>Toujours les mêmes 15 pistes, rangées comme sur une console</h2>
          <p>Chaque morceau est séparé de la même façon, quel que soit le genre. Les pistes arrivent en quatre groupes, chacun avec son bus.</p>
        </header>
        <div className="stem-groups">
          {STEMS.map(({ group, tracks }, gi) => (
            <div key={group} className="stem-group" style={{ "--c": GROUPS[group].color } as React.CSSProperties}>
              <h3>{GROUPS[group].name}</h3>
              <ol>
                {tracks.map(([name, desc], i) => (
                  <li key={name}>
                    <span className="num">{String(FIRST[gi] + i).padStart(2, "0")}</span>
                    <span><b>{name}</b>{desc && <small>{desc}</small>}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>

      <section className="band" id="studio">
        <header className="sec-head">
          <div className="eyebrow">La console</div>
          <h2>Une vraie console, une tranche par piste</h2>
          <p>
            Fader de +12 dB à −∞, panoramique, mute et solo sur chaque piste. Un bus par groupe pour baisser toute la batterie
            d&apos;un geste. Des vu-mètres partout, et la crête de la sortie sous les yeux.
          </p>
        </header>
        <figure className="shot">
          <Shot src={consoleShot} sizes="(max-width: 1240px) 100vw, 1176px"
            alt="La console pendant la lecture : 15 tranches avec faders, panoramiques et vu-mètres, trois bus de groupe et la sortie master." />
          <figcaption>La console pendant la lecture d&apos;un morceau. Capture d&apos;écran, sans retouche.</figcaption>
        </figure>

        <Feature eyebrow="Solo" title="Écoute un instrument seul"
          shot={<Shot src={soloShot} sizes="(max-width: 900px) 100vw, 700px"
            alt="La console avec la basse en solo : seuls bougent son vu-mètre, celui du bus instruments et ceux de la sortie." />}>
          <p>
            Appuie sur S : tu n&apos;entends plus que la basse, et les vu-mètres des autres pistes retombent.
            Ajoute la grosse caisse pour entendre comment elles se calent. Alt+clic fait un solo exclusif.
          </p>
        </Feature>

        <Feature eyebrow="Pistes" title="Travaille un passage en boucle" flip
          shot={<Shot src={loopShot} sizes="(max-width: 900px) 100vw, 700px"
            alt="La vue Pistes : les formes d'onde des 15 pistes, une boucle de 31 secondes surlignée en vert, la basse en solo." />}>
          <p>
            La vue Pistes montre la forme d&apos;onde de chaque piste sur tout le morceau. Glisse sur la vue d&apos;ensemble
            pour poser une boucle : la lecture reste dessus jusqu&apos;à ce que tu la retires.
          </p>
          <p>Espace, L, les flèches : tout se fait aussi au clavier.</p>
        </Feature>

        <Feature eyebrow="A/B" title="Compare avec l'original, sans couper"
          shot={<Shot src={abShot} sizes="(max-width: 900px) 100vw, 640px" className="wide"
            alt="Le transport : lecture en cours, boucle de 2:06 à 2:37, et le sélecteur MIX / ORIGINAL réglé sur l'original." />}>
          <p>
            Le bouton ORIGINAL, ou la touche O, bascule sur le fichier de départ au même endroit, sans interrompre la lecture.
            Tu sais tout de suite si ton mix est meilleur, ou seulement plus fort.
          </p>
        </Feature>

        <Feature eyebrow="Export" title="Exporte ton mix sans perte" flip
          shot={<Shot src={exportShot} sizes="(max-width: 900px) 100vw, 460px" className="tall"
            alt="La fenêtre d'export : FLAC 24 bits, morceau entier, et le fichier produit avec sa crête à −10,2 dBFS." />}>
          <p>
            FLAC 24 bits, WAV 24 bits ou WAV 32 bits flottant, pour le morceau entier ou seulement la boucle.
            Le mix est recalculé sur le serveur avec exactement les réglages de la console. S&apos;il sature,
            le studio te dit de combien baisser le master.
          </p>
          <p>Tes réglages s&apos;enregistrent sous un nom, pour les retrouver plus tard.</p>
        </Feature>
      </section>

      <section className="band">
        <header className="sec-head">
          <div className="eyebrow">Usages</div>
          <h2>Ce que tu peux en faire</h2>
        </header>
        <div className="cols uses">
          {USES.map(([t, d]) => <div key={t}><h3>{t}</h3><p>{d}</p></div>)}
        </div>
      </section>

      <section className="band">
        <header className="sec-head">
          <div className="eyebrow">Qualité</div>
          <h2>Ce qu&apos;il faut savoir avant de commencer</h2>
        </header>
        <div className="cols quality">
          <div>
            <h3>Rien n&apos;est perdu</h3>
            <p>
              Les 15 pistes additionnées redonnent l&apos;original, au dernier bit près. Ce que l&apos;IA n&apos;a pas su attribuer
              va dans la piste « Reste ». Tous les faders à zéro, l&apos;export est le fichier de départ, bit pour bit.
            </p>
          </div>
          <div>
            <h3>Une séparation n&apos;est jamais parfaite</h3>
            <p>
              Une piste écoutée seule garde parfois des traces des autres : un peu de charleston dans la voix, une réverbération
              qui déborde. Plus ton mix s&apos;éloigne de l&apos;original, plus ces défauts s&apos;entendent.
            </p>
          </div>
          <div>
            <h3>Le classique se sépare mal</h3>
            <p>
              Les modèles sont faits pour la pop, le rock, le jazz, l&apos;électro. Un orchestre part presque entièrement
              dans « Autres ».
            </p>
          </div>
        </div>
      </section>

      <section className="band two-col">
        <div>
          <header className="sec-head">
            <div className="eyebrow">Fiche technique</div>
            <h2>En détail</h2>
          </header>
          <dl className="specs">
            {SPECS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
        </div>
        <div>
          <header className="sec-head">
            <div className="eyebrow">Questions</div>
            <h2>Questions fréquentes</h2>
          </header>
          <div className="faq">
            {FAQ.map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="final">
        <h2>Commence par un morceau que tu connais par cœur.</h2>
        <p>C&apos;est là qu&apos;on entend le mieux tout ce qu&apos;il contenait.</p>
        <HomeActions />
      </section>

      <footer className="foot">
        <span>Studio · ré-arrangement · © 2026</span>
        <span>N&apos;utilise que des morceaux dont tu as les droits.</span>
        <nav>
          <Link href="/sign-in">Connexion</Link>
          <Link href="/sign-up">Créer un compte</Link>
        </nav>
      </footer>
    </div>
  );
}
