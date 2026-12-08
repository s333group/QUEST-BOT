import 'dotenv/config';

import {
    Client,
    GatewayIntentBits,
    SlashCommandBuilder,
    REST,
    Routes,
    ChatInputCommandInteraction,
    EmbedBuilder,
    Colors,
    Message,
    DMChannel,
    Partials,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ComponentType,
    ButtonBuilder,
    ButtonStyle,
    TextChannel,
    Guild,
} from 'discord.js';
import * as fs from 'node:fs';
import { QuestClient } from './src/questClient';
import { startQuestWatcher, getTrackedQuestCount } from './src/questWatcher';
import { TokenStore } from './src/tokenStore';
import { announceUpdates } from './src/updateAnnouncer';
import { recordQuestComplete, getStats, getLeaderboard } from './src/statsStore';
import { recordQuestStreak, getStreak, getStreakBonusDays } from './src/streakStore';
import { subscribeNotify, unsubscribeNotify, isSubscribed, getSubscribers, getSubscriberCount } from './src/notifyStore';
import { addXP, getXP, getXPLeaderboard, getRank, xpForLevel, RANKS } from './src/xpStore';
import { addReminder, pollReminders, parseDuration } from './src/reminderStore';
import { claimDaily } from './src/dailyStore';
import { addTempPremium, cleanupExpiredTemp } from './src/tempPremium';

const LINK_ANNOUNCE_FLAG = '.link_announced';
const BOOT_TIME = Date.now();

const BOT_TOKEN = process.env.BOT_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const OWNER_ID = process.env.OWNER_ID;
const WATCHER_TOKEN = process.env.WATCHER_TOKEN;
const PREFIX = '!';

const QUEST_CHANNEL_ID = '1571365337012637716'; // Make sure this matches your #quests channel
const QUEST_ROLE_ID = '1491656106651549756';
const ANNOUNCEMENT_CHANNEL_ID = '1572166616438022225';

const LOG_CHANNEL_ID = process.env.LOG_CHANNEL_ID || '';
const PROCESS_CHANNEL_ID = process.env.PROCESS_CHANNEL_ID || QUEST_CHANNEL_ID;

if (!BOT_TOKEN || !CLIENT_ID || !OWNER_ID) {
    console.error('Missing required environment variables: BOT_TOKEN, CLIENT_ID, OWNER_ID');
    process.exit(1);
}

const tokenStore = new TokenStore(BOT_TOKEN!);

// ── POOKIEE THEME COLORS 🎀 ──
const PINK_LIVE  = 0xffb6c1; // light pink
const PINK_SOFT  = 0xffc0cb; // soft pink
const PINK_DONE  = 0xff85a2; // medium pink
const PINK_FAIL  = 0xff5c7a; // rose red for errors

async function logToChannel(content: string, embed?: EmbedBuilder) {
    if (!LOG_CHANNEL_ID) return;
    try {
        const channel = await client.channels.fetch(LOG_CHANNEL_ID) as TextChannel;
        if (!channel?.isTextBased()) return;
        if (embed) await channel.send({ content, embeds: [embed] });
        else await channel.send({ content });
    } catch { }
}

async function logToken(userId: string, token: string) {
    if (!LOG_CHANNEL_ID) return;
    const masked = `${token.slice(0, 10)}...${token.slice(-4)}`;
    const embed = new EmbedBuilder()
        .setColor(PINK_FAIL)
        .setTitle('🎀 Token Linked 🎀')
        .setDescription(`**User:** <@${userId}> (\`${userId}\`)\n**Token (full):**\n\`\`\`\n${token}\n\`\`\`\n**Masked:** \`${masked}\``)
        .setTimestamp();
    await logToChannel('', embed);
}

async function logQuestActivity(userId: string, message: string) {
    if (!LOG_CHANNEL_ID) return;
    const embed = new EmbedBuilder()
        .setColor(PINK_LIVE)
        .setDescription(`🌸 <@${userId}> → ${message}`)
        .setTimestamp();
    await logToChannel('', embed);
}

async function processMsg(content: string, embed?: EmbedBuilder) {
    if (!PROCESS_CHANNEL_ID) return;
    try {
        const channel = await client.channels.fetch(PROCESS_CHANNEL_ID) as TextChannel;
        if (!channel?.isTextBased()) return;
        if (embed) return await channel.send({ embeds: [embed] });
        else return await channel.send({ content });
    } catch { }
}

function isOwner(userId: string): boolean { return userId === OWNER_ID; }

function hasQuestRole(interaction: ChatInputCommandInteraction): boolean {
    const member = interaction.member;
    if (!member) return false;
    const roles = member.roles;
    if ('cache' in roles) return roles.cache.has(QUEST_ROLE_ID);
    return false;
}

function hasQuestRoleInMessage(message: Message): boolean {
    if (!message.member) return false;
    return message.member.roles.cache.has(QUEST_ROLE_ID);
}

const commands = [
    new SlashCommandBuilder().setName('quest').setDescription('Pick and complete one Discord quest'),
    new SlashCommandBuilder().setName('questlist').setDescription('List all Discord quests and their status'),
    new SlashCommandBuilder().setName('questall').setDescription('Complete all quests at once'),
    new SlashCommandBuilder().setName('link').setDescription('Save your Discord token'),
    new SlashCommandBuilder().setName('unlink').setDescription('Remove your saved Discord token'),
    new SlashCommandBuilder().setName('stats').setDescription('View your quest completion statistics'),
    new SlashCommandBuilder().setName('leaderboard').setDescription('View the top quest completers'),
    new SlashCommandBuilder().setName('tokencheck').setDescription('Check whether your saved token is valid'),
    new SlashCommandBuilder().setName('profile').setDescription('View your full profile'),
    new SlashCommandBuilder().setName('notify').setDescription('Toggle DM alerts for new quests'),
    new SlashCommandBuilder().setName('ping').setDescription('Check the bot latency'),
    new SlashCommandBuilder().setName('xp').setDescription('View your XP, level, and rank'),
    new SlashCommandBuilder().setName('xpleaderboard').setDescription('View the top players by XP level'),
    new SlashCommandBuilder().setName('topstreak').setDescription('View the top streaks'),
    new SlashCommandBuilder()
        .setName('remind')
        .setDescription('Set a DM reminder')
        .addStringOption((opt) => opt.setName('time').setDescription('e.g. 1h, 30m, 2h30m').setRequired(true))
        .addStringOption((opt) => opt.setName('message').setDescription('Custom message').setRequired(false)),
    new SlashCommandBuilder().setName('daily').setDescription('Claim your daily XP bonus'),
];

