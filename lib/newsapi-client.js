(() => {
  const ENDPOINT = "https://eventregistry.org/api/v1/article/getArticles";

  const SOURCE_URIS = [
    "telex.hu",
    "index.hu",
    "24.hu",
    "origo.hu",
    "444.hu",
    "hvg.hu",
    "blikk.hu",
    "rtl.hu",
    "portfolio.hu",
    "nepszava.hu",
    "magyarnemzet.hu",
    "borsonline.hu",
    "mandiner.hu",
    "pestisracok.hu",
    "168.hu",
    "atlatszo.hu",
    "g7.hu",
    "hirado.hu",
    "merce.hu",
  ];

  const LANG_MAP = {
    en: "eng", hu: "hun", de: "deu", fr: "fra", es: "spa", it: "ita",
    pt: "por", nl: "nld", sv: "swe", da: "dan", no: "nor", fi: "fin",
    pl: "pol", cs: "ces", sk: "slk", ro: "ron", bg: "bul", hr: "hrv",
    sr: "srp", tr: "tur", ru: "rus", uk: "ukr", ar: "ara", he: "heb",
    zh: "zho", ja: "jpn", ko: "kor",
  };

  const normLang = (raw) => {
    if (!raw) return null;
    const head = String(raw).toLowerCase().split("-")[0];
    if (LANG_MAP[head]) return LANG_MAP[head];
    if (head.length === 3) return head;
    return null;
  };

  const hostOf = (url) => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return null;
    }
  };

  const normalizeArticle = (raw) => ({
    title: raw.title || "",
    url: raw.url || "",
    source: (raw.source && raw.source.title) || hostOf(raw.url) || "",
    date: raw.date || raw.dateTime || null,
    body: raw.body || "",
    image: raw.image || null,
    lang: raw.lang || null,
  });

  const runQuery = async (apiKey, { keyword, keywordOper, lang }, signal) => {
    const body = {
      apiKey,
      keyword,
      keywordOper,
      keywordSearchMode: "exact",
      sourceUri: SOURCE_URIS,
      articlesCount: 20,
      articlesSortBy: "date",
      resultType: "articles",
      articleBodyLen: 300,
      includeArticleImage: true,
      dataType: ["news"],
    };
    if (lang) body.lang = [lang];

    const res = await fetch(ENDPOINT, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      return { error: `newsapi.ai HTTP ${res.status}`, results: [] };
    }
    if (payload && payload.error) {
      return { error: `newsapi.ai: ${payload.error}`, results: [] };
    }
    return {
      results: (payload && payload.articles && payload.articles.results) || [],
    };
  };

  const searchArticles = async (
    { keywords, lang, excludeHost } = {},
    { signal } = {}
  ) => {
    const apiKey = globalThis.NV_CONFIG && globalThis.NV_CONFIG.NEWSAPI_AI_KEY;
    if (!apiKey) {
      return { articles: [], error: "NEWSAPI_AI_KEY missing in config.local.js" };
    }
    const kwList = Array.isArray(keywords) ? keywords.filter(Boolean) : [];
    if (!kwList.length) {
      return { articles: [], error: "No keywords to search." };
    }
    const mapped = normLang(lang);

    // Claude returns entities ordered most-distinctive first. Start strict
    // (top-4 all-AND) and loosen by dropping the least distinctive one at a
    // time, stopping at the first stage that returns results.
    const stages = [];
    for (let n = Math.min(4, kwList.length); n >= 2; n--) {
      stages.push({
        label: `top${n}-and`,
        keyword: kwList.slice(0, n),
        keywordOper: "and",
      });
    }
    stages.push({
      label: "top1",
      keyword: [kwList[0]],
      keywordOper: "and",
    });
    if (kwList.length >= 2) {
      stages.push({
        label: "top6-or",
        keyword: kwList.slice(0, 6),
        keywordOper: "or",
      });
    }

    let lastError = null;
    let chosenStage = null;
    let rawResults = [];
    try {
      for (const stage of stages) {
        const r = await runQuery(
          apiKey,
          { keyword: stage.keyword, keywordOper: stage.keywordOper, lang: mapped },
          signal
        );
        if (r.error) {
          lastError = r.error;
          continue;
        }
        if (r.results.length > 0) {
          chosenStage = stage;
          rawResults = r.results;
          break;
        }
      }
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      return { articles: [], error: `Network error: ${err.message || err}` };
    }

    if (!chosenStage) {
      return {
        articles: [],
        error: lastError || "No related articles found for any query.",
      };
    }

    const exclude = excludeHost ? excludeHost.replace(/^www\./, "") : null;
    const dateValue = (a) => {
      const d = new Date(a.date || 0);
      return Number.isNaN(d.getTime()) ? 0 : d.getTime();
    };
    const articles = rawResults
      .map(normalizeArticle)
      .filter((a) => a.url && a.title)
      .filter((a) => {
        if (!exclude) return true;
        const h = hostOf(a.url);
        return h !== exclude;
      })
      .sort((a, b) => dateValue(b) - dateValue(a))
      .slice(0, 10);

    return {
      articles,
      query: {
        stage: chosenStage.label,
        keywords: chosenStage.keyword,
        operator: chosenStage.keywordOper,
      },
    };
  };

  globalThis.NV = globalThis.NV || {};
  globalThis.NV.searchArticles = searchArticles;
})();
