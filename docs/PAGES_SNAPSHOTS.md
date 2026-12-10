# Pages: первый показ счётчиков из снимка

Дата: 2026-11-14.

## Поведение

Firestore остаётся основным хранилищем. Workflow `deploy-pages.yml` получает общие
счётчики и подготавливает `.pages-source/.pages-build/` из сборки движка. Числа входят в HTML
статей и футера. Данные для карточек добавляются к опубликованному
`firebase-config.js`, который уже загружается до создания карточек. Дополнительного
ожидания JSON или SDK Firebase для первого показа нет.

Браузер выбирает более новые значения между снимком публикации и своим кэшем,
затем получает подтверждённые обновления Firestore. Реализация гостевых лайков,
комментариев, модерации и App Check описана в [FIREBASE_ENGAGEMENT.md](FIREBASE_ENGAGEMENT.md).

Снимок и готовый сайт не коммитятся. Исходные HTML, Markdown и JS не переписываются
сборкой. `.pages-build/` исключён из Git. Опубликованный JSON доступен по адресу
`/assets/data/engagement-snapshot.json`; он содержит только `version`, `projectId`,
`capturedAt`, а также `views`/`likes` и необязательную карту общих чисел `reactions`
для известных `slug` и `_site`. В карту входят только разрешённые типы эмодзи;
выбор конкретного читателя и UID в снимок не попадают. Старая схема без карты
поддерживается как сердечки. Замена эмодзи при прежнем общем итоге также считается
изменением снимка и приводит к публикации.

## Расписание и отказоустойчивость

- Проверка запускается каждый час на 17-й минуте, при изменениях сайта, вручную
  и после успешного workflow `Import article bundles`.
- Запуск по расписанию пропускает деплой, когда совпадают публичное содержимое,
  версия сборщика и значения счётчиков. Хеши содержимого и сборщика доступны
  в `/assets/data/page-release.json`.
- При недоступном Firestore используется предыдущий полный опубликованный снимок.
  Если полного снимка нет, сборка завершается ошибкой и не заменяет работающий сайт.
- Неизвестные счётчики не подменяются нулями. Ноль допустим только после настоящего
  ответа `404` для статьи при существующем общем счётчике сайта.
- После успешного переноса сайта в Pages служебный архив текущей сборки удаляется.
  При ошибке деплоя архив доступен для диагностики до истечения одного дня.
- Планировщик GitHub может задерживать запуски и отключает расписание публичного
  репозитория после 60 дней отсутствия активности. Существующая публикация остаётся.

На один полный экспорт приходится по одному чтению для каждой опубликованной
статьи и одно чтение для `_site`. Повторные попытки и посетительские запросы считаются отдельно.
Снимок не является резервной копией комментариев или всей базы.

## Доступ Google Cloud

Секретный JSON-ключ сервисного аккаунта не создаётся. GitHub Actions получает
OAuth-токен на 600 секунд через Workload Identity Federation.

Параметры настройки:

| Объект | Значение |
| --- | --- |
| Проект | `lotargo-blog`, номер `836385969318` |
| Сервисный аккаунт | `pages-stats-reader@lotargo-blog.iam.gserviceaccount.com` |
| Пользовательская роль | `projects/lotargo-blog/roles/pagesStatsSnapshotReader` |
| Единственное разрешение роли | `datastore.entities.get` |
| Пул / провайдер | `github-pages` / `github` |
| Issuer | `https://token.actions.githubusercontent.com` |
| Repository ID / Owner ID | `1275706548` / `184685247` |
| Разрешённая ветка | `refs/heads/main` |
| Разрешённый workflow | `Lotargo/lotargo.github.io/.github/workflows/deploy-pages.yml@refs/heads/main` |

Роль описана в `tools/firebase/pages-reader-role.yaml`. Она не разрешает списки,
создание, изменение или удаление документов. IAM не ограничивает это разрешение
одной коллекцией: аккаунт технически может прочитать другой документ базы по
известному ID. Поэтому доверие ограничено указанным репозиторием, владельцем,
веткой и workflow; экспортёр запрашивает только `siteStats/<известный ID>`.
Выходная схема проверяется до публикации и не принимает дополнительные поля.

На сервисный аккаунт выдаётся `roles/iam.workloadIdentityUser` только principalSet
указанного пула с `attribute.repository_id/1275706548`. Не выдаются Owner, Editor,
Firebase Admin или разрешения на запись базы. Биллинг и Blaze не подключаются.

Ожидаемые repository variables, не секреты:

```text
FIREBASE_PAGES_SERVICE_ACCOUNT=pages-stats-reader@lotargo-blog.iam.gserviceaccount.com
FIREBASE_PAGES_WIF_PROVIDER=projects/836385969318/locations/global/workloadIdentityPools/github-pages/providers/github
```

После подготовки identity и переменных источник Pages переключается с ветки
`main:/` на GitHub Actions. Первый запуск должен успешно получить снимок из
рабочей базы; следующий запуск по расписанию может пропустить неизменившийся деплой.

## Состав публикации

Разрешены только `assets/`, `blog/`, `index.html` и необязательные `404.html`, `CNAME`,
`robots.txt`, `sitemap.xml`, `.nojekyll`. Служебные каталоги, IAM-конфигурация,
workflow, тесты, файлы учётных данных и локальные документы в артефакт не входят.
Символические ссылки, скрытые служебные файлы и материал приватных ключей приводят
к отказу сборки. Версии конфигурации, стартового интерфейса и основного JS в ссылках
HTML определяются содержимым, чтобы старый HTTP-кэш не затёр новый снимок.

## Проверка

```powershell
npm --prefix tools/firebase test
python -B -m unittest discover -s tests
```

Локальную сборку с явно заданными тестовыми числами можно создать командой
`node tools/firebase/scripts/build-pages.mjs --snapshot-file <путь-к-тестовому-JSON>`.
Эта опция не используется production workflow. Полная проверка должна подтвердить
числа без браузерного кэша и без доступного Firebase, сохранение real-time,
отсутствие закрытых полей в JSON/артефакте и удаление архива после деплоя.

Источники: [Pages custom workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages),
[GitHub OIDC → Google Cloud](https://github.com/google-github-actions/auth),
[разрешения Firestore](https://docs.cloud.google.com/firestore/native/docs/security/iam),
[расписание Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).
