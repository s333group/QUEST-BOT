import { Constants } from './constants';
import { QuestManager } from './questManager';
import type { AllQuestsResponse } from './interface';

const BASE_URL = 'https://discord.com/api/v10';
const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const MAX_RETRIES = 4;

function sleep(ms: number) {
    return new Promise((r) => setTimeout(r, ms));
}

export class QuestClient {
    private readonly token: string;
    public questManager: QuestManager | null = null;

    constructor(userToken: string) {
        this.token = userToken;
    }

    private buildHeaders(): Record<string, string> {
        return {
            'Authorization': this.token,
            'User-Agent': Constants.USER_AGENT,
            'Content-Type': 'application/json',
            'accept-language': 'vi',
            'origin': 'https://discord.com',
            'pragma': 'no-cache',
            'priority': 'u=1, i',
            'referer': 'https://discord.com/channels/@me',
            'sec-ch-ua': '"Not)A;Brand";v="8", "Chromium";v="138"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'empty',
            'sec-fetch-mode': 'cors',
            'sec-fetch-site': 'same-origin',
            'x-debug-options': 'bugReporterEnabled',
            'x-discord-locale': 'en-US',
            'x-discord-timezone': 'Asia/Saigon',
            'x-super-properties': Buffer.from(
                JSON.stringify(Constants.Properties),
            ).toString('base64'),
        };
    }

    private async request<T>(method: string, path: string, body?: unknown, query?: URLSearchParams): Promise<T> {
        const url = `${BASE_URL}${path}${query ? `?${query}` : ''}`;

        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            let res: Response;
            try {
                res = await fetch(url, {
                    method,
                    headers: this.buildHeaders(),
                    body: body !== undefined ? JSON.stringify(body) : undefined,
                });
            } catch (err: any) {
                if (attempt < MAX_RETRIES) {
                    const wait = 2 ** attempt * 1000;
                    console.warn(`[retry] Network error on ${method} ${path}: ${err.message}. Retrying in ${wait}ms...`);
                    await sleep(wait);
                    continue;
                }
                throw new Error(`Network error on ${method} ${path}: ${err.message}`);
            }

            if (res.status === 429) {
                const retryAfter = Number(res.headers.get('retry-after') ?? 1) * 1000;
                console.warn(`[retry] Rate limited on ${path}. Waiting ${retryAfter}ms...`);
                await sleep(retryAfter);
                continue;
            }

            if (!res.ok) {
                if (RETRYABLE.has(res.status) && attempt < MAX_RETRIES) {
                    const wait = 2 ** attempt * 1500;
                    console.warn(`[retry] ${res.status} on ${method} ${path}. Retrying in ${wait}ms...`);
                    await sleep(wait);
                    continue;
                }
                const text = await res.text();
                throw new Error(`${res.status}: ${res.statusText} — ${text}`);
            }

            return res.json() as Promise<T>;
        }

        throw new Error(`Max retries exceeded for ${method} ${path}`);
    }

    async get<T = any>(path: string, query?: URLSearchParams): Promise<T> {
        return this.request<T>('GET', path, undefined, query);
    }

    async post<T = any>(path: string, body?: unknown): Promise<T> {
        return this.request<T>('POST', path, body);
    }

    async fetchQuests(): Promise<QuestManager> {
        const response = await this.get<AllQuestsResponse>('/quests/@me');
        this.questManager = QuestManager.fromResponse(this, response);
        return this.questManager;
    }
}
