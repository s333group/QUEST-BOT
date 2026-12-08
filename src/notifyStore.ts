import * as fs from 'node:fs';
import * as path from 'node:path';

const NOTIFY_FILE = path.join(process.cwd(), 'notify.json');

function load(): string[] {
    try {
        return JSON.parse(fs.readFileSync(NOTIFY_FILE, 'utf-8'));
    } catch {
        return [];
    }
}

function save(data: string[]): void {
    fs.writeFileSync(NOTIFY_FILE, JSON.stringify(data, null, 2));
}

export function subscribeNotify(userId: string): boolean {
    const data = load();
    if (data.includes(userId)) return false;
    data.push(userId);
    save(data);
    return true;
}

export function unsubscribeNotify(userId: string): boolean {
    const data = load();
    const idx = data.indexOf(userId);
    if (idx === -1) return false;
    data.splice(idx, 1);
    save(data);
    return true;
}

export function isSubscribed(userId: string): boolean {
    return load().includes(userId);
}

export function getSubscribers(): string[] {
    return load();
}

export function getSubscriberCount(): number {
    return load().length;
}
