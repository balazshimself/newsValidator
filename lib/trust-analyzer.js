(() => {
  const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
  const MODEL = "claude-sonnet-4-6";
  const MAX_TOKENS = 2048;
  const BODY_CHAR_BUDGET = 4000;

  const SYSTEM_PROMPT = [
    "You evaluate the trustworthiness of a specific news article. You have two tools:",
    "- web_search: use 1–3 times to research the publisher's reputation.",
    "- submit_trust: call exactly once at the END with your completed assessment.",
    "",
    "PROCESS:",
    "1. Research the publisher with 1–3 focused web_search queries.",
    "   Good query shapes: \"<publisher> credibility\", \"<publisher> media bias rating\", \"<publisher> ownership\", \"<publisher> fact-checking record\".",
    "   Look for Media Bias/Fact Check, Ad Fontes, Wikipedia, major press-freedom orgs, and news coverage of the outlet itself.",
    "   If the publisher is small/local and yields no useful results, set source.credibility = \"unknown\" — do not guess.",
    "2. Read the article body (supplied below) for internal factual basis:",
    "   - Attribution: are claims traced to named people, named organizations, cited documents, or named studies?",
    "   - Quotes vs. paraphrase vs. speculation.",
    "   - Original reporting vs. aggregation.",
    "   - Opinion markers, loaded adjectives, unsupported assertions presented as fact.",
    "3. Call submit_trust with your final structured assessment.",
    "",
    "LANGUAGE:",
    "- Write source.notes, factual.notes, and reasoning in the ARTICLE'S original language (supplied below).",
    "- If the article is Hungarian, write Hungarian. If French, write French. Etc.",
    "- Web-search results may be in English — translate their findings into the article's language when writing source.notes.",
    "- Keep the enum values (credibility, basis) as the English labels from the schema — those are fixed tokens, not user-facing prose.",
    "",
    "SCORE — 0 to 100 integer:",
    "   A composite of source credibility and factual basis.",
    "   ≥ 80: reputable outlet, well-sourced article with attribution.",
    "   60–79: decent outlet or well-sourced piece; some opinion or thin sourcing.",
    "   40–59: mixed signals; partisan outlet, op-ed, or thin attribution.",
    "   20–39: low-credibility outlet or unsourced claims presented as fact.",
    "   < 20: disinformation-prone outlet AND unsupported/inflammatory claims.",
    "   If credibility is \"unknown\", keep the score middling (around 50) unless the article body itself is clearly well- or poorly-sourced.",
  ].join("\n");

  const TRUST_TOOL = {
    name: "submit_trust",
    description:
      "Submit the final trust assessment. Call exactly once after any needed web searches.",
    input_schema: {
      type: "object",
      properties: {
        score: { type: "integer", minimum: 0, maximum: 100 },
        source: {
          type: "object",
          properties: {
            name: { type: "string" },
            credibility: {
              type: "string",
              enum: ["high", "medium", "low", "mixed", "unknown"],
            },
            notes: {
              type: "string",
              description:
                "2–3 sentences citing web-search findings about the publisher.",
            },
          },
          required: ["name", "credibility", "notes"],
        },
        factual: {
          type: "object",
          properties: {
            basis: {
              type: "string",
              enum: ["well-sourced", "mixed", "opinion", "unsupported"],
            },
            notes: {
              type: "string",
              description: "2–3 sentences on the article's internal sourcing.",
            },
          },
          required: ["basis", "notes"],
        },
        reasoning: {
          type: "string",
          description: "1–2 sentence bottom line.",
        },
      },
      required: ["score", "source", "factual", "reasoning"],
    },
  };

  const buildUserPrompt = (article) => {
    const host = (() => {
      try {
        return new URL(article.url || "").hostname.replace(/^www\./, "");
      } catch {
        return "";
      }
    })();
    const body = (article.bodyParagraphs || [])
      .join("\n\n")
      .slice(0, BODY_CHAR_BUDGET);
    const parts = [];
    if (article.lang) parts.push(`Article language: ${article.lang}`);
    parts.push(`Publisher name: ${article.siteName || host || "unknown"}`);
    if (host) parts.push(`Publisher domain: ${host}`);
    if (article.title) parts.push(`Title: ${article.title}`);
    if (article.byline) parts.push(`Byline: ${article.byline}`);
    if (article.publishedDate) parts.push(`Published: ${article.publishedDate}`);
    if (body) parts.push(`Article body:\n${body}`);
    return parts.join("\n\n");
  };

  const parseJsonLoose = (text) => {
    if (!text) return null;
    const candidates = [];
    const withBrace = text.trimStart().startsWith("{") ? text : "{" + text;
    candidates.push(withBrace.trim());
    const fenceMatch = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenceMatch) candidates.push(fenceMatch[1].trim());
    const braceMatch = withBrace.match(/\{[\s\S]*\}/);
    if (braceMatch) candidates.push(braceMatch[0]);
    for (const c of candidates) {
      try {
        return JSON.parse(c);
      } catch {}
    }
    return null;
  };

  const extractFinalText = (content) => {
    if (!Array.isArray(content)) return "";
    const textBlocks = content.filter((b) => b && b.type === "text");
    if (!textBlocks.length) return "";
    return textBlocks.map((b) => b.text || "").join("\n");
  };

  const clampScore = (n) => {
    const x = Number(n);
    if (!Number.isFinite(x)) return 50;
    return Math.max(0, Math.min(100, Math.round(x)));
  };

  const norm = (allowed, value, fallback) => {
    const v = String(value || "").toLowerCase().trim();
    return allowed.includes(v) ? v : fallback;
  };

  const CREDIBILITY = ["high", "medium", "low", "mixed", "unknown"];
  const FACTUAL = ["well-sourced", "mixed", "opinion", "unsupported"];

  const analyzeTrust = async (article, { signal } = {}) => {
    const apiKey = globalThis.NV_CONFIG && globalThis.NV_CONFIG.CLAUDE_API_KEY;
    if (!apiKey) {
      return { error: "CLAUDE_API_KEY missing in config.local.js" };
    }

    const body = {
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: [
        {
          type: "text",
          text: SYSTEM_PROMPT,
          cache_control: { type: "ephemeral" },
        },
      ],
      tools: [
        { type: "web_search_20250305", name: "web_search", max_uses: 3 },
        TRUST_TOOL,
      ],
      tool_choice: { type: "auto" },
      messages: [{ role: "user", content: buildUserPrompt(article) }],
    };

    let res;
    try {
      res = await fetch(ANTHROPIC_URL, {
        method: "POST",
        signal,
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      if (err && err.name === "AbortError") throw err;
      return { error: `Network error: ${err.message || err}` };
    }

    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        (payload && payload.error && payload.error.message) ||
        `HTTP ${res.status}`;
      return { error: `Claude API: ${msg}` };
    }

    const content = (payload && payload.content) || [];
    const toolUse = content.find(
      (b) => b && b.type === "tool_use" && b.name === "submit_trust"
    );
    let parsed = toolUse && toolUse.input;
    if (!parsed || typeof parsed !== "object") {
      const text = extractFinalText(content);
      parsed = parseJsonLoose(text);
    }
    if (!parsed || typeof parsed !== "object") {
      const text = extractFinalText(content);
      console.warn(
        "[trust-analyzer] No submit_trust tool use. stop_reason:",
        payload && payload.stop_reason,
        "Content:",
        content
      );
      const preview = (text || "").slice(0, 160).replace(/\s+/g, " ");
      return {
        error: `Claude didn't submit a valid assessment. Raw: ${preview || "(empty)"}`,
        raw: text,
      };
    }

    const src = parsed.source || {};
    const fac = parsed.factual || {};
    return {
      score: clampScore(parsed.score),
      source: {
        name: typeof src.name === "string" ? src.name.trim() : (article.siteName || ""),
        credibility: norm(CREDIBILITY, src.credibility, "unknown"),
        notes: typeof src.notes === "string" ? src.notes.trim() : "",
      },
      factual: {
        basis: norm(FACTUAL, fac.basis, "mixed"),
        notes: typeof fac.notes === "string" ? fac.notes.trim() : "",
      },
      reasoning:
        typeof parsed.reasoning === "string" ? parsed.reasoning.trim() : "",
      usage: payload.usage || {},
    };
  };

  globalThis.NV = globalThis.NV || {};
  globalThis.NV.analyzeTrust = analyzeTrust;
})();
