(() => {
  const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
  const MODEL = "claude-sonnet-4-6";
  const MAX_TOKENS = 512;
  const BODY_CHAR_BUDGET = 6000;

  const SYSTEM_PROMPT = [
    "You extract NAMED ENTITIES from a news article so a news-search API can find OTHER COVERAGE OF THE SAME STORY.",
    "",
    "CRITICAL — distinctiveness matters more than fame:",
    "Every article about a famous person mentions that person. Matching on the person alone returns every article about them, not articles about THIS story. The most useful entities are the ones that only appear in coverage of THIS specific angle / event / incident.",
    "",
    "Example: for an article titled \"Magyar Péter's follower count jumped after the elections\", with comment from analyst \"Forgács Mariann\" about a campaign called \"Be Social\":",
    "- HIGH distinctiveness: \"Be Social\", \"Forgács Mariann\" — appear only in coverage of this story.",
    "- LOW distinctiveness: \"Magyar Péter\", \"Tisza Párt\" — appear in thousands of articles.",
    "",
    "THE FIRST ENTITY IN YOUR OUTPUT IS CRITICAL:",
    "- It MUST be the thing that makes THIS article different from other articles about the same public figure.",
    "- Valid first entities: a specific named campaign (\"Be Social\"), a specific event (\"Rafah offensive\"), a specific expert cited (\"Forgács Mariann\"), a specific incident/scandal/report.",
    "- If the main subject is a public figure repeatedly covered in the news, their name goes LATER in the list, not first.",
    "- If you cannot identify a story-unique first entity, return fewer entities — even one good one is better than a padded list.",
    "- The first two entities will be AND-combined against a news database; both must point at THIS story's angle, not the topic family.",
    "",
    "Named entities to consider:",
    "- People (full names; if only a surname is used in the article, use the surname).",
    "- Specific organizations, companies, campaigns, products, operations.",
    "- Specific places: cities, districts, named buildings. Not whole countries unless the article is about the whole country.",
    "- Named events, bills, laws, trials, summits, studies, reports.",
    "",
    "Do NOT include:",
    "- Topic labels / common nouns (news, report, crisis, policy, government, economy, politics, election, war, campaign alone).",
    "- Site chrome, navigation items, sidebar widgets (menu entries, 'top stories', 'news of the day', section names, date/weather widgets, tag lists not written into prose).",
    "- Country/continent names alone.",
    "- Job titles without names (\"prime minister\", \"CEO\", \"expert\", \"analyst\").",
    "- Bare years, months, adjectives.",
    "",
    "Disambiguation test: if two different articles about unrelated stories could share this entity, it is LOW distinctiveness — push it to the end of the list or drop it.",
    "",
    "FORM — THIS IS CRITICAL:",
    "The search engine matches keywords as EXACT PHRASES. Word order and exact wording matter.",
    "- \"Hormuz strait blockade\" will NOT match \"blockade of the Strait of Hormuz\".",
    "- \"Magyar Péter follower\" will NOT match \"followers of Magyar Péter\".",
    "Therefore:",
    "- Prefer SINGLE-WORD entities and canonical compound names that every outlet writes the same way.",
    "- Avoid VERBS, PREPOSITIONS, ADJECTIVES, and reorderable phrases. \"election surge\" OK. \"surge in support\" NOT OK. \"blockade Hormuz\" NOT OK. \"Hormuz blockade\" OK.",
    "- Avoid phrases where the word order could flip in another article's writing.",
    "",
    "BREADTH — be willing to include broader anchors:",
    "Short, widely-used entities are GOOD as long as they co-occur in most coverage of this story. The search AND-combines the top 4 keywords, so at least three of them need to appear together in any matching article.",
    "- Country names, central organizations, and top-level topic terms ARE useful when they are central to the story.",
    "- Example for a Hormuz blockade story: good set = [\"Hormuz\", \"Irán\", \"blokád\", \"olajszállítás\", \"Egyesült Államok\", \"Forradalmi Gárda\"]. The top 4 all co-occur in coverage. The set mixes narrow (\"Hormuz\", \"Forradalmi Gárda\") with broader (\"Irán\", \"blokád\") — that's by design.",
    "- Example for a Magyar Péter follower-growth story: good set = [\"Magyar Péter\", \"Tisza Párt\", \"közösségi média\", \"követők\", \"Forgács Mariann\", \"Be Social\"]. Broad anchors first because they co-occur everywhere this story is told; distinctive entities later.",
    "",
    "COUNT:",
    "Return 8–15 entities. More is better — short, invariant entities are cheap, and extras give the search ladder room to loosen.",
    "",
    "Output rules:",
    "- Call the submit_keywords tool exactly once with the result. Do not write text.",
    "- 8 to 15 entities. 1–3 words each (prefer 1–2). Never 4+ words.",
    "- ORDER: put entities that co-occur in MOST coverage of this story FIRST (broader anchors that are still on-topic). Put very narrow entities LATER. The top 4 will be AND-combined.",
    "- Capitalize proper nouns as they appear in the article.",
    "- Original language. Do not translate.",
  ].join("\n");

  const buildUserPrompt = ({ title, excerpt, bodyParagraphs, lang }) => {
    const body = (bodyParagraphs || []).join("\n\n").slice(0, BODY_CHAR_BUDGET);
    const parts = [];
    if (lang) parts.push(`Article language: ${lang}`);
    if (title) parts.push(`Title: ${title}`);
    if (excerpt) parts.push(`Excerpt: ${excerpt}`);
    if (body) parts.push(`Body:\n${body}`);
    return parts.join("\n\n");
  };

  const KEYWORDS_TOOL = {
    name: "submit_keywords",
    description: "Submit the ordered list of search entities.",
    input_schema: {
      type: "object",
      properties: {
        entities: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 15,
          description:
            "Ordered most-co-occurring-first. 1-3 words each. Original language.",
        },
      },
      required: ["entities"],
    },
  };

  const parseJsonLoose = (text) => {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {}
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch {
      return null;
    }
  };

  const generateKeywords = async (article, { signal } = {}) => {
    const apiKey = globalThis.NV_CONFIG && globalThis.NV_CONFIG.CLAUDE_API_KEY;
    if (!apiKey) {
      return { keywords: [], entities: [], error: "CLAUDE_API_KEY missing in config.local.js" };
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
      tools: [KEYWORDS_TOOL],
      tool_choice: { type: "tool", name: "submit_keywords" },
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
      return { keywords: [], entities: [], error: `Network error: ${err.message || err}` };
    }

    const payload = await res.json().catch(() => null);
    if (!res.ok) {
      const msg =
        (payload && payload.error && payload.error.message) ||
        `HTTP ${res.status}`;
      return { keywords: [], entities: [], error: `Claude API: ${msg}` };
    }

    const content = (payload && payload.content) || [];
    const toolUse = content.find(
      (b) => b && b.type === "tool_use" && b.name === "submit_keywords"
    );
    let parsed = toolUse && toolUse.input;
    if (!parsed || typeof parsed !== "object") {
      const text =
        content[0] && content[0].type === "text" ? content[0].text : "";
      parsed = parseJsonLoose(text);
    }
    const rawEntities = Array.isArray(parsed && parsed.entities)
      ? parsed.entities
      : null;
    if (!rawEntities) {
      return {
        keywords: [],
        entities: [],
        error: "Claude response was not valid JSON",
        raw: text,
      };
    }

    const wordCount = (s) => s.split(/\s+/).filter(Boolean).length;
    const entities = rawEntities
      .map((e) => (typeof e === "string" ? e.trim() : ""))
      .filter(Boolean)
      .filter((e) => wordCount(e) <= 3)
      .slice(0, 12);
    const usage = payload.usage || {};

    return { keywords: entities, entities, usage };
  };

  globalThis.NV = globalThis.NV || {};
  globalThis.NV.generateKeywords = generateKeywords;
})();
