(() => {
  const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
  const MODEL = "claude-sonnet-4-6";
  const MAX_TOKENS = 2048;
  const BODY_CHAR_BUDGET = 4000;

  const SYSTEM_PROMPT = [
    "You analyze a news article and return two things via the submit_analysis tool: a neutral summary and an assessment of its emotional language.",
    "",
    "SUMMARY:",
    "- 2 to 3 sentences.",
    "- Neutral, encyclopedic tone. Do not take sides. Do not use the article's loaded wording.",
    "- Report what happened / what the article is about, not what the article implies.",
    "- Write in the article's original language (supplied below).",
    "",
    "EMOTIONAL LANGUAGE:",
    "- tone: one of \"neutral\", \"measured\", \"charged\", \"harsh\", \"inflammatory\".",
    "    neutral      = factual reporting, no visible slant.",
    "    measured     = mostly neutral with occasional opinion or light characterization.",
    "    charged      = noticeably opinionated wording, evaluative adjectives, rhetorical framing.",
    "    harsh        = repeated strong negative/positive framing, scare words, name-calling.",
    "    inflammatory = designed to provoke; extreme language, moral condemnation, dehumanizing terms.",
    "- harshness: integer 0–10. 0 = fully neutral, 10 = extreme inflammatory.",
    "- reason: 1–2 sentences explaining what in the wording drives the rating. Reference the kinds of phrasing, not just the topic.",
    "- examples: 2 to 4 short quoted phrases (3–10 words each) that are the clearest examples of the tone.",
    "    * VERBATIM substrings of the article body. Do not paraphrase. Do not translate.",
    "    * If the article is neutral, return 0–2 examples (or an empty array).",
    "",
    "Call submit_analysis exactly once with your result.",
  ].join("\n");

  const ANALYSIS_TOOL = {
    name: "submit_analysis",
    description: "Submit the completed article analysis. Call this exactly once when your analysis is ready.",
    input_schema: {
      type: "object",
      properties: {
        summary: {
          type: "string",
          description:
            "2–3 sentence neutral summary in the article's original language.",
        },
        emotion: {
          type: "object",
          properties: {
            tone: {
              type: "string",
              enum: [
                "neutral",
                "measured",
                "charged",
                "harsh",
                "inflammatory",
              ],
            },
            harshness: { type: "integer", minimum: 0, maximum: 10 },
            reason: { type: "string" },
            examples: {
              type: "array",
              items: { type: "string" },
              maxItems: 4,
              description: "Verbatim quoted phrases from the article body.",
            },
          },
          required: ["tone", "harshness", "reason", "examples"],
        },
      },
      required: ["summary", "emotion"],
    },
  };

  const buildUserPrompt = ({ title, excerpt, bodyParagraphs, lang }) => {
    const body = (bodyParagraphs || []).join("\n\n").slice(0, BODY_CHAR_BUDGET);
    const parts = [];
    if (lang) parts.push(`Article language: ${lang}`);
    if (title) parts.push(`Title: ${title}`);
    if (excerpt) parts.push(`Excerpt: ${excerpt}`);
    if (body) parts.push(`Body:\n${body}`);
    return parts.join("\n\n");
  };

  const parseJsonLoose = (text) => {
    if (!text) return null;
    // Prefill puts "{" in the assistant message; response is the continuation.
    // Prepend "{" before any parsing so the model's output is a complete object.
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

  const concatTextBlocks = (content) => {
    if (!Array.isArray(content)) return "";
    return content
      .filter((b) => b && b.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("\n");
  };

  const normalizeTone = (t) => {
    const allowed = ["neutral", "measured", "charged", "harsh", "inflammatory"];
    const v = String(t || "").toLowerCase().trim();
    return allowed.includes(v) ? v : "neutral";
  };

  const clampHarshness = (n) => {
    const x = Number(n);
    if (!Number.isFinite(x)) return 0;
    return Math.max(0, Math.min(10, Math.round(x)));
  };

  const analyzeArticle = async (article, { signal } = {}) => {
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
      tools: [ANALYSIS_TOOL],
      tool_choice: { type: "tool", name: "submit_analysis" },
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
      (b) => b && b.type === "tool_use" && b.name === "submit_analysis"
    );
    let parsed = toolUse && toolUse.input;
    if (!parsed || typeof parsed !== "object") {
      // Fallback: some responses may still come back as text JSON.
      const text = concatTextBlocks(content);
      parsed = parseJsonLoose(text);
    }
    if (!parsed || typeof parsed !== "object") {
      const text = concatTextBlocks(content);
      console.warn(
        "[article-analyzer] No submit_analysis tool use. stop_reason:",
        payload && payload.stop_reason,
        "Content:",
        content
      );
      const preview = (text || "").slice(0, 160).replace(/\s+/g, " ");
      return {
        error: `Claude didn't submit a valid analysis. Raw: ${preview || "(empty)"}`,
        raw: text,
      };
    }

    const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
    const e = parsed.emotion || {};
    const rawExamples = Array.isArray(e.examples) ? e.examples : [];

    const corpus = (article.bodyParagraphs || []).join(" ");
    const examples = rawExamples
      .map((x) => (typeof x === "string" ? x.trim().replace(/^[“"']+|[”"']+$/g, "") : ""))
      .filter((x) => x.length >= 3 && x.length <= 120)
      .filter((x) => corpus.includes(x))
      .slice(0, 4);

    const emotion = {
      tone: normalizeTone(e.tone),
      harshness: clampHarshness(e.harshness),
      reason: typeof e.reason === "string" ? e.reason.trim() : "",
      examples,
    };

    return { summary, emotion, usage: payload.usage || {} };
  };

  globalThis.NV = globalThis.NV || {};
  globalThis.NV.analyzeArticle = analyzeArticle;
})();
