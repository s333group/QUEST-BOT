import { Client, EmbedBuilder, TextChannel, Colors, ButtonBuilder, ButtonStyle, ActionRowBuilder } from 'discord.js';
import { QuestClient } from './questClient';
import { Quest } from './quest';

const POLL_INTERVAL_MS = 5 * 60 * 1000;
const CDN_BASE = 'https://cdn.discordapp.com/quest-media';

function getQuestImage(questId: string, asset: string): string {
    return `${CDN_BASE}/${questId}/${asset}.png`;
}

function getTaskLabel(tasks: Record<string, any>): string {
    const types: Record<string, string> = {
        WATCH_VIDEO: 'Watch Video',
        WATCH_VIDEO_ON_MOBILE: 'Watch Video (Mobile)',
        PLAY_ON_DESKTOP: 'Play on Desktop',
        STREAM_ON_DESKTOP: 'Stream on Desktop',
        PLAY_ACTIVITY: 'Play Activity',
    };
    for (const [key, label] of Object.entries(types)) {
        if (tasks[key]) return label;
    }
    return 'Unknown';
}

function getDaysLeft(expiresAt: string): string {
    const diff = new Date(expiresAt).getTime() - Date.now();
    if (diff <= 0) return 'Expired';
    const days = Math.floor(diff / 86400000);
    if (days === 0) return 'Expires today';
    return `in ${days} day${days !== 1 ? 's' : ''}`;
}

function parseColor(hex: string | undefined): number {
    if (!hex) return Colors.Blurple;
    const clean = hex.replace(/^#/, '');
    const parsed = parseInt(clean, 16);
    return isNaN(parsed) ? Colors.Blurple : parsed;
}

let _trackedCount = 0;
export function getTrackedQuestCount(): number { return _trackedCount; }

export function startQuestWatcher(
    discordClient: Client,
    announcementChannelId: string,
    watcherToken: string,
    onNewQuest?: (client: Client, quest: Quest) => Promise<void>,
) {
    const questClient = new QuestClient(watcherToken);
    const seenQuestIds = new Set<string>();
    let initialized = false;

    async function poll() {
        try {
            const manager = await questClient.fetchQuests();
            const all = manager.list();

            for (const quest of all) {
                if (seenQuestIds.has(quest.id)) continue;
                seenQuestIds.add(quest.id);

                if (initialized && !quest.isExpired() && !quest.isCompleted()) {
                    await announceQuest(discordClient, announcementChannelId, quest);
                    if (onNewQuest) {
                        try { await onNewQuest(discordClient, quest); } catch { }
                    }
                }
            }

            _trackedCount = seenQuestIds.size;

            if (!initialized) {
                initialized = true;
                console.log(`[QuestWatcher] Initialized. Tracking ${seenQuestIds.size} existing quest(s). New quests will be announced in <#${announcementChannelId}>.`);
            }
        } catch (err: any) {
            console.error('[QuestWatcher] Poll error:', err.message);
        }
    }

    poll();
    setInterval(poll, POLL_INTERVAL_MS);
}

async function announceQuest(client: Client, channelId: string, quest: Quest) {
    try {
        const channel = await client.channels.fetch(channelId) as TextChannel;
        if (!channel?.isTextBased()) return;

        const config = quest.config;
        const questName = config.messages.quest_name;
        const gameName = config.messages.game_title;
        const publisher = config.messages.game_publisher || 'Unknown';
        const daysLeft = getDaysLeft(config.expires_at);
        const taskLabel = getTaskLabel(config.task_config.tasks);
        const heroImage = getQuestImage(config.id, config.assets.hero);
        const questLink = `https://discord.com/quests/${config.id}`;
        const questId = quest.id;

        const embed = new EmbedBuilder()
            .setTitle('New Quest Available!')
            .setColor(parseColor(config.colors?.primary))
            .setImage(heroImage)
            .addFields(
                {
                    name: 'Quest Info',
                    value: `**Duration:** 0 - ${daysLeft}\n**Game:** ${gameName}\n**Publisher:** ${publisher}`,
                    inline: false,
                },
                {
                    name: 'Tasks',
                    value: `${taskLabel}\n**ID:** ${questId}`,
                    inline: false,
                },
                {
                    name: '\u200b',
                    value: `${gameName} — Use \`!quest\` to start or \`!questall\` to solve everything.\nNo token yet? Use \`!link\` to get started.`,
                    inline: false,
                },
            )
            .setFooter({ text: questName });

        const button = new ButtonBuilder()
            .setLabel('View Quest')
            .setStyle(ButtonStyle.Link)
            .setURL(questLink);

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button);

        await channel.send({ content: '@everyone', embeds: [embed], components: [row], allowedMentions: { parse: ['everyone'] } });
        console.log(`[QuestWatcher] Announced new quest: "${questName}" (${questId})`);
    } catch (err: any) {
        console.error('[QuestWatcher] Failed to announce quest:', err.message);
    }
}
