import { readFileSync, writeFileSync, existsSync } from 'fs';

const PREMIUM_FILE = './premium.json';

function load(): Set<string> {
    if (!existsSync(PREMIUM_FILE)) return new Set();
    try {
        const data = JSON.parse(readFileSync(PREMIUM_FILE, 'utf-8'));
        return new Set<string>(data);
    } catch {
        return new Set();
    }
}

function save(users: Set<string>) {
    writeFileSync(PREMIUM_FILE, JSON.stringify([...users], null, 2));
}

const premiumUsers = load();

export function isPremium(userId: string): boolean {
    return premiumUsers.has(userId);
}

export function addPremium(userId: string): boolean {
    if (premiumUsers.has(userId)) return false;
    premiumUsers.add(userId);
    save(premiumUsers);
    return true;
}

export function removePremium(userId: string): boolean {
    if (!premiumUsers.has(userId)) return false;
    premiumUsers.delete(userId);
    save(premiumUsers);
    return true;
}

export function listPremium(): string[] {
    return [...premiumUsers];
}
