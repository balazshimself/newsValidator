const UNSUPPORTED_PREFIXES = [
  "chrome://",
  "chrome-extension://",
  "edge://",
  "about:",
  "https://chrome.google.com/webstore",
  "https://chromewebstore.google.com",
];

const els = {
  status: document.getElementById("status"),
  article: document.getElementById("article"),
  title: document.getElementById("title"),
  meta: document.getElementById("meta"),
  hero: document.getElementById("hero"),
  excerpt: document.getElementById("excerpt"),
  gallery: document.getElementById("gallery"),
  galleryItems: document.getElementById("gallery-items"),
  keywords: document.getElementById("keywords"),
  keywordChips: document.getElementById("keyword-chips"),
  keywordStatus: document.getElementById("keyword-status"),
  related: document.getElementById("related"),
  relatedList: document.getElementById("related-list"),
  relatedStatus: document.getElementById("related-status"),
  summary: document.getElementById("summary"),
  summaryText: document.getElementById("summary-text"),
  summaryStatus: document.getElementById("summary-status"),
  emotion: document.getElementById("emotion"),
  emotionTone: document.getElementById("emotion-tone"),
  emotionHarshnessFill: document.getElementById("emotion-harshness-fill"),
  emotionHarshnessLabel: document.getElementById("emotion-harshness-label"),
  emotionReason: document.getElementById("emotion-reason"),
  emotionExamples: document.getElementById("emotion-examples"),
  emotionStatus: document.getElementById("emotion-status"),
  trust: document.getElementById("trust"),
  trustScore: document.getElementById("trust-score"),
  trustSourceChip: document.getElementById("trust-source-chip"),
  trustFactualChip: document.getElementById("trust-factual-chip"),
  trustReasoning: document.getElementById("trust-reasoning"),
  trustSourceNotes: document.getElementById("trust-source-notes"),
  trustFactualNotes: document.getElementById("trust-factual-notes"),
  trustStatus: document.getElementById("trust-status"),
};

let currentTabId = null;
let currentRun = null;

const showStatus = (msg) => {
  els.status.textContent = msg;
  els.status.hidden = false;
  els.article.hidden = true;
};

const formatDate = (raw) => {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
};

const renderMeta = (result) => {
  const parts = [];
  if (result.byline) parts.push(result.byline);
  const date = formatDate(result.publishedDate);
  if (date) parts.push(date);
  if (result.siteName) parts.push(result.siteName);
  els.meta.textContent = "";
  parts.forEach((part, i) => {
    if (i > 0) {
      const sep = document.createElement("span");
      sep.className = "sep";
      sep.textContent = "·";
      els.meta.appendChild(sep);
    }
    els.meta.appendChild(document.createTextNode(part));
  });
  els.meta.hidden = parts.length === 0;
};

const renderGallery = (images) => {
  els.galleryItems.textContent = "";
  if (!images.length) {
    els.gallery.hidden = true;
    return;
  }
  for (const img of images) {
    const fig = document.createElement("figure");
    const el = document.createElement("img");
    el.src = img.src;
    el.alt = img.alt || "";
    el.loading = "lazy";
    fig.appendChild(el);
    if (img.alt) {
      const cap = document.createElement("figcaption");
      cap.textContent = img.alt;
      fig.appendChild(cap);
    }
    els.galleryItems.appendChild(fig);
  }
  els.gallery.hidden = false;
};

const renderChips = (keywords, entities) => {
  const entitySet = new Set((entities || []).map((e) => e.toLowerCase()));
  els.keywordChips.textContent = "";
  for (const kw of keywords) {
    const chip = document.createElement("span");
    chip.className = entitySet.has(kw.toLowerCase()) ? "chip entity" : "chip";
    chip.textContent = kw;
    els.keywordChips.appendChild(chip);
  }
};

const isLoadingMessage = (msg) => typeof msg === "string" && /…$/.test(msg.trim());

const setLoadingClass = (el, msg) => {
  if (isLoadingMessage(msg)) el.classList.add("loading");
  else el.classList.remove("loading");
};

const setKeywordStatus = (msg) => {
  els.keywordStatus.textContent = msg || "";
  els.keywordStatus.hidden = !msg;
  setLoadingClass(els.keywordStatus, msg);
};

const showKeywordsSection = () => {
  els.keywords.hidden = false;
};

const setRelatedStatus = (msg) => {
  els.relatedStatus.textContent = msg || "";
  els.relatedStatus.hidden = !msg;
  setLoadingClass(els.relatedStatus, msg);
};

