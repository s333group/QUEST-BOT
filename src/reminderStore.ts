import * as fs from 'node:fs';
import * as path from 'node:path';

const REMINDER_FILE = path.join(process.cwd(), 'reminders.json');

interface ReminderEntry {
    userId: string;
    message: string;
    fireAt: number;
}

function load(): ReminderEntry[] {
    try {
        return JSON.parse(fs.readFileSync(REMINDER_FILE, 'utf-8'));
    } catch {
        return [];
    }
}

function save(data: ReminderEntry[]): void {
    fs.writeFileSync(REMINDER_FILE, JSON.stringify(data, null, 2));
}

export function addReminder(userId: string, message: string, fireAt: number): void {
    const data = load();
    data.push({ userId, message, fireAt });
    save(data);
}

export function pollReminders(): ReminderEntry[] {
    const data = load();
    const now = Date.now();
    const due = data.filter((r) => r.fireAt <= now);
    const remaining = data.filter((r) => r.fireAt > now);
    if (due.length > 0) save(remaining);
    return due;
}

export function parseDuration(input: string): number | null {
    const regex = /(\d+)\s*(d|h|m|s)/gi;
    let total = 0;
    let matched = false;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(input)) !== null) {
        matched = true;
        const n = parseInt(m[1], 10);
        switch (m[2].toLowerCase()) {
            case 'd': total += n * 86400000; break;
            case 'h': total += n * 3600000;  break;
            case 'm': total += n * 60000;    break;
            case 's': total += n * 1000;     break;
        }
    }
    return matched ? total : null;
}