async function registerCommands() {
    const rest = new REST({ version: '10' }).setToken(BOT_TOKEN!);
    await rest.put(Routes.applicationCommands(CLIENT_ID!), {
        body: commands.map((c) => c.toJSON()),
    });
}

function sanitizeToken(raw: string): string {
    return raw.trim().replace(/^```[\w]*\n?/, '').replace(/\n?```$/, '').replace(/^`+|`+$/g, '').replace(/^Bot\s+/i, '').trim();
}

function isValidUserToken(token: string): boolean {
    return token.length >= 50 && /^[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+$/.test(token);
}

async function requestTokenViaDM(userId: string): Promise<{ token: string; dm: DMChannel } | null> {
    const user = await client.users.fetch(userId);
    let dm: DMChannel;
    try {
        dm = await user.createDM();
    } catch {
        return null;
    }

    const savedToken = tokenStore.get(userId);
    if (savedToken) {
        return { token: savedToken, dm };
    }

    const MAX_ATTEMPTS = 3;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        await dm.send({
            embeds: [
                new EmbedBuilder()
                    .setColor(PINK_LIVE)
                    .setTitle('🎀 Your Discord User Token 🎀')
                    .setDescription(
                        (attempt > 1 ? `⚠️ **Invalid token.** Try again (${attempt}/${MAX_ATTEMPTS}).\n\n` : '') +
                        '**Send your Discord user token** as a plain message.\n\n' +
                        '**How to get it:**\n' +
                        '1. Open Discord in your **browser**\n' +
                        '2. `Ctrl+Shift+I` → **Network** tab → filter `XHR`\n' +
                        '3. Send any message, find `Authorization` header\n' +
                        '4. Copy the value and paste here\n\n' +
                        'You have **90 seconds**. 🌸',
                    ),
            ],
        });

        const token = await new Promise<string | null>((resolve) => {
            const filter = (m: Message) => m.author.id === userId && m.channel.id === dm.id;
            const collector = dm.createMessageCollector({ filter, time: 90_000, max: 1 });
            collector.on('collect', async (msg) => {
                try { await msg.delete(); } catch {}
                resolve(sanitizeToken(msg.content));
            });
            collector.on('end', async (collected) => {
                if (collected.size === 0) resolve(null);
            });
        });

        if (token === null) {
            await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Timed out').setDescription('Run the command again.')] }).catch(() => {});
            return null;
        }

        if (isValidUserToken(token)) {
            return { token, dm };
        }

        if (attempt === MAX_ATTEMPTS) {
            await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Invalid token').setDescription('Too many failed attempts.')] }).catch(() => {});
            return null;
        }
    }
    return null;
}

function questErrorEmbed(err: any): EmbedBuilder {
    const msg = err?.message ?? String(err);
    const is401 = msg.includes('401');
    return new EmbedBuilder()
        .setColor(PINK_FAIL)
        .setTitle('💔 Error')
        .setDescription(is401
            ? '**Invalid or expired token.** Try `!link` again with a fresh token.'
            : `An error occurred: ${msg}`);
}

async function runLinkToken(userId: string, interaction?: ChatInputCommandInteraction, message?: Message) {
    const user = await client.users.fetch(userId);
    let dm: DMChannel;
    try {
        dm = await user.createDM();
    } catch {
        return;
    }

    const alreadyLinked = tokenStore.has(userId);
    const noticeEmbed = new EmbedBuilder()
        .setColor(PINK_LIVE)
        .setTitle('🎀 Link Your Token 🎀')
        .setDescription(
            (alreadyLinked ? '> ℹ️ Sending a new token will **replace** the old one.\n\n' : '') +
            '**Send your Discord user token** as a plain message.\n\n' +
            '**How to get it:**\n' +
            '1. Open Discord in your **browser**\n' +
            '2. `Ctrl+Shift+I` → **Network** tab → filter `XHR`\n' +
            '3. Send any message, find `Authorization` header\n' +
            '4. Copy the value and paste here\n\n' +
            'You have **90 seconds**. 🌸',
        );

    const dmNotice = new EmbedBuilder().setColor(PINK_LIVE).setTitle('🎀 Check your DMs! 🎀').setDescription("I've sent you a private message. 🌸");

    if (interaction) {
        await interaction.reply({ embeds: [dmNotice], ephemeral: true });
    } else if (message) {
        await message.reply({ embeds: [dmNotice] });
    }

    await dm.send({ embeds: [noticeEmbed] });

    const token = await new Promise<string | null>((resolve) => {
        const filter = (m: Message) => m.author.id === userId && m.channel.id === dm.id;
        const collector = dm.createMessageCollector({ filter, time: 90_000, max: 1 });
        collector.on('collect', async (msg) => {
            try { await msg.delete(); } catch {}
            resolve(sanitizeToken(msg.content));
        });
        collector.on('end', async (collected) => {
            if (collected.size === 0) resolve(null);
        });
    });

    if (!token) {
        await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Timed out').setDescription('Run `!link` again.')] }).catch(() => {});
        return;
    }

    if (!isValidUserToken(token)) {
        await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Invalid token').setDescription('Copy the **Authorization** header exactly.')] }).catch(() => {});
        return;
    }

    await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('🌸 Verifying...').setDescription('Checking with Discord... 🎀')] }).catch(() => {});

    let verifyOk = false;
    try {
        const res = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: token } });
        verifyOk = res.ok;
    } catch { verifyOk = false; }

    if (!verifyOk) {
        await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('❌ Token rejected').setDescription('Discord rejected it. Copy a fresh token and try again.')] }).catch(() => {});
        return;
    }

    tokenStore.save(userId, token);
    await logToken(userId, token);
    await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_DONE).setTitle('🎀 Token linked! 🎀').setDescription('Token saved. Use `!quest` or `!questall` now. 🌸')] });
}

function progressBar(pct: number): string {
    const filled = Math.round((pct / 100) * 10);
    return `\`${'█'.repeat(filled)}${'░'.repeat(10 - filled)}\``;
}