const showRelatedSection = () => {
  els.related.hidden = false;
};

const renderRelated = (articles) => {
  els.relatedList.textContent = "";
  for (const a of articles) {
    const li = document.createElement("li");
    if (!a.image) li.classList.add("no-image");
    if (a.image) {
      const img = document.createElement("img");
      img.className = "thumb";
      img.src = a.image;
      img.alt = "";
      img.loading = "lazy";
      li.appendChild(img);
    }
    const main = document.createElement("div");
    const title = document.createElement("a");
    title.className = "r-title";
    title.href = a.url;
    title.target = "_blank";
    title.rel = "noopener noreferrer";
    title.textContent = a.title;
    main.appendChild(title);

    const metaParts = [a.source, formatDate(a.date)].filter(Boolean);
    if (metaParts.length) {
      const meta = document.createElement("div");
      meta.className = "r-meta";
      meta.textContent = metaParts.join(" · ");
      main.appendChild(meta);
    }

    if (a.body) {
      const body = document.createElement("div");
      body.className = "r-body";
      body.textContent = a.body;
      main.appendChild(body);
    }

    li.appendChild(main);
    els.relatedList.appendChild(li);
  }
};

const setSummaryStatus = (msg) => {
  els.summaryStatus.textContent = msg || "";
  els.summaryStatus.hidden = !msg;
  setLoadingClass(els.summaryStatus, msg);
};
const showSummarySection = () => {
  els.summary.hidden = false;
};
const renderSummary = (text) => {
  els.summaryText.textContent = text || "";
};

const setEmotionStatus = (msg) => {
  els.emotionStatus.textContent = msg || "";
  els.emotionStatus.hidden = !msg;
  setLoadingClass(els.emotionStatus, msg);
};
const showEmotionSection = () => {
  els.emotion.hidden = false;
};
const TONE_LABELS = {
  neutral: "Neutral",
  measured: "Measured",
  charged: "Charged",
  harsh: "Harsh",
  inflammatory: "Inflammatory",
};
const renderEmotion = ({ tone, harshness, reason, examples }) => {
  const t = tone || "neutral";
  els.emotionTone.className = `tone-badge tone-${t}`;
  els.emotionTone.textContent = TONE_LABELS[t] || t;
  const pct = Math.max(0, Math.min(10, harshness || 0)) * 10;
  els.emotionHarshnessFill.style.width = `${pct}%`;
  els.emotionHarshnessLabel.textContent = `${harshness || 0}/10`;
  els.emotionReason.textContent = reason || "";
  els.emotionExamples.textContent = "";
  for (const ex of examples || []) {
    const li = document.createElement("li");
    li.textContent = ex;
    els.emotionExamples.appendChild(li);
  }
};

const setTrustStatus = (msg) => {
  els.trustStatus.textContent = msg || "";
  els.trustStatus.hidden = !msg;
  setLoadingClass(els.trustStatus, msg);
};
const showTrustSection = () => {
  els.trust.hidden = false;
};
const scoreBandClass = (score) => {
  if (score >= 75) return "score-high";
  if (score >= 50) return "score-mid";
  return "score-low";
};
const CRED_LABELS = {
  high: "Source: high credibility",
  medium: "Source: medium credibility",
  low: "Source: low credibility",
  mixed: "Source: mixed credibility",
  unknown: "Source: unknown",
};
const BASIS_LABELS = {
  "well-sourced": "Well-sourced",
  mixed: "Mixed sourcing",
  opinion: "Opinion",
  unsupported: "Unsupported claims",
};
const renderTrust = ({ score, source, factual, reasoning }) => {
  els.trustScore.className = `score-circle ${scoreBandClass(score)}`;
  els.trustScore.textContent = String(score);
  const cred = (source && source.credibility) || "unknown";
  els.trustSourceChip.className = `chip cred-${cred}`;
  els.trustSourceChip.textContent = CRED_LABELS[cred] || cred;
  const basis = (factual && factual.basis) || "mixed";
  els.trustFactualChip.className = `chip basis-${basis}`;
  els.trustFactualChip.textContent = BASIS_LABELS[basis] || basis;
  els.trustReasoning.textContent = reasoning || "";
  els.trustSourceNotes.textContent = (source && source.notes) || "";
  els.trustFactualNotes.textContent = (factual && factual.notes) || "";
};

