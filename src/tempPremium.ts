import * as fs from 'node:fs';
import * as path from 'node:path';

const TEMP_PREMIUM_FILE = path.join(process.cwd(), 'tempPremium.json');

function load(): Record<string, number> {
    try {
        return JSON.parse(fs.readFileSync(TEMP_PREMIUM_FILE, 'utf-8'));
    } catch {
        return {};
    }
}

function save(data: Record<string, number>): void {
    fs.writeFileSync(TEMP_PREMIUM_FILE, JSON.stringify(data, null, 2));
}

export function isTempPremium(userId: string): boolean {
    const data = load();
    const expiresAt = data[userId];
    if (!expiresAt) return false;
    if (Date.now() >= expiresAt) {
        delete data[userId];
        save(data);
        return false;
    }
    return true;
}

export function addTempPremium(userId: string, durationMs: number): number {
    const data = load();
    const expiresAt = Date.now() + durationMs;
    data[userId] = expiresAt;
    save(data);
    return expiresAt;
}

export function getTempPremiumExpiry(userId: string): number | null {
    const data = load();
    const expiresAt = data[userId];
    if (!expiresAt || Date.now() >= expiresAt) return null;
    return expiresAt;
}

export function removeTempPremium(userId: string): boolean {
    const data = load();
    if (!data[userId]) return false;
    delete data[userId];
    save(data);
    return true;
}

export function cleanupExpiredTemp(): number {
    const data = load();
    const now = Date.now();
    let removed = 0;
    for (const [userId, expiresAt] of Object.entries(data)) {
        if (now >= expiresAt) {
            delete data[userId];
            removed++;
        }
    }
    if (removed > 0) save(data);
    return removed;
}