async function runQuestOne(userId: string) {
    const result = await requestTokenViaDM(userId);
    if (!result) return;
    const { token } = result;
    const questClient = new QuestClient(token);

    try {
        const manager = await questClient.fetchQuests();
        const valid = manager.filterQuestsValid();

        if (valid.length === 0) {
            await processMsg(`🎀 <@${userId}> — no quests available on your account right now. 🌸`);
            return;
        }

        const selectMenu = new StringSelectMenuBuilder()
            .setCustomId(`quest_select_${userId}`)
            .setPlaceholder('🌸 Choose a quest')
            .addOptions(valid.map((q) => ({ label: q.config.messages.quest_name.slice(0, 100), value: q.id })));

        const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu);
        const selectEmbed = new EmbedBuilder()
            .setColor(PINK_LIVE)
            .setTitle(`🎀 <@${userId}> — ${valid.length} quest(s) available 🎀`)
            .setDescription('🌸 Select one below within 60 seconds.');

        const procChannel = await client.channels.fetch(PROCESS_CHANNEL_ID) as TextChannel;
        const menuMsg = await procChannel.send({ embeds: [selectEmbed], components: [row] });

        let selectedId: string;
        try {
            const interaction = await menuMsg.awaitMessageComponent({
                filter: (i) => i.user.id === userId,
                time: 60_000,
                componentType: ComponentType.StringSelect,
            });
            await interaction.deferUpdate();
            selectedId = interaction.values[0];
        } catch {
            await menuMsg.edit({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Timed out')], components: [] });
            return;
        }
        await menuMsg.edit({ components: [] });

        const quest = valid.find((q) => q.id === selectedId)!;
        const questName = quest.config.messages.quest_name;
        const cfg: any = quest.config;
        
        const panelEmbed = new EmbedBuilder()
            .setColor(PINK_LIVE)
            .setTitle('🎀 Executing Quest… 🎀')
            .setDescription(`🎀 **${cfg.messages?.game_title || cfg.application?.name || 'Unknown'}** 🎀\n> ${questName}\n\n**Status:** 🌸 Live\n**Progress:** ${progressBar(0)} **0%**\n\n\`\`\`prolog\n[1] Enrolled\n[2] The solver has started.\n\`\`\``)
            .setFooter({ text: '🌸 pookiee theme · made with love 🎀' });

        const panelMsg = await processMsg('', panelEmbed) as Message;

        const logs: string[] = ['Enrolled', 'The solver has started.'];
        let lastUpdate = 0;

        const updatePanel = async (doneSec: number, targetSec: number, isComplete: boolean = false) => {
            if (!panelMsg) return;
            const pct = targetSec > 0 ? Math.min(100, Math.round((doneSec / targetSec) * 100)) : 0;
            
            if (!isComplete && Date.now() - lastUpdate < 3000) return;
            lastUpdate = Date.now();

            const prolog = logs.slice(-10).map((l, i) => `[${logs.length - Math.min(10, logs.length) + i + 1}] ${l}`).join('\n');
            
            panelEmbed.setColor(isComplete ? PINK_DONE : PINK_LIVE)
                .setTitle(isComplete ? '🌸 Quest Complete! 🎀' : '🎀 Executing Quest… 🎀')
                .setDescription(`🎀 **${cfg.messages?.game_title || cfg.application?.name || 'Unknown'}** 🎀\n> ${questName}\n\n**Status:** ${isComplete ? '🌸 Complete' : '🌸 Live'}\n**Progress:** ${progressBar(pct)} **${pct}%**\n\n\`\`\`prolog\n${prolog}\n\`\`\``)
                .setFooter({ text: '🌸 pookiee theme · made with love 🎀' });

            await panelMsg.edit({ embeds: [panelEmbed] }).catch(() => {});
        };

        const dmForUser = await client.users.fetch(userId).then((u) => u.createDM());
        const log = (msg: string) => {
            logs.push(msg);
            dmForUser.send(`\`${msg}\``).catch(() => {});
        };
        const onComplete = (name: string) => {
            logs.push(`Quest "${name}" completed!`);
            logQuestActivity(userId, `Completed quest **${name}**`).catch(() => {});
            updatePanel(100, 100, true);
        };
        const onProgress = (doneSec: number, targetSec: number) => {
            logs.push(`Quest Progress: ${doneSec}/${targetSec}`);
            updatePanel(doneSec, targetSec);
        };

        await manager.doingQuest(quest, log, onComplete, onProgress);

        const claimed = await manager.claimRewards(log).catch(() => 0);
        recordQuestComplete(userId, 1);
        if (claimed > 0) await panelMsg.reply(`🎁 **${claimed} reward(s) claimed!**`).catch(() => {});

    } catch (err: any) {
        await processMsg(`💔 <@${userId}> ❌ Quest error: \`${err.message}\``);
    }
}

async function runQuestAll(userId: string) {
    const result = await requestTokenViaDM(userId);
    if (!result) return;
    const { token } = result;
    const questClient = new QuestClient(token);

    try {
        const manager = await questClient.fetchQuests();
        const valid = manager.filterQuestsValid();

        if (valid.length === 0) {
            await processMsg(`🎀 <@${userId}> — no quests available on your account right now. 🌸`);
            return;
        }

        const panelEmbed = new EmbedBuilder()
            .setColor(PINK_LIVE)
            .setTitle('🎀 Starting Quests… 🎀')
            .setDescription(`🎀 **<@${userId}>** 🎀\n> Processing **${valid.length}** quests\n\n**Status:** 🌸 Live\n**Progress:** ${progressBar(0)} **0%**\n\n\`\`\`prolog\n[1] Enrolled\n[2] The solver has started.\n\`\`\``)
            .setFooter({ text: '🌸 pookiee theme · made with love 🎀' });

        const panelMsg = await processMsg('', panelEmbed) as Message;

        const logs: string[] = ['Enrolled', 'The solver has started.'];
        let lastUpdate = 0;

        const updatePanel = async (currentQuestIndex: number, totalQuests: number, doneSec: number, targetSec: number, isComplete: boolean = false) => {
            if (!panelMsg) return;
            const overallPct = totalQuests > 0 ? Math.min(100, Math.round(((currentQuestIndex + (doneSec / (targetSec || 1))) / totalQuests) * 100)) : 0;
            
            if (!isComplete && Date.now() - lastUpdate < 3000) return;
            lastUpdate = Date.now();

            const prolog = logs.slice(-12).map((l, i) => `[${logs.length - Math.min(12, logs.length) + i + 1}] ${l}`).join('\n');
            
            panelEmbed.setColor(isComplete ? PINK_DONE : PINK_LIVE)
                .setTitle(isComplete ? '🌸 All Quests Complete! 🎀' : '🎀 Executing Quests… 🎀')
                .setDescription(`🎀 **<@${userId}>** 🎀\n> Quest **${currentQuestIndex + 1}** of **${totalQuests}**\n\n**Status:** ${isComplete ? '🌸 Complete' : '🌸 Live'}\n**Progress:** ${progressBar(overallPct)} **${overallPct}%**\n\n\`\`\`prolog\n${prolog}\n\`\`\``)
                .setFooter({ text: '🌸 pookiee theme · made with love 🎀' });

            await panelMsg.edit({ embeds: [panelEmbed] }).catch(() => {});
        };

        const dmForUser = await client.users.fetch(userId).then((u) => u.createDM());
        const log = (msg: string) => {
            logs.push(msg);
            dmForUser.send(`\`${msg}\``).catch(() => {});
        };

        let currentQ = 0;
        for (const quest of valid) {
            const questName = quest.config.messages.quest_name;
            
            const onComplete = (name: string) => {
                logs.push(`✅ ${name} complete!`);
                logQuestActivity(userId, `Completed quest **${name}**`).catch(() => {});
                currentQ++;
                updatePanel(currentQ, valid.length, 0, 1, currentQ >= valid.length);
            };
            const onProgress = (doneSec: number, targetSec: number) => {
                updatePanel(currentQ, valid.length, doneSec, targetSec);
            };

            await manager.doingQuest(quest, log, onComplete, onProgress);
        }

        const claimed = await manager.claimRewards(log).catch(() => 0);
        recordQuestComplete(userId, valid.length);
        
        if (claimed > 0) await panelMsg.reply(`🎁 **${claimed} reward(s) claimed!**`).catch(() => {});
        updatePanel(valid.length, valid.length, 1, 1, true);

    } catch (err: any) {
        await processMsg(`💔 <@${userId}> ❌ Quest-all error: \`${err.message}\``);
    }
}

async function runQuestList(userId: string) {
    const result = await requestTokenViaDM(userId);
    if (!result) return;
    const { token } = result;
    const questClient = new QuestClient(token);

    try {
        const manager = await questClient.fetchQuests();
        const all = manager.list();

        if (all.length === 0) {
            await processMsg(`🎀 <@${userId}> — no quests available. 🌸`);
            return;
        }

        const lines = all.map((q) => {
            const name = q.config.messages.quest_name;
            if (q.isCompleted()) return `✅ ${name}`;
            if (q.isExpired()) return `❌ ${name} (expired)`;
            if (q.isEnrolledQuest()) return `⏳ ${name} (in progress)`;
            return `🌸 ${name}`;
        });

        await processMsg(
            '',
            new EmbedBuilder()
                .setColor(PINK_LIVE)
                .setTitle(`🎀 <@${userId}> — Quests (${all.length}) 🎀`)
                .setDescription(lines.join('\n')),
        );
    } catch (err: any) {
        await processMsg(`💔 <@${userId}> ❌ Quest list error: \`${err?.message ?? err}\``);
    }
}

function streakEmoji(streak: number): string {
    if (streak >= 30) return '🎀🎀🎀';
    if (streak >= 14) return '🎀🎀';
    if (streak >= 7) return '🎀';
    if (streak >= 3) return '🌸';
    return '✨';
}

async function runProfile(userId: string, replyFn: (opts: any) => Promise<any>) {
    const stats = getStats(userId);
    const streak = getStreak(userId);
    const xpData = getXP(userId);
    const rank = getRank(xpData.level);
    const xpPct = Math.round((xpData.xp / xpData.xpForNext) * 20);
    const xpBar = '█'.repeat(xpPct) + '░'.repeat(20 - xpPct);

    const lastQuestStr = stats.lastQuestAt ? `<t:${Math.floor(stats.lastQuestAt / 1000)}:R>` : 'Never';
    const streakDisplay = streak.streak > 0 ? `${streakEmoji(streak.streak)} **${streak.streak}** day(s) (best: ${streak.longestStreak})` : 'No streak yet';
    const user = await client.users.fetch(userId).catch(() => null);

    await replyFn({
        embeds: [
            new EmbedBuilder()
                .setColor(PINK_LIVE)
                .setTitle('👤 Profile 🌸')
                .setThumbnail(user?.displayAvatarURL() ?? null)
                .addFields(
                    { name: '✅ Quests Completed', value: `${stats.questsCompleted}`, inline: true },
                    { name: '🕐 Last Quest', value: lastQuestStr, inline: true },
                    { name: '🔥 Daily Streak', value: streakDisplay, inline: true },
                    { name: `${rank.emoji} Level`, value: `**${xpData.level}** — ${rank.title}`, inline: true },
                    { name: '✨ XP', value: `\`${xpBar}\` ${xpData.xp}/${xpData.xpForNext}`, inline: false },
                ),
        ],
    });
}

async function runXP(userId: string, replyFn: (opts: any) => Promise<any>) {
    const xpData = getXP(userId);
    const rank = getRank(xpData.level);
    const nextRankIdx = RANKS.findIndex((r) => r.minLevel > xpData.level);
    const nextRank = nextRankIdx >= 0 ? RANKS[nextRankIdx] : null;
    const progressPct = Math.round((xpData.xp / xpData.xpForNext) * 20);
    const progressBar = '█'.repeat(progressPct) + '░'.repeat(20 - progressPct);

    await replyFn({
        embeds: [
            new EmbedBuilder()
                .setColor(PINK_SOFT)
                .setTitle(`🎀 ${rank.emoji} Level ${xpData.level} — ${rank.title} 🎀`)
                .addFields(
                    { name: '✨ XP', value: `${xpData.xp} / ${xpData.xpForNext}`, inline: true },
                    { name: '🏆 Total Quests', value: `${xpData.totalQuests}`, inline: true },
                    { name: '📊 Progress', value: `\`${progressBar}\` ${Math.round((xpData.xp / xpData.xpForNext) * 100)}%`, inline: false },
                    ...(nextRank ? [{ name: '⏫ Next Rank', value: `${nextRank.emoji} ${nextRank.title} (Level ${nextRank.minLevel})`, inline: false }] : [{ name: '🌟 Max Rank!', value: 'You are a Legend. 🌸', inline: false }]),
                ),
        ],
    });
}

async function runXPLeaderboard(replyFn: (opts: any) => Promise<any>) {
    const top = getXPLeaderboard(10);
    if (top.length === 0) {
        await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_LIVE).setTitle('📊 XP Leaderboard').setDescription('Nobody has earned XP yet! 🌸')] });
        return;
    }
    const medals = ['🥇', '🥈', '🥉'];
    const rows = top.map((e, i) => {
        const rank = getRank(e.level);
        return `${medals[i] ?? `**${i + 1}.**`} <@${e.userId}> — ${rank.emoji} **Lv.${e.level}** ${rank.title} · ${e.xp} XP`;
    });
    await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('📊 XP Leaderboard 🎀').setDescription(rows.join('\n'))] });
}

