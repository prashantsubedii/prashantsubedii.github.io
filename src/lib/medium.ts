// ---------------------------------------------------------------------------
// Medium integration. Fetches the public RSS feed at BUILD time, parses the
// posts (full `content:encoded` HTML), sanitizes them, and exposes them so the
// site can render each article in its own UI — no redirect to Medium.
//
// Note: Medium's RSS feed returns roughly the 10 most recent stories. A rebuild
// refreshes the list. If the feed can't be reached the getters return [] and
// the pages fall back to an empty state (so builds never break offline).
// ---------------------------------------------------------------------------
import DOMPurify from 'isomorphic-dompurify';

const FEED_URL = 'https://medium.com/feed/@prashantsubedii';
const PROFILE_URL = 'https://medium.com/@prashantsubedii';

export interface MediumPost {
  slug: string;
  title: string;
  url: string;            // canonical Medium URL (for "View on Medium")
  date: string;           // ISO date
  dateDisplay: string;    // e.g. "15 January 2026"
  author: string;
  tags: string[];
  html: string;           // sanitized article HTML
  excerpt: string;
  thumbnail: string | null;
  readingTime: number;    // minutes
}

export const MEDIUM_PROFILE = PROFILE_URL;

function stripCdata(value: string): string {
  const v = value.trim();
  const m = v.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  return (m ? m[1] : v).trim();
}

function tagInner(block: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const m = block.match(re);
  return m ? stripCdata(m[1]) : null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/&#8217;/g, '’').replace(/&#8216;/g, '‘')
    .replace(/&#8220;/g, '“').replace(/&#8221;/g, '”')
    .replace(/&#8230;/g, '…').replace(/&nbsp;/g, ' ');
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim().replace(/\s+/g, '-').replace(/-+/g, '-')
    .slice(0, 80) || 'post';
}

function parseItem(block: string): MediumPost | null {
  const rawTitle = tagInner(block, 'title');
  const link = tagInner(block, 'link');
  let html = tagInner(block, 'content:encoded');
  if (!rawTitle || !html) return null;

  const title = decodeEntities(rawTitle);
  const author = decodeEntities(tagInner(block, 'dc:creator') ?? 'Prashant Subedi');
  const pub = tagInner(block, 'pubDate');
  const date = pub ? new Date(pub) : new Date();
  const tags = [...block.matchAll(/<category>([\s\S]*?)<\/category>/g)]
    .map((m) => decodeEntities(stripCdata(m[1])))
    .filter(Boolean);

  // Remove Medium's tracking pixel(s) before sanitizing.
  html = html.replace(/<img[^>]*\/_\/stat[^>]*>/gi, '');

  const safe = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'a', 'em', 'strong', 'b', 'i', 'u', 'h1', 'h2', 'h3', 'h4', 'blockquote',
      'ul', 'ol', 'li', 'pre', 'code', 'img', 'figure', 'figcaption', 'br', 'hr', 'span'],
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title'],
  });

  const images = [...safe.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  const thumbnail = images[0] ?? null;

  const text = decodeEntities(safe.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  const excerpt = text.slice(0, 180).trim() + (text.length > 180 ? '…' : '');
  const words = text ? text.split(/\s+/).length : 0;
  const readingTime = Math.max(1, Math.round(words / 200));

  return {
    slug: slugify(title),
    title,
    url: (link ?? PROFILE_URL).split('?')[0],
    date: date.toISOString(),
    dateDisplay: date.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' }),
    author,
    tags,
    html: safe,
    excerpt,
    thumbnail,
    readingTime,
  };
}

let cache: MediumPost[] | null = null;

export async function getMediumPosts(): Promise<MediumPost[]> {
  if (cache) return cache;
  try {
    const res = await fetch(FEED_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0 (portfolio static build)' },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`feed returned ${res.status}`);
    const xml = await res.text();

    const items = xml.split('<item>').slice(1).map((s) => s.split('</item>')[0]);
    const posts = items.map(parseItem).filter((p): p is MediumPost => p !== null);

    // Ensure unique slugs.
    const seen = new Set<string>();
    for (const p of posts) {
      let slug = p.slug, i = 2;
      while (seen.has(slug)) slug = `${p.slug}-${i++}`;
      p.slug = slug;
      seen.add(slug);
    }

    posts.sort((a, b) => +new Date(b.date) - +new Date(a.date));
    cache = posts;
    return posts;
  } catch (err) {
    console.warn('[medium] could not load feed:', (err as Error)?.message ?? err);
    return [];
  }
}

export async function getMediumPost(slug: string): Promise<MediumPost | null> {
  const posts = await getMediumPosts();
  return posts.find((p) => p.slug === slug) ?? null;
}