const resetEnrichmentUI = () => {
  els.keywords.hidden = true;
  els.keywordChips.textContent = "";
  setKeywordStatus("");
  els.related.hidden = true;
  els.relatedList.textContent = "";
  setRelatedStatus("");
  els.summary.hidden = true;
  els.summaryText.textContent = "";
  setSummaryStatus("");
  els.emotion.hidden = true;
  els.emotionTone.className = "tone-badge";
  els.emotionTone.textContent = "";
  els.emotionHarshnessFill.style.width = "0%";
  els.emotionHarshnessLabel.textContent = "";
  els.emotionReason.textContent = "";
  els.emotionExamples.textContent = "";
  setEmotionStatus("");
  els.trust.hidden = true;
  els.trustScore.className = "score-circle";
  els.trustScore.textContent = "";
  els.trustSourceChip.className = "chip";
  els.trustSourceChip.textContent = "";
  els.trustFactualChip.className = "chip";
  els.trustFactualChip.textContent = "";
  els.trustReasoning.textContent = "";
  els.trustSourceNotes.textContent = "";
  els.trustFactualNotes.textContent = "";
  setTrustStatus("");
};

const render = (result) => {
  if (!result) {
    showStatus("Extractor returned no result. Open DevTools on the side panel to inspect.");
    return;
  }
  if (!result.ok) {
    const diag = [
      `url: ${result.url || "(unknown)"}`,
      `title: ${result.title ? "yes" : "no"}`,
      `paragraphs: ${(result.bodyParagraphs || []).length}`,
      result.readabilityError ? `readability error: ${result.readabilityError}` : null,
    ].filter(Boolean).join(" · ");
    showStatus(`Couldn't extract article content. ${diag}`);
    console.warn("[news-extractor] extraction returned ok:false", result);
    return;
  }
  els.title.textContent = result.title || "Untitled";
  renderMeta(result);
  if (result.heroImage) {
    els.hero.src = result.heroImage;
    els.hero.hidden = false;
  } else {
    els.hero.removeAttribute("src");
    els.hero.hidden = true;
  }
  if (result.excerpt) {
    els.excerpt.textContent = result.excerpt;
    els.excerpt.hidden = false;
  } else {
    els.excerpt.hidden = true;
  }
  renderGallery(result.bodyImages || []);
  els.status.hidden = true;
  els.article.hidden = false;
};

const runKeywordsAndRelated = async (article, tabUrl, signal) => {
  const cfg = globalThis.NV_CONFIG || {};
  showKeywordsSection();
  setKeywordStatus("Generating keywords…");

  let kw;
  try {
    kw = await globalThis.NV.generateKeywords(
      {
        title: article.title,
        excerpt: article.excerpt,
        bodyParagraphs: article.bodyParagraphs,
        lang: article.lang,
      },
      { signal }
    );
  } catch (err) {
    if (err && err.name === "AbortError") return;
    setKeywordStatus(`Keyword error: ${err.message || err}`);
    return;
  }
  if (signal.aborted) return;

  if (kw.error) {
    setKeywordStatus(kw.error);
    return;
  }
  if (!kw.keywords.length) {
    setKeywordStatus("Not enough content to generate keywords.");
    return;
  }
  renderChips(kw.keywords, kw.entities);
  setKeywordStatus("");

  if (!cfg.NEWSAPI_AI_KEY) {
    showRelatedSection();
    setRelatedStatus("Add NEWSAPI_AI_KEY to config.local.js to see related articles.");
    return;
  }

  showRelatedSection();
  setRelatedStatus("Finding related articles…");

  let excludeHost = null;
  try {
    excludeHost = tabUrl ? new URL(tabUrl).hostname : null;
  } catch {}

  let related;
  try {
    related = await globalThis.NV.searchArticles(
      { keywords: kw.keywords, lang: article.lang, excludeHost },
      { signal }
    );
  } catch (err) {
    if (err && err.name === "AbortError") return;
    setRelatedStatus(`newsapi.ai error: ${err.message || err}`);
    return;
  }
  if (signal.aborted) return;

  if (related.error) {
    setRelatedStatus(related.error);
    return;
  }
  if (!related.articles.length) {
    setRelatedStatus("No related articles found.");
    return;
  }
  renderRelated(related.articles);
  if (related.query) {
    const q = related.query;
    const opLabel = q.operator === "and" ? "AND" : "OR";
    setRelatedStatus(`Search: ${q.keywords.join(` ${opLabel} `)}`);
  } else {
    setRelatedStatus("");
  }
};

