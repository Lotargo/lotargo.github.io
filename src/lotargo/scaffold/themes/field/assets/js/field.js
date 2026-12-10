
(() => {
  const page = document.documentElement;
  const namespace = page.dataset.site;
  const supported = new Set(["ru", "en"]);
  const colors = new Set(["light", "dark"]);
  const labels = {
    navigation: { ru: "Навигация", en: "Site navigation" },
    language: { ru: "Язык", en: "Language" },
    theme: { ru: "Сменить тему", en: "Change theme" },
    "entry-nav": { ru: "Другие записи", en: "Other entries" }
  };

  function read(key) {
    try { return localStorage.getItem(namespace + "-" + key); }
    catch { return null; }
  }

  function remember(key, value) {
    try { localStorage.setItem(namespace + "-" + key, value); }
    catch { /* The current page still reflects the choice. */ }
  }

  function setLanguage(language) {
    page.dataset.language = language;
    page.lang = language;
    document.title = language === "ru" ? page.dataset.titleRu : page.dataset.titleEn;
    for (const button of document.querySelectorAll("[data-language-choice]")) {
      button.setAttribute("aria-pressed", String(button.dataset.languageChoice === language));
    }
    for (const element of document.querySelectorAll("[data-i18n-label]")) {
      const label = labels[element.dataset.i18nLabel];
      if (label) element.setAttribute("aria-label", label[language]);
    }
    for (const image of document.querySelectorAll("img[data-alt-ru]")) {
      image.alt = language === "ru" ? image.dataset.altRu : image.dataset.altEn;
    }
  }

  const fromUrl = new URLSearchParams(location.search).get("lang");
  const savedLanguage = read("lang");
  page.dataset.language = supported.has(fromUrl) ? fromUrl :
    supported.has(savedLanguage) ? savedLanguage : page.lang;
  page.lang = page.dataset.language;
  if (supported.has(fromUrl)) remember("lang", fromUrl);
  const savedColor = read("theme");
  if (colors.has(savedColor)) page.dataset.color = savedColor;

  document.addEventListener("DOMContentLoaded", () => {
    page.dataset.interactive = "true";
    setLanguage(page.dataset.language);
    const toggle = document.querySelector("[data-color-toggle]");
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(page.dataset.color === "dark"));
      toggle.addEventListener("click", () => {
        const color = page.dataset.color === "dark" ? "light" : "dark";
        page.dataset.color = color;
        toggle.setAttribute("aria-pressed", String(color === "dark"));
        remember("theme", color);
      });
    }
    for (const button of document.querySelectorAll("[data-language-choice]")) {
      button.addEventListener("click", () => {
        const language = button.dataset.languageChoice;
        const url = new URL(location.href);
        url.searchParams.set("lang", language);
        history.replaceState(null, "", url);
        remember("lang", language);
        setLanguage(language);
      });
    }
    const filters = Array.from(document.querySelectorAll("[data-filter]"));
    for (const filter of filters) {
      filter.addEventListener("click", () => {
        const category = filter.dataset.filter;
        for (const item of filters) item.setAttribute("aria-pressed", String(item === filter));
        for (const collection of document.querySelectorAll("[data-category]")) {
          collection.hidden = category !== "all" && collection.dataset.category !== category;
        }
      });
    }
  });
})();
