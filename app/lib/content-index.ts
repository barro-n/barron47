import type { ShelfSubtitle } from "../shelf/subtitles.ts";

export type ContentKind = "movie" | "music" | "article" | "pdf" | "document" | "other";

export type ArticleBlock =
  | { type: "heading"; level: number; text: string }
  | { type: "paragraph"; text: string }
  | { type: "quote"; text: string }
  | { type: "image"; src: string; alt: string };

export type ExtractedArticle = {
  url: string;
  title: string;
  byline: string | null;
  siteName: string;
  publishedAt: string | null;
  excerpt: string;
  leadImage: string | null;
  images: Array<{ src: string; alt: string }>;
  blocks: ArticleBlock[];
  wordCount: number;
  readingMinutes: number;
};

export type ContentItem = {
  id: string;
  title: string;
  kind: ContentKind;
  targetApp: string;
  createdAt: string;
  tags: string[];
  summary: string;
  hidden?: boolean;
  // File fields (for movies, music, PDFs, documents)
  filename?: string;
  fileUrl?: string;
  mimeType?: string;
  sizeBytes?: number;
  // Optional thumbnail / poster artwork (only for movies & music)
  thumbnailUrl?: string;
  subtitles?: ShelfSubtitle[];
  // Optional movie metadata
  year?: number;
  director?: string;
  genre?: string;
  resolution?: string;
  // Optional extracted article payload
  sourceUrl?: string;
  article?: ExtractedArticle;
};

export type AppRegistryEntry = {
  id: string;
  name: string;
  code: string;
  status: "live" | "planned";
  accepts: string;
};

export const APP_REGISTRY: readonly AppRegistryEntry[] = [
  {
    id: "shelf",
    name: "Shelf",
    code: "SHF",
    status: "live",
    accepts: "MP4, MKV, MOV, WEBM",
  },
  {
    id: "reader",
    name: "The Cartesian Intercept",
    code: "TCI",
    status: "live",
    accepts: "Web Articles, PDF, White Papers, MD, TXT",
  },
  {
    id: "audio",
    name: "Audio Vault",
    code: "AUD",
    status: "planned",
    accepts: "MP3, FLAC, WAV, Podcasts",
  },
  {
    id: "gallery",
    name: "Gallery",
    code: "IMG",
    status: "planned",
    accepts: "PNG, JPG, WEBP, RAW",
  },
  {
    id: "datasets",
    name: "Datasets",
    code: "DAT",
    status: "planned",
    accepts: "CSV, JSON, Parquet, Notebooks",
  },
];

export const CONTENT_INDEX_STORAGE_KEY = "barron47-content-index-v1";