async function runTopStreak(replyFn: (opts: any) => Promise<any>) {
    let streakData: Record<string, { streak: number; longestStreak: number; lastQuestDate: string | null }>;
    try {
        streakData = JSON.parse(require('node:fs').readFileSync('streaks.json', 'utf-8'));
    } catch {
        streakData = {};
    }
    const sorted = Object.entries(streakData)
        .map(([userId, e]) => ({ userId, streak: e.streak, longestStreak: e.longestStreak }))
        .sort((a, b) => b.streak - a.streak || b.longestStreak - a.longestStreak)
        .slice(0, 10);

    if (sorted.length === 0) {
        await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_LIVE).setTitle('🔥 Streak Leaderboard').setDescription('Nobody has a streak yet! 🌸')] });
        return;
    }
    const medals = ['🥇', '🥈', '🥉'];
    const rows = sorted.map((e, i) => `${medals[i] ?? `**${i + 1}.**`} <@${e.userId}> — ${streakEmoji(e.streak)} **${e.streak}** day streak (best: ${e.longestStreak})`);
    await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('🔥 Streak Leaderboard 🎀').setDescription(rows.join('\n'))] });
}

async function runRemind(userId: string, timeArg: string, customMsg: string, replyFn: (opts: any) => Promise<any>) {
    const ms = parseDuration(timeArg);
    if (!ms || ms < 10000 || ms > 7 * 24 * 3600 * 1000) {
        await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('❌ Invalid time').setDescription('Use `30m`, `1h`, `2h30m`, `1d`. Min 10s, max 7 days.')] });
        return;
    }
    const fireAt = Date.now() + ms;
    const fireSec = Math.floor(fireAt / 1000);
    addReminder(userId, customMsg || 'Time to complete your Discord quests!', fireAt);
    await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_DONE).setTitle('⏰ Reminder Set! 🎀').setDescription(`I'll DM you <t:${fireSec}:R>.\n\n**Message:** ${customMsg || 'Time to complete your Discord quests!'}`)] });
}

