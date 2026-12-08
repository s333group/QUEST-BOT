import * as fs from 'node:fs';
import * as path from 'node:path';

const STATS_FILE = path.join(process.cwd(), 'stats.json');

interface UserStats {
    questsCompleted: number;
    lastQuestAt: number | null;
}

function load(): Record<string, UserStats> {
    try {
        return JSON.parse(fs.readFileSync(STATS_FILE, 'utf-8'));
    } catch {
        return {};
    }
}

function save(data: Record<string, UserStats>): void {
    fs.writeFileSync(STATS_FILE, JSON.stringify(data, null, 2));
}

export function recordQuestComplete(userId: string, count = 1): void {
    const data = load();
    if (!data[userId]) data[userId] = { questsCompleted: 0, lastQuestAt: null };
    data[userId].questsCompleted += count;
    data[userId].lastQuestAt = Date.now();
    save(data);
}

export function getStats(userId: string): UserStats {
    const data = load();
    return data[userId] ?? { questsCompleted: 0, lastQuestAt: null };
}

export function getLeaderboard(limit = 10): { userId: string; questsCompleted: number }[] {
    const data = load();
    return Object.entries(data)
        .map(([userId, s]) => ({ userId, questsCompleted: s.questsCompleted }))
        .sort((a, b) => b.questsCompleted - a.questsCompleted)
        .slice(0, limit);
}
