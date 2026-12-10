/*
  Shared blog metadata manifest.

  This file is the first single source of truth for static blog affordances:
  - previous / next post navigation;
  - landing-page notifications for posts with notify: true;
  - later: blog index rendering and a full markdown build pipeline.
*/

window.BLOG_POSTS = [
  {
    slug: 'blog-launch',
    image: './assets/landing-notifications.png',
    date: '2026-06-28',
    notificationId: '2026-06-28-blog-scaffold',
    href: './blog-launch.html',
    url: './blog/posts/blog-launch.html',
    type: {
      en: 'Site architecture',
      ru: 'Архитектура сайта'
    },
    title: {
      en: 'How we added the blog and living updates',
      ru: 'Как мы добавили блог и живые уведомления'
    },
    shortTitle: {
      en: 'Blog scaffold is live',
      ru: 'Заготовка блога готова'
    },
    description: {
      en: 'The first sample post: blog structure, static notifications, assets, Mermaid, and LaTeX for future technical notes.',
      ru: 'Первый образец поста: структура блога, статические уведомления, ассеты, Mermaid и LaTeX для будущих технических заметок.'
    },
    notificationText: {
      en: 'A new writing space for development notes, architecture decisions, and project updates.',
      ru: 'Новое место для заметок о разработке, архитектурных решениях и обновлениях проектов.'
    },
    notify: true
  },
  {
    slug: 'arithmetic-overfitting',
    image: './assets/previews/arithmetic-overfitting.webp',
    date: '2026-06-28',
    href: './arithmetic-overfitting.html',
    url: './blog/posts/arithmetic-overfitting.html',
    type: {
      en: 'AI stability',
      ru: 'Стабильность ИИ'
    },
    title: {
      en: 'When a Tiny Mamba Learns Arithmetic',
      ru: 'Когда маленькая Mamba учится арифметике'
    },
    shortTitle: {
      en: 'Arithmetic stability article',
      ru: 'Статья о стабильности арифметики'
    },
    description: {
      en: 'A technical article about overfitting a 380k parameter Mamba model on two-digit addition, GPU overflow failure modes, state-space stability, and why the final plateau mattered.',
      ru: 'Техническая статья об overfit-эксперименте: 380k-параметровая Mamba на сложении двухзначных чисел, GPU overflow, стабильность state-space динамики и плато обучения.'
    },
    notificationText: {
      en: 'A technical post on Mamba overfitting, FPU overflows, plateaus, and exact-match errors.',
      ru: 'Технический пост о Mamba overfit, FPU overflow, плато и exact-match ошибках.'
    },
    notify: true
  },
  {
    slug: 'three-sprints',
    image: './assets/previews/three-sprints.webp',
    date: '2026-06-29',
    href: './three-sprints.html',
    url: './blog/posts/three-sprints.html',
    type: {
      en: 'AI systems',
      ru: 'AI системы'
    },
    title: {
      en: '1000× Faster Backward Pass: Three Sprints That Reshaped the Training Pipeline',
      ru: '1000× быстрее backward pass: три спринта, перестроившие пайплайн обучения'
    },
    shortTitle: {
      en: '1000× Faster Backward Pass',
      ru: '1000× быстрее backward pass'
    },
    description: {
      en: 'How three optimisation sprints eliminated CPU bottlenecks, GPU allocation spikes, and a stubborn loss plateau in a Mamba-3 training pipeline.',
      ru: 'Как три спринта оптимизации устранили CPU-бутылочные горлышки, скачки аллокаций GPU и упрямое плато потерь в пайплайне обучения Mamba-3.'
    },
    notify: false
  },
  {
    slug: 'logs-are-not-memory',
    image: './assets/previews/logs-are-not-memory.webp',
    date: '2026-06-29',
    href: './logs-are-not-memory.html',
    url: './blog/posts/logs-are-not-memory.html',
    type: {
      en: 'Research infrastructure',
      ru: 'Исследовательская инфраструктура'
    },
    title: {
      en: 'Logs ≠ Memory: Why Research Projects Need ClickHouse',
      ru: 'Логи ≠ память: зачем исследовательским проектам ClickHouse'
    },
    shortTitle: {
      en: 'Logs ≠ Memory',
      ru: 'Логи ≠ память'
    },
    description: {
      en: 'Why experimental systems need DS/ML tooling, why PostgreSQL and ClickHouse serve different kinds of memory, and how verification bundles turn telemetry into evidence.',
      ru: 'Почему экспериментальным системам нужен DS/ML-слой, чем память состояния отличается от памяти наблюдений, и как verification bundles превращают телеметрию в доказательства.'
    },
    notify: false
  },
  {
    slug: 'gemini-safety-filter-layers',
    image: './assets/gemini-safety-filter-layers.svg?v=20261202-1',
    date: '2026-07-08',
    href: './gemini-safety-filter-layers.html',
    url: './blog/posts/gemini-safety-filter-layers.html',
    type: {
      en: 'Safety architecture',
      ru: 'Архитектура safety'
    },
    title: {
      en: 'The Filter Matryoshka: Notes on Gemini Safety Layers',
      ru: 'Матрёшка фильтров: заметки о safety-слоях Gemini'
    },
    shortTitle: {
      en: 'The Filter Matryoshka',
      ru: 'Матрёшка фильтров'
    },
    notificationTitle: {
      en: 'Gemini safety layers note',
      ru: 'Заметка о safety-слоях Gemini'
    },
    description: {
      en: 'A defensive note about input moderation, reasoning traces, final-output filters, and why LLM safety systems should not depend on a single layer.',
      ru: 'Defensive-разбор input moderation, reasoning-трасс, финального output-фильтра и того, почему безопасная LLM-система не должна зависеть от одного слоя.'
    },
    notificationText: {
      en: 'A defensive article on input moderation, reasoning traces, final-output filters, and control-plane gaps.',
      ru: 'Defensive-статья про input moderation, reasoning-трассы, финальный output-фильтр и разрывы control plane.'
    },
    notify: true
  },
  {
    slug: 'testing-web-app-ai-sandbox',
    image: './assets/previews/testing-web-app-ai-sandbox.webp',
    date: '2026-07-10',
    href: './testing-web-app-ai-sandbox.html',
    url: './blog/posts/testing-web-app-ai-sandbox.html',
    type: {
      en: 'AI-assisted development',
      ru: 'AI-разработка'
    },
    title: {
      en: 'Coding Without Codex: How Far Regular ChatGPT Can Go',
      ru: 'Код без Codex: как далеко можно зайти в обычном ChatGPT'
    },
    shortTitle: {
      en: 'Coding without Codex',
      ru: 'Код без Codex'
    },
    notificationTitle: {
      en: 'New note on coding in regular ChatGPT',
      ru: 'Новая заметка о разработке в обычном ChatGPT'
    },
    description: {
      en: 'How much repository work, backend testing, and browser verification can be done in regular ChatGPT Chat without spending the shared Codex and Work agentic allowance.',
      ru: 'Сколько работы с репозиторием, backend-тестами и браузером можно выполнить в обычном ChatGPT Chat без расхода общего агентского лимита Codex и Work.'
    },
    notificationText: {
      en: 'A practical capability map for GitHub connectors, sandbox tests, Chromium, and deciding when Codex is actually necessary.',
      ru: 'Практическая карта GitHub-коннекторов, тестов в песочнице, Chromium и границы, после которой действительно нужен Codex.'
    },
    notify: true
  },
  {
    slug: 'visual-novel-ai-game',
    image: './assets/visual-novel-ai-game/images/main-menu.avif',
    date: '2026-07-15',
    notificationId: '2026-07-15-visual-novel-ai-game',
    href: './visual-novel-ai-game.html',
    url: './blog/posts/visual-novel-ai-game.html',
    type: {
      en: 'AI game development',
      ru: 'Разработка AI-игры'
    },
    title: {
      en: 'Visual Novel: Starting an AI Game That Breaks the Fourth Wall',
      ru: 'Visual Novel: начинаю разработку AI-игры, которая ломает четвёртую стену'
    },
    shortTitle: {
      en: 'Starting Visual Novel',
      ru: 'Начинаю Visual Novel'
    },
    notificationTitle: {
      en: 'A new AI visual novel project',
      ru: 'Новый проект AI-визуальной новеллы'
    },
    description: {
      en: 'A new project combining free AI dialogue, persistent character memory, dynamic visual scenes, interactive choices, ComfyUI generation, and adaptive music.',
      ru: 'Новый проект, объединяющий свободный диалог с ИИ, память персонажа, динамические визуальные сцены, интерактивный выбор, генерацию через ComfyUI и адаптивную музыку.'
    },
    notificationText: {
      en: 'The first public concept note: scene-first UX, layered and cinematic modes, music, memory, and the path from MVP to Steam.',
      ru: 'Первая публичная концепция: scene-first UX, составной и cinematic-режимы, музыка, память и путь от MVP до Steam.'
    },
    notify: true
  },
  {
    "slug": "telegram-blog-publishing",
    "date": "2026-07-24",
    "href": "./telegram-blog-publishing.html",
    "url": "./blog/posts/telegram-blog-publishing.html",
    "type": {
      "en": "Publishing infrastructure",
      "ru": "Инфраструктура публикации"
    },
    "title": {
      "en": "Blog and Telegram Without a Separate Backend",
      "ru": "Блог и Telegram без отдельного бэкенда"
    },
    "shortTitle": {
      "en": "Blog and Telegram",
      "ru": "Блог и Telegram"
    },
    "description": {
      "en": "How one Article Bundle pipeline publishes complete bilingual pages and a separate Telegram edition with validation, duplicate protection, and discussion backlinks.",
      "ru": "Как единый конвейер Article Bundle публикует двуязычные страницы и отдельную Telegram-редакцию с валидацией, защитой от дублей и обратными ссылками на обсуждение."
    },
    "notificationId": "2026-07-24-telegram-blog-publishing",
    "notificationTitle": {
      "en": "Telegram publishing is live",
      "ru": "Публикация в Telegram запущена"
    },
    "notificationText": {
      "en": "The publishing pipeline now supports complete website articles and a separate Telegram editorial format.",
      "ru": "Конвейер публикации теперь поддерживает полные статьи на сайте и отдельный редакционный формат для Telegram."
    },
    "notify": true
  },
  {
    "slug": "telegram-editions-two-formats",
    "date": "2026-07-24",
    "href": "./telegram-editions-two-formats.html",
    "url": "./blog/posts/telegram-editions-two-formats.html",
    "type": {
      "en": "Publishing infrastructure",
      "ru": "Инфраструктура публикации"
    },
    "title": {
      "en": "One Topic, Two Editions: Giving Telegram Its Own Article Format",
      "ru": "Одна тема, две редакции: отдельный формат статьи для Telegram"
    },
    "shortTitle": {
      "en": "One Topic, Two Editions",
      "ru": "Одна тема, две редакции"
    },
    "description": {
      "en": "Why the blog now keeps complete bilingual articles while Telegram receives a separate compact edition with its own formatting, cover, and discussion thread.",
      "ru": "Почему блог теперь хранит полные двуязычные статьи, а Telegram получает отдельную компактную редакцию со своим форматированием, обложкой и веткой обсуждения."
    },
    "notificationId": "2026-07-24-telegram-editions-two-formats",
    "notificationTitle": {
      "en": "Telegram editions are now independent",
      "ru": "Telegram-редакции стали самостоятельными"
    },
    "notificationText": {
      "en": "A production test of separate website and Telegram article editions inside one Article Bundle.",
      "ru": "Production-тест отдельных редакций статьи для сайта и Telegram внутри одного Article Bundle."
    },
    "notify": true
  },
  {
    "slug": "vector-search-was-dead",
    "image": "./assets/vector-search-was-dead/images/memory-plugin-hero.avif",
    "date": "2026-08-10",
    "href": "./vector-search-was-dead.html",
    "url": "./blog/posts/vector-search-was-dead.html",
    "type": {
      "en": "Debugging notes",
      "ru": "Разбор дефекта"
    },
    "title": {
      "en": "All Tests Green, Vector Search Dead: How Uint8Array Disabled Half an Engine",
      "ru": "Все тесты зелёные, а векторный поиск мёртв: как Uint8Array отключил половину движка"
    },
    "shortTitle": {
      "en": "All tests green, vector search dead",
      "ru": "Все тесты зелёные, а поиск мёртв"
    },
    "description": {
      "en": "A Buffer.isBuffer() guard discarded every stored vector because node:sqlite returns BLOBs as Uint8Array. Retrieval silently fell back to BM25 for two days while twelve test suites stayed green — because all of them ran with embeddings disabled.",
      "ru": "Проверка Buffer.isBuffer() отбрасывала все сохранённые векторы, потому что node:sqlite возвращает BLOB как Uint8Array. Поиск двое суток тихо работал на одном BM25, а двенадцать тестовых сьютов оставались зелёными — потому что все они шли с отключёнными эмбеддингами."
    },
    "notificationId": "2026-08-10-vector-search-was-dead",
    "notificationTitle": {
      "en": "When green tests hide a dead subsystem",
      "ru": "Когда зелёные тесты скрывают мёртвую подсистему"
    },
    "notificationText": {
      "en": "A post-mortem of a silent retrieval regression in @lotargo/memory_plugin: the driver type boundary, the blind spot in offline tests, and the smoke test that now guards it.",
      "ru": "Разбор тихой регрессии поиска в @lotargo/memory_plugin: граница типов драйвера, слепая зона офлайн-тестов и smoke-тест, который её закрывает."
    },
    "notify": true
  },
  {
    "slug": "agent-memory-runtime-state",
    "image": "./assets/agent-memory-runtime-state/01_hero_banner.png",
    "date": "2026-08-25",
    "href": "./agent-memory-runtime-state.html",
    "url": "./blog/posts/agent-memory-runtime-state.html",
    "type": {
      "en": "AI infrastructure",
      "ru": "AI-инфраструктура"
    },
    "title": {
      "en": "When Agent Memory Becomes Runtime State: RAG, Persona, and Hidden Dependencies",
      "ru": "Когда память агента становится частью runtime: RAG, persona и скрытые зависимости"
    },
    "shortTitle": {
      "en": "Memory as Runtime State",
      "ru": "Память как runtime state"
    },
    "description": {
      "en": "How a simple agent notebook evolves into hot memory, RAG, project scopes and persistent persona — and why that turns agent state into a runtime dependency that must be isolated.",
      "ru": "Как простой блокнот агента превращается в hot memory, RAG, project scopes и persistent persona — и почему после этого состояние агента становится runtime-зависимостью, которую нужно изолировать."
    },
    "notificationId": "2026-08-25-agent-memory-runtime-state",
    "notificationTitle": {
      "en": "New article: memory as runtime state",
      "ru": "Новая статья: память как runtime state"
    },
    "notificationText": {
      "en": "From notebook memory and RAG to persona, ambient agent state, benchmark contamination, and runtime isolation.",
      "ru": "От блокнота и RAG до persona, ambient agent state, загрязнения benchmark'ов и изоляции runtime."
    },
    "notify": true
  },
  {
    "slug": "ai-writes-code-who-is-programmer",
    "image": "./assets/ai-writes-code-who-is-programmer/01-engineer-vs-vibecoder.avif",
    "date": "2026-08-28",
    "href": "./ai-writes-code-who-is-programmer.html",
    "url": "./blog/posts/ai-writes-code-who-is-programmer.html",
    "type": {
      "en": "AI-assisted development",
      "ru": "AI-разработка"
    },
    "title": {
      "en": "If AI Writes the Code, Who Is the Programmer?",
      "ru": "Если код пишет ИИ, кто тогда программист?"
    },
    "shortTitle": {
      "en": "Who Is the Programmer?",
      "ru": "Кто тогда программист?"
    },
    "description": {
      "en": "How vibe coding and AI agents are changing the developer’s role: from writing code by hand to defining intent, orchestrating tools, verifying results, and owning the working system.",
      "ru": "Как вайбкодинг и AI-агенты меняют роль разработчика: от ручного написания кода к постановке задач, оркестрации, проверке результата и ответственности за работающую систему."
    },
    "notify": false
  },
  {
    "slug": "human-centipede",
    "image": "./assets/human-centipede/images/task-discussion.avif",
    "date": "2026-10-29",
    "href": "./human-centipede.html",
    "url": "./blog/posts/human-centipede.html",
    "type": {
      "en": "Development antipatterns",
      "ru": "Антипаттерны разработки"
    },
    "title": {
      "en": "The Human Centipede",
      "ru": "Человеческая многоножка"
    },
    "shortTitle": {
      "en": "The Human Centipede",
      "ru": "Человеческая многоножка"
    },
    "description": {
      "en": "A new pattern in modern development: changing requirements, repeated reinterpretation, AI agents, and responsibility for the result dissolving along the chain.",
      "ru": "Новый паттерн современной разработки: меняющиеся требования, многократное переосмысление задач, AI-агенты и растворяющаяся по цепочке ответственность за результат."
    },
    "notificationId": "2026-10-29-human-centipede",
    "notificationTitle": {
      "en": "The Human Centipede",
      "ru": "Человеческая многоножка"
    },
    "notificationText": {
      "en": "How competent developers and reasonable changes can still produce a broken product.",
      "ru": "Как хорошие разработчики и разумные корректировки всё равно приводят к плохому продукту."
    },
    "notify": true
  },
  {
    "slug": "antigravity-hidden-models",
    "image": "./assets/antigravity-hidden-models/images/hidden-catalog-hero.avif",
    "date": "2026-10-29",
    "href": "./antigravity-hidden-models.html",
    "url": "./blog/posts/antigravity-hidden-models.html",
    "type": {
      "en": "AI infrastructure",
      "ru": "AI-инфраструктура"
    },
    "title": {
      "en": "Antigravity's Hidden Models",
      "ru": "Скрытые модели Antigravity"
    },
    "shortTitle": {
      "en": "Antigravity beyond the model picker",
      "ru": "Antigravity за пределами селектора"
    },
    "description": {
      "en": "Older Gemini models, Tab helpers and images: custom pipelines and the economics of Pro / Ultra in a short illustrated article.",
      "ru": "Старые Gemini, Tab-модели и изображения: собственные пайплайны и экономика Pro / Ultra в короткой статье с иллюстрациями."
    },
    "notificationId": "2026-10-29-antigravity-hidden-models",
    "notificationTitle": {
      "en": "New article: Antigravity's hidden models",
      "ru": "Новая статья: скрытые модели Antigravity"
    },
    "notificationText": {
      "en": "Native model discovery, specialist pipelines and observations about Pro / Ultra quota accounting.",
      "ru": "Нативный каталог моделей, специализированные пайплайны и наблюдения об учёте квот Pro / Ultra."
    },
    "notify": false
  },
  {
    "slug": "sonata-learning-report",
    "image": "./assets/sonata-learning-report/architecture-preview.jpg",
    "date": "2026-10-30",
    "href": "./sonata-learning-report.html",
    "url": "./blog/posts/sonata-learning-report.html",
    "type": {
      "en": "Research report",
      "ru": "Исследование"
    },
    "title": {
      "ru": "Sonata: нейросетевой движок с нуля на Free Pascal и CUDA",
      "en": "Sonata: A Neural Engine Built from Scratch in Free Pascal and CUDA"
    },
    "shortTitle": {
      "ru": "Sonata: собственный движок и модели",
      "en": "Sonata: our own engine and models"
    },
    "description": {
      "ru": "Собственный код нейросетевого движка, слоёв и обучения на Free Pascal/CUDA; модели обучены с нуля. Происхождение реализации и весов, результаты и проверки.",
      "en": "A neural engine, layers and training implemented from scratch in Free Pascal/CUDA, with self-trained models. Implementation and weight provenance, results and verification."
    },
    "notify": false
  },
  {
    "slug": "associative-rag-memory",
    "image": "./assets/associative-rag-memory/associative-memory-banner.png",
    "date": "2026-11-04",
    "href": "./associative-rag-memory.html",
    "url": "./blog/posts/associative-rag-memory.html",
    "type": {
      "ru": "Идея и практика",
      "en": "Idea and practice"
    },
    "title": {
      "ru": "Когда RAG начинает вспоминать",
      "en": "When RAG Starts Remembering"
    },
    "shortTitle": {
      "ru": "Когда RAG начинает вспоминать",
      "en": "When RAG starts remembering"
    },
    "description": {
      "ru": "Ассоциативная память поверх RAG: почему история обращений мешает точному поиску, но может сделать поведение ИИ более человечным.",
      "en": "Associative memory over RAG: why access history can hinder exact retrieval yet make AI behaviour more humanlike."
    },
    "notificationId": "2026-11-04-associative-rag-memory",
    "notificationTitle": {
      "ru": "Ассоциативная память поверх RAG",
      "en": "Associative memory over RAG"
    },
    "notificationText": {
      "ru": "Почему свободные ассоциации мешают точному поиску и интересны для личной памяти агента.",
      "en": "Why free associations hinder exact retrieval and offer possibilities for personal agent memory."
    },
    "notify": false
  },
  {
    "slug": "suno-beast",
    "image": "./assets/suno-beast/suno-beast-telegram.png",
    "date": "2026-11-04",
    "href": "./suno-beast.html",
    "url": "./blog/posts/suno-beast.html",
    "type": {
      "ru": "Проект",
      "en": "Project"
    },
    "title": {
      "ru": "Suno Beast: слушаешь трек, а он сохраняется",
      "en": "Suno Beast: Your First Listen Saves the Track"
    },
    "shortTitle": {
      "ru": "Suno Beast: слушаешь и сохраняешь",
      "en": "Suno Beast: listen and keep"
    },
    "description": {
      "ru": "Ограничения скачивания в Suno, привычка слушать музыку в своём плеере и идея сохранять новую генерацию во время первого прослушивания.",
      "en": "Suno download limits, the habit of listening in your own player, and the idea of saving a new generation during its first listen."
    },
    "notificationId": "2026-11-04-suno-beast",
    "notificationTitle": {
      "ru": "Suno Beast: слушаешь и сохраняешь",
      "en": "Suno Beast: listen and keep"
    },
    "notificationText": {
      "ru": "Личная музыкальная коллекция, сохранение во время прослушивания и права на сгенерированные песни.",
      "en": "A personal music collection, saving during playback, and rights to generated songs."
    },
    "notify": false
  },
  {
    "slug": "it-hiring-automation",
    "image": "./assets/it-hiring-automation/desk-cover.webp",
    "date": "2026-12-07",
    "href": "./it-hiring-automation.html",
    "url": "./blog/posts/it-hiring-automation.html",
    "type": {
      "ru": "Заметки",
      "en": "Essays"
    },
    "title": {
      "ru": "На отклик отвечает бот. В штат ищут суперсеньора",
      "en": "A Bot Answers Your Application. They're Hiring a Super-Senior"
    },
    "shortTitle": {
      "ru": "На отклик отвечает бот",
      "en": "A Bot Answers Your Application"
    },
    "description": {
      "ru": "Почему в IT требуют дипломы и глубокие знания, а после найма ждут результата со скоростью кодинг-агента, почти без времени на проверку.",
      "en": "Why tech hiring demands credentials and deep technical skills, then expects results at coding-agent speed with almost no time to verify them."
    },
    "notify": false
  },
  {
    "slug": "adlens",
    "image": "./assets/adlens/cover.jpg",
    "date": "2026-12-07",
    "href": "./adlens.html",
    "url": "./blog/posts/adlens.html",
    "type": {
      "ru": "Проекты",
      "en": "Projects"
    },
    "title": {
      "ru": "Убрать рекламу. Оставить страницу",
      "en": "Hide the Ads. Keep the Page Working"
    },
    "shortTitle": {
      "ru": "Как работает AdLens",
      "en": "How AdLens Works"
    },
    "description": {
      "ru": "Как из лени установить привычное расширение вырос AdLens, свой блокировщик рекламы для Chrome.",
      "en": "How being too lazy to reinstall my usual ad blocker led me to build AdLens for Chrome."
    },
    "notify": false
  },
  {
    "slug": "pocket-16bit",
    "date": "2026-12-10",
    "href": "./pocket-16bit.html",
    "url": "./blog/posts/pocket-16bit.html",
    "type": {
      "ru": "Проекты",
      "en": "Projects"
    },
    "title": {
      "ru": "Pocket 16-Bit: как 8-битный черновик превратился в 3D-приставку Sega в браузере",
      "en": "Pocket 16-Bit: How an 8-Bit Sketch Became a 3D Sega Handheld in the Browser"
    },
    "shortTitle": {
      "ru": "Pocket 16-Bit: 3D-приставка в браузере",
      "en": "Pocket 16-Bit in the browser"
    },
    "description": {
      "ru": "Как прототип под NES перерос в 6-кнопочную 3D-консоль Sega Mega Drive на Angular 21, Three.js, Blender и Genesis Plus GX в WebAssembly.",
      "en": "How an early NES prototype evolved into a 6-button 3D Sega Mega Drive handheld built with Angular 21, Three.js, Blender, and Genesis Plus GX in WebAssembly."
    },
    "image": "./assets/pocket-16bit/cover.jpg",
    "notify": false
  }

];

window.BLOG_SITE_NOTIFICATIONS = [
  {
    id: '2026-06-28-portfolio-updates',
    date: '2026-06-28',
    type: {
      en: 'Update',
      ru: 'Обновление'
    },
    title: {
      en: 'Living portfolio layer',
      ru: 'Живой слой портфолио'
    },
    text: {
      en: 'The landing now has a static notification center that remembers viewed updates.',
      ru: 'На лендинге появился статический центр уведомлений, который запоминает просмотренные обновления.'
    },
    url: '#top'
  }
];

if (typeof window.BLOG_BUILD_NOTIFICATIONS === 'function') {
  window.BLOG_BUILD_NOTIFICATIONS();
}