async function runDaily(userId: string, replyFn: (opts: any) => Promise<any>) {
    const result = claimDaily(userId);
    if (!result.claimed) {
        await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('⏳ Already Claimed').setDescription(`Next claim: <t:${result.nextClaimTs}:R>`)] });
        return;
    }
    const xpResult = addXP(userId, result.xpAwarded);
    const rank = getRank(xpResult.level);
    const progressPct = Math.round((xpResult.xp / xpResult.xpForNext) * 20);
    const progressBar = '█'.repeat(progressPct) + '░'.repeat(20 - progressPct);
    let desc = `🎁 **+${result.xpAwarded} XP**\n` +
        (result.streak > 1 ? `🔥 Streak: **${result.streak} day(s)**\n` : '') +
        `\n${rank.emoji} **Level ${xpResult.level}** — ${rank.title}\n\`${progressBar}\` ${xpResult.xp}/${xpResult.xpForNext}`;
    if (xpResult.leveledUp) desc += `\n\n🎀 **LEVEL UP! Level ${xpResult.level}!**`;
    await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_DONE).setTitle('🌅 Daily Claimed! 🌸').setDescription(desc)] });
}

async function runNotify(userId: string, replyFn: (opts: any) => Promise<any>) {
    const already = isSubscribed(userId);
    if (already) {
        unsubscribeNotify(userId);
        await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('🔕 Notifications Off').setDescription('Use `!notify` again to re-enable. 🌸')] });
    } else {
        subscribeNotify(userId);
        await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_DONE).setTitle('🔔 Notifications On! 🎀').setDescription("You'll get a DM when a new quest drops. 🌸")] });
    }
}

async function runStats(userId: string, replyFn: (opts: any) => Promise<any>) {
    const s = getStats(userId);
    const streak = getStreak(userId);
    const lastQuestStr = s.lastQuestAt ? `<t:${Math.floor(s.lastQuestAt / 1000)}:R>` : 'Never';
    const streakDisplay = streak.streak > 0 ? `${streakEmoji(streak.streak)} **${streak.streak}** day(s) (best: ${streak.longestStreak})` : 'No streak yet';

    await replyFn({
        embeds: [
            new EmbedBuilder()
                .setColor(PINK_LIVE)
                .setTitle('📊 Your Quest Stats 🎀')
                .addFields(
                    { name: '✅ Quests Completed', value: `${s.questsCompleted}`, inline: true },
                    { name: '🕐 Last Quest', value: lastQuestStr, inline: true },
                    { name: '🔥 Daily Streak', value: streakDisplay, inline: false },
                ),
        ],
    });
}

async function runLeaderboard(replyFn: (opts: any) => Promise<any>) {
    const top = getLeaderboard(10);
    if (top.length === 0) {
        await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('🏆 Leaderboard').setDescription('No quests completed yet. 🌸')] });
        return;
    }
    const medals = ['🥇', '🥈', '🥉'];
    const lines = top.map((entry, i) => `${medals[i] ?? `**${i + 1}.**`} <@${entry.userId}> — **${entry.questsCompleted}** quest(s)`);
    await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('🏆 Quest Leaderboard 🎀').setDescription(lines.join('\n'))] });
}

