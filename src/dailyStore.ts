import * as fs from 'node:fs';
import * as path from 'node:path';

const DAILY_FILE = path.join(process.cwd(), 'daily.json');

interface DailyEntry {
    lastClaim: string | null;
    streak: number;
}

function todayUTC(): string {
    return new Date().toISOString().slice(0, 10);
}

function yesterdayUTC(): string {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
}

function load(): Record<string, DailyEntry> {
    try {
        return JSON.parse(fs.readFileSync(DAILY_FILE, 'utf-8'));
    } catch {
        return {};
    }
}

function save(data: Record<string, DailyEntry>): void {
    fs.writeFileSync(DAILY_FILE, JSON.stringify(data, null, 2));
}

export interface DailyResult {
    claimed: boolean;
    xpAwarded: number;
    streak: number;
    nextClaimTs: number;
}

const BASE_XP = 50;
const STREAK_BONUS_PER_DAY = 10;
const MAX_STREAK_BONUS = 200;

export function claimDaily(userId: string): DailyResult {
    const data = load();
    const today = todayUTC();
    const yesterday = yesterdayUTC();

    if (!data[userId]) data[userId] = { lastClaim: null, streak: 0 };
    const entry = data[userId];

    const tomorrowDate = new Date();
    tomorrowDate.setUTCDate(tomorrowDate.getUTCDate() + 1);
    tomorrowDate.setUTCHours(0, 0, 0, 0);
    const nextClaimTs = Math.floor(tomorrowDate.getTime() / 1000);

    if (entry.lastClaim === today) {
        return { claimed: false, xpAwarded: 0, streak: entry.streak, nextClaimTs };
    }

    const newStreak = entry.lastClaim === yesterday ? entry.streak + 1 : 1;
    const bonus = Math.min(STREAK_BONUS_PER_DAY * (newStreak - 1), MAX_STREAK_BONUS);
    const xpAwarded = BASE_XP + bonus;

    data[userId] = { lastClaim: today, streak: newStreak };
    save(data);
    return { claimed: true, xpAwarded, streak: newStreak, nextClaimTs };
}

export function getDailyStreak(userId: string): number {
    const data = load();
    return data[userId]?.streak ?? 0;
}