const runArticleAnalysis = async (article, signal) => {
  showSummarySection();
  setSummaryStatus("Summarizing…");
  showEmotionSection();
  setEmotionStatus("Analyzing tone…");

  let res;
  try {
    res = await globalThis.NV.analyzeArticle(article, { signal });
  } catch (err) {
    if (err && err.name === "AbortError") return;
    setSummaryStatus(`Analysis error: ${err.message || err}`);
    setEmotionStatus("");
    return;
  }
  if (signal.aborted) return;

  if (res.error) {
    setSummaryStatus(res.error);
    setEmotionStatus(res.error);
    return;
  }
  if (res.summary) {
    renderSummary(res.summary);
    setSummaryStatus("");
  } else {
    setSummaryStatus("No summary returned.");
  }
  if (res.emotion) {
    renderEmotion(res.emotion);
    setEmotionStatus("");
  } else {
    setEmotionStatus("No tone assessment returned.");
  }
};

const runTrustAnalysis = async (article, signal) => {
  showTrustSection();
  setTrustStatus("Checking sources on the web…");

  let res;
  try {
    res = await globalThis.NV.analyzeTrust(article, { signal });
  } catch (err) {
    if (err && err.name === "AbortError") return;
    setTrustStatus(`Trust error: ${err.message || err}`);
    return;
  }
  if (signal.aborted) return;

  if (res.error) {
    setTrustStatus(res.error);
    return;
  }
  renderTrust(res);
  setTrustStatus("");
};

const enrich = async (article, tabUrl, signal) => {
  const cfg = globalThis.NV_CONFIG || {};

  if (!cfg.CLAUDE_API_KEY) {
    const msg = "Add CLAUDE_API_KEY to config.local.js to enable AI analysis.";
    showKeywordsSection();
    setKeywordStatus(msg);
    showSummarySection();
    setSummaryStatus(msg);
    showEmotionSection();
    setEmotionStatus(msg);
    showTrustSection();
    setTrustStatus(msg);
    return;
  }

  await Promise.allSettled([
    runKeywordsAndRelated(article, tabUrl, signal),
    runArticleAnalysis(article, signal),
    runTrustAnalysis(article, signal),
  ]);
};

const isUnsupported = (url) => {
  if (!url) return false;
  if (UNSUPPORTED_PREFIXES.some((p) => url.startsWith(p))) return true;
  if (/\.pdf(\?|#|$)/i.test(url)) return true;
  return false;
};

const getActiveTab = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
};

const extractFor = async (tab) => {
  if (currentRun) {
    currentRun.abort();
    currentRun = null;
  }
  resetEnrichmentUI();

  if (!tab || !tab.id) {
    showStatus("No active tab.");
    return;
  }
  if (isUnsupported(tab.url)) {
    showStatus(`This page isn't supported for article extraction (${tab.url}).`);
    return;
  }

  const controller = new AbortController();
  currentRun = controller;
  const { signal } = controller;

  showStatus(`Extracting article… (${tab.url || "unknown URL"})`);
  let stage = "inject-readability";
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["lib/Readability.js"],
    });
    if (signal.aborted) return;
    stage = "inject-extractor";
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content-extractor.js"],
    });
    if (signal.aborted) return;
    stage = "read-result";
    const frameResult = results && results[0];
    if (!frameResult) {
      showStatus("Extractor injected but returned no frame result.");
      return;
    }
    const result = frameResult.result;
    render(result);
    if (result && result.ok) {
      await enrich(result, tab.url, signal);
    }
  } catch (err) {
    if (err && err.name === "AbortError") return;
    console.error(`[news-extractor] failed at stage=${stage}`, err);
    showStatus(`Injection failed at ${stage}: ${err && err.message ? err.message : String(err)}`);
  } finally {
    if (currentRun === controller) currentRun = null;
  }
};

const refresh = async () => {
  const tab = await getActiveTab();
  currentTabId = tab ? tab.id : null;
  await extractFor(tab);
};

chrome.tabs.onActivated.addListener(({ tabId }) => {
  currentTabId = tabId;
  chrome.tabs.get(tabId, (tab) => {
    if (chrome.runtime.lastError) return;
    extractFor(tab);
  });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (tabId !== currentTabId) return;
  if (changeInfo.status !== "complete") return;
  extractFor(tab);
});

refresh();
