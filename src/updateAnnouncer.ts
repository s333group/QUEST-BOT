import { Client, EmbedBuilder, Colors, TextChannel } from 'discord.js';
import * as fs from 'node:fs';
import * as path from 'node:path';

const UPDATES_FILE = path.join(process.cwd(), 'updates.json');
const UPDATE_CHANNEL_ID = '1491651218508873769';

interface UpdateEntry {
    id: string;
    title: string;
    description: string;
    sent: boolean;
}

function loadUpdates(): UpdateEntry[] {
    if (!fs.existsSync(UPDATES_FILE)) return [];
    return JSON.parse(fs.readFileSync(UPDATES_FILE, 'utf-8'));
}

function saveUpdates(updates: UpdateEntry[]) {
    fs.writeFileSync(UPDATES_FILE, JSON.stringify(updates, null, 2));
}

export async function announceUpdates(client: Client) {
    const updates = loadUpdates();
    const unsent = updates.filter(u => !u.sent);
    if (unsent.length === 0) return;

    let channel: TextChannel;
    try {
        channel = await client.channels.fetch(UPDATE_CHANNEL_ID) as TextChannel;
        if (!channel?.isTextBased()) return;
    } catch {
        console.error('[UpdateAnnouncer] Could not fetch update channel.');
        return;
    }

    for (const update of unsent) {
        const embed = new EmbedBuilder()
            .setColor(Colors.Green)
            .setTitle(`🛠️ Bot Update — ${update.title}`)
            .setDescription(update.description)
            .setFooter({ text: 'Made By @MiBombo.kitto' })
            .setTimestamp();

        try {
            await channel.send({ content: '@everyone', embeds: [embed], allowedMentions: { parse: ['everyone'] } });
            update.sent = true;
            saveUpdates(updates);
            console.log(`[UpdateAnnouncer] Sent update: ${update.id}`);
        } catch (err: any) {
            console.error(`[UpdateAnnouncer] Failed to send update ${update.id}:`, err.message);
        }
    }
}