export const STARTER_READER_ITEMS: readonly ContentItem[] = [
  {
    id: "brookings-kim-beijing",
    title: "What does Kim's state visit to Beijing mean for the Korean Peninsula and beyond?",
    kind: "article",
    targetApp: "reader",
    createdAt: "2026-12-07T14:00:00.000Z",
    tags: ["geopolitics", "brookings", "east-asia"],
    summary:
      "Brookings experts Andrew Yeo, Patricia M. Kim, and Evans J.R. Revere discuss Kim Jong Un's December 2026 state visit to Beijing—the first by a North Korean leader since 1982—and what it signals for China, Russia, U.S.-DPRK diplomacy, and denuclearization.",
    sourceUrl:
      "https://www.brookings.edu/articles/what-does-kims-state-visit-to-beijing-mean-for-the-korean-peninsula-and-beyond/",
    article: {
      url: "https://www.brookings.edu/articles/what-does-kims-state-visit-to-beijing-mean-for-the-korean-peninsula-and-beyond/",
      title: "What does Kim's state visit to Beijing mean for the Korean Peninsula and beyond?",
      byline: "Andrew Yeo, Patricia M. Kim, Evans J.R. Revere, and Hanna Foreman",
      siteName: "Brookings Institution",
      publishedAt: "2026-12-07",
      excerpt:
        "On December 1, North Korean leader Kim Jong Un traveled to Beijing for his first state visit to China—and the first by a North Korean leader since Kim Il Sung in 1982.",
      leadImage: "https://www.brookings.edu/wp-content/uploads/2026/12/GettyImages-2307260582.jpg",
      images: [
        {
          src: "https://www.brookings.edu/wp-content/uploads/2026/12/GettyImages-2307260582.jpg",
          alt: "A man sits near a television screen showing a news broadcast with an image of a meeting between China's President Xi Jinping and North Korean leader Kim Jong Un in Beijing, at a train station in Seoul on December 2, 2026. (Jung Yeon-je / AFP via Getty Images)",
        },
      ],
      blocks: [
        {
          type: "paragraph",
          text: "On December 1, North Korean leader Kim Jong Un traveled to Beijing for his first state visit to China—and the first by a North Korean leader since Kim Il Sung in 1982. Chinese President Xi Jinping welcomed Kim to Beijing with pomp and pageantry, demonstrating his elevated standing in China's eyes. The trip came nearly two weeks after Xi hosted the first-ever trilateral meeting with U.S. President Donald Trump and Russian President Vladimir Putin on the sidelines of the Asia-Pacific Economic Cooperation (APEC) summit in Shenzhen, and two weeks before the G20 summit in Florida. Amid this diplomatic flurry looms renewed speculation of a potential fourth Trump-Kim summit and what it could mean for the denuclearization of the Korean Peninsula.",
        },
        {
          type: "paragraph",
          text: "Below, Brookings experts Andrew Yeo, Patricia Kim, and Evans Revere talk with Senior Research Assistant Hanna Foreman about what the state visit means for both countries, Russia, the region, and the United States itself.",
        },
        {
          type: "heading",
          level: 2,
          text: "What does Kim's language tell us?",
        },
        {
          type: "quote",
          text: "Hanna Foreman: During his state visit to Beijing, Kim Jong Un described North Korea-China relations as “the primary strategic project in external relations” and China as “the most friendly, trusted and reliable neighboring country.” What does this language tell us about the significance of Kim's visit, and does it suggest a shift in North Korea's foreign policy priorities between Moscow and Beijing?",
        },
        {
          type: "heading",
          level: 3,
          text: "Evans J.R. Revere",
        },
        {
          type: "paragraph",
          text: "North Korea has signaled that, in the current and anticipated future strategic environment, relations with China have assumed a special primacy. Kim's visit seems to have been crafted to underscore that ties between the Democratic People's Republic of Korea (DPRK) and the People's Republic of China (PRC) are now at a new level that will help Pyongyang contend with a range of uncertainties and challenges. These include relations with Russia, as the latter's war against Ukraine proceeds in an unclear direction, and with the United States, as Pyongyang mulls the possibility of diplomatic reengagement with Washington.",
        },
        {
          type: "paragraph",
          text: "Kim seems to have calculated that a strategic “insurance policy” and the security that comes from closer ties, coordination, and support from the PRC are necessary. Beijing, eager to reassert its long-dominant role in relations with North Korea, keep Pyongyang within its orbit, and avoid the surprises that have often arisen in its relations with the DPRK, has obliged.",
        },
        {
          type: "heading",
          level: 2,
          text: "What was the mood in Beijing?",
        },
        {
          type: "quote",
          text: "Hanna Foreman: What was the mood like in Beijing during the Xi-Kim summit and what were you hearing on the ground about the state of China-North Korea relations and the symbolism behind the visit?",
        },
        {
          type: "heading",
          level: 3,
          text: "Patricia M. Kim",
        },
        {
          type: "paragraph",
          text: "Security was tight in Beijing, with extensive traffic restrictions, but there did not appear to be much sense of public excitement surrounding the visit. This is unsurprising given that Xi has hosted a series of high-profile diplomatic engagements this year, including state visits by both Trump and Xi, the recent APEC summit, and, of course, the historical trilateral meeting among Xi, Trump, and Putin, which are hard to match in terms of the public attention they commanded.",
        },
        {
          type: "paragraph",
          text: "What's striking is that Beijing made sure to give Kim a state visit with the same level of pomp and circumstance as Putin's and Trump's respective state visits to China earlier this year. This is a feat for Kim—to have the leaders of the United States, China, and Russia all competing to improve their ties with Pyongyang.",
        },
        {
          type: "paragraph",
          text: "Also notable was the strong emphasis made on “party-to-party” ties by both sides. The ideological bond between the two communist parties is a distinctive feature of China's relationship with North Korea and one that Russia cannot match today. It's no surprise, therefore, that Beijing would double down on this dimension of the relationship, both to highlight the special nature of their relationship and to galvanize greater institutional ties between the two governments.",
        },
        {
          type: "paragraph",
          text: "Beyond strengthening party-to-party ties, another key area of emphasis was on deepening economic cooperation. This explains Kim's second stop in China, in Tianjin, where, according to North Korean state media, he studied China's urban development. Economic cooperation and perhaps infrastructure development are thus likely to be a key area of focus for the relationship in the coming months, building on the recent opening of a new bridge along the Sino-North Korean border.",
        },
        {
          type: "heading",
          level: 2,
          text: "North Korea's nuclear status",
        },
        {
          type: "quote",
          text: "Hanna Foreman: What does the visit signal for efforts to denuclearize the Korean Peninsula? Does it reinforce Pyongyang's status as a de facto nuclear state or change how other countries respond to North Korea's nuclear status?",
        },
        {
          type: "heading",
          level: 3,
          text: "Evans J.R. Revere",
        },
        {
          type: "paragraph",
          text: "The word “denuclearization” seems to have disappeared from the Chinese lexicon.",
        },
        {
          type: "paragraph",
          text: "Setting aside its past concerns about Pyongyang's nuclear weapons, Beijing now seems to have taken on board without objection the DPRK's self-identification as a nuclear state and the North's position that this status is permanent. This is the closest the PRC has come to formally accepting Pyongyang's nuclear status.",
        },
        {
          type: "paragraph",
          text: "It was no accident that shortly before the summit, Kim visited the DPRK's nuclear weapons facilities to showcase its nuclear capabilities and reiterate the irreversibility of its nuclear status. And North Korea has reportedly made clear that any talks with the United States would be contingent on U.S. agreement not to raise the issue of denuclearization. It has demanded that others “respect” its “constitutional status,” i.e., as a nuclear-armed state. Pyongyang's message to both its Chinese ally and its U.S. adversary is clear: “We are a permanent nuclear power; get used to it.”",
        },
        {
          type: "paragraph",
          text: "So, it is noteworthy that Beijing lavished praise on North Korea, strengthened strategic ties with Pyongyang, and showered the North Korean leader with a warm reception, irrespective of the DPRK's nuclear status. Some in the international community may still believe that denuclearization remains an achievable objective. Beijing's current posture suggests it harbors no such illusion.",
        },
        {
          type: "heading",
          level: 3,
          text: "Patricia M. Kim",
        },
        {
          type: "paragraph",
          text: "Unsurprisingly, “denuclearization” was never invoked in public statements by Beijing, which shows China has little interest in proactively pushing North Korea to reengage in nuclear negotiations. This stands in contradiction with China's public statements in other venues, most notably the recent trilateral summit, where Presidents Xi, Trump, and Putin all agreed on the need to prevent the proliferation of nuclear weapons. While Xi may feel little pressure to deliver on Trump's requests for Beijing to help bring North Korea to the negotiating table, Kim's visit strengthens Beijing's diplomatic position should Pyongyang decide to reciprocate Trump's repeated overtures. For Beijing, the priority seems to be less about facilitating renewed U.S.-North Korea diplomacy than ensuring it is not sidelined or blindsided should such diplomacy resume.",
        },
        {
          type: "heading",
          level: 2,
          text: "Renewed U.S.-North Korean diplomacy?",
        },
        {
          type: "quote",
          text: "Hanna Foreman: What are the prospects for renewed U.S.-North Korea diplomacy or inter-Korean engagement after this meeting? What influence, if any, could China have on either track?",
        },
        {
          type: "heading",
          level: 3,
          text: "Andrew Yeo",
        },
        {
          type: "paragraph",
          text: "There is no guarantee that the recent China-North Korea summit in Beijing will lead to another Trump-Kim summit. Trump clearly wants to meet Kim, but the decision rests almost entirely with the North Korean leader. There was no mention of U.S.-North Korea relations from either Beijing or Pyongyang after the summit meeting. However, Xi may have a better read on whether Kim seems prepared to meet Trump in 2027 and could convey his views to Trump when they meet in Florida later this month.",
        },
        {
          type: "paragraph",
          text: "Inter-Korea relations may have to wait. Although Trump favors peace on the Korean Peninsula, he may initially focus on restoring U.S.-North Korea relations rather than try to broker peace between North and South Korea. Xi's role may also be limited in shaping inter-Korea relations. Kim's rejection of unification and his ongoing hostility toward Seoul makes it difficult for China to promote inter-Korea engagement beyond reiterating its broad support for peace and stability on the peninsula.",
        },
        {
          type: "heading",
          level: 2,
          text: "The China-North Korea strategic partnership",
        },
        {
          type: "quote",
          text: "Hanna Foreman: Looking ahead, what developments should we watch to determine whether the summit's display of solidarity between Xi and Kim will translate into a deeper strategic partnership between their two countries?",
        },
        {
          type: "heading",
          level: 3,
          text: "Andrew Yeo",
        },
        {
          type: "paragraph",
          text: "Throughout 2026, we observed a steady cadence of high-level meetings between Chinese and North Korean officials, including a Kim-Xi meeting in Pyongyang in June 2026, and capped by the most recent state visit. In 2027, we might expect further economic cooperation and deeper party-to-party ties. Infrastructure projects will be especially revealing. The two sides opened the New Yalu River Bridge in October 2026, expanding the capacity for cross-border goods flow. Future progress on infrastructure projects, such as roads, bridges, rail links, and ports, in North Korea with Chinese support (international sanctions notwithstanding) would suggest a more durable economic partnership. Finally, regular exchanges between party members, as discussed by the two leaders, would portend greater political cooperation among ideologically “like-minded” partners bent on weakening U.S. influence in the region.",
        },
      ],
      wordCount: 1365,
      readingMinutes: 6,
    },
  },
  {
    id: "whitepaper-bitcoin-2008",
    title: "Bitcoin: A Peer-to-Peer Electronic Cash System",
    kind: "pdf",
    targetApp: "reader",
    createdAt: "2026-11-28T10:00:00.000Z",
    tags: ["whitepaper", "distributed-systems", "cryptography"],
    summary:
      "A purely peer-to-peer version of electronic cash allowing online payments to be sent directly from one party to another without going through a financial institution.",
    filename: "bitcoin-whitepaper.pdf",
    mimeType: "application/pdf",
    sizeBytes: 184_292,
  },
  {
    id: "whitepaper-privacy-2026",
    title: "How barron47.com Handles Your Information",
    kind: "document",
    targetApp: "reader",
    createdAt: "2026-12-22T16:00:00.000Z",
    tags: ["docs", "privacy", "security"],
    summary:
      "A plain-English walkthrough of how accounts, passwords, sessions, self-hosted storage, chat logs, and leaderboards are handled on barron47.com.",
    sourceUrl: "https://docs.barron47.com/privacy",
  },
  {
    id: "whitepaper-attention-2017",
    title: "Attention Is All You Need",
    kind: "pdf",
    targetApp: "reader",
    createdAt: "2026-11-25T18:30:00.000Z",
    tags: ["whitepaper", "ml", "transformers"],
    summary:
      "Introduces the Transformer architecture based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.",
    filename: "attention-is-all-you-need.pdf",
    mimeType: "application/pdf",
    sizeBytes: 2_215_244,
  },
];

