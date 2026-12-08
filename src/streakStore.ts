import * as fs from 'node:fs';
import * as path from 'node:path';

const STREAK_FILE = path.join(process.cwd(), 'streaks.json');

interface StreakEntry {
    streak: number;
    longestStreak: number;
    lastQuestDate: string | null;
}

export interface StreakResult {
    streak: number;
    longestStreak: number;
    isNew: boolean;
    hitMilestone: number | null;
}

function load(): Record<string, StreakEntry> {
    try {
        return JSON.parse(fs.readFileSync(STREAK_FILE, 'utf-8'));
    } catch {
        return {};
    }
}

function save(data: Record<string, StreakEntry>): void {
    fs.writeFileSync(STREAK_FILE, JSON.stringify(data, null, 2));
}

function todayUTC(): string {
    return new Date().toISOString().slice(0, 10);
}

function yesterdayUTC(): string {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

function milestoneBonus(streak: number): number | null {
    if (streak === 7) return 1;
    if (streak === 14) return 2;
    if (streak === 30) return 3;
    if (streak === 100) return 7;
    return null;
}

export function recordQuestStreak(userId: string): StreakResult {
    const data = load();
    const today = todayUTC();
    const yesterday = yesterdayUTC();

    if (!data[userId]) {
        data[userId] = { streak: 1, longestStreak: 1, lastQuestDate: today };
        save(data);
        return { streak: 1, longestStreak: 1, isNew: true, hitMilestone: null };
    }

    const entry = data[userId];

    if (entry.lastQuestDate === today) {
        return { streak: entry.streak, longestStreak: entry.longestStreak, isNew: false, hitMilestone: null };
    }

    const newStreak = entry.lastQuestDate === yesterday ? entry.streak + 1 : 1;
    const newLongest = Math.max(newStreak, entry.longestStreak);
    data[userId] = { streak: newStreak, longestStreak: newLongest, lastQuestDate: today };
    save(data);

    const milestone = milestoneBonus(newStreak) !== null ? newStreak : null;
    return { streak: newStreak, longestStreak: newLongest, isNew: true, hitMilestone: milestone };
}

export function getStreakBonusDays(streak: number): number {
    return milestoneBonus(streak) ?? 0;
}

export function getStreak(userId: string): StreakEntry {
    const data = load();
    return data[userId] ?? { streak: 0, longestStreak: 0, lastQuestDate: null };
}
