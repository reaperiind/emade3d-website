# Emade3D — Site officiel / Official website

Site vitrine (corporate / marketing) de **Emade3D**, société d'ingénierie, de conception
et de fabrication : *Conception 3D · Impression 3D · Prototypage · Outillage · Moules ·
Fabrication de pièces sur mesure*.

> **De l'idée à la pièce fabriquée.**
>
> Le site est la vitrine publique de la société. Il **ne gère pas les commandes** :
> toutes les demandes de devis et le suivi des commandes se font sur le
> **Emade3D Portal** existant, vers lequel le site redirige simplement.

---

## Stack

- **Next.js 14** (App Router) — static output, très rapide
- **TypeScript**
- **Tailwind CSS 3** (accent et thème industrial sombre)
- **i18n maison** (sans dépendance) — `fr` · `en` · `ar`, avec RTL complet pour l'arabe

## Démarrage

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # build statique
npm run start      # serveur de production
npm run lint       # eslint + types
```

## Structure

```
src/
├─ app/[locale]/            Pages (page.tsx, layout.tsx, not-found + [slug])
├─ components/
│  ├─ layout/               Header, Footer, lang-switcher
│  ├─ sections/             Hero, services, sections réutilisables…
│  ├─ ui/                   Boutons, Reveal (scroll), icônes, logo…
│  └─ visual/               Illustrations SVG techniques (héros + projets)
├─ config/site.ts           ★ CONFIGURATION CENTRALE (voir ci-dessous)
├─ data/                    services.ts, projects.ts, faq.ts, process.ts
├─ i18n/                    config + dictionaries/{fr,en,ar}.ts + provider
└─ lib/                     seo.ts, localize.ts, cn.ts
```

## Configuration centrale — `src/config/site.ts`

Tout ce qui est susceptible de changer est centralisé ici — **aucune valeur ne
doit être codée en dur ailleurs** :

| Clé | Rôle |
| --- | --- |
| `PORTAL_URL` | Base URL des liens de commande/suivi (défaut : `https://emade3d.netlify.app`) |
| `portalNewOrderUrl(locale)` | Page interne « Nouvelle commande » → `/fr/nouvelle-commande` |
| `portalTrackingUrl(locale)` | Page interne « Suivre ma commande » → `/fr/suivre-ma-commande` |
| `site.domain` | Domaine (SEO : canonical, sitemap, hreflang) |
| `site.contact` | Téléphone, WhatsApp, e-mail, adresse, map, horaires |
| `site.social` | Réseaux sociaux (vides = masqués) |
| `site.brand.accent` | Couleur d'accent (celle du logo) |
| `site.seo` | Titres / descriptions / mots-clés / image OpenGraph |

> **Commandes** — Le menu « Mes commandes » du header
> (`src/components/ui/orders-menu.tsx`) ouvre **Nouvelle commande**
> (`/nouvelle-commande`) et **Suivre ma commande** (`/suivre-ma-commande`).
> Les commandes sont enregistrées par les API routes du site, puis notifiées
> par e-mail et Telegram. Remplacez l'URL Netlify par votre domaine définitif
> quand il sera connecté.

Il est aussi possible de surcharger via variables d'environnement :

```
NEXT_PUBLIC_PORTAL_URL=https://emade3d.netlify.app
NEXT_PUBLIC_SITE_URL=https://www.emade3d.com
APP_URL=https://emade3d.netlify.app
```

## Ajouter un service

Ouvrir `src/data/services.ts` et ajouter un objet dans `services[]`
(`id`, `icon`, `title`, `short`, `description`, `process`, `points` — chaque texte
en `{ fr, en, ar }`). La page Services, la grille d'accueil et le footer le
prennent en compte automatiquement. Les capacités futures (CNC, injection,
rétro-ingénierie…) sont déjà préparées dans `expandingCapabilities`.

Pour **nouveaux procédés** déjà prévus : débloquer un élément de
`expandingCapabilities` ou en ajouter — aucune modification de structure.

## Ajouter un projet (portfolio)

Ouvrir `src/data/projects.ts` et ajouter un objet dans `projects[]`
(`slug`, `title`, `category`, `problem`, `solution`, `method`, `result`, …).
La catégorie génère l'illustration technique (`ProjectVisual`) et alimente le
filtre de la page Réalisations.

