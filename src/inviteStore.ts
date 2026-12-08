import * as fs from 'node:fs';
import * as path from 'node:path';

const INVITE_FILE = path.join(process.cwd(), 'invites.json');

interface InviteData {
    counts: Record<string, number>;
    codes: Record<string, string>;
}

function load(): InviteData {
    try {
        return JSON.parse(fs.readFileSync(INVITE_FILE, 'utf-8'));
    } catch {
        return { counts: {}, codes: {} };
    }
}

function save(data: InviteData): void {
    fs.writeFileSync(INVITE_FILE, JSON.stringify(data, null, 2));
}

export function recordInvite(inviterId: string): number {
    const data = load();
    data.counts[inviterId] = (data.counts[inviterId] ?? 0) + 1;
    save(data);
    return data.counts[inviterId];
}

export function getInviteCount(userId: string): number {
    const data = load();
    return data.counts[userId] ?? 0;
}

export function getInviteLeaderboard(limit = 10): { userId: string; count: number }[] {
    const data = load();
    return Object.entries(data.counts)
        .map(([userId, count]) => ({ userId, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, limit);
}

export function registerInviteCode(code: string, userId: string): void {
    const data = load();
    data.codes[code] = userId;
    save(data);
}

export function getInviteOwner(code: string): string | null {
    const data = load();
    return data.codes[code] ?? null;
}