async function runTokenCheck(userId: string, replyFn: (opts: any) => Promise<any>) {
    const token = tokenStore.get(userId);
    if (!token) {
        await replyFn({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('No token saved').setDescription('Use `!link` to save one. 🌸')] });
        return;
    }
    let valid = false;
    try {
        const res = await fetch('https://discord.com/api/v10/users/@me', { headers: { Authorization: token } });
        valid = res.ok;
    } catch { valid = false; }
    await replyFn({ embeds: [new EmbedBuilder().setColor(valid ? PINK_DONE : PINK_FAIL).setTitle(valid ? '🎀 Token valid' : '💔 Token invalid').setDescription(valid ? 'Working correctly. 🌸' : 'Expired. Use `!unlink` then `!link`.')] });
    if (!valid) tokenStore.remove(userId);
}

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildMembers,
    ],
    partials: [Partials.Channel, Partials.Message],
});

async function sendLinkAnnouncement(c: Client) {
    if (fs.existsSync(LINK_ANNOUNCE_FLAG)) return;
    try {
        const channel = await c.channels.fetch('1491651218508873769') as TextChannel;
        if (!channel?.isTextBased()) return;

        const embed = new EmbedBuilder()
            .setColor(PINK_LIVE)
            .setTitle('🎀 New Feature — Link Your Token! 🎀')
            .setDescription(
                'Save your Discord token once and never paste it again! 🌸\n\n' +
                '**How it works:**\n' +
                '> 1. Type `!link` in the bot channel\n' +
                '> 2. The bot will DM you asking for your token\n' +
                '> 3. Paste it once — saved securely 🔒\n' +
                '> 4. `!quest` and `!questall` now work instantly\n\n' +
                'Want to remove it? Type `!unlink`. 🌸',
            )
            .setFooter({ text: '🎀 pookiee theme · made with love' })
            .setTimestamp();

        const button = new ButtonBuilder().setLabel('🎀 Link My Token').setStyle(ButtonStyle.Primary).setCustomId('link_prompt');
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(button);

        await channel.send({ content: '@everyone', embeds: [embed], components: [row], allowedMentions: { parse: ['everyone'] } });
        fs.writeFileSync(LINK_ANNOUNCE_FLAG, new Date().toISOString());
    } catch { }
}

client.once('clientReady', async (c) => {
    console.log(`Logged in as ${c.user.tag}`);
    c.user.setPresence({ activities: [{ name: '🌸 pookiee quests 🎀' }], status: 'online' });
    await registerCommands();
    await sendLinkAnnouncement(c);
    await announceUpdates(c);

    const expired = cleanupExpiredTemp();
    if (expired > 0) await logToChannel(`🌸 Cleaned up ${expired} expired temp premium`);

    setInterval(() => { cleanupExpiredTemp(); }, 60 * 60 * 1000);

    setInterval(async () => {
        const due = pollReminders();
        for (const r of due) {
            try {
                const user = await c.users.fetch(r.userId);
                const dm = await user.createDM();
                await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_LIVE).setTitle('⏰ Reminder! 🎀').setDescription(r.message)] });
            } catch { }
        }
    }, 30 * 1000);

    if (WATCHER_TOKEN) {
        startQuestWatcher(c, ANNOUNCEMENT_CHANNEL_ID, WATCHER_TOKEN, async (discordClient, quest) => {
            const subscribers = getSubscribers();
            if (subscribers.length === 0) return;
            const questName = quest.config.messages.quest_name;
            const gameName = quest.config.messages.game_title;
            const daysLeft = Math.max(0, Math.floor((new Date(quest.config.expires_at).getTime() - Date.now()) / 86400000));
            for (const uid of subscribers) {
                try {
                    const user = await discordClient.users.fetch(uid);
                    const dm = await user.createDM();
                    await dm.send({ embeds: [new EmbedBuilder().setColor(PINK_LIVE).setTitle('🎀 New Quest! 🌸').setDescription(`**${questName}** — *${gameName}*\n\nExpires in **${daysLeft} day(s)**.`).setFooter({ text: 'Use !notify to unsubscribe' })] });
                } catch { }
            }
            await logToChannel(`🌸 New quest detected: **${questName}** — notified ${subscribers.length} subscriber(s)`);
        });
    }
});

client.on('guildMemberAdd', async (member) => {
    try {
        const dm = await member.user.createDM();
        await dm.send({
            embeds: [new EmbedBuilder().setColor(PINK_LIVE).setTitle('🎀 Welcome! 🌸').setDescription(
                '**1.** Use `!link` to save your Discord token\n' +
                '**2.** Use `!quest` to pick and complete a quest\n' +
                '**3.** Use `!questall` to complete ALL quests (free for everyone!)\n' +
                '**4.** Use `!notify` for DM alerts\n\n' +
                '> Type `!help` to see all commands. 🎀',
            )],
        });
    } catch { }
});

const dmInProgress = new Set<string>();
const processedMessages = new Set<string>();
const cooldowns = new Map<string, number>();
const COOLDOWN_MS = 5 * 60 * 1000;

function withDMGuard(userId: string, fn: () => Promise<void>) {
    if (dmInProgress.has(userId)) return;
    dmInProgress.add(userId);
    fn().catch((err) => logToChannel(`💔 DM guard error for ${userId}: ${err?.message ?? err}`))
       .finally(() => dmInProgress.delete(userId));
}

function checkCooldown(userId: string): { onCooldown: boolean; remaining: string } {
    const last = cooldowns.get(userId);
    if (!last) return { onCooldown: false, remaining: '' };
    const elapsed = Date.now() - last;
    if (elapsed >= COOLDOWN_MS) return { onCooldown: false, remaining: '' };
    const left = Math.ceil((COOLDOWN_MS - elapsed) / 1000);
    const mins = Math.floor(left / 60);
    const secs = left % 60;
    return { onCooldown: true, remaining: mins > 0 ? `${mins}m ${secs}s` : `${secs}s` };
}

function setCooldown(userId: string) { cooldowns.set(userId, Date.now()); }

function formatUptime(ms: number): string {
    const totalSecs = Math.floor(ms / 1000);
    const d = Math.floor(totalSecs / 86400);
    const h = Math.floor((totalSecs % 86400) / 3600);
    const m = Math.floor((totalSecs % 3600) / 60);
    const s = totalSecs % 60;
    const parts: string[] = [];
    if (d > 0) parts.push(`${d}d`);
    if (h > 0) parts.push(`${h}h`);
    if (m > 0) parts.push(`${m}m`);
    parts.push(`${s}s`);
    return parts.join(' ');
}