const HTML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&mdash;": "—",
  "&ndash;": "–",
  "&lsquo;": "‘",
  "&rsquo;": "’",
  "&ldquo;": "“",
  "&rdquo;": "”",
  "&hellip;": "…",
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&[a-z0-9#]+;/gi, (entity) => HTML_ENTITIES[entity.toLowerCase()] ?? entity)
    .replace(/\s+/g, " ")
    .trim();
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " "));
}

function resolveUrl(raw: string | null | undefined, baseUrl: string): string | null {
  if (!raw) return null;
  const trimmed = decodeHtmlEntities(raw).trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("javascript:")) return null;
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol === "http:" || resolved.protocol === "https:") {
      return resolved.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function readMetaContent(html: string, names: string[]): string | null {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
      new RegExp(`<meta\\b[^>]*?(?:property|name)=["']${escaped}["'][^>]*?content=["']([^"']+)["'][^>]*>`, "i"),
      new RegExp(`<meta\\b[^>]*?content=["']([^"']+)["'][^>]*?(?:property|name)=["']${escaped}["'][^>]*>`, "i"),
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(html);
      if (match?.[1]) return decodeHtmlEntities(match[1]);
    }
  }
  return null;
}

function extractJsonLdData(html: string): {
  author: string | null;
  publishedAt: string | null;
  articleBody: string | null;
} {
  let author: string | null = null;
  let publishedAt: string | null = null;
  let articleBody: string | null = null;

  const openTag = "<" + "script";
  const closeTag = "</" + "script>";
  const ldRegex = new RegExp(
    `${openTag}\\b[^>]*type=["']application/ld\\+json["'][^>]*>([\\s\\S]*?)${closeTag}`,
    "gi",
  );
  const visit = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    const rec = node as Record<string, unknown>;
    if (!publishedAt && typeof rec.datePublished === "string") {
      publishedAt = rec.datePublished;
    }
    if (!articleBody && typeof rec.articleBody === "string" && rec.articleBody.trim().length > 120) {
      articleBody = decodeHtmlEntities(rec.articleBody);
    }
    if (!author && rec.author) {
      const authors = Array.isArray(rec.author) ? rec.author : [rec.author];
      const names = authors
        .map((a) => (typeof a === "string" ? a : a && typeof a === "object" ? (a as { name?: unknown }).name : null))
        .filter((n): n is string => typeof n === "string" && n.trim().length > 0);
      if (names.length) author = names.join(", ");
    }
    if (Array.isArray(rec["@graph"])) visit(rec["@graph"]);
  };

  for (const match of html.matchAll(ldRegex)) {
    try {
      visit(JSON.parse(match[1]));
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }

  return { author, publishedAt, articleBody };
}

