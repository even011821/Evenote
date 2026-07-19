import { marked } from 'marked';
import TurndownService from 'turndown';

marked.setOptions({
  gfm: true,
  breaks: true
});

const externalPattern = /^(https?:|data:|blob:|file:|evennote-asset:)/i;

export function assetSrcFromMarkdown(src) {
  if (!src || externalPattern.test(src)) {
    return src;
  }

  const cleanPath = src.replace(/^\.?\//, '');
  return `evennote-asset:///${encodeURIComponent(cleanPath)}`;
}

export function markdownPathFromAssetSrc(src) {
  if (!src?.startsWith('evennote-asset:///')) {
    return src;
  }

  return decodeURIComponent(src.replace('evennote-asset:///', ''));
}

function normalizeTaskLists(html) {
  if (typeof document === 'undefined') {
    return html;
  }

  const template = document.createElement('template');
  template.innerHTML = html;

  for (const list of template.content.querySelectorAll('ul')) {
    const items = Array.from(list.children).filter((child) => child.tagName === 'LI');
    if (items.length === 0 || !items.every((item) => item.querySelector(':scope > input[type="checkbox"]'))) {
      continue;
    }

    list.setAttribute('data-type', 'taskList');

    for (const item of items) {
      const input = item.querySelector(':scope > input[type="checkbox"]');
      const checked = input.checked || input.hasAttribute('checked');
      input.remove();

      const content = item.innerHTML.trim();
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      const styler = document.createElement('span');
      const body = document.createElement('div');

      checkbox.type = 'checkbox';
      if (checked) {
        checkbox.setAttribute('checked', 'checked');
      }

      body.innerHTML = /<(p|ul|ol|pre|blockquote|h[1-6]|table)\b/i.test(content)
        ? content
        : `<p>${content}</p>`;

      label.append(checkbox, styler);
      item.innerHTML = '';
      item.setAttribute('data-type', 'taskItem');
      item.setAttribute('data-checked', String(checked));
      item.append(label, body);
    }
  }

  return template.innerHTML;
}

export function markdownToHtml(markdown) {
  const html = marked.parse(markdown || '');

  const htmlWithAssets = String(html).replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'][^>]*>)/gi, (_match, start, src, end) => {
    return `${start}${assetSrcFromMarkdown(src)}${end}`;
  });

  return normalizeTaskLists(htmlWithAssets);
}

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced',
  bulletListMarker: '-'
});

turndown.keep(['kbd', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);

turndown.addRule('evennoteImages', {
  filter: 'img',
  replacement(_content, node) {
    const src = markdownPathFromAssetSrc(node.getAttribute('src') || '');
    const alt = node.getAttribute('alt') || '';
    const title = node.getAttribute('title');
    const titlePart = title ? ` "${title.replace(/"/g, '\\"')}"` : '';

    if (!src) {
      return '';
    }

    return `![${alt}](${src}${titlePart})`;
  }
});

turndown.addRule('tiptapTaskItems', {
  filter(node) {
    return node.nodeName === 'LI' && node.getAttribute('data-type') === 'taskItem';
  },
  replacement(content, node) {
    const checked = node.getAttribute('data-checked') === 'true' ? 'x' : ' ';
    const text = content.trim().replace(/\n+/g, '\n  ');
    return `- [${checked}] ${text}\n`;
  }
});

turndown.addRule('coloredText', {
  filter(node) {
    return node.nodeName === 'SPAN' && Boolean(node.getAttribute('style')?.includes('color'));
  },
  replacement(content, node) {
    const style = node.getAttribute('style') || '';
    return `<span style="${style}">${content}</span>`;
  }
});

export function htmlToMarkdown(html) {
  return `${turndown.turndown(html || '').trim()}\n`;
}
