import { EmbedBuilder, Colors, TextChannel, Message } from 'discord.js';
import type { Client } from 'discord.js';

export interface QuestPanelData {
    questName: string;
    gameName: string;
    taskLabel: string;
    taskDuration: string;
    orbYield: number;
    targetSeconds: number;
    startedAt: number;
}

const ORB_ICON = '<:orbicon:1554278450397716531>';
const BAR_LEN = 10;

const PINK_LIVE = 0xffb6c1;
const PINK_SOFT = 0xffc0cb;
const PINK_DONE = 0xff85a2;
const PINK_FAIL = 0xff5c7a;

function progressBar(pct: number): string {
    const filled = Math.round((pct / 100) * BAR_LEN);
    return `\`${'█'.repeat(filled)}${'░'.repeat(BAR_LEN - filled)}\``;
}

export class QuestPanel {
    private client: Client;
    private channelId: string;
    private data: QuestPanelData;
    private message: Message | null = null;
    private lines: string[] = [];
    private lastEdit = 0;

    constructor(client: Client, channelId: string, data: QuestPanelData) {
        this.client = client;
        this.channelId = channelId;
        this.data = data;
    }

    async start() {
        try {
            const channel = await this.client.channels.fetch(this.channelId) as TextChannel;
            if (!channel?.isTextBased()) return;
            const embed = this.buildEmbed(0, this.data.targetSeconds);
            this.message = await channel.send({ embeds: [embed] });
        } catch { }
    }

    private buildEmbed(doneSec: number, targetSec: number): EmbedBuilder {
        const pct = targetSec > 0 ? Math.min(100, Math.round((doneSec / targetSec) * 100)) : 0;
        const remainSec = Math.max(0, targetSec - doneSec);
        const remainMin = Math.ceil(remainSec / 60);
        const now = new Date();
        const timeStr = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });

        const prolog = this.lines.slice(-14).map((l, i) => `[${this.lines.length - Math.min(14, this.lines.length) + i + 1}] ${l}`).join('\n') || '[1] Waiting...';

        const desc = [
            `🎀 **${this.data.gameName}** 🎀`,
            `> ${this.data.questName}`,
            '',
            `**Status:** 🌸 Live`,
            `**Progress:** ${progressBar(pct)} **${pct}%**  —  ${remainMin} min remaining`,
            `**Yield:** ${ORB_ICON} ${this.data.orbYield} Orbs (Discord Orb)`,
            '',
            `🎀 **LIVE** · Updated ${timeStr}`,
            `⚡ ${this.data.taskLabel} · ${this.data.taskDuration}`,
            '```prolog',
            prolog,
            '```',
        ].join('\n');

        return new EmbedBuilder()
            .setColor(PINK_LIVE)
            .setTitle('🎀 Executing Quest… 🎀')
            .setDescription(desc)
            .setFooter({ text: '🌸 pookiee theme · made with love 🎀' });
    }

    async push(line: string) {
        this.lines.push(line);
        await this.edit(0, this.data.targetSeconds, true);
    }

    async update(doneSec: number, targetSec: number = this.data.targetSeconds) {
        const now = Date.now();
        if (now - this.lastEdit < 2500) return;
        this.lastEdit = now;
        await this.edit(doneSec, targetSec, false);
    }

    private async edit(doneSec: number, targetSec: number, force: boolean) {
        if (!this.message) return;
        if (!force) {
            const now = Date.now();
            if (now - this.lastEdit < 2500) return;
        }
        try {
            const embed = this.buildEmbed(doneSec, targetSec);
            await this.message.edit({ embeds: [embed] });
        } catch { }
    }

    async complete(doneSec: number = this.data.targetSeconds) {
        if (!this.message) return;
        try {
            const now = new Date();
            const timeStr = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
            const prolog = this.lines.slice(-14).map((l, i) => `[${this.lines.length - Math.min(14, this.lines.length) + i + 1}] ${l}`).join('\n') || '[1] Done.';

            const desc = [
                `🎀 **${this.data.gameName}** 🎀`,
                `> ${this.data.questName}`,
                '',
                `**Status:** 🌸 Complete`,
                `**Progress:** ${progressBar(100)} **100%**`,
                `**Yield:** ${ORB_ICON} ${this.data.orbYield} Orbs (Discord Orb)`,
                '',
                `🎀 **Completed** · ${timeStr}`,
                `⚡ ${this.data.taskLabel} · ${this.data.taskDuration}`,
                '```prolog',
                prolog,
                '```',
            ].join('\n');

            const embed = new EmbedBuilder()
                .setColor(PINK_DONE)
                .setTitle('🌸 Quest Complete! 🎀')
                .setDescription(desc)
                .setFooter({ text: '🌸 pookiee theme · made with love 🎀' });

            await this.message.edit({ embeds: [embed] });
        } catch { }
    }

    async fail(reason: string) {
        if (!this.message) return;
        try {
            this.lines.push(`❌ ${reason}`);
            const prolog = this.lines.slice(-14).map((l, i) => `[${i + 1}] ${l}`).join('\n');

            const desc = [
                `🎀 **${this.data.gameName}** 🎀`,
                `> ${this.data.questName}`,
                '',
                `**Status:** 💔 Failed`,
                `**Reason:** ${reason}`,
                '',
                '```prolog',
                prolog,
                '```',
            ].join('\n');

            const embed = new EmbedBuilder()
                .setColor(PINK_FAIL)
                .setTitle('💔 Quest Failed')
                .setDescription(desc)
                .setFooter({ text: '🌸 pookiee theme · made with love 🎀' });

            await this.message.edit({ embeds: [embed] });
        } catch { }
    }
}