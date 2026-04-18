(() => {
  const ARTICLE_TYPES = new Set(["Article", "NewsArticle", "BlogPosting"]);
  const MIN_TEXT_LENGTH = 200;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const toAbs = (url) => {
    if (!url || typeof url !== "string") return null;
    try {
      return new URL(url, location.href).href;
    } catch {
      return null;
    }
  };

  const getMeta = (selector) => {
    const el = document.querySelector(selector);
    return el ? (el.getAttribute("content") || "").trim() || null : null;
  };

  const readOpenGraph = () => ({
    title: getMeta('meta[property="og:title"]'),
    description: getMeta('meta[property="og:description"]'),
    image: toAbs(getMeta('meta[property="og:image"]')),
    publishedTime: getMeta('meta[property="article:published_time"]'),
    author:
      getMeta('meta[name="author"]') ||
      getMeta('meta[property="article:author"]'),
    siteName: getMeta('meta[property="og:site_name"]'),
  });

  const pickImageUrl = (img) => {
    if (!img) return null;
    if (typeof img === "string") return img;
    if (Array.isArray(img)) return pickImageUrl(img[0]);
    if (typeof img === "object") return img.url || img["@id"] || null;
    return null;
  };

  const pickAuthorName = (author) => {
    if (!author) return null;
    if (typeof author === "string") return author;
    if (Array.isArray(author)) {
      return author.map(pickAuthorName).filter(Boolean).join(", ") || null;
    }
    if (typeof author === "object") return author.name || null;
    return null;
  };

  const readJsonLd = () => {
    const out = {};
    const scripts = document.querySelectorAll(
      'script[type="application/ld+json"]'
    );
    for (const script of scripts) {
      let parsed;
      try {
        parsed = JSON.parse(script.textContent);
      } catch {
        continue;
      }
      const nodes = [];
      const visit = (node) => {
        if (!node || typeof node !== "object") return;
        if (Array.isArray(node)) {
          node.forEach(visit);
          return;
        }
        if (node["@graph"]) visit(node["@graph"]);
        nodes.push(node);
      };
      visit(parsed);
      for (const node of nodes) {
        const type = node["@type"];
        const types = Array.isArray(type) ? type : [type];
        if (!types.some((t) => ARTICLE_TYPES.has(t))) continue;
        out.title = out.title || node.headline || null;
        out.author = out.author || pickAuthorName(node.author);
        out.publishedTime = out.publishedTime || node.datePublished || null;
        out.image = out.image || toAbs(pickImageUrl(node.image));
        if (out.title && out.image && out.author && out.publishedTime) break;
      }
    }
    return out;
  };

  const largestSrcsetCandidate = (srcset) => {
    if (!srcset) return null;
    const candidates = srcset
      .split(",")
      .map((part) => {
        const [url, desc] = part.trim().split(/\s+/);
        if (!url) return null;
        let weight = 0;
        if (desc) {
          const m = desc.match(/^(\d+(?:\.\d+)?)(w|x)$/);
          if (m) weight = parseFloat(m[1]);
        }
        return { url, weight };
      })
      .filter(Boolean);
    if (!candidates.length) return null;
    candidates.sort((a, b) => b.weight - a.weight);
    return candidates[0].url;
  };

  const resolveImgUrl = (el) => {
    const direct =
      el.currentSrc ||
      el.getAttribute("src") ||
      largestSrcsetCandidate(el.getAttribute("srcset")) ||
      el.getAttribute("data-src") ||
      el.getAttribute("data-lazy-src") ||
      el.getAttribute("data-original");
    return direct || null;
  };

  const isJunkImage = (url, width, height) => {
    if (!url) return true;
    if (width > 0 && width <= 2) return true;
    if (height > 0 && height <= 2) return true;
    if (url.startsWith("data:") && url.length < 1024) return true;
    return false;
  };

  const collectBodyImages = (contentHtml) => {
    if (!contentHtml) return [];
    const doc = new DOMParser().parseFromString(contentHtml, "text/html");
    const seen = new Set();
    const out = [];

    const push = (rawUrl, alt, width, height) => {
      const abs = toAbs(rawUrl);
      if (!abs || seen.has(abs)) return;
      if (isJunkImage(abs, width, height)) return;
      seen.add(abs);
      out.push({
        src: abs,
        alt: alt || "",
        width: width || null,
        height: height || null,
      });
    };

    for (const picture of doc.querySelectorAll("picture")) {
      const img = picture.querySelector("img");
      const alt = img ? img.getAttribute("alt") || "" : "";
      const w = img ? parseInt(img.getAttribute("width"), 10) || 0 : 0;
      const h = img ? parseInt(img.getAttribute("height"), 10) || 0 : 0;
      for (const source of picture.querySelectorAll("source")) {
        push(
          largestSrcsetCandidate(source.getAttribute("srcset")),
          alt,
          w,
          h
        );
      }
      if (img) push(resolveImgUrl(img), alt, w, h);
    }

    for (const img of doc.querySelectorAll("img")) {
      if (img.closest("picture")) continue;
      const w = parseInt(img.getAttribute("width"), 10) || 0;
      const h = parseInt(img.getAttribute("height"), 10) || 0;
      push(resolveImgUrl(img), img.getAttribute("alt") || "", w, h);
    }

    return out;
  };

  const collectBodyParagraphs = (contentHtml) => {
    if (!contentHtml) return [];
    const doc = new DOMParser().parseFromString(contentHtml, "text/html");
    const blocks = doc.querySelectorAll("p, h2, h3, h4, li, blockquote");
    const out = [];
    for (const el of blocks) {
      const text = (el.textContent || "").trim();
      if (text) out.push(text);
    }
    return out;
  };

  const firstContentImage = (contentHtml) => {
    if (!contentHtml) return null;
    const doc = new DOMParser().parseFromString(contentHtml, "text/html");
    const img = doc.querySelector("img");
    if (!img) return null;
    return toAbs(resolveImgUrl(img));
  };

  const diagnostics = { readabilityError: null, readabilityLoaded: false };

  const runReadability = () => {
    if (typeof Readability !== "function") {
      diagnostics.readabilityError = "Readability global not found";
      return null;
    }
    diagnostics.readabilityLoaded = true;
    try {
      const clone = document.cloneNode(true);
      return new Readability(clone).parse();
    } catch (err) {
      diagnostics.readabilityError = (err && err.message) || String(err);
      return null;
    }
  };

  const buildResult = (parsed, jsonLd, og) => {
    const title =
      jsonLd.title ||
      og.title ||
      (parsed && parsed.title) ||
      document.title ||
      null;
    const byline = jsonLd.author || og.author || (parsed && parsed.byline) || null;
    const publishedDate = jsonLd.publishedTime || og.publishedTime || null;
    const siteName =
      og.siteName || (parsed && parsed.siteName) || location.hostname;
    const excerpt = (parsed && parsed.excerpt) || og.description || null;
    const heroImage =
      og.image ||
      jsonLd.image ||
      firstContentImage(parsed && parsed.content) ||
      null;
    const bodyParagraphs = collectBodyParagraphs(parsed && parsed.content);
    const bodyImages = collectBodyImages(parsed && parsed.content);

    const lang =
      (parsed && parsed.lang) ||
      document.documentElement.getAttribute("lang") ||
      null;

    return {
      ok: Boolean(parsed && (parsed.textContent || "").trim().length),
      title,
      byline,
      publishedDate,
      siteName,
      excerpt,
      heroImage,
      bodyParagraphs,
      bodyImages,
      lang,
      url: location.href,
      readabilityLoaded: diagnostics.readabilityLoaded,
      readabilityError: diagnostics.readabilityError,
      textContentLength: parsed ? (parsed.textContent || "").length : 0,
    };
  };

  const extract = async () => {
    let parsed = runReadability();
    if (!parsed || (parsed.textContent || "").length < MIN_TEXT_LENGTH) {
      await sleep(500);
      parsed = runReadability();
    }
    return buildResult(parsed, readJsonLd(), readOpenGraph());
  };

  return extract();
})();