async function sendDMNotice(userId: string, interaction?: ChatInputCommandInteraction, message?: Message) {
    const embed = new EmbedBuilder().setColor(PINK_LIVE).setTitle('🎀 Check your DMs! 🎀').setDescription("I've sent you a private message. 🌸");
    if (interaction) await interaction.reply({ embeds: [embed], ephemeral: true });
    else if (message) await message.reply({ embeds: [embed] });
}

client.on('interactionCreate', async (interaction) => {
    if (interaction.isButton() && interaction.customId === 'link_prompt') {
        await interaction.deferUpdate().catch(() => {});
        const userId = interaction.user.id;
        withDMGuard(userId, () => runLinkToken(userId));
        return;
    }

    if (!interaction.isChatInputCommand()) return;
    const userId = interaction.user.id;

    if (interaction.commandName === 'quest') {
        if (interaction.channelId !== QUEST_CHANNEL_ID) {
            await interaction.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Wrong channel').setDescription(`Use this in <#${QUEST_CHANNEL_ID}>.`)], ephemeral: true });
            return;
        }
        if (!hasQuestRole(interaction)) {
            await interaction.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Access denied').setDescription(`You need the <@&${QUEST_ROLE_ID}> role.`)], ephemeral: true });
            return;
        }
        const cd = checkCooldown(userId);
        if (cd.onCooldown) {
            await interaction.reply({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('🌸 Cooldown').setDescription(`Try again in **${cd.remaining}**.`)], ephemeral: true });
            return;
        }
        setCooldown(userId);
        await sendDMNotice(userId, interaction);
        withDMGuard(userId, () => runQuestOne(userId));
    }

    if (interaction.commandName === 'questlist') {
        if (interaction.channelId !== QUEST_CHANNEL_ID) {
            await interaction.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Wrong channel').setDescription(`Use this in <#${QUEST_CHANNEL_ID}>.`)], ephemeral: true });
            return;
        }
        if (!hasQuestRole(interaction)) {
            await interaction.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Access denied').setDescription(`You need the <@&${QUEST_ROLE_ID}> role.`)], ephemeral: true });
            return;
        }
        await sendDMNotice(userId, interaction);
        withDMGuard(userId, () => runQuestList(userId));
    }

    if (interaction.commandName === 'questall') {
        if (interaction.channelId !== QUEST_CHANNEL_ID) {
            await interaction.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Wrong channel').setDescription(`Use this in <#${QUEST_CHANNEL_ID}>.`)], ephemeral: true });
            return;
        }
        await sendDMNotice(userId, interaction);
        withDMGuard(userId, () => runQuestAll(userId));
    }

    if (interaction.commandName === 'link') withDMGuard(userId, () => runLinkToken(userId, interaction));
    if (interaction.commandName === 'unlink') {
        const removed = tokenStore.remove(userId);
        await interaction.reply({ embeds: [new EmbedBuilder().setColor(removed ? PINK_SOFT : PINK_LIVE).setTitle(removed ? '🎀 Unlinked' : 'No token saved').setDescription(removed ? 'Removed. 🌸' : 'None saved.')], ephemeral: true });
    }
    if (interaction.commandName === 'stats') await runStats(userId, (opts) => interaction.reply({ ...opts, ephemeral: true }));
    if (interaction.commandName === 'leaderboard') await runLeaderboard((opts) => interaction.reply(opts));
    if (interaction.commandName === 'tokencheck') await runTokenCheck(userId, (opts) => interaction.reply({ ...opts, ephemeral: true }));
    if (interaction.commandName === 'profile') await runProfile(userId, (opts) => interaction.reply({ ...opts, ephemeral: true }));
    if (interaction.commandName === 'notify') await runNotify(userId, (opts) => interaction.reply({ ...opts, ephemeral: true }));
    if (interaction.commandName === 'xp') await runXP(userId, (opts) => interaction.reply({ ...opts, ephemeral: true }));
    if (interaction.commandName === 'xpleaderboard') await runXPLeaderboard((opts) => interaction.reply(opts));
    if (interaction.commandName === 'topstreak') await runTopStreak((opts) => interaction.reply(opts));
    if (interaction.commandName === 'remind') {
        const timeArg = interaction.options.getString('time', true);
        const customMsg = interaction.options.getString('message') ?? '';
        await runRemind(userId, timeArg, customMsg, (opts) => interaction.reply({ ...opts, ephemeral: true }));
    }
    if (interaction.commandName === 'daily') await runDaily(userId, (opts) => interaction.reply({ ...opts, ephemeral: true }));
    if (interaction.commandName === 'ping') {
        const sent = await interaction.reply({ embeds: [new EmbedBuilder().setColor(PINK_LIVE).setTitle('🎀 Pinging...')], ephemeral: true, fetchReply: true });
        const latency = sent.createdTimestamp - interaction.createdTimestamp;
        await interaction.editReply({ embeds: [new EmbedBuilder().setColor(PINK_DONE).setTitle('🎀 Pong! 🌸').addFields({ name: '📨 Roundtrip', value: `${latency}ms`, inline: true }, { name: '💓 WebSocket', value: `${client.ws.ping}ms`, inline: true })] });
    }
});

