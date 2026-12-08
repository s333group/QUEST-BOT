# Discord Quest Selfbot — Bot

A Discord bot that automates completion of Discord Quests by spoofing the required activity (video progress heartbeats, game play heartbeats).

## Architecture

- **`bot.ts`** — Main entry point; Discord.js bot with slash commands and prefix (`!`) commands
- **`src/questClient.ts`** — Authenticated HTTP client for Discord's internal quest API
- **`src/questManager.ts`** — Quest logic: enrollment, heartbeat spoofing, reward claiming
- **`src/quest.ts`** — Quest model with status helpers (isCompleted, isExpired, etc.)
- **`src/tokenStore.ts`** — AES-256-GCM encrypted storage of user tokens in `tokens.json`
- **`src/statsStore.ts`** — Tracks per-user quest completion counts in `stats.json`
- **`src/premium.ts`** — In-memory + file-backed premium user list
- **`src/questWatcher.ts`** — Background polling service that announces new quests
- **`src/updateAnnouncer.ts`** — Posts update announcements to a channel on boot
- **`src/interface.ts`** — TypeScript interfaces for Discord Quest API objects

## Commands

### General (prefix `!` and slash `/`)
| Command | Description |
|---|---|
| `!quest` / `/quest` | Pick and complete one quest |
| `!questlist` / `/questlist` | List all quests and their status |
| `!stats` / `/stats` | View your personal quest completion stats |
| `!leaderboard` (`!lb`) / `/leaderboard` | Top quest completers on the server |
| `!cd` | Check remaining cooldown |
| `!status` | Bot uptime and linked user count |
| `!link` / `/link` | Save your Discord user token (encrypted) |
| `!unlink` / `/unlink` | Remove your saved token |
| `!tokencheck` / `/tokencheck` | Verify saved token is still valid |
| `!help` | Show command list |

### Premium
| Command | Description |
|---|---|
| `!questall` / `/questall` | Complete all available quests at once |

### Owner Only
| Command | Description |
|---|---|
| `!addpremium @user` | Grant premium access |
| `!removepremium @user` | Revoke premium access |
| `!premiumlist` | List all premium users |

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `BOT_TOKEN` | Yes | Discord bot token |
| `CLIENT_ID` | Yes | Discord application client ID |
| `OWNER_ID` | Yes | Discord user ID of the bot owner |
| `WATCHER_TOKEN` | No | Discord user token for the quest watcher |

## Key Features

- **Token encryption** — User tokens stored with AES-256-GCM encryption
- **Cooldown DM reminder** — Bot DMs users when their 5-minute cooldown expires
- **Quest watcher** — Background service announces new quests to a configured channel
- **Stats & leaderboard** — Per-user quest counts tracked and surfaced via commands
- **Token verification** — `!tokencheck` validates saved tokens against Discord's API

## Dependencies

- `discord.js` — Bot framework
- `tsx` — TypeScript execution