function extractBlocksFromContainer(
  containerHtml: string,
  sourceUrl: string,
  leadImage: string | null,
  title: string,
): { blocks: ArticleBlock[]; images: Array<{ src: string; alt: string }>; proseWords: number } {
  const blocks: ArticleBlock[] = [];
  const images: Array<{ src: string; alt: string }> = [];
  const seenImages = new Set<string>();
  const seenText = new Set<string>();
  let proseWords = 0;

  if (leadImage) {
    seenImages.add(leadImage);
    images.push({ src: leadImage, alt: title });
  }

  const tokenRegex =
    /<(h2|h3|h4|p|blockquote|li)\b[^>]*>([\s\S]*?)<\/\1>|<img\b([^>]*?)>/gi;

  const NOISE_TEXT = /^(share|tweet|pin|email|copy link|subscribe|sign up|sign in|log in|read more|continue reading|advertisement|sponsored|comments?|leave a reply|back to top)$/i;

  for (const match of containerHtml.matchAll(tokenRegex)) {
    if (blocks.length >= 260) break;

    if (match[1]) {
      const tag = match[1].toLowerCase();
      const text = stripTags(match[2]);
      if (!text || text.length < (tag === "p" || tag === "li" ? 15 : 4)) continue;
      if (NOISE_TEXT.test(text)) continue;
      if (seenText.has(text)) continue;
      seenText.add(text);

      if (tag === "h2" || tag === "h3" || tag === "h4") {
        blocks.push({ type: "heading", level: Number(tag[1]), text });
      } else if (tag === "blockquote") {
        blocks.push({ type: "quote", text });
        proseWords += text.split(/\s+/).filter(Boolean).length;
      } else {
        blocks.push({ type: "paragraph", text });
        proseWords += text.split(/\s+/).filter(Boolean).length;
      }
    } else if (match[3]) {
      const attrs = match[3];
      // Skip explicit 1x1 tracking pixels
      if (/\b(?:width|height)=["']?1["']?(?:\s|$)/i.test(attrs)) continue;
      const srcMatch =
        /\b(?:data-lazy-src|data-original|data-src|data-url|src)=["']([^"']+)["']/i.exec(attrs);
      let rawSrc = srcMatch?.[1];
      if (!rawSrc || rawSrc.startsWith("data:")) {
        const srcsetMatch = /\b(?:data-srcset|srcset)=["']([^"']+)["']/i.exec(attrs);
        if (srcsetMatch?.[1]) {
          const candidates = srcsetMatch[1]
            .split(",")
            .map((part) => part.trim().split(/\s+/)[0])
            .filter(Boolean);
          rawSrc = candidates[candidates.length - 1] ?? candidates[0];
        }
      }
      const altMatch = /\balt=["']([^"']*)["']/i.exec(attrs);
      const src = resolveUrl(rawSrc, sourceUrl);
      if (!src || seenImages.has(src)) continue;
      if (/icon|logo|avatar|sprite|pixel|spacer|badge|emoji|1x1/i.test(src)) continue;
      const alt = altMatch?.[1] ? decodeHtmlEntities(altMatch[1]) : "";
      seenImages.add(src);
      images.push({ src, alt });
      blocks.push({ type: "image", src, alt });
    }
  }

  return { blocks, images, proseWords };
}

/**
 * Clean, zero-dependency article extractor (smry.ai-inspired):
 * Strips boilerplate chrome, scores candidate containers so teaser <article> cards
 * don't shadow the main story, and falls back to JSON-LD articleBody when needed.
 */
export function extractArticleFromHtml(html: string, sourceUrl: string): ExtractedArticle {
  const urlObj = new URL(sourceUrl);
  const fallbackSite = urlObj.hostname.replace(/^www\./, "");
  const jsonLd = extractJsonLdData(html);

  const ogTitle = readMetaContent(html, ["og:title", "twitter:title"]);
  const h1Match = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const titleTagMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title =
    ogTitle ||
    (h1Match ? stripTags(h1Match[1]) : "") ||
    (titleTagMatch ? stripTags(titleTagMatch[1]) : "") ||
    fallbackSite;

  const byline =
    readMetaContent(html, [
      "author",
      "article:author",
      "parsely-author",
      "dc.creator",
      "byl",
      "twitter:creator",
    ]) ??
    jsonLd.author ??
    null;
  const siteName = readMetaContent(html, ["og:site_name", "application-name"]) ?? fallbackSite;
  const publishedAt =
    readMetaContent(html, [
      "article:published_time",
      "og:published_time",
      "publish-date",
      "date",
      "dc.date.issued",
      "parsely-pub-date",
    ]) ??
    jsonLd.publishedAt ??
    null;
  const description = readMetaContent(html, ["og:description", "description", "twitter:description"]);
  const leadImage = resolveUrl(
    readMetaContent(html, ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"]),
    sourceUrl,
  );

  // Strip non-content elements before extracting body blocks.
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|form|nav|footer|aside|header|button)\b[\s\S]*?<\/\1>/gi, " ");

  // Evaluate semantic containers (<article>, <main>, itemprop="articleBody", known CMS classes)
  // plus <body> fallback so teaser cards & promo widgets never shadow the real story.
  const candidates: Array<{ priority: number; html: string }> = [];
  for (const m of cleaned.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
    if (m[1]) candidates.push({ priority: 2, html: m[1] });
  }
  const mainMatch = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(cleaned);
  if (mainMatch?.[1]) candidates.push({ priority: 2, html: mainMatch[1] });
  const roleMainMatch = /<div\b[^>]*\brole=["']main["'][^>]*>([\s\S]*?)<\/div>/i.exec(cleaned);
  if (roleMainMatch?.[1]) candidates.push({ priority: 1.8, html: roleMainMatch[1] });
  const articleBodyProp = /<div\b[^>]*\bitemprop=["']articleBody["'][^>]*>([\s\S]*?)<\/div>/i.exec(cleaned);
  if (articleBodyProp?.[1]) candidates.push({ priority: 2.3, html: articleBodyProp[1] });
  for (const m of cleaned.matchAll(
    /<(?:div|section)\b[^>]*\bclass=["'][^"']*\b(?:available-content|post-content|entry-content|article-body|story-body|rich-text)\b[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|section)>/gi,
  )) {
    if (m[1]) candidates.push({ priority: 2.1, html: m[1] });
  }
  const bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(cleaned);
  candidates.push({ priority: 1, html: bodyMatch?.[1] ?? cleaned });

  let best = extractBlocksFromContainer(candidates[0].html, sourceUrl, leadImage, title);
  let bestScore = best.proseWords * candidates[0].priority;

  for (let i = 1; i < candidates.length; i += 1) {
    const extracted = extractBlocksFromContainer(candidates[i].html, sourceUrl, leadImage, title);
    const score = extracted.proseWords * candidates[i].priority;
    if (score > bestScore) {
      best = extracted;
      bestScore = score;
    }
  }

  let blocks = best.blocks;
  const images = best.images;

  // Fallback to JSON-LD articleBody if HTML extraction returned very little text.
  if (best.proseWords < 80 && jsonLd.articleBody) {
    const rawBody = jsonLd.articleBody;
    const paragraphs = (rawBody.includes("\n\n") ? rawBody.split(/(?:\r?\n){2,}/) : rawBody.split(/\r?\n/))
      .map((p) => stripTags(p))
      .filter((p) => p.length > 20);
    if (paragraphs.length) {
      blocks = paragraphs.map((text) => ({ type: "paragraph", text }));
    }
  }

  const wordCount = blocks.reduce((sum, block) => {
    if (block.type === "image") return sum;
    return sum + block.text.split(/\s+/).filter(Boolean).length;
  }, 0);

  const firstPara = blocks.find((b): b is Extract<ArticleBlock, { type: "paragraph" }> => b.type === "paragraph");
  const excerpt = description || firstPara?.text.slice(0, 220) || "";

  return recomputeArticleMetrics({
    url: sourceUrl,
    title,
    byline,
    siteName,
    publishedAt,
    excerpt,
    leadImage,
    images,
    blocks,
    wordCount,
    readingMinutes: Math.max(1, Math.round(wordCount / 225)),
  });
}

/** Recompute wordCount, readingMinutes, images, and fallback excerpt after editing an article. */
export function recomputeArticleMetrics(article: ExtractedArticle): ExtractedArticle {
  const cleanBlocks: ArticleBlock[] = [];
  for (const block of article.blocks) {
    if (block.type === "image") {
      const src = block.src.trim();
      if (!src) continue;
      cleanBlocks.push({ type: "image", src, alt: block.alt.trim() });
    } else {
      const text = block.text.trim();
      if (!text) continue;
      if (block.type === "heading") {
        cleanBlocks.push({ type: "heading", level: block.level >= 3 ? 3 : 2, text });
      } else {
        cleanBlocks.push({ type: block.type, text });
      }
    }
  }

  const wordCount = cleanBlocks.reduce((sum, block) => {
    if (block.type === "image") return sum;
    return sum + block.text.split(/\s+/).filter(Boolean).length;
  }, 0);

  const leadImage = article.leadImage?.trim() || null;
  const images: Array<{ src: string; alt: string }> = [];
  const seen = new Set<string>();
  if (leadImage) {
    seen.add(leadImage);
    const existingLeadAlt = article.images.find((img) => img.src === leadImage)?.alt;
    images.push({ src: leadImage, alt: existingLeadAlt || article.title });
  }
  for (const block of cleanBlocks) {
    if (block.type === "image" && !seen.has(block.src)) {
      seen.add(block.src);
      images.push({ src: block.src, alt: block.alt });
    }
  }

  const firstPara = cleanBlocks.find(
    (b): b is Extract<ArticleBlock, { type: "paragraph" }> => b.type === "paragraph",
  );
  const excerpt = article.excerpt.trim() || firstPara?.text.slice(0, 220) || "";

  return {
    ...article,
    title: article.title.trim() || "Untitled",
    byline: article.byline?.trim() || null,
    siteName: article.siteName.trim() || "barron47",
    publishedAt: article.publishedAt?.trim() || null,
    excerpt,
    leadImage,
    images,
    blocks: cleanBlocks,
    wordCount,
    readingMinutes: Math.max(1, Math.round(wordCount / 225)),
  };
}

export function createBlankArticle(): ExtractedArticle {
  return {
    url: "",
    title: "Untitled Article",
    byline: null,
    siteName: "barron47",
    publishedAt: new Date().toISOString().slice(0, 10),
    excerpt: "",
    leadImage: null,
    images: [],
    blocks: [{ type: "paragraph", text: "" }],
    wordCount: 0,
    readingMinutes: 1,
  };
}

export function inferKindFromFilename(filename: string): ContentKind {
  const lower = filename.toLowerCase();
  if (/\.(mp4|m4v|mkv|mov|webm)$/.test(lower)) return "movie";
  if (/\.(mp3|wav|flac|m4a|ogg)$/.test(lower)) return "music";
  if (/\.pdf$/.test(lower)) return "pdf";
  if (/\.(md|txt|doc|docx|rtf|epub)$/.test(lower)) return "document";
  return "other";
}

export function inferDefaultTargetApp(kind: ContentKind): string {
  if (kind === "movie") return "shelf";
  if (kind === "music") return "audio";
  if (kind === "article" || kind === "pdf" || kind === "document") return "reader";
  return "datasets";
}

export function sanitizeContentIndex(raw: unknown): ContentItem[] {
  if (!Array.isArray(raw)) return [];
  const items: ContentItem[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.id !== "string" || typeof rec.title !== "string" || typeof rec.targetApp !== "string") {
      continue;
    }
    if (seen.has(rec.id)) continue;
    seen.add(rec.id);
    items.push(normalizeContentItem(rec as unknown as ContentItem));
  }
  return items;
}

export function linkedDoc(item: ContentItem) {
  if (item.targetApp !== "reader" || item.fileUrl || !item.sourceUrl) return null;
  try {
    const url = new URL(item.sourceUrl);
    if (url.origin !== "https://docs.barron47.com") return null;
    return url.pathname.match(/^\/(?:docs\/)?([a-z0-9_-]+)\/?$/)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Docs listings always belong to Documents, including legacy article/PDF records. */
export function normalizeContentItem(item: ContentItem): ContentItem {
  return linkedDoc(item) && item.kind !== "document" ? { ...item, kind: "document" } : item;
}

export function matchesReaderSection(item: ContentItem, section: "article" | "pdf" | "document") {
  if (item.hidden || item.targetApp !== "reader") return false;
  if (linkedDoc(item)) return section === "document";
  return item.kind === section;
}

/** Merge server, localStorage, and starter Reader items, honoring edited overrides and hidden tombstones. */
export function mergeReaderItems(
  serverItems: readonly ContentItem[],
  localItems: readonly ContentItem[],
  starters: readonly ContentItem[] = STARTER_READER_ITEMS,
): ContentItem[] {
  const merged: ContentItem[] = [];
  const seen = new Set<string>();
  for (const source of [serverItems, localItems, starters]) {
    for (const item of source) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      if (!item.hidden) {
        merged.push(normalizeContentItem(item));
      }
    }
  }
  return merged;
}

export function loadLocalContentIndex(): ContentItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CONTENT_INDEX_STORAGE_KEY);
    return raw ? sanitizeContentIndex(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function saveLocalContentIndex(items: ContentItem[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CONTENT_INDEX_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}
