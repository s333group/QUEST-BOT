import * as fs from 'node:fs';
import * as path from 'node:path';

const XP_FILE = path.join(process.cwd(), 'xp.json');

interface XPEntry {
    xp: number;
    level: number;
    totalQuests: number;
}

export interface Rank {
    title: string;
    emoji: string;
    minLevel: number;
}

export const RANKS: Rank[] = [
    { title: 'Novice',      emoji: '🌱', minLevel: 0  },
    { title: 'Apprentice',  emoji: '🔰', minLevel: 5  },
    { title: 'Adventurer',  emoji: '⚔️',  minLevel: 10 },
    { title: 'Expert',      emoji: '🎯', minLevel: 20 },
    { title: 'Veteran',     emoji: '🛡️',  minLevel: 35 },
    { title: 'Master',      emoji: '💎', minLevel: 50 },
    { title: 'Grandmaster', emoji: '👑', minLevel: 75 },
    { title: 'Legend',      emoji: '🌟', minLevel: 100 },
];

export function getRank(level: number): Rank {
    for (let i = RANKS.length - 1; i >= 0; i--) {
        if (level >= RANKS[i].minLevel) return RANKS[i];
    }
    return RANKS[0];
}

export function xpForLevel(level: number): number {
    return Math.floor(100 * Math.pow(1.18, level));
}

function load(): Record<string, XPEntry> {
    try {
        return JSON.parse(fs.readFileSync(XP_FILE, 'utf-8'));
    } catch {
        return {};
    }
}

function save(data: Record<string, XPEntry>): void {
    fs.writeFileSync(XP_FILE, JSON.stringify(data, null, 2));
}

export interface XPResult {
    xp: number;
    level: number;
    leveledUp: boolean;
    oldLevel: number;
    xpForNext: number;
    totalQuests: number;
}

export function addXP(userId: string, amount: number): XPResult {
    const data = load();
    if (!data[userId]) data[userId] = { xp: 0, level: 0, totalQuests: 0 };

    const entry = data[userId];
    const oldLevel = entry.level;
    entry.xp += amount;
    entry.totalQuests += 1;

    while (entry.xp >= xpForLevel(entry.level + 1)) {
        entry.xp -= xpForLevel(entry.level + 1);
        entry.level += 1;
    }

    save(data);
    return {
        xp: entry.xp,
        level: entry.level,
        leveledUp: entry.level > oldLevel,
        oldLevel,
        xpForNext: xpForLevel(entry.level + 1),
        totalQuests: entry.totalQuests,
    };
}

export function getXP(userId: string): XPEntry & { xpForNext: number } {
    const data = load();
    const entry = data[userId] ?? { xp: 0, level: 0, totalQuests: 0 };
    return { ...entry, xpForNext: xpForLevel(entry.level + 1) };
}

export function getXPLeaderboard(limit = 10): Array<{ userId: string; level: number; xp: number; totalQuests: number }> {
    const data = load();
    return Object.entries(data)
        .map(([userId, e]) => ({ userId, level: e.level, xp: e.xp, totalQuests: e.totalQuests }))
        .sort((a, b) => b.level - a.level || b.xp - a.xp)
        .slice(0, limit);
}
