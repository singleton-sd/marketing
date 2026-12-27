import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** Public What's new projections (Markdown is canonical). */
export const CLIENT_CHANGELOG_TARGETS = {
  '@singleton-sd/marketing': {
    markdown: 'apps/marketing/CHANGELOG.md',
    data: 'apps/marketing/src/data/changelog.json',
  },
};

const CHANGE_TYPES = { feat: 'New', fix: 'Fixed', perf: 'Improved' };
const DISPLAY_TYPES = ['Breaking', 'New', 'Fixed', 'Improved'];

/** Strip ticket IDs (MKT-n and/or ClickUp 86…) in any order from a subject rest. */
export function stripTicketPrefixes(text) {
  let summary = text.trim();
  for (;;) {
    const next = summary
      .replace(/^[A-Z]{1,5}-\d+\s+/i, '')
      .replace(/^86[a-z0-9]+\s+/i, '');
    if (next === summary) break;
    summary = next;
  }
  return summary.replace(/\s+\(#\d+\)$/, '').trim();
}

const MARKDOWN_BLOCK = /^(?:[-*+]|\d+\.|#{1,6})\s/;
const TRAILER =
  /^(?:breaking change|close[sd]?|fix(?:es|ed)?|resolve[sd]?|refs?|link|ticket|clickup|[a-z-]+-(?:by|session|id)):/i;
/** A line of only ticket IDs or URLs, with or without a closing keyword. */
const REFERENCE =
  /^(?:(?:close[sd]?|fix(?:es|ed)?|resolve[sd]?|refs?|part of)\s)?(?:(?:,|and|\s)*(?:\S*#\d+|[A-Z]{1,5}-\d+|86[a-z0-9]{5,}|https?:\/\/\S+))+\.?$/i;

/**
 * First prose paragraph of a commit body on one line. Markdown lists and
 * headings, with their indented continuation lines, and trailers are not prose.
 */
function firstParagraph(lines) {
  const prose = [];
  let inBlock = false;
  for (const raw of lines) {
    const line = raw.trim();
    const startsBlock = [MARKDOWN_BLOCK, TRAILER, REFERENCE].some((rule) => rule.test(line));
    const isProse = line && !startsBlock && !(inBlock && /^\s/.test(raw));
    if (isProse) prose.push(line);
    else if (prose.length) break;
    inBlock = startsBlock || (inBlock && Boolean(line) && !isProse);
  }
  return prose.join(' ');
}

/** Convert the conventional commits consumed by release into public copy. */
export function clientFacingChanges(messages) {
  return messages.flatMap((message) => {
    const [subject = '', ...bodyLines] = message.split('\n');
    const match = subject.match(/^([a-z]+)(?:\([^)]*\))?(!)?:\s*(.+)$/i);
    const footer = message.match(/^BREAKING CHANGE:\s*([^]+)$/im)?.[1];
    const isBreaking = Boolean(match?.[2] || footer);
    if (!match || (!isBreaking && !Object.hasOwn(CHANGE_TYPES, match[1].toLowerCase()))) {
      return [];
    }

    const summary = stripTicketPrefixes(match[3]);
    const reason = firstParagraph(footer?.split('\n') ?? []) || firstParagraph(bodyLines);

    return [
      {
        type: isBreaking ? 'Breaking' : CHANGE_TYPES[match[1].toLowerCase()],
        summary,
        ...(reason ? { reason } : {}),
      },
    ];
  });
}

export function formatProductChangelog(product, releases) {
  const sections = releases.map((release) => {
    const groups = DISPLAY_TYPES.flatMap((type) => {
      const changes = release.changes.filter((change) => change.type === type);
      if (!changes.length) return [];
      return [
        `### ${type}`,
        '',
        ...changes.flatMap((change) => [
          `- ${change.summary}`,
          ...(change.reason ? ['', `  ${change.reason}`] : []),
          '',
        ]),
      ];
    });
    return [`## ${release.version} — ${release.date}`, '', ...groups].join('\n').trimEnd();
  });
  return `# Changelog\n\nRelease history for **${product}**, generated from conventional commits by the release workflow.\n\n${sections.join('\n\n')}\n`;
}

export function parseProductChangelog(markdown) {
  const releases = [];
  let release;
  let type;
  let change;
  for (const rawLine of markdown.split('\n')) {
    const line = rawLine.trimEnd();
    const releaseMatch = line.match(/^## (\S+) — (\d{4}-\d{2}-\d{2})$/);
    if (releaseMatch) {
      release = { version: releaseMatch[1], date: releaseMatch[2], changes: [] };
      releases.push(release);
      change = undefined;
      continue;
    }
    const typeMatch = line.match(/^### (Breaking|New|Fixed|Improved)$/);
    if (typeMatch) {
      type = typeMatch[1];
      change = undefined;
      continue;
    }
    if (release && type && line.startsWith('- ')) {
      change = { type, summary: line.slice(2) };
      release.changes.push(change);
      continue;
    }
    if (change && /^\s{2}\S/.test(rawLine)) change.reason = rawLine.trim();
  }
  return releases;
}

export function updateClientChangelogs(root, releases, date) {
  for (const release of releases) {
    const targets = CLIENT_CHANGELOG_TARGETS[release.name];
    if (!targets) continue;

    const markdownPath = join(root, targets.markdown);
    const existing = existsSync(markdownPath)
      ? parseProductChangelog(readFileSync(markdownPath, 'utf8'))
      : [];
    const next = [
      {
        version: release.next,
        date,
        changes: clientFacingChanges(release.messages),
      },
      ...existing,
    ];

    mkdirSync(dirname(markdownPath), { recursive: true });
    writeFileSync(markdownPath, formatProductChangelog(release.name, next));

    // The committed JSON is a deployment projection; Markdown is canonical.
    const projected = parseProductChangelog(readFileSync(markdownPath, 'utf8'));
    const dataPath = join(root, targets.data);
    mkdirSync(dirname(dataPath), { recursive: true });
    writeFileSync(
      dataPath,
      `${JSON.stringify({ product: release.name, releases: projected }, null, 2)}\n`,
    );
  }
}