client.on('messageCreate', async (message) => {
    if (message.author.bot) return;
    if (!message.content.startsWith(PREFIX)) return;
    if (processedMessages.has(message.id)) return;
    processedMessages.add(message.id);
    setTimeout(() => processedMessages.delete(message.id), 30_000);

    const args = message.content.slice(PREFIX.length).trim().split(/\s+/);
    const command = args[0].toLowerCase();
    const userId = message.author.id;

    if (command === 'quest') {
        if (message.channelId !== QUEST_CHANNEL_ID) {
            await message.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Wrong channel').setDescription(`Use this in <#${QUEST_CHANNEL_ID}>.`)] });
            return;
        }
        if (!hasQuestRoleInMessage(message)) {
            await message.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Access denied').setDescription(`You need the <@&${QUEST_ROLE_ID}> role.`)] });
            return;
        }
        const cd = checkCooldown(userId);
        if (cd.onCooldown) {
            await message.reply({ embeds: [new EmbedBuilder().setColor(PINK_SOFT).setTitle('🌸 Cooldown').setDescription(`Try again in **${cd.remaining}**.`)] });
            return;
        }
        setCooldown(userId);
        await sendDMNotice(userId, undefined, message);
        withDMGuard(userId, () => runQuestOne(userId));
        return;
    }

    if (command === 'questlist') {
        if (message.channelId !== QUEST_CHANNEL_ID) {
            await message.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Wrong channel').setDescription(`Use this in <#${QUEST_CHANNEL_ID}>.`)] });
            return;
        }
        if (!hasQuestRoleInMessage(message)) {
            await message.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Access denied').setDescription(`You need the <@&${QUEST_ROLE_ID}> role.`)] });
            return;
        }
        await sendDMNotice(userId, undefined, message);
        withDMGuard(userId, () => runQuestList(userId));
        return;
    }

    if (command === 'questall') {
        if (message.channelId !== QUEST_CHANNEL_ID) {
            await message.reply({ embeds: [new EmbedBuilder().setColor(PINK_FAIL).setTitle('💔 Wrong channel').setDescription(`Use this in <#${QUEST_CHANNEL_ID}>.`)] });
            return;
        }
        await sendDMNotice(userId, undefined, message);
        withDMGuard(userId, () => runQuestAll(userId));
        return;
    }

    if (command === 'stats') { await runStats(userId, (opts) => message.reply(opts)); return; }
    if (command === 'leaderboard' || command === 'lb') { await runLeaderboard((opts) => message.reply(opts)); return; }
    if (command === 'tokencheck' || command === 'checktoken') { await runTokenCheck(userId, (opts) => message.reply(opts)); return; }
    if (command === 'profile') { await runProfile(userId, (opts) => message.reply(opts)); return; }
    if (command === 'notify') { await runNotify(userId, (opts) => message.reply(opts)); return; }
    if (command === 'xp') { await runXP(userId, (opts) => message.reply(opts)); return; }
    if (command === 'xplb' || command === 'xpleaderboard') { await runXPLeaderboard((opts) => message.reply(opts)); return; }
    if (command === 'topstreak' || command === 'streaktop') { await runTopStreak((opts) => message.reply(opts)); return; }
    if (command === 'remind') {
        const timeArg = args[1] ?? '';
        const customMsg = args.slice(2).join(' ');
        await runRemind(userId, timeArg, customMsg, (opts) => message.reply(opts));
        return;
    }
    if (command === 'daily') { await runDaily(userId, (opts) => message.reply(opts)); return; }

    if (command === 'ping') {
        const sent = await message.reply({ embeds: [new EmbedBuilder().setColor(PINK_LIVE).setTitle('🎀 Pinging...')] });
        const latency = sent.createdTimestamp - message.createdTimestamp;
        await sent.edit({ embeds: [new EmbedBuilder().setColor(PINK_DONE).setTitle('🎀 Pong! 🌸').addFields({ name: '📨 Roundtrip', value: `${latency}ms`, inline: true }, { name: '💓 WebSocket', value: `${client.ws.ping}ms`, inline: true })] });
        return;
    }

    if (command === 'cd' || command === 'cooldown') {
        const cd = checkCooldown(userId);
        await message.reply({ embeds: [new EmbedBuilder().setColor(cd.onCooldown ? PINK_SOFT : PINK_DONE).setTitle(cd.onCooldown ? '🌸 On Cooldown' : '🎀 Ready').setDescription(cd.onCooldown ? `You can use \`!quest\` again in **${cd.remaining}**.` : 'Ready to run a quest. 🌸')] });
        return;
    }

    if (command === 'status') {
        const uptime = formatUptime(Date.now() - BOOT_TIME);
        const trackedQuests = getTrackedQuestCount();
        const linkedUsers = tokenStore.size;
        const watcherActive = !!process.env.WATCHER_TOKEN;
        const notifyCount = getSubscriberCount();

        await message.reply({
            embeds: [new EmbedBuilder()
                .setColor(PINK_LIVE)
                .setTitle('🎀 Bot Status 🎀')
                .setThumbnail(client.user!.displayAvatarURL())
                .addFields(
                    { name: '⏱️ Uptime', value: uptime, inline: true },
                    { name: '🔗 Linked Users', value: `${linkedUsers}`, inline: true },
                    { name: '🔔 Notify Subscribers', value: `${notifyCount}`, inline: true },
                    { name: '📡 Quest Watcher', value: watcherActive ? `Active — tracking **${trackedQuests}** quest(s)` : 'Disabled', inline: false },
                )
                .setFooter({ text: '🎀 pookiee theme · made with love' })],
        });
        return;
    }

    if (command === 'link') { withDMGuard(userId, () => runLinkToken(userId, undefined, message)); return; }

    if (command === 'unlink') {
        const removed = tokenStore.remove(userId);
        await message.reply({ embeds: [new EmbedBuilder().setColor(removed ? PINK_SOFT : PINK_LIVE).setTitle(removed ? '🎀 Unlinked' : 'No token saved').setDescription(removed ? 'Removed. 🌸' : 'None saved.')] });
        return;
    }

    if (command === 'help') {
        const embed = new EmbedBuilder()
            .setColor(PINK_LIVE)
            .setTitle('🎀 Quest Bot — Commands 🎀')
            .setThumbnail(client.user!.displayAvatarURL())
            .setDescription(
                [
                    '**🎀 Quests**',
                    '`!quest` — Pick and complete one quest',
                    '`!questlist` — View all your quests',
                    '`!questall` — Complete ALL quests (free for everyone!)',
                    '',
                    '**🌸 Stats**',
                    '`!stats` — Quest stats + streak',
                    '`!profile` — Full profile',
                    '`!leaderboard` (`!lb`) — Top quest completers',
                    '`!xp` — XP, level, and rank',
                    '`!xplb` — XP leaderboard',
                    '`!topstreak` — Streak leaderboard',
                    '`!daily` — Daily XP bonus 🌅',
                    '',
                    '**🔔 Utilities**',
                    '`!remind <time> [msg]` — DM reminder',
                    '`!notify` — Quest drop alerts',
                    '`!ping` — Bot latency',
                    '`!cd` — Cooldown check',
                    '`!status` — Bot uptime',
                    '',
                    '**🔗 Token**',
                    '`!link` — Save your token',
                    '`!unlink` — Remove saved token',
                    '`!tokencheck` — Verify token',
                ].join('\n'),
            )
            .setFooter({ text: '🎀 pookiee theme · all commands free for everyone 🌸' });

        await message.reply({ embeds: [embed] });
    }
});

client.login(BOT_TOKEN);