import type { QuestClient } from './questClient';
import type { AllQuestsResponse } from './interface';
import { QuestTaskConfigType } from './interface';
import { Quest } from './quest';

export class QuestManager implements Iterable<Quest> {
    private readonly quests = new Map<string, Quest>();
    public readonly client: QuestClient;

    constructor(client: QuestClient, quests: Quest[] = []) {
        this.client = client;
        quests.forEach((quest) => this.quests.set(quest.id, quest));
    }

    static fromResponse(client: QuestClient, response: AllQuestsResponse): QuestManager {
        return new QuestManager(
            client,
            response.quests.map((quest) => Quest.create(quest)),
        );
    }

    [Symbol.iterator](): IterableIterator<Quest> {
        return this.quests.values();
    }

    get size(): number { return this.quests.size; }
    list(): Quest[] { return Array.from(this.quests.values()); }
    get(id: string): Quest | undefined { return this.quests.get(id); }
    upsert(quest: Quest): void { this.quests.set(quest.id, quest); }
    remove(id: string): boolean { return this.quests.delete(id); }
    clear(): void { this.quests.clear(); }
    
    getExpired(date: Date = new Date()): Quest[] {
        return this.list().filter((quest) => quest.isExpired(date));
    }
    getCompleted(): Quest[] {
        return this.list().filter((quest) => quest.isCompleted());
    }
    getClaimable(): Quest[] {
        return this.list().filter((quest) => quest.isCompleted() && !quest.hasClaimedRewards());
    }
    hasQuest(id: string): boolean { return this.quests.has(id); }

    filterQuestsValid() {
        return this.list().filter(
            (quest) =>
                quest.id !== '1412491570820812933' &&
                !quest.isCompleted() &&
                !quest.isExpired(),
        );
    }

    getApplicationData(ids: string[]) {
        const query = new URLSearchParams();
        ids.forEach((id) => query.append('application_ids', id));
        return this.client.get<
            {
                id: string;
                name: string;
                icon: string;
                description: string;
                executables: { os: string; name: string; is_launcher: boolean }[];
            }[]
        >('/applications/public', query);
    }

    async claimRewards(log: (msg: string) => void = console.log): Promise<number> {
        await this.client.get('/quests/@me');
        const claimable = this.getClaimable();
        let claimed = 0;
        for (const quest of claimable) {
            try {
                try {
                    await this.client.post(`/quests/${quest.id}/claim-reward`, { location: 11 });
                } catch (err: any) {
                    if (err?.message?.includes('400')) {
                        await this.client.post(`/quests/${quest.id}/claim-reward`, {});
                    } else {
                        throw err;
                    }
                }
                claimed++;
                log(`✅ Claimed reward for "${quest.config.messages.quest_name}"`);
            } catch (err: any) {
                log(`❌ Could not claim reward for "${quest.config.messages.quest_name}": ${err.message}`);
            }
        }
        return claimed;
    }

    async acceptQuest(questId: string) {
        const r = await this.client.post(`/quests/${questId}/enroll`, {
            location: 11,
            is_targeted: false,
            metadata_raw: null,
        });
        const quest = this.get(questId);
        quest?.updateUserStatus(r as any);
        return quest;
    }

