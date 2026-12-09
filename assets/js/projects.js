/*
  Bilingual portfolio projects database.
  Translatable fields contain object format { en: "...", ru: "..." }.
  Non-translatable or identical fields remain simple strings.
*/

window.PORTFOLIO_PROJECTS = [
  {
    "title": "Agentic Circuit",
    "category": "AGENTIC",
    "status": {
      "en": "Active open-source agent runtime",
      "ru": "Активный open-source агентный runtime"
    },
    "summary": {
      "en": "An agent runtime with fast and parallel reasoning paths.",
      "ru": "Агентный runtime с двумя режимами рассуждения."
    },
    "description": {
      "en": [
        "Agentic Circuit accepts requests through an OpenAI-compatible API. A straightforward request can go directly to synthesis. For a more involved query, the router starts several analyses in parallel and combines their conclusions into one answer from a shared personality.",
        "Both paths use structured long-term memory scoped by user, workspace, project, and conversation. Retrieval combines text and vector search, with rules for which facts to keep and when to supersede them. The gateway supports provider fallback and can serve as the backend for OpenWebUI."
      ],
      "ru": [
        "Agentic Circuit принимает запросы через OpenAI-совместимый API. Простой запрос может сразу перейти к синтезу ответа. Для более сложного маршрутизатор запускает параллельный разбор с нескольких перспектив, а их выводы объединяются в один ответ от общего ядра личности.",
        "Оба маршрута используют долговременную память с изоляцией по пользователю, рабочему пространству, проекту и разговору. Поиск совмещает текстовое и векторное совпадение, а правила хранения определяют, какие факты сохранять и когда их пересматривать. Шлюз поддерживает резервных провайдеров и подключение OpenWebUI."
      ]
    },
    "proof": {
      "en": "Public repository, architecture diagrams, OpenAPI reference, tests, and live benchmark workflows",
      "ru": "Публичный репозиторий, архитектурные схемы, OpenAPI-документация, тесты и live benchmark workflows"
    },
    "stack": "TypeScript, Python, LangGraph, FastAPI, Qdrant, TEI, OpenWebUI, Docker",
    "image": "./assets/img/agentic_circuit.png",
    "landingUrl": "https://github.com/Lotargo/Agentic-Circuit",
    "repoUrl": "https://github.com/Lotargo/Agentic-Circuit"
  },
  {
    "title": "Sonata AI",
    "category": "AI",
    "status": {
      "en": "Research platform / public technical dossier",
      "ru": "Исследовательская платформа / публичное техническое досье"
    },
    "summary": {
      "en": "Research on a custom ML runtime in Pascal, assembly, and CUDA.",
      "ru": "Собственный ML-рантайм на Pascal и CUDA."
    },
    "description": {
      "en": [
        "Sonata is a research platform for tensor computation, automatic differentiation, and neural network training. Its runtime is written in Free Pascal, with selected CPU operations accelerated in x86-64 assembly and a CUDA C++ backend for GPU computation. The project implements the data layout, gradient graph, and hardware dispatch within the runtime.",
        "The public dossier documents individual subsystems, architectural decisions, and experimental results. It includes the hardware and conditions used for benchmarks, along with known limitations. The runtime source lives in a private repository."
      ],
      "ru": [
        "Sonata исследует низкоуровневую реализацию тензорных вычислений, автоматического дифференцирования и обучения нейросетей. Рантайм написан на Free Pascal, часть операций для CPU ускорена ассемблером x86-64, а вычисления на GPU выполняет бэкенд на CUDA C++. Движок сам управляет размещением данных, графом градиентов и запуском операций.",
        "Публичное техническое досье описывает отдельные подсистемы, принятые архитектурные решения и результаты экспериментов. Для бенчмарков указаны оборудование, условия измерений и известные ограничения. Исходный код движка хранится в закрытом репозитории."
      ]
    },
    "proof": {
      "en": "Technical dossier, notes, test results, and benchmarks",
      "ru": "Техническое досье, заметки, результаты тестов и бенчмарков"
    },
    "stack": {
      "en": "Free Pascal, x86-64 Assembly, CUDA C++, custom runtime",
      "ru": "Free Pascal, ассемблер x86-64, CUDA C++, собственный runtime"
    },
    "image": "./assets/img/sonata.png",
    "landingUrl": "https://lotargo.github.io/public_sonata_ai_landing/",
    "repoUrl": "https://github.com/Lotargo/public_sonata_ai_landing"
  },
  {
    "title": "memory_plugin",
    "category": "RAG",
    "status": {
      "en": "Open source / local tools for AI coding agents",
      "ru": "Open-source / локальные инструменты для AI coding agents"
    },
    "summary": {
      "en": "Long-term memory for coding agents through MCP.",
      "ru": "Долговременная память для coding agents через MCP."
    },
    "description": {
      "en": [
        "The plugin carries project conventions, decisions, and investigation notes across sessions in MCP-compatible coding clients. Short facts and working instructions live in a Notebook. Project context follows the Git repository across checkouts, with separate scopes for unrelated projects and global notes.",
        "A knowledge base uses text and vector search to retrieve details from notes, documents, and code, together with links to the source. A local web panel lets users review records, edit instructions, and manage sources and backups. Storage and embedding inference run locally by default."
      ],
      "ru": [
        "Плагин переносит договорённости по проекту, архитектурные решения и результаты расследований между сессиями в coding-клиентах с поддержкой MCP. Короткие факты и правила работы хранятся в Notebook. Контекст привязан к Git-репозиторию и доступен в его разных рабочих копиях, а глобальные записи и другие проекты изолированы.",
        "База знаний ищет по заметкам, документам и коду с помощью текстового и векторного поиска и возвращает ссылки на источники. В локальной веб-панели можно просматривать записи, править инструкции, управлять источниками и резервными копиями. Хранение и вычисление эмбеддингов по умолчанию выполняются локально."
      ]
    },
    "proof": {
      "en": "Live landing, npm package, public repository, documentation, and tests",
      "ru": "Рабочий лендинг, npm-пакет, публичный репозиторий, документация и тесты"
    },
    "stack": "Node.js, MCP, SQLite FTS5, local embeddings, Turso",
    "image": "./assets/img/memory_plugin.webp",
    "landingUrl": "https://lotargo.github.io/memory_plugin/",
    "repoUrl": "https://github.com/Lotargo/memory_plugin"
  },
  {
    "title": "3D Face Reconstruction",
    "category": "3D",
    "status": {
      "en": "R&D prototype / browser 3D demo",
      "ru": "R&D-прототип / браузерное 3D-демо"
    },
    "summary": {
      "en": "A 3D head asset reconstructed from smartphone photos.",
      "ru": "Трёхмерная модель головы из нескольких фотографий."
    },
    "description": {
      "en": [
        "This prototype explores how to produce a 3D head asset from one to three smartphone photographs. The pipeline combines DECA with a standalone FLAME2023 decoder. It covers head geometry, UV textures, and material masks, with diagnostics for the mesh and UV layout.",
        "A Three.js viewer displays the result in the browser so the geometry and texture can be inspected together. The asset can be exported as GLB, OBJ, or PLY. The research notes record the role of additional views and the limitations observed during reconstruction."
      ],
      "ru": [
        "Прототип исследует, как получить трёхмерный ассет головы по одной, двум или трём фотографиям со смартфона. Пайплайн объединяет реконструкцию через DECA и отдельный декодер FLAME2023. Он охватывает геометрию головы, UV-текстуру и маски материалов, а диагностика помогает проверить сетку и UV-развёртку.",
        "Результат можно открыть в Three.js-просмотрщике и оценить геометрию вместе с текстурой прямо в браузере. Для дальнейшей работы предусмотрен экспорт в GLB, OBJ и PLY. В исследовательских заметках описаны роль дополнительных ракурсов и ограничения, выявленные при реконструкции."
      ]
    },
    "proof": {
      "en": "Three.js demo, GLB/OBJ/PLY export, reconstruction pipeline, diagnostics, and research notes",
      "ru": "Three.js-демо, экспорт GLB/OBJ/PLY, pipeline реконструкции, диагностика и исследовательские заметки"
    },
    "stack": "Python, PyTorch, DECA, FLAME2023, Three.js, GLB/OBJ/PLY",
    "image": "./assets/img/3d_face_reconstruction.png",
    "landingUrl": "https://lotargo.github.io/3D_Face_Reconstruction/",
    "repoUrl": "https://github.com/Lotargo/3D_Face_Reconstruction"
  },
  {
    "title": "Nexus API Balancer",
    "category": "INFRA",
    "status": {
      "en": "Infrastructure project",
      "ru": "Инфраструктурный проект"
    },
    "summary": {
      "en": "One API for several AI providers.",
      "ru": "Один API для нескольких ИИ-провайдеров."
    },
    "description": {
      "en": [
        "This Rust gateway collects models from multiple AI providers in one registry and exposes them through an OpenAI-compatible API. A client gets a single model list, and the balancer chooses an eligible route using provider priorities and capabilities such as chat or speech transcription.",
        "The registry updates as providers change their model lists. Client isolation keeps access scoped, and latency logs help trace where a request went and which provider responded. The gateway groups model discovery, routing, and connection diagnostics in one service."
      ],
      "ru": [
        "Шлюз на Rust собирает модели нескольких ИИ-провайдеров в одном реестре и предоставляет их через OpenAI-совместимый API. Клиент получает общий список моделей, а балансировщик выбирает доступный маршрут с учётом приоритета провайдера и возможностей, например чата или распознавания речи.",
        "Реестр обновляется по мере изменения списков моделей у провайдеров. Изоляция клиентов ограничивает доступ, а журналы задержек помогают проследить, куда ушёл запрос и кто на него ответил. Обнаружение моделей, маршрутизация и диагностика соединений собраны в одном сервисе."
      ]
    },
    "proof": {
      "en": "Live landing, repository, and architecture documentation",
      "ru": "Рабочий лендинг, репозиторий и архитектурная документация"
    },
    "stack": "Rust, Tokio, Axum, SQLx, SQLite, JWT, Scalar",
    "image": "./assets/img/nexus.png",
    "landingUrl": "https://lotargo.github.io/Nexus_API_Balancer/",
    "repoUrl": "https://github.com/Lotargo/Nexus_API_Balancer"
  },
  {
    "title": "Academic Pipeline Engine",
    "category": "AGENTIC",
    "status": {
      "en": "Local agentic workspace",
      "ru": "Локальная агентная среда"
    },
    "summary": {
      "en": "Research and document production in a single workflow.",
      "ru": "От исследования до готового документа в одном процессе."
    },
    "description": {
      "en": [
        "This local workspace takes a document from a brief to a finished file. Before writing starts, the pipeline records the artifact type, audience, structure, and template requirements. OCR and web research can supply material for the draft, and the workspace keeps the history of the job.",
        "The workflow goes through planning, drafting, and review. A writer and reviewer work alongside rule-based quality checks, while the separate export stage renders and checks DOCX or PDF files. Earlier work can be continued or revised with its existing context."
      ],
      "ru": [
        "Локальная рабочая среда ведёт документ от задания до готового файла. Перед написанием пайплайн фиксирует тип работы, аудиторию, структуру и требования шаблона. При подготовке материалов можно подключить OCR и поиск в интернете, а история сохраняет ход работы по этапам.",
        "После плана и черновика идёт ревью. Пара Writer/Reviewer дополняется проверками по правилам, а отдельный этап экспорта собирает и проверяет DOCX или PDF. Предыдущую работу можно продолжить или переработать с учётом её контекста."
      ]
    },
    "proof": {
      "en": "Live landing, repository, and workflow documentation",
      "ru": "Рабочий лендинг, репозиторий и документация процессов"
    },
    "stack": "Python, FastAPI, Next.js, React, TypeScript, SQLite, Docker",
    "image": "./assets/img/academic_pipeline.png",
    "landingUrl": "https://lotargo.github.io/Academic-Pipeline-Engine/",
    "repoUrl": "https://github.com/Lotargo/Academic-Pipeline-Engine"
  },
  {
    "title": "CSS-Server",
    "category": "RUNTIME",
    "status": {
      "en": "Browser runtime experiment",
      "ru": "Эксперимент с браузерным runtime"
    },
    "summary": {
      "en": "An experiment in computing with the DOM and CSS.",
      "ru": "Эксперимент с вычислениями через HTML, DOM и CSS."
    },
    "description": {
      "en": [
        "CSS-Server explores what computation can happen inside a static page. The DOM holds task state, CSS rules classify and compute results, and JavaScript or Rust connect the evaluation layer to input and output.",
        "A calculator is the proof module. Its arithmetic, conversions, and graphing provide concrete cases for exercising the runtime. In the public demo, GitHub Pages serves the files and the browser executes the computation locally."
      ],
      "ru": [
        "CSS-Server исследует вычисления внутри статической страницы. DOM хранит состояние задачи, правила CSS вычисляют и классифицируют результаты, а JavaScript или Rust связывают вычислительный слой со вводом и выводом.",
        "Проверочный модуль проекта выполнен в виде калькулятора. Арифметика, преобразования и построение графиков дают конкретные задачи для проверки работы рантайма. В публичном демо GitHub Pages раздаёт файлы, а расчёты выполняются локально в браузере."
      ]
    },
    "proof": {
      "en": "Live demo, repository, and browser-runtime proof module",
      "ru": "Рабочее демо, репозиторий и proof-модуль браузерного runtime"
    },
    "stack": "Rust, Tauri, HTML, CSS, SCSS, JavaScript, SQLite",
    "image": "./assets/img/css_server.png",
    "landingUrl": "https://lotargo.github.io/css-server/",
    "repoUrl": "https://github.com/Lotargo/css-server"
  },
  {
    "title": "ComfyUI Meta Viewer",
    "category": "UI",
    "status": {
      "en": "Local tool",
      "ru": "Локальный инструмент"
    },
    "summary": {
      "en": "A local ComfyUI gallery with prompts and workflows.",
      "ru": "Локальная галерея ComfyUI с промптами и workflow."
    },
    "description": {
      "en": [
        "The viewer indexes image folders and reads the generation data embedded in each file. Alongside the picture, it shows the prompt, sampler settings, model and LoRA references, and the ComfyUI node graph that produced it.",
        "You can search the collection by filename or generation metadata, and organize the results with virtual albums, tags, and favorites over the original folders. Opening an asset gives you its visual result and workflow in the same view, which helps compare runs and revisit an earlier setup."
      ],
      "ru": [
        "Галерея индексирует папки с изображениями и читает параметры генерации из файлов. Рядом с картинкой можно увидеть промпт, настройки сэмплера, модель, LoRA и граф узлов ComfyUI, который использовался при генерации.",
        "По коллекции можно искать по имени файла и параметрам генерации, а результаты раскладывать по виртуальным альбомам, тегам и избранному поверх исходных папок. Изображение и его workflow доступны в одном окне, поэтому удобно сравнивать результаты и возвращаться к настройкам прежней генерации."
      ]
    },
    "proof": {
      "en": "Live landing, public repository, and gallery interface",
      "ru": "Рабочий лендинг, публичный репозиторий и интерфейс галереи"
    },
    "stack": "Python, Flask, SQLite, Pydantic, Pillow, Vanilla JS, Fuse.js",
    "image": "./assets/img/comfyui_meta_viewer.png",
    "landingUrl": "https://lotargo.github.io/ComfyUI-Meta-Viewer/",
    "repoUrl": "https://github.com/Lotargo/ComfyUI-Meta-Viewer"
  },
  {
    "title": "Necromancer",
    "category": "AI",
    "status": {
      "en": "Experimental application",
      "ru": "Экспериментальное приложение"
    },
    "summary": {
      "en": "A local AI chat styled as a retro terminal.",
      "ru": "Локальный ИИ-чат в интерфейсе ретро-терминала."
    },
    "description": {
      "en": [
        "Necromancer puts a CRT-style console and mechanical sound effects around a local AI chat. The web interface communicates with a Free Pascal backend, and PostgreSQL keeps conversations and sessions available when a user returns.",
        "A separate load balancer handles model providers. The chat can draw on search and retrieved context, and its interface supports several languages. The repository documents how the frontend, backend, database, and provider layer fit together."
      ],
      "ru": [
        "Necromancer оформляет локальный ИИ-чат как CRT-консоль с механическими звуками. Веб-интерфейс работает с бэкендом на Free Pascal, а PostgreSQL хранит историю и состояние сессий, чтобы к разговору можно было вернуться.",
        "Запросами к моделям управляет отдельный балансировщик провайдеров. В чате можно использовать поиск и контекст из RAG, а интерфейс поддерживает несколько языков. Документация репозитория показывает, как связаны веб-клиент, бэкенд, база и слой работы с моделями."
      ]
    },
    "proof": {
      "en": "Live landing, repository, and a fully stylized working interface",
      "ru": "Рабочий лендинг, репозиторий и полноценный стилизованный интерфейс"
    },
    "stack": "Free Pascal, PHP, Lua/LuaJIT, PostgreSQL, Docker, JavaScript, Canvas",
    "image": "./assets/img/necromancer.png",
    "landingUrl": "https://lotargo.github.io/Necromancer/",
    "repoUrl": "https://github.com/Lotargo/Necromancer"
  },
  {
    "title": "Verification Lab",
    "category": "VERIFY",
    "status": {
      "en": "Reproducibility lab",
      "ru": "Лаборатория воспроизводимости"
    },
    "summary": {
      "en": "Reproducible checks for RAG, math, and SAT.",
      "ru": "Воспроизводимые проверки для RAG, математики и SAT."
    },
    "description": {
      "en": [
        "Verification Lab collects independent experiments that each test a specific property. They cover analytical and numerical checks of a gravitational field, handling corrupted inputs in a retrieval pipeline, classifying singular states, and verifying SAT and 3-SAT results.",
        "Each experiment comes with executable code, dependencies, results, figures, and a report. A reader can rerun a single experiment, see the conditions of the check, and compare the result with the one in the report."
      ],
      "ru": [
        "Verification Lab собирает автономные эксперименты, каждый из которых проверяет конкретное свойство. Среди задач есть аналитическая и численная проверка гравитационного поля, обработка повреждённых входных данных в retrieval-pipeline, классификация сингулярных состояний и верификация результатов SAT и 3-SAT.",
        "Для каждого эксперимента собран пакет с исполняемым кодом, зависимостями, результатами, графиками и отчётом. Отдельную проверку можно повторить, сверить её условия и сопоставить полученный результат с отчётом."
      ]
    },
    "proof": {
      "en": "Repository, reports, and reproducibility packs",
      "ru": "Репозиторий, отчёты и пакеты для повторной проверки результатов"
    },
    "stack": {
      "en": "Python, symbolic checks, numerical verification, SAT/DPLL/CDCL",
      "ru": "Python, символьные проверки, численная верификация, SAT/DPLL/CDCL"
    },
    "image": "",
    "landingUrl": "https://github.com/Lotargo/verification-lab-1",
    "repoUrl": "https://github.com/Lotargo/verification-lab-1"
  },
  {
    "title": "Search Routers",
    "category": "RUNTIME",
    "status": {
      "en": "Proof of concept",
      "ru": "Proof of Concept"
    },
    "summary": {
      "en": "A two-stage LLM search router in Pascal and assembly.",
      "ru": "Поисковый роутер на Pascal и ассемблере."
    },
    "description": {
      "en": [
        "Search Routers takes a query through two routing decisions. The first selects a search strategy based on what the user is asking for. The second determines which sources should be searched. Both stages call a hosted model through the Groq API and consume structured responses.",
        "The repository compares implementations in Free Pascal and x86-64 assembly. It includes the decision criteria, defaults, and error handling so the scope of the experiment can be tested independently of a larger AI application."
      ],
      "ru": [
        "Search Routers проводит запрос через два этапа. Сначала выбирает стратегию поиска по задаче пользователя, затем определяет область источников. Оба этапа обращаются к модели через Groq API и разбирают структурированные ответы.",
        "В проекте можно сравнить реализации на Free Pascal и ассемблере x86-64. В репозитории описаны критерии выбора, значения по умолчанию и обработка ошибок. Эксперимент показывает, какой объём клиентской логики нужен для такого маршрута в низкоуровневом стеке."
      ]
    },
    "proof": {
      "en": "Repository, architecture description, and experimental implementation",
      "ru": "Репозиторий, описание архитектуры и экспериментальная реализация"
    },
    "stack": {
      "en": "Free Pascal, x86-64 Assembly, Groq API, curl/OpenSSL",
      "ru": "Free Pascal, ассемблер x86-64, Groq API, curl/OpenSSL"
    },
    "image": "",
    "landingUrl": "https://github.com/Lotargo/Search_Routers",
    "repoUrl": "https://github.com/Lotargo/Search_Routers"
  },
  {
    "title": "The Living Bunker",
    "category": "AGENTIC",
    "status": {
      "en": "Active prototype",
      "ru": "Активный прототип"
    },
    "summary": {
      "en": "A multi-agent sandbox with asymmetric information.",
      "ru": "Песочница агентов в общем мире."
    },
    "description": {
      "en": [
        "The Living Bunker places several agents in a shared world. Residents have their own roles and see different parts of what happens. Luna, an AI cat, notices details the others cannot see and can communicate only by meowing, so each resident has to interpret partial information.",
        "The visual interface exposes agent state, spatial context, and scenario events. A control console lets you run repeatable scenarios and observe how residents respond to one another as the world changes. The project uses this setup to study behavior in a small AI society."
      ],
      "ru": [
        "The Living Bunker помещает нескольких агентов в общий мир. У каждого жителя своя роль и свой доступ к происходящему. ИИ-кошка Луна замечает детали, скрытые от остальных, и общается только мяуканьем. Жителям приходится действовать и договариваться с опорой на неполную информацию.",
        "Визуальный интерфейс показывает состояние агентов, их окружение и события сценария. Через панель управления можно запускать повторяемые ситуации и наблюдать, как жители реагируют друг на друга и на изменения мира. Проект использует эту песочницу для исследования поведения небольшого общества ИИ-агентов."
      ]
    },
    "proof": {
      "en": "Repository, prototype description, and reproducible scenarios",
      "ru": "Репозиторий, описание прототипа и воспроизводимые сценарии"
    },
    "stack": "Python, Flask, TypeScript/JavaScript, Groq, Cerebras, Pillow, pytest",
    "image": "",
    "landingUrl": "https://github.com/Lotargo/The-Living-Bunker",
    "repoUrl": "https://github.com/Lotargo/The-Living-Bunker"
  }
];
