/**
 * sanitize.js
 * Safe text escaping, URL validation, and safe Markdown-to-DOM rendering.
 * Never allows javascript: URLs or raw script injection.
 */

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/**
 * Escapes HTML special characters for safe text interpolation.
 * @param {unknown} value
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Validates and normalizes an external URL. Returns '#' if unsafe.
 * @param {string} rawUrl
 * @returns {string}
 */
export function safeUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '#';
  try {
    const parsed = new URL(trimmed, 'https://example.invalid');
    if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
      return '#';
    }
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
      return '#';
    }
    return parsed.href;
  } catch {
    return '#';
  }
}

/**
 * Extracts clean hostname for bookmark badges / favicons.
 * @param {string} rawUrl
 * @returns {string}
 */
export function getHostname(rawUrl) {
  const valid = safeUrl(rawUrl);
  if (valid === '#') return 'link';
  try {
    return new URL(valid).hostname.replace(/^www\./, '');
  } catch {
    return 'link';
  }
}

/**
 * Renders limited safe Markdown directly into a DocumentFragment using DOM APIs
 * (no innerHTML with untrusted HTML).
 * Supports headings (#..###), bullet lists (- / *), blockquotes (>),
 * inline bold (**), italic (*), inline code (`), and [label](https://...) links.
 * @param {string} markdown
 * @returns {DocumentFragment}
 */
export function renderMarkdownFragment(markdown) {
  const frag = document.createDocumentFragment();
  const lines = String(markdown ?? '').replace(/\r\n/g, '\n').split('\n');
  let currentList = null;

  const flushList = () => {
    if (currentList) {
      frag.appendChild(currentList);
      currentList = null;
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const level = Math.min(headingMatch[1].length + 1, 4);
      const h = document.createElement(`h${level}`);
      h.appendChild(renderInlineFragment(headingMatch[2]));
      frag.appendChild(h);
      continue;
    }

    const listMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (listMatch) {
      if (!currentList) {
        currentList = document.createElement('ul');
      }
      const li = document.createElement('li');
      li.appendChild(renderInlineFragment(listMatch[1]));
      currentList.appendChild(li);
      continue;
    }

    const quoteMatch = trimmed.match(/^>\s+(.+)$/);
    if (quoteMatch) {
      flushList();
      const bq = document.createElement('blockquote');
      bq.appendChild(renderInlineFragment(quoteMatch[1]));
      frag.appendChild(bq);
      continue;
    }

    flushList();
    const p = document.createElement('p');
    p.appendChild(renderInlineFragment(trimmed));
    frag.appendChild(p);
  }

  flushList();
  return frag;
}

/**
 * Parses inline markdown tokens into safe DOM nodes.
 * @param {string} text
 * @returns {DocumentFragment}
 */
function renderInlineFragment(text) {
  const frag = document.createDocumentFragment();
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      const strong = document.createElement('strong');
      strong.textContent = token.slice(2, -2);
      frag.appendChild(strong);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      const em = document.createElement('em');
      em.textContent = token.slice(1, -1);
      frag.appendChild(em);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      const code = document.createElement('code');
      code.textContent = token.slice(1, -1);
      frag.appendChild(code);
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch) {
        const href = safeUrl(linkMatch[2]);
        if (href === '#') {
          frag.appendChild(document.createTextNode(linkMatch[1]));
        } else {
          const a = document.createElement('a');
          a.href = href;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = linkMatch[1];
          frag.appendChild(a);
        }
      } else {
        frag.appendChild(document.createTextNode(token));
      }
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    frag.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
  return frag;
}
