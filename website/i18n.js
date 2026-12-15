// Stack site i18n (/, /download/): zero-dependency multilingual support (en, es, fr, de, ja, zh).
// Auto-detects browser language on first visit, persists explicit choice in localStorage (`stack-lang`),
// coordinates [data-os-download] labels, workflow tab notes, and [data-fx-blur-text] updates.
(function () {
  'use strict';

  var STORAGE_KEY = 'stack-lang';
  var SUPPORTED = ['en', 'es', 'fr', 'de', 'ja', 'zh'];

  var STRINGS = {
    en: {
      'meta.homeTitle': 'Stack by Escacs — shared catalog for agent skills and UI components',
      'meta.downloadTitle': 'Download Stack by Escacs for macOS, Windows and Linux',
      'skip': 'Skip to content',
      'nav.overview': 'Overview',
      'nav.docs': 'Docs',
      'nav.download': 'Download',
      'nav.menu': 'Menu',
      'nav.close': 'Close',
      'theme.toLight': 'Switch to light theme',
      'theme.toDark': 'Switch to dark theme',
      'os.downloadFor': 'Download for {os}',
      'hero.line1': 'A shared catalog for agent',
      'hero.line2': 'skills and UI components',
      'hero.sub': "Stack by Escacs keeps your team's skills, components, and styles in one Git repo.",
      'hero.download': 'Download desktop app',
      'hero.docs': 'Docs & Help',
      'copy.idle': 'Copy',
      'copy.done': 'Copied',
      'copy.copied': 'Command copied to clipboard',
      'copy.installCopied': 'Install command copied to clipboard',
      'copy.failed': 'Copy failed. Select the command and copy it manually.',
      'stage.home': 'Home',
      'stage.catalog': 'Catalog',
      'stage.detail': 'Entry detail',
      'stage.changes': 'Changes & PRs',
      'harness.h': 'One skill, seven agent harnesses.',
      'harness.sub': '<code>stack skill install</code> writes <code>SKILL.md</code> to every detected harness. Pass <code>--all</code> for all seven.',
      'harness.repoTitle': 'Your stack repo',
      'harness.hint': 'Hover to target a harness. Click to copy.',
      'harness.universal': 'Universal Agents',
      'bento.h': 'Browse, import, and publish from one catalog.',
      'cli.h': 'Readable tables, parseable JSON',
      'cli.sub': 'Aligned tables for people, <code>--json</code> for agents.',
      'cli.tabHuman': 'Human',
      'wf.h': 'Opens a PR when main is protected',
      'wf.sub': 'Detects your GitHub role and branch rules, then picks push, PR, or fork.',
      'wf.direct.note': 'Write access, unprotected branch',
      'wf.pr.note': 'Write access, protected branch',
      'wf.fork.note': 'Read access, forking allowed',
      'wf.ro.note': 'Read-only or archived repository',
      'wf.fact.role': 'Role',
      'wf.fact.protection': 'Protection',
      'wf.fact.forking': 'Forking',
      'wf.fact.result': 'Result',
      'wf.val.write': 'write',
      'wf.val.read': 'read',
      'wf.val.off': 'off',
      'wf.val.on': 'on',
      'wf.val.allowed': 'allowed',
      'wf.val.push': 'push',
      'wf.val.branchPr': 'branch + PR',
      'wf.val.forkPr': 'fork + PR',
      'wf.val.importOnly': 'import only',
      'wf.direct.meta': 'Commit to <code>main</code>',
      'wf.direct.btn': 'Push to main',
      'wf.into': 'into',
      'wf.pr.btn': 'Create pull request',
      'wf.ro.title': 'Read-only repo. Import still works.',
      'wf.ro.meta': 'Browse and import from <code>owner/my-stack</code>.',
      'wf.ro.btn': 'Publish',
      'src.h': 'Your repo, Claude Skills, and shadcn',
      'src.sub': 'Connect a repo, add marketplaces, and import with provenance.',
      'src.tabGit': 'Git repo',
      'src.noteInit': 'Initialize a local stack repo',
      'src.noteConnect': 'Connect an existing GitHub repo',
      'src.noteClaude': 'Add a Claude Skills marketplace',
      'src.noteShadcn': 'Add a shadcn/ui registry',
      'src.noteInstall': 'Import an item with provenance',
      't3.h': 'Built for T3 Code',
      't3.sub': 'Inject skills into threads and sync <code>stack.toml</code> across worktrees.',
      't3.worktrees': 'Worktrees',
      't3.syncBtn': 'Sync worktrees',
      't3.syncing': 'Syncing…',
      't3.synced': '{n} worktrees synced',
      'closer.h': 'One repo. Every project.',
      'closer.cli': 'Install the CLI',
      'footer.desc': 'Stack by Escacs — shared catalog for agent skills and UI components.',
      'footer.col.product': 'Product',
      'footer.col.ecosystem': 'Ecosystem',
      'footer.col.oss': 'Open Source',
      'footer.link.download': 'Download',
      'footer.link.cli': 'Install the CLI',
      'footer.link.docs': 'Docs & Help',
      'footer.link.harnesses': 'Agent Harnesses',
      'footer.link.claudeMarketplaces': 'Claude Marketplaces',
      'footer.link.shadcnRegistries': 'shadcn Registries',
      'footer.link.releases': 'Releases',
      'footer.link.issues': 'Issues',
      'footer.link.license': 'MIT License',
      'footer.mit': 'MIT licensed',
      'footer.byEscacs': 'by <strong>Escacs</strong>',
      'footer.langLabel': 'Language',
      'dl.h': 'Download Stack',
      'dl.sub': 'Stack by Escacs — free and MIT licensed.',
      'dl.desktop': 'Desktop app',
      'dl.installer': 'Installer',
      'dl.autoUpdates': 'Auto-updates',
      'dl.cli': 'CLI',
      'dl.note1': 'Auto-installs <code>SKILL.md</code> into detected harnesses (<code>STACK_NO_AUTO_SKILL=1</code> to skip).',
      'dl.note2': 'Standalone package. Use <code>stack-cli</code> if <code>stack</code> is taken.'
    },
    es: {
      'meta.homeTitle': 'Stack by Escacs — catálogo compartido de skills para agentes y componentes UI',
      'meta.downloadTitle': 'Descargar Stack by Escacs para macOS, Windows y Linux',
      'skip': 'Ir al contenido',
      'nav.overview': 'Resumen',
      'nav.docs': 'Docs',
      'nav.download': 'Descargar',
      'nav.menu': 'Menú',
      'nav.close': 'Cerrar',
      'theme.toLight': 'Cambiar a tema claro',
      'theme.toDark': 'Cambiar a tema oscuro',
      'os.downloadFor': 'Descargar para {os}',
      'hero.line1': 'Un catálogo compartido para',
      'hero.line2': 'skills de agentes y componentes UI',
      'hero.sub': 'Stack by Escacs reúne los skills, componentes y estilos de tu equipo en un solo repo Git.',
      'hero.download': 'Descargar app de escritorio',
      'hero.docs': 'Docs y ayuda',
      'copy.idle': 'Copiar',
      'copy.done': 'Copiado',
      'copy.copied': 'Comando copiado al portapapeles',
      'copy.installCopied': 'Comando de instalación copiado al portapapeles',
      'copy.failed': 'Error al copiar. Selecciona el comando y cópialo manualmente.',
      'stage.home': 'Inicio',
      'stage.catalog': 'Catálogo',
      'stage.detail': 'Detalle',
      'stage.changes': 'Cambios y PRs',
      'harness.h': 'Un skill, siete entornos de agentes.',
      'harness.sub': '<code>stack skill install</code> escribe <code>SKILL.md</code> en cada entorno detectado. Usa <code>--all</code> para los siete.',
      'harness.repoTitle': 'Tu repo de stack',
      'harness.hint': 'Pasa el cursor para elegir un entorno. Haz clic para copiar.',
      'harness.universal': 'Agentes universales',
      'bento.h': 'Explora, importa y publica desde un único catálogo.',
      'cli.h': 'Tablas legibles, JSON estructurado',
      'cli.sub': 'Tablas alineadas para personas, <code>--json</code> para agentes.',
      'cli.tabHuman': 'Humano',
      'wf.h': 'Abre un PR si main está protegida',
      'wf.sub': 'Detecta tu rol en GitHub y las reglas de rama, y elige push, PR o fork.',
      'wf.direct.note': 'Permiso de escritura, rama sin protección',
      'wf.pr.note': 'Permiso de escritura, rama protegida',
      'wf.fork.note': 'Solo lectura, forks permitidos',
      'wf.ro.note': 'Repositorio de solo lectura o archivado',
      'wf.fact.role': 'Rol',
      'wf.fact.protection': 'Protección',
      'wf.fact.forking': 'Forks',
      'wf.fact.result': 'Resultado',
      'wf.val.write': 'escritura',
      'wf.val.read': 'lectura',
      'wf.val.off': 'no',
      'wf.val.on': 'sí',
      'wf.val.allowed': 'permitido',
      'wf.val.push': 'push',
      'wf.val.branchPr': 'rama + PR',
      'wf.val.forkPr': 'fork + PR',
      'wf.val.importOnly': 'solo importar',
      'wf.direct.meta': 'Commit en <code>main</code>',
      'wf.direct.btn': 'Push a main',
      'wf.into': 'en',
      'wf.pr.btn': 'Crear pull request',
      'wf.ro.title': 'Repo de solo lectura. Aún puedes importar.',
      'wf.ro.meta': 'Explora e importa desde <code>owner/my-stack</code>.',
      'wf.ro.btn': 'Publicar',
      'src.h': 'Tu repo, Claude Skills y shadcn',
      'src.sub': 'Conecta un repo, añade mercados e importa manteniendo el origen.',
      'src.tabGit': 'Repo Git',
      'src.noteInit': 'Inicializa un repo stack local',
      'src.noteConnect': 'Conecta un repo existente de GitHub',
      'src.noteClaude': 'Añade un mercado de Claude Skills',
      'src.noteShadcn': 'Añade un registro de shadcn/ui',
      'src.noteInstall': 'Importa un elemento con su origen',
      't3.h': 'Diseñado para T3 Code',
      't3.sub': 'Inyecta skills en hilos y sincroniza <code>stack.toml</code> entre worktrees.',
      't3.worktrees': 'Worktrees',
      't3.syncBtn': 'Sincronizar',
      't3.syncing': 'Sincronizando…',
      't3.synced': '{n} worktrees sincronizados',
      'closer.h': 'Un repo. Todos tus proyectos.',
      'closer.cli': 'Instalar el CLI',
      'footer.desc': 'Stack by Escacs — catálogo compartido de skills y componentes UI.',
      'footer.col.product': 'Producto',
      'footer.col.ecosystem': 'Ecosistema',
      'footer.col.oss': 'Código abierto',
      'footer.link.download': 'Descargar',
      'footer.link.cli': 'Instalar el CLI',
      'footer.link.docs': 'Docs y ayuda',
      'footer.link.harnesses': 'Entornos de agentes',
      'footer.link.claudeMarketplaces': 'Mercados de Claude',
      'footer.link.shadcnRegistries': 'Registros shadcn',
      'footer.link.releases': 'Versiones',
      'footer.link.issues': 'Incidencias',
      'footer.link.license': 'Licencia MIT',
      'footer.mit': 'Licencia MIT',
      'footer.byEscacs': 'por <strong>Escacs</strong>',
      'footer.langLabel': 'Idioma',
      'dl.h': 'Descargar Stack',
      'dl.sub': 'Stack by Escacs — gratis y con licencia MIT.',
      'dl.desktop': 'App de escritorio',
      'dl.installer': 'Instalador',
      'dl.autoUpdates': 'Autoactualizable',
      'dl.cli': 'CLI',
      'dl.note1': 'Instala <code>SKILL.md</code> automáticamente en los entornos detectados (usa <code>STACK_NO_AUTO_SKILL=1</code> para omitirlo).',
      'dl.note2': 'Paquete independiente. Usa <code>stack-cli</code> si <code>stack</code> ya está ocupado.'
    },
    fr: {
      'meta.homeTitle': "Stack by Escacs — catalogue partagé de skills d'agents et de composants UI",
      'meta.downloadTitle': 'Télécharger Stack by Escacs pour macOS, Windows et Linux',
      'skip': 'Aller au contenu',
      'nav.overview': 'Aperçu',
      'nav.docs': 'Docs',
      'nav.download': 'Télécharger',
      'nav.menu': 'Menu',
      'nav.close': 'Fermer',
      'theme.toLight': 'Passer au thème clair',
      'theme.toDark': 'Passer au thème sombre',
      'os.downloadFor': 'Télécharger pour {os}',
      'hero.line1': 'Un catalogue partagé pour les',
      'hero.line2': "skills d'agents et composants UI",
      'hero.sub': 'Stack by Escacs rassemble les skills, composants et styles de votre équipe dans un seul dépôt Git.',
      'hero.download': "Télécharger l'app desktop",
      'hero.docs': 'Docs et aide',
      'copy.idle': 'Copier',
      'copy.done': 'Copié',
      'copy.copied': 'Commande copiée dans le presse-papiers',
      'copy.installCopied': "Commande d'installation copiée dans le presse-papiers",
      'copy.failed': 'Échec de la copie. Sélectionnez la commande et copiez-la manuellement.',
      'stage.home': 'Accueil',
      'stage.catalog': 'Catalogue',
      'stage.detail': 'Détail',
      'stage.changes': 'Changements et PR',
      'harness.h': "Un skill, sept environnements d'agents.",
      'harness.sub': '<code>stack skill install</code> écrit <code>SKILL.md</code> dans chaque environnement détecté. Ajoutez <code>--all</code> pour les sept.',
      'harness.repoTitle': 'Votre dépôt stack',
      'harness.hint': 'Survolez pour cibler un environnement. Cliquez pour copier.',
      'harness.universal': 'Agents universels',
      'bento.h': 'Parcourez, importez et publiez depuis un seul catalogue.',
      'cli.h': 'Tableaux lisibles, JSON structuré',
      'cli.sub': 'Tableaux alignés pour les humains, <code>--json</code> pour les agents.',
      'cli.tabHuman': 'Humain',
      'wf.h': 'Ouvre une PR si main est protégée',
      'wf.sub': 'Détecte votre rôle GitHub et les règles de branche, puis choisit push, PR ou fork.',
      'wf.direct.note': 'Accès écriture, branche non protégée',
      'wf.pr.note': 'Accès écriture, branche protégée',
      'wf.fork.note': 'Accès lecture, fork autorisé',
      'wf.ro.note': 'Dépôt en lecture seule ou archivé',
      'wf.fact.role': 'Rôle',
      'wf.fact.protection': 'Protection',
      'wf.fact.forking': 'Fork',
      'wf.fact.result': 'Résultat',
      'wf.val.write': 'écriture',
      'wf.val.read': 'lecture',
      'wf.val.off': 'non',
      'wf.val.on': 'oui',
      'wf.val.allowed': 'autorisé',
      'wf.val.push': 'push',
      'wf.val.branchPr': 'branche + PR',
      'wf.val.forkPr': 'fork + PR',
      'wf.val.importOnly': 'import seul',
      'wf.direct.meta': 'Commit sur <code>main</code>',
      'wf.direct.btn': 'Pousser sur main',
      'wf.into': 'vers',
      'wf.pr.btn': 'Créer une pull request',
      'wf.ro.title': "Dépôt en lecture seule. L'import fonctionne.",
      'wf.ro.meta': 'Parcourez et importez depuis <code>owner/my-stack</code>.',
      'wf.ro.btn': 'Publier',
      'src.h': 'Votre dépôt, Claude Skills et shadcn',
      'src.sub': 'Connectez un dépôt, ajoutez des catalogues et importez avec traçabilité.',
      'src.tabGit': 'Dépôt Git',
      'src.noteInit': 'Initialiser un dépôt stack local',
      'src.noteConnect': 'Connecter un dépôt GitHub existant',
      'src.noteClaude': 'Ajouter un catalogue Claude Skills',
      'src.noteShadcn': 'Ajouter un registre shadcn/ui',
      'src.noteInstall': 'Importer un élément avec sa provenance',
      't3.h': 'Conçu pour T3 Code',
      't3.sub': 'Injectez des skills dans vos fils et synchronisez <code>stack.toml</code> entre worktrees.',
      't3.worktrees': 'Worktrees',
      't3.syncBtn': 'Synchroniser',
      't3.syncing': 'Synchronisation…',
      't3.synced': '{n} worktrees synchronisés',
      'closer.h': 'Un dépôt. Tous vos projets.',
      'closer.cli': 'Installer le CLI',
      'footer.desc': 'Stack by Escacs — catalogue partagé de skills et composants UI.',
      'footer.col.product': 'Produit',
      'footer.col.ecosystem': 'Écosystème',
      'footer.col.oss': 'Open Source',
      'footer.link.download': 'Télécharger',
      'footer.link.cli': 'Installer le CLI',
      'footer.link.docs': 'Docs et aide',
      'footer.link.harnesses': "Environnements d'agents",
      'footer.link.claudeMarketplaces': 'Catalogues Claude',
      'footer.link.shadcnRegistries': 'Registres shadcn',
      'footer.link.releases': 'Versions',
      'footer.link.issues': 'Tickets',
      'footer.link.license': 'Licence MIT',
      'footer.mit': 'Licence MIT',
      'footer.byEscacs': 'par <strong>Escacs</strong>',
      'footer.langLabel': 'Langue',
      'dl.h': 'Télécharger Stack',
      'dl.sub': 'Stack by Escacs — gratuit et sous licence MIT.',
      'dl.desktop': 'App desktop',
      'dl.installer': 'Installateur',
      'dl.autoUpdates': 'Mises à jour auto',
      'dl.cli': 'CLI',
      'dl.note1': 'Installe automatiquement <code>SKILL.md</code> dans les environnements détectés (<code>STACK_NO_AUTO_SKILL=1</code> pour ignorer).',
      'dl.note2': 'Paquet autonome. Utilisez <code>stack-cli</code> si <code>stack</code> est déjà pris.'
    },
    de: {
      'meta.homeTitle': 'Stack by Escacs — gemeinsamer Katalog für Agent-Skills und UI-Komponenten',
      'meta.downloadTitle': 'Stack by Escacs für macOS, Windows und Linux laden',
      'skip': 'Zum Inhalt springen',
      'nav.overview': 'Übersicht',
      'nav.docs': 'Doku',
      'nav.download': 'Download',
      'nav.menu': 'Menü',
      'nav.close': 'Schließen',
      'theme.toLight': 'Zum hellen Design wechseln',
      'theme.toDark': 'Zum dunklen Design wechseln',
      'os.downloadFor': 'Für {os} laden',
      'hero.line1': 'Ein Katalog für Agent-Skills',
      'hero.line2': 'und UI-Komponenten',
      'hero.sub': 'Stack by Escacs bündelt Skills, Komponenten und Styles deines Teams in einem Git-Repo.',
      'hero.download': 'Desktop-App laden',
      'hero.docs': 'Doku & Hilfe',
      'copy.idle': 'Kopieren',
      'copy.done': 'Kopiert',
      'copy.copied': 'Befehl in die Zwischenablage kopiert',
      'copy.installCopied': 'Installationsbefehl in die Zwischenablage kopiert',
      'copy.failed': 'Kopieren fehlgeschlagen. Befehl markieren und manuell kopieren.',
      'stage.home': 'Start',
      'stage.catalog': 'Katalog',
      'stage.detail': 'Details',
      'stage.changes': 'Änderungen & PRs',
      'harness.h': 'Ein Skill, sieben Agent-Harnesses.',
      'harness.sub': '<code>stack skill install</code> schreibt <code>SKILL.md</code> in alle erkannten Harnesses. Mit <code>--all</code> für alle sieben.',
      'harness.repoTitle': 'Dein Stack-Repo',
      'harness.hint': 'Zum Auswählen hovern. Klicken zum Kopieren.',
      'harness.universal': 'Universelle Agents',
      'bento.h': 'Durchsuchen, importieren und veröffentlichen aus einem Katalog.',
      'cli.h': 'Lesbare Tabellen, präzises JSON',
      'cli.sub': 'Saubere Tabellen für Menschen, <code>--json</code> für Agents.',
      'cli.tabHuman': 'Mensch',
      'wf.h': 'Öffnet einen PR bei geschütztem main',
      'wf.sub': 'Prüft GitHub-Rolle und Branch-Regeln und wählt Push, PR oder Fork.',
      'wf.direct.note': 'Schreibzugriff, ungeschützter Branch',
      'wf.pr.note': 'Schreibzugriff, geschützter Branch',
      'wf.fork.note': 'Lesezugriff, Forken erlaubt',
      'wf.ro.note': 'Schreibgeschütztes oder archiviertes Repo',
      'wf.fact.role': 'Rolle',
      'wf.fact.protection': 'Schutz',
      'wf.fact.forking': 'Forken',
      'wf.fact.result': 'Ergebnis',
      'wf.val.write': 'schreiben',
      'wf.val.read': 'lesen',
      'wf.val.off': 'aus',
      'wf.val.on': 'an',
      'wf.val.allowed': 'erlaubt',
      'wf.val.push': 'Push',
      'wf.val.branchPr': 'Branch + PR',
      'wf.val.forkPr': 'Fork + PR',
      'wf.val.importOnly': 'nur Import',
      'wf.direct.meta': 'Commit auf <code>main</code>',
      'wf.direct.btn': 'Auf main pushen',
      'wf.into': 'in',
      'wf.pr.btn': 'Pull Request erstellen',
      'wf.ro.title': 'Schreibgeschützt. Import funktioniert weiter.',
      'wf.ro.meta': 'Durchsuche und importiere aus <code>owner/my-stack</code>.',
      'wf.ro.btn': 'Veröffentlichen',
      'src.h': 'Dein Repo, Claude Skills und shadcn',
      'src.sub': 'Repo verbinden, Marktplätze ergänzen und mit Herkunft importieren.',
      'src.tabGit': 'Git-Repo',
      'src.noteInit': 'Lokales Stack-Repo anlegen',
      'src.noteConnect': 'Bestehendes GitHub-Repo verbinden',
      'src.noteClaude': 'Claude Skills-Marktplatz hinzufügen',
      'src.noteShadcn': 'shadcn/ui-Registry hinzufügen',
      'src.noteInstall': 'Element mit Herkunft importieren',
      't3.h': 'Gebaut für T3 Code',
      't3.sub': 'Skills direkt in Threads injizieren und <code>stack.toml</code> über Worktrees synchronisieren.',
      't3.worktrees': 'Worktrees',
      't3.syncBtn': 'Synchronisieren',
      't3.syncing': 'Synchronisiere…',
      't3.synced': '{n} Worktrees synchronisiert',
      'closer.h': 'Ein Repo. Jedes Projekt.',
      'closer.cli': 'CLI installieren',
      'footer.desc': 'Stack by Escacs — gemeinsamer Katalog für Skills und UI-Komponenten.',
      'footer.col.product': 'Produkt',
      'footer.col.ecosystem': 'Ökosystem',
      'footer.col.oss': 'Open Source',
      'footer.link.download': 'Download',
      'footer.link.cli': 'CLI installieren',
      'footer.link.docs': 'Doku & Hilfe',
      'footer.link.harnesses': 'Agent-Harnesses',
      'footer.link.claudeMarketplaces': 'Claude-Marktplätze',
      'footer.link.shadcnRegistries': 'shadcn-Registries',
      'footer.link.releases': 'Releases',
      'footer.link.issues': 'Issues',
      'footer.link.license': 'MIT-Lizenz',
      'footer.mit': 'MIT-lizenziert',
      'footer.byEscacs': 'von <strong>Escacs</strong>',
      'footer.langLabel': 'Sprache',
      'dl.h': 'Stack laden',
      'dl.sub': 'Stack by Escacs — kostenlos und MIT-lizenziert.',
      'dl.desktop': 'Desktop-App',
      'dl.installer': 'Installer',
      'dl.autoUpdates': 'Auto-Updates',
      'dl.cli': 'CLI',
      'dl.note1': 'Installiert <code>SKILL.md</code> automatisch in erkannte Harnesses (<code>STACK_NO_AUTO_SKILL=1</code> zum Überspringen).',
      'dl.note2': 'Eigenständiges Paket. Nutze <code>stack-cli</code>, falls <code>stack</code> belegt ist.'
    },
    ja: {
      'meta.homeTitle': 'Stack by Escacs — エージェントスキルとUIコンポーネントの共有カタログ',
      'meta.downloadTitle': 'Stack by Escacs をダウンロード（macOS・Windows・Linux）',
      'skip': 'コンテンツへスキップ',
      'nav.overview': '概要',
      'nav.docs': 'ドキュメント',
      'nav.download': 'ダウンロード',
      'nav.menu': 'メニュー',
      'nav.close': '閉じる',
      'theme.toLight': 'ライトテーマに切り替え',
      'theme.toDark': 'ダークテーマに切り替え',
      'os.downloadFor': '{os}版をダウンロード',
      'hero.line1': 'エージェントスキルと',
      'hero.line2': 'UIコンポーネントの共有カタログ',
      'hero.sub': 'Stack by Escacs は、チームのスキル・コンポーネント・スタイルを1つのGitリポジトリで管理します。',
      'hero.download': 'デスクトップアプリをダウンロード',
      'hero.docs': 'ドキュメントとヘルプ',
      'copy.idle': 'コピー',
      'copy.done': 'コピー済み',
      'copy.copied': 'コマンドをクリップボードにコピーしました',
      'copy.installCopied': 'インストールコマンドをコピーしました',
      'copy.failed': 'コピーに失敗しました。コマンドを選択して手動でコピーしてください。',
      'stage.home': 'ホーム',
      'stage.catalog': 'カタログ',
      'stage.detail': '詳細',
      'stage.changes': '変更とPR',
      'harness.h': '1つのスキルで、7つのエージェントに対応。',
      'harness.sub': '<code>stack skill install</code> は検出された全ハーネスに <code>SKILL.md</code> を配置します。<code>--all</code> で7種すべてに導入できます。',
      'harness.repoTitle': 'あなたのStackリポジトリ',
      'harness.hint': 'ホバーで対象を選択。クリックでコピー。',
      'harness.universal': 'ユニバーサルエージェント',
      'bento.h': '閲覧、導入、公開をひとつのカタログで。',
      'cli.h': '読みやすい表と構造化JSON',
      'cli.sub': '人には見やすい表、エージェントには <code>--json</code> を出力。',
      'cli.tabHuman': '人間向け',
      'wf.h': 'main保護時は自動でPRを作成',
      'wf.sub': 'GitHubの権限とブランチ保護を判定し、push・PR・forkを自動選択します。',
      'wf.direct.note': '書き込み権限あり・保護なし',
      'wf.pr.note': '書き込み権限あり・保護ブランチ',
      'wf.fork.note': '読み取り権限・フォーク可',
      'wf.ro.note': '読み取り専用またはアーカイブ済み',
      'wf.fact.role': '権限',
      'wf.fact.protection': '保護',
      'wf.fact.forking': 'フォーク',
      'wf.fact.result': '動作',
      'wf.val.write': '書き込み',
      'wf.val.read': '読み取り',
      'wf.val.off': 'オフ',
      'wf.val.on': 'オン',
      'wf.val.allowed': '許可',
      'wf.val.push': 'push',
      'wf.val.branchPr': 'ブランチ + PR',
      'wf.val.forkPr': 'フォーク + PR',
      'wf.val.importOnly': '導入のみ',
      'wf.direct.meta': '<code>main</code> にコミット',
      'wf.direct.btn': 'mainへプッシュ',
      'wf.into': '→',
      'wf.pr.btn': 'PRを作成',
      'wf.ro.title': '読み取り専用。インポートは利用可能です。',
      'wf.ro.meta': '<code>owner/my-stack</code> から閲覧・導入できます。',
      'wf.ro.btn': '公開',
      'src.h': '独自リポジトリ、Claude Skills、shadcn',
      'src.sub': 'リポジトリを接続し、マーケットプレイスから来歴付きで導入できます。',
      'src.tabGit': 'Gitリポジトリ',
      'src.noteInit': 'ローカルにStackリポジトリを作成',
      'src.noteConnect': '既存のGitHubリポジトリを接続',
      'src.noteClaude': 'Claude Skillsマーケットプレイスを追加',
      'src.noteShadcn': 'shadcn/uiレジストリを追加',
      'src.noteInstall': '来歴付きでアイテムを導入',
      't3.h': 'T3 Codeに最適化',
      't3.sub': 'スレッドへスキルを注入し、ワークツリー間で <code>stack.toml</code> を同期します。',
      't3.worktrees': 'ワークツリー',
      't3.syncBtn': '同期する',
      't3.syncing': '同期中…',
      't3.synced': '{n}件のワークツリーを同期しました',
      'closer.h': '1つのリポジトリで、すべてのプロジェクトへ。',
      'closer.cli': 'CLIをインストール',
      'footer.desc': 'Stack by Escacs — エージェントスキルとUIコンポーネントの共有カタログ。',
      'footer.col.product': 'プロダクト',
      'footer.col.ecosystem': 'エコシステム',
      'footer.col.oss': 'オープンソース',
      'footer.link.download': 'ダウンロード',
      'footer.link.cli': 'CLIをインストール',
      'footer.link.docs': 'ドキュメントとヘルプ',
      'footer.link.harnesses': 'エージェントハーネス',
      'footer.link.claudeMarketplaces': 'Claudeマーケットプレイス',
      'footer.link.shadcnRegistries': 'shadcnレジストリ',
      'footer.link.releases': 'リリース',
      'footer.link.issues': 'Issues',
      'footer.link.license': 'MITライセンス',
      'footer.mit': 'MITライセンス',
      'footer.byEscacs': 'by <strong>Escacs</strong>',
      'footer.langLabel': '言語',
      'dl.h': 'Stackをダウンロード',
      'dl.sub': 'Stack by Escacs — 無料・MITライセンス。',
      'dl.desktop': 'デスクトップアプリ',
      'dl.installer': 'インストーラー',
      'dl.autoUpdates': '自動更新',
      'dl.cli': 'CLI',
      'dl.note1': '検出されたハーネスに <code>SKILL.md</code> を自動導入します（スキップするには <code>STACK_NO_AUTO_SKILL=1</code>）。',
      'dl.note2': '単体パッケージです。<code>stack</code> が既に使われている場合は <code>stack-cli</code> を利用できます。'
    },
    zh: {
      'meta.homeTitle': 'Stack by Escacs — 面向 Agent 技能与 UI 组件的共享目录',
      'meta.downloadTitle': '下载 Stack by Escacs（macOS、Windows、Linux）',
      'skip': '跳至正文',
      'nav.overview': '概览',
      'nav.docs': '文档',
      'nav.download': '下载',
      'nav.menu': '菜单',
      'nav.close': '关闭',
      'theme.toLight': '切换到浅色主题',
      'theme.toDark': '切换到深色主题',
      'os.downloadFor': '下载 {os} 版',
      'hero.line1': 'Agent 技能与 UI 组件的',
      'hero.line2': '共享目录',
      'hero.sub': 'Stack by Escacs 将团队的技能、组件与样式统一保存在一个 Git 仓库中。',
      'hero.download': '下载桌面端应用',
      'hero.docs': '文档与帮助',
      'copy.idle': '复制',
      'copy.done': '已复制',
      'copy.copied': '命令已复制到剪贴板',
      'copy.installCopied': '安装命令已复制到剪贴板',
      'copy.failed': '复制失败，请选中命令手动复制。',
      'stage.home': '首页',
      'stage.catalog': '目录',
      'stage.detail': '条目详情',
      'stage.changes': '变更与 PR',
      'harness.h': '一份技能，适配七大 Agent 环境。',
      'harness.sub': '<code>stack skill install</code> 会将 <code>SKILL.md</code> 写入所有已检测的环境，附加 <code>--all</code> 即可一次覆盖全部七个。',
      'harness.repoTitle': '你的 Stack 仓库',
      'harness.hint': '悬停选择目标环境，点击复制。',
      'harness.universal': '通用 Agents',
      'bento.h': '浏览、导入与发布，尽在一个目录。',
      'cli.h': '易读表格，可解析 JSON',
      'cli.sub': '面向人类输出对齐表格，面向 Agent 提供 <code>--json</code>。',
      'cli.tabHuman': '人类可读',
      'wf.h': '受保护分支自动发起 PR',
      'wf.sub': '自动检测 GitHub 权限与分支规则，智能选择推送、PR 或 Fork。',
      'wf.direct.note': '写权限，未受保护分支',
      'wf.pr.note': '写权限，受保护分支',
      'wf.fork.note': '读权限，允许 Fork',
      'wf.ro.note': '只读或已归档仓库',
      'wf.fact.role': '角色',
      'wf.fact.protection': '保护',
      'wf.fact.forking': 'Fork',
      'wf.fact.result': '策略',
      'wf.val.write': '写入',
      'wf.val.read': '只读',
      'wf.val.off': '关闭',
      'wf.val.on': '开启',
      'wf.val.allowed': '允许',
      'wf.val.push': '直接推送',
      'wf.val.branchPr': '分支 + PR',
      'wf.val.forkPr': 'Fork + PR',
      'wf.val.importOnly': '仅导入',
      'wf.direct.meta': '提交至 <code>main</code>',
      'wf.direct.btn': '推送到 main',
      'wf.into': '合入',
      'wf.pr.btn': '创建 Pull Request',
      'wf.ro.title': '只读仓库，仍可正常导入。',
      'wf.ro.meta': '可从 <code>owner/my-stack</code> 浏览并导入条目。',
      'wf.ro.btn': '发布',
      'src.h': '自有仓库、Claude Skills 与 shadcn',
      'src.sub': '连接仓库、添加市场，并保留来源记录进行导入。',
      'src.tabGit': 'Git 仓库',
      'src.noteInit': '在本地初始化 Stack 仓库',
      'src.noteConnect': '连接现有的 GitHub 仓库',
      'src.noteClaude': '添加 Claude Skills 市场',
      'src.noteShadcn': '添加 shadcn/ui 注册表',
      'src.noteInstall': '导入条目并记录来源',
      't3.h': '为 T3 Code 打造',
      't3.sub': '将技能注入会话线程，并在各 worktree 间同步 <code>stack.toml</code>。',
      't3.worktrees': 'Worktrees',
      't3.syncBtn': '同步 worktrees',
      't3.syncing': '正在同步…',
      't3.synced': '已同步 {n} 个 worktree',
      'closer.h': '一个仓库，覆盖所有项目。',
      'closer.cli': '安装 CLI',
      'footer.desc': 'Stack by Escacs — 面向 Agent 技能与 UI 组件的共享目录。',
      'footer.col.product': '产品',
      'footer.col.ecosystem': '生态',
      'footer.col.oss': '开源',
      'footer.link.download': '下载',
      'footer.link.cli': '安装 CLI',
      'footer.link.docs': '文档与帮助',
      'footer.link.harnesses': 'Agent 环境',
      'footer.link.claudeMarketplaces': 'Claude 市场',
      'footer.link.shadcnRegistries': 'shadcn 注册表',
      'footer.link.releases': '发布版本',
      'footer.link.issues': '问题反馈',
      'footer.link.license': 'MIT 许可证',
      'footer.mit': 'MIT 许可',
      'footer.byEscacs': '<strong>Escacs</strong> 出品',
      'footer.langLabel': '语言',
      'dl.h': '下载 Stack',
      'dl.sub': 'Stack by Escacs — 免费且采用 MIT 开源许可。',
      'dl.desktop': '桌面端应用',
      'dl.installer': '安装程序',
      'dl.autoUpdates': '自动更新',
      'dl.cli': 'CLI',
      'dl.note1': '自动将 <code>SKILL.md</code> 安装到已检测的环境中（设置 <code>STACK_NO_AUTO_SKILL=1</code> 可跳过）。',
      'dl.note2': '独立安装包。如 <code>stack</code> 命令已被占用，可使用 <code>stack-cli</code>。'
    }
  };

  function isSupported(code) {
    return SUPPORTED.indexOf(code) !== -1;
  }

  function readSaved() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved && isSupported(saved)) return saved;
    } catch (e) {}
    return null;
  }

  function saveLang(code) {
    try { localStorage.setItem(STORAGE_KEY, code); } catch (e) {}
  }

  function detectLang() {
    var saved = readSaved();
    if (saved) return saved;
    var list = (navigator.languages && navigator.languages.length)
      ? navigator.languages
      : [navigator.language || navigator.userLanguage || 'en'];
    for (var i = 0; i < list.length; i++) {
      var raw = String(list[i] || '').toLowerCase();
      var base = raw.split('-')[0];
      if (isSupported(base)) return base;
    }
    return 'en';
  }

  function detectOS() {
    var ua = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '';
    var os = /mac/i.test(ua) ? 'macOS' : (/win/i.test(ua) ? 'Windows' : (/linux|x11/i.test(ua) ? 'Linux' : ''));
    if (/android|iphone|ipad/i.test(navigator.userAgent || '')) os = '';
    return os;
  }

  var currentLang = detectLang();
  var detectedOS = detectOS();

  function lookup(lang, key) {
    var dict = STRINGS[lang] || STRINGS.en;
    if (Object.prototype.hasOwnProperty.call(dict, key)) return dict[key];
    if (Object.prototype.hasOwnProperty.call(STRINGS.en, key)) return STRINGS.en[key];
    return '';
  }

  function t(key, vars) {
    var str = lookup(currentLang, key);
    if (!vars) return str;
    return str.replace(/\{(\w+)\}/g, function (_, k) {
      return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : '';
    });
  }

  function formatOsDownload(os) {
    if (os) return t('os.downloadFor', { os: os });
    return t('hero.download');
  }

  function clearBlurAnimations(root) {
    var words = root.querySelectorAll('.fx-word');
    for (var i = 0; i < words.length; i++) {
      if (typeof words[i].getAnimations === 'function') {
        words[i].getAnimations().forEach(function (an) {
          try { an.cancel(); } catch (_) {}
        });
      }
    }
  }

  function applyLang(lang, persist) {
    if (!isSupported(lang)) lang = 'en';
    currentLang = lang;
    if (persist) saveLang(lang);

    var doc = document.documentElement;
    doc.lang = lang;

    var titleKey = doc.getAttribute('data-i18n-title');
    if (titleKey) {
      var translatedTitle = t(titleKey);
      if (translatedTitle) document.title = translatedTitle;
    }

    // Cancel any active blur-text word animations before replacing text nodes so no stale
    // .fx-word spans or mid-flight animations remain on #hero-h / #dl-h.
    var blurHosts = document.querySelectorAll('[data-fx-blur-text], [data-fx="split"]');
    for (var b = 0; b < blurHosts.length; b++) {
      clearBlurAnimations(blurHosts[b]);
    }

    var textNodes = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < textNodes.length; i++) {
      var el = textNodes[i];
      var key = el.getAttribute('data-i18n');
      if (!key) continue;
      var val = t(key);
      if (val) el.textContent = val;
    }

    // Trusted static dictionary HTML (inline <code> / <strong> only).
    var htmlNodes = document.querySelectorAll('[data-i18n-html]');
    for (var j = 0; j < htmlNodes.length; j++) {
      var hel = htmlNodes[j];
      var hkey = hel.getAttribute('data-i18n-html');
      if (!hkey) continue;
      var hval = t(hkey);
      if (hval) hel.innerHTML = hval;
    }

    // Sync blur-text host aria-label to the updated text if effects.js previously set one.
    for (var k = 0; k < blurHosts.length; k++) {
      var bh = blurHosts[k];
      if (bh.hasAttribute('aria-label')) {
        bh.setAttribute('aria-label', (bh.textContent || '').trim().replace(/\s+/g, ' '));
      }
    }

    // Translated aria-label attributes (e.g. language picker).
    var ariaNodes = document.querySelectorAll('[data-i18n-aria]');
    for (var a = 0; a < ariaNodes.length; a++) {
      var ael = ariaNodes[a];
      var akey = ael.getAttribute('data-i18n-aria');
      if (!akey) continue;
      var aval = t(akey);
      if (aval) ael.setAttribute('aria-label', aval);
    }

    // Translated workflow tab data-note values + active note display.
    var noteTabs = document.querySelectorAll('[data-i18n-note]');
    for (var n = 0; n < noteTabs.length; n++) {
      var nt = noteTabs[n];
      var nkey = nt.getAttribute('data-i18n-note');
      if (!nkey) continue;
      var nval = t(nkey);
      if (nval) nt.setAttribute('data-note', nval);
    }
    var wfNote = document.getElementById('wf-note');
    if (wfNote) {
      var activeWf = document.querySelector('#workflow [role="tab"][aria-selected="true"]');
      if (activeWf) wfNote.textContent = activeWf.getAttribute('data-note') || '';
    }

    // Coordinate [data-os-download] buttons with detected OS and active language.
    if (detectedOS) {
      var osLabel = formatOsDownload(detectedOS);
      var osBtns = document.querySelectorAll('[data-os-download]');
      for (var o = 0; o < osBtns.length; o++) {
        osBtns[o].textContent = osLabel;
      }
    }

    // Sync any <select class="lang-select"> controls on the page.
    var selects = document.querySelectorAll('.lang-select');
    for (var s = 0; s < selects.length; s++) {
      if (selects[s].value !== lang) selects[s].value = lang;
    }

    try {
      window.dispatchEvent(new CustomEvent('stack:lang', { detail: { lang: lang } }));
    } catch (e) {}
  }

  function bindSelectors() {
    var selects = document.querySelectorAll('.lang-select');
    for (var i = 0; i < selects.length; i++) {
      selects[i].value = currentLang;
      selects[i].addEventListener('change', function (e) {
        applyLang(e.target.value, true);
      });
    }
  }

  window.StackI18n = {
    supported: SUPPORTED.slice(),
    strings: STRINGS,
    getLang: function () { return currentLang; },
    getOS: function () { return detectedOS; },
    t: t,
    formatOsDownload: formatOsDownload,
    setLang: function (lang) { applyLang(lang, true); }
  };

  bindSelectors();
  applyLang(currentLang, false);
})();
