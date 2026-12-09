#!/usr/bin/env node
// Keeps the reviewed advisory exceptions in one place. The record is
// scripts/security/unfixable-advisories.txt; dependency-review's allow-ghsas
// list and Trivy's ignore file are hand-maintained copies. This module parses
// all three and reports any drift. Run through exceptions-sync.test.mjs.
import { readFileSync } from 'node:fs';

/** `GHSA|CVE or -|package|reason|review-by` lines → [{ghsa, cve}] */
export function parseAdvisories(text) {
    const entries = [];
    for (const raw of text.split('\n')) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const parts = line.split('|').map((part) => part.trim());
        if (parts.length !== 5 || !/^GHSA(-[a-z0-9]{4}){3}$/.test(parts[0])) {
            throw new Error(`bad advisory entry: ${line}`);
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(parts[4])) {
            throw new Error(`advisory entry without a review-by date: ${line}`);
        }
        entries.push({ ghsa: parts[0], cve: parts[1] === '-' ? null : parts[1] });
    }
    return entries;
}

/** The `allow-ghsas:` block list of the dependency-review config. */
export function parseAllowGhsas(yaml) {
    const ids = [];
    let inList = false;
    for (const raw of yaml.split('\n')) {
        const line = raw.replace(/#.*$/, '').trimEnd();
        if (/^allow-ghsas:\s*$/.test(line)) {
            inList = true;
            continue;
        }
        if (/^allow-ghsas:\s*\[\s*\]\s*$/.test(line)) return [];
        if (!inList) continue;
        const item = /^\s+-\s+(\S+)\s*$/.exec(line);
        if (item) ids.push(item[1]);
        else if (line.trim() !== '') inList = false;
    }
    return ids;
}

/** Trivy ignore-file IDs (first token of each non-comment line). */
export function parseTrivyIgnore(text) {
    return text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        .map((line) => line.split(/\s+/)[0]);
}

/** Returns human-readable drift messages; empty when all three agree. */
export function findDrift({ advisories, allowGhsas, trivyIds }) {
    const problems = [];
    const recorded = new Set(advisories.map((entry) => entry.ghsa));
    for (const entry of advisories) {
        if (!allowGhsas.includes(entry.ghsa)) {
            problems.push(`${entry.ghsa} is recorded but missing from allow-ghsas`);
        }
        if (!trivyIds.includes(entry.ghsa) && !(entry.cve && trivyIds.includes(entry.cve))) {
            problems.push(`${entry.ghsa} is recorded but missing from trivyignore`);
        }
    }
    for (const id of allowGhsas) {
        if (!recorded.has(id)) problems.push(`allow-ghsas lists ${id}, which is not recorded`);
    }
    const known = new Set(advisories.flatMap((entry) => [entry.ghsa, entry.cve].filter(Boolean)));
    for (const id of trivyIds) {
        if (!known.has(id)) problems.push(`trivyignore lists ${id}, which is not recorded`);
    }
    return problems;
}

export function checkRepo(root) {
    const read = (path) => readFileSync(new URL(path, root), 'utf8');
    return findDrift({
        advisories: parseAdvisories(read('scripts/security/unfixable-advisories.txt')),
        allowGhsas: parseAllowGhsas(read('.github/dependency-review-config.yml')),
        trivyIds: parseTrivyIgnore(read('scripts/security/trivyignore')),
    });
}