    private timeout(ms: number) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    async doingQuest(
        quest: Quest,
        log: (msg: string) => void = console.log,
        onComplete?: (questName: string) => void,
        onProgress?: (doneSec: number, targetSec: number) => void,
    ) {
        const questName = quest.config.messages.quest_name;

        if (!quest.isEnrolledQuest()) {
            log(`Enrolling in quest "${questName}"...`);
            await this.acceptQuest(quest.id);
        }

        const cfg: any = quest.config;
        const taskConfig: any = cfg.task_config;
        const taskConfigV2: any = cfg.task_config_v2;

        const TASK_TYPES: QuestTaskConfigType[] = [
            QuestTaskConfigType.WATCH_VIDEO,
            QuestTaskConfigType.PLAY_ON_DESKTOP,
            QuestTaskConfigType.STREAM_ON_DESKTOP,
            QuestTaskConfigType.PLAY_ACTIVITY,
            QuestTaskConfigType.WATCH_VIDEO_ON_MOBILE,
        ];

        let taskName: QuestTaskConfigType | null = null;
        let taskData: any = null;

        for (const t of TASK_TYPES) {
            if (taskConfig?.tasks?.[t] != null) { taskName = t; taskData = taskConfig.tasks[t]; break; }
            if (taskConfigV2?.tasks?.[t] != null) { taskName = t; taskData = taskConfigV2.tasks[t]; break; }
        }

        if (!taskName || !taskData) {
            const keys = Object.keys(taskConfig?.tasks || taskConfigV2?.tasks || {}).join(', ');
            log(`❌ Unknown quest type for "${questName}". Keys present: [${keys}]`);
            return;
        }

        const applicationId = taskData.applications?.[0]?.id || cfg.application?.id;
        const applicationName = taskData.applications?.[0]?.name || cfg.application?.name || 'Unknown';

        if (!applicationId) {
            log(`❌ No application ID for "${questName}" — skipping.`);
            return;
        }

        const secondsNeeded = taskData.target;
        log(`[${questName}] type=${taskName}, app=${applicationName} (${applicationId}), target=${secondsNeeded}s`);

        if (taskName === QuestTaskConfigType.WATCH_VIDEO || taskName === QuestTaskConfigType.WATCH_VIDEO_ON_MOBILE) {
            const maxFuture = 10, speed = 7, interval = 1;
            const enrolledAtRaw = quest.userStatus?.enrolled_at;
            const enrolledAt = enrolledAtRaw ? new Date(enrolledAtRaw as any).getTime() : Date.now();
            let secondsDone = quest.userStatus?.progress?.[taskName]?.value ?? 0;
            let completed = false;

            onProgress?.(secondsDone, secondsNeeded);

            while (true) {
                const elapsed = Math.floor((Date.now() - enrolledAt) / 1000);
                const maxAllowed = elapsed + maxFuture;
                const diff = maxAllowed - secondsDone;
                const timestamp = secondsDone + speed;

                if (diff >= speed) {
                    const res = await this.client.post(`/quests/${quest.id}/video-progress`, {
                        timestamp: Math.min(secondsNeeded, timestamp + Math.random()),
                    }) as any;
                    completed = res.completed_at != null;
                    secondsDone = Math.min(secondsNeeded, timestamp);
                    onProgress?.(secondsDone, secondsNeeded);
                }

                if (secondsDone >= secondsNeeded) break;
                await this.timeout(interval * 1000);
            }

            if (!completed) {
                await this.client.post(`/quests/${quest.id}/video-progress`, { timestamp: secondsNeeded });
            }
            onComplete?.(questName);

        } else if (taskName === QuestTaskConfigType.PLAY_ON_DESKTOP) {
            const interval = 60;
            const maxDurationMs = (secondsNeeded + 300) * 1000;
            const startTime = Date.now();

            onProgress?.(0, secondsNeeded);

            while (!quest.isCompleted()) {
                if (Date.now() - startTime > maxDurationMs) {
                    log(`⏱️ Quest "${questName}" timed out at ${secondsNeeded}s target.`);
                    return;
                }

                const res = await this.client.post(`/quests/${quest.id}/heartbeat`, {
                    application_id: applicationId,
                    terminal: false,
                });
                quest.updateUserStatus(res as any);

                const done = (quest.userStatus?.progress?.[taskName]?.value as number) || 0;
                log(`[${questName}] ${done}/${secondsNeeded}s`);
                onProgress?.(done, secondsNeeded);

                if (done >= secondsNeeded) break;
                await this.timeout(interval * 1000);
            }

            const res = await this.client.post(`/quests/${quest.id}/heartbeat`, {
                application_id: applicationId,
                terminal: true,
            });
            quest.updateUserStatus(res as any);
            onComplete?.(questName);

        } else if (taskName === QuestTaskConfigType.STREAM_ON_DESKTOP) {
            log(`⚠️ Stream quests cannot be completed automatically: "${questName}".`);
        } else if (taskName === QuestTaskConfigType.PLAY_ACTIVITY) {
            log(`⚠️ Activity quests not supported: "${questName}".`);
        }
    }
}