// Descubrimiento de skills (`SKILL.md`) en carpetas de proyecto y de usuario, para /skills.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function expandHomePath(rawPath, homeDir = os.homedir()) {
  if (typeof rawPath !== 'string' || !rawPath) return '';
  const trimmed = rawPath.trim();
  if (trimmed === '~') return homeDir;
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    const parts = trimmed.slice(2).split(/[/\\]+/).filter(Boolean);
    return path.join(homeDir, ...parts);
  }
  return trimmed;
}

export function discoverSkillsInDirectories(dirs = [], { homeDir = os.homedir(), detailed = false } = {}) {
  const found = [];
  const seen = new Set();
  const isProtectedDotDir = (dirPath) => /(?:^|[/\\])\.(?:claude|codex)(?:[/\\]|$)/i.test(dirPath);
  const parseSkillName = (skillMdPath, fallbackName) => {
    if (isProtectedDotDir(skillMdPath)) return fallbackName;
    try {
      const head = fs.readFileSync(skillMdPath, 'utf8').slice(0, 1024);
      const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(head);
      if (fm) {
        const m = /^name:\s*['"]?([^\r\n'"]+)['"]?\s*$/m.exec(fm[1]);
        if (m?.[1]?.trim()) return m[1].trim();
      }
    } catch { /* fallback */ }
    return fallbackName;
  };
  const inferOriginLabel = (rawInputDir, expandedDir) => {
    if (typeof rawInputDir === 'string' && rawInputDir.startsWith('~')) {
      return rawInputDir.replace(/\\/g, '/');
    }
    const norm = expandedDir.replace(/\\/g, '/');
    if (norm.includes('/.claude/skills')) return '.claude/skills';
    if (norm.includes('/.codex/skills')) return '.codex/skills';
    if (norm.includes('/.agents/skills')) return '.agents/skills';
    if (norm.includes('/.dsh/skills')) return '.dsh/skills';
    return path.basename(expandedDir) || 'skills';
  };
  const scanDir = (expandedDir, originLabel) => {
    if (typeof expandedDir !== 'string' || !expandedDir) return;
    let entries;
    try {
      entries = fs.readdirSync(expandedDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      // Mismo alcance que dsh-skill-filesystem: un solo nivel y sin carpetas ocultas (.system, .trash).
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const subDir = path.join(expandedDir, entry.name);
      const skillMd = path.join(subDir, 'SKILL.md');
      if (fs.existsSync(skillMd)) {
        const skillName = parseSkillName(skillMd, entry.name);
        if (!seen.has(skillName)) {
          seen.add(skillName);
          found.push(detailed ? { name: skillName, source: originLabel } : skillName);
        }
      }
    }
  };
  for (const rawDir of dirs) {
    const item = typeof rawDir === 'object' && rawDir !== null
      ? { path: expandHomePath(rawDir.path, homeDir), source: rawDir.source || rawDir.path }
      : { path: expandHomePath(rawDir, homeDir), source: undefined };
    if (!item.path) continue;
    const originLabel = item.source || inferOriginLabel(typeof rawDir === 'string' ? rawDir : item.path, item.path);
    scanDir(item.path, originLabel);
  }
  return found;
}