> Les projets actuels sont des **textes de démonstration** : remplacez-les par
> les vraies réalisations et photos d'Emade3D (champ `image` / visual).

## Langues & RTL

`src/i18n/dictionaries/` contient `fr.ts` (référence), `en.ts` et `ar.ts`
(dictées au type de `fr` pour garantir l'égalité des clés). L'ordre des langues
et le défaut sont dans `src/i18n/config.ts` (`defaultLocale: "fr"`).

Le routage : `fr` / `en` / `ar` par préfixe (middleware). `/` redirige vers
`/fr`. Tout le CSS utilise des propriétés logiques (`ms/me/ps/pe`, `start/end`)
→ passage automatique et complet en **RTL** pour l'arabe.

## SEO

- `generateMetadata` par page (`src/lib/seo.ts`) : title, description,
  canonical, **hreflang** fr/en/ar, OpenGraph, Twitter Card.
- `src/app/sitemap.ts` : sitemap multilingue (pages + projets).
- `src/app/robots.ts` : robots.txt.
- JSON-LD : `Organization` (layout) + `FAQPage` (page FAQ).
- Illustrations SVG locales (aucune image lourde) → très rapide.

## Déploiement

Le site est totalement statique en sortie de build et se déploie sur n'importe
quel hébergeur (Vercel, Netlify, serveur Node, conteneur) :

```bash
npm run build && npm run start
```

Vercel : importer le dépôt — aucun réglage requis (le middleware de langue est
inclus). Puis configurer `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_PORTAL_URL` et `APP_URL`.

### Notifications Telegram

Les nouvelles commandes (formulaire principal et demandes produit) peuvent
aussi être notifiées sur Telegram. Créez un bot avec `@BotFather`, récupérez son
token et l'ID du chat/groupe de destination, puis ajoutez ces variables
d'environnement (Netlify : **Site settings → Environment variables**) :

- `TELEGRAM_BOT_TOKEN` — token du bot
- `TELEGRAM_CHAT_ID` — ID du chat ou du groupe (négatif pour un groupe)
- `TELEGRAM_THREAD_ID` — optionnel, topic par défaut dans un groupe
- `TELEGRAM_ADMIN_IDS` — optionnel, IDs numériques des utilisateurs autorisés,
  séparés par des virgules (recommandé)
- `TELEGRAM_THREAD_NEW_ORDERS` — optionnel, topic des nouvelles commandes
- `TELEGRAM_THREAD_STATUS` — optionnel, topic des changements de statut
- `TELEGRAM_THREAD_SUMMARY` — optionnel, topic du résumé quotidien
- `TELEGRAM_THREAD_ALERTS` — optionnel, topic des alertes
- `APP_URL` — URL de base du site (défaut : `https://emade3d.netlify.app`)

Les variables `TELEGRAM_THREAD_*` sont optionnelles et retombent sur
`TELEGRAM_THREAD_ID`. Sans aucun topic, les messages vont dans « General ».

L'envoi est « best-effort » : si Telegram est indisponible, la commande est
quand même enregistrée. Les mêmes variables `APP_URL` / `EMAIL_*` servent aux
notifications par e-mail.

#### Bot interactif

Après le déploiement, ouvrez **Admin → Tableau de bord** et cliquez sur
**Configurer le bot**. Cela enregistre le webhook
`APP_URL/api/telegram/webhook`, son secret token et le menu de commandes.
Le bouton est sans danger à reutiliser après chaque nouveau déploiement.

Commandes disponibles dans le chat autorisé (`TELEGRAM_CHAT_ID`) :

- `/start`, `/help` — aide
- `/orders` — 5 dernières commandes
- `/today` — commandes reçues aujourd'hui
- `/order EMD-XXXXXX` — détails d'une commande
- `/price EMD-XXXXXX 4500` — définit le prix affiché au client
- `/find texte` — recherche par nom, téléphone ou code
- `/late [heures]` — commandes sans mise à jour (48 h par défaut)
- `/note EMD-XXXXXX texte` — ajoute une note visible par le client
- `/stats` — statistiques rapides
- `/topics` — état du routage des sujets (Topics)
- `/topic <flux>` — lie le topic courant à un flux (neworders, status, summary,
  alerts) sans redéploiement
- `/id` — affiche les IDs du chat, du topic et de l'utilisateur (fonctionne dans
  n'importe quelle conversation, même avant que `TELEGRAM_CHAT_ID` soit correct)

Les notifications de nouvelle commande et de changement de statut contiennent
des boutons pour passer aux 3 étapes suivantes du workflow, envoyer les fichiers
du client (`📎 Fichiers`), ouvrir un chat WhatsApp prérempli (`💬 WhatsApp`) ou
afficher les détails de la commande. Le webhook vérifie l'en-tête
`X-Telegram-Bot-Api-Secret-Token` et refuse tout chat autre que
`TELEGRAM_CHAT_ID`.

#### Permissions et topics

Par défaut, tout membre du groupe `TELEGRAM_CHAT_ID` peut utiliser le bot.
Pour limiter les commandes et les boutons à de vrais administrateurs, ajoutez
`TELEGRAM_ADMIN_IDS` avec leurs IDs numériques, séparés par des virgules.
Le plus simple est d'envoyer `/id` dans le groupe : le bot répond avec l'ID du
chat, du topic et de l'utilisateur. Une fois la variable définie, les autres
membres reçoivent « ⛔ Non autorisé » et leurs actions sont refusées.

Si le groupe utilise des **Topics**, chaque flux peut aller dans son propre
sujet. La méthode la plus simple ne demande **aucun redéploiement** : envoyez
`/topic <flux>` **dans le topic concerné** :

- `/topic neworders` — nouvelles commandes et demandes produits ;
- `/topic status` — changements de statut ;
- `/topic summary` — résumé quotidien ;
- `/topic alerts` — alertes opérationnelles ;
- `/topic <flux> off` — retire le mapping et revient au réglage par défaut.

`/topics` affiche la configuration actuelle (mapping du bot, variable
d'environnement ou General). Les mappings sont stockés dans Netlify Blobs
(store `telegram-topics`).

Les variables `TELEGRAM_THREAD_NEW_ORDERS`, `TELEGRAM_THREAD_STATUS`,
`TELEGRAM_THREAD_SUMMARY` et `TELEGRAM_THREAD_ALERTS` restent disponibles comme
solution de secours quand aucun mapping n'a été défini par le bot. Les réponses
aux commandes restent dans le topic où la commande a été envoyée.

#### Résumé quotidien

La fonction planifiée `netlify/functions/daily-summary.mts` envoie chaque jour
à **09:00 (heure d'Alger)** un récapitulatif dans le chat Telegram :

- nouvelles commandes du jour (avec codes et clients) ;
- commandes en production / conception ;
- commandes prêtes à livrer ;
- commandes livrées aujourd'hui ;
- commandes sans mise à jour depuis plus de 24 h ;
- chiffre d'affaires livré aujourd'hui.

Elle appelle la route protégée `/api/telegram/daily-summary` avec un secret
dérivé du token du bot : aucune variable d'environnement supplémentaire n'est
nécessaire. Le planning se trouve dans l'export `config` du fichier de la
fonction (`0 8 * * *` en UTC). Un administrateur connecté peut aussi déclencher
le résumé manuellement en appelant cette route.

#### Alertes opérationnelles

La fonction planifiée `netlify/functions/daily-alerts.mts` envoie chaque jour
à **10:00 (heure d'Alger)** les alertes utiles vers `TELEGRAM_THREAD_ALERTS`
(ou le topic par défaut). Rien n'est envoyé les jours sans alerte :

- commandes actives sans mise à jour depuis plus de **48 h** ;
- livraisons souhaitées pour **demain** ;
- dates de livraison souhaitées **dépassées** alors que la commande est active.

Elle appelle la route protégée `/api/telegram/alerts` avec le même secret que
le résumé quotidien. En plus, lorsqu'un e-mail de notification échoue (SMTP mal
configuré), une alerte « ⚠️ Échec de l'e-mail » est envoyée immédiatement dans
le topic des alertes — la commande reste bien enregistrée.

## Zone « contact » / formulaire

Le formulaire de contact fonctionne **sans backend** : il prépare un e-mail
(`mailto:`) à l'adresse configurée. Pour une vraie soumission, branchez un
endpoint (Formspree, API, etc.) dans `src/components/sections/contact-form.tsx`.

---

© Emade3D — site développé pour l'entreprise. Tous droits réservés.