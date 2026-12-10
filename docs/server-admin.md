# Server admin

Authorized moderators can propose a member timeout or clear one through the chat bot or `/admin`. The bot posts a confirmation card and applies the change when an authorized user clicks Confirm.

Server admin is off by default. To use timeout actions, enable server admin and the `memberModeration` scope. The Discord bot also needs the Moderate Members permission and a role above the target's highest role.

## Configuration

Set `bots.chatBot.guilds.<guildId>.serverAdmin` in `config.json` or use the `server_admin_*` columns in the Directus `bot_guild_configs` collection.

| Field | Default | Meaning |
| :--- | :--- | :--- |
| `enabled` | `false` | Turns server admin on for the guild. |
| `allowedUserIds` | `[]` | User IDs that are authorized operators. |
| `allowedRoleIds` | `[]` | Members with any of these roles are authorized operators. |
| `allowGuildOwner` | `true` | The guild owner is an authorized operator. |
| `allowDiscordAdministrators` | `false` | Members with the Discord Administrator permission are authorized operators. |
| `protectedRoleIds` | `[]` | Protected roles for role management. Timeout actions use member hierarchy checks. |
| `protectedChannelIds` | `[]` | Protected channels for channel management. |
| `auditLogChannelId` | none | Private moderator channel for audit entries and chat audit queries. The bot posts an entry when an attempted action succeeds or fails. |
| `scopes.<name>` | `false` | Per-domain opt-in. See the scope list below. |
| `confirmation.timeoutSeconds` | `90` | Time before a pending card expires. |
| `confirmation.requireReason` | `false` | Rejects proposals without a reason. |
| `confirmation.requireModalForHighRisk` | `true` | High-risk actions need the requester to type `CONFIRM` in a modal. |
| `confirmation.allowOtherAuthorizedModToConfirm` | `false` | Allows other authorized operators to confirm. By default, only the requester can confirm. |
| `limits.maxTimeoutMinutes` | `40320` | Longest timeout, capped at Discord's 28 days. |
| `limits.maxBulkDeleteCount` | `50` | Reserved limit for bulk message deletion. |
| `limits.maxPlanSteps` | `10` | Reserved limit for multi-step plans. |

Timeout actions use `memberModeration`. The configuration also defines `voiceModeration`, `messageModeration`, `roleManagement`, `channelManagement`, `serverSettings`, `automodAndEvents`, and `destructiveActions` for other action types.

Set `ENABLE_SERVER_ADMIN_CAPABILITY=false` in the environment to turn server admin off for every guild, whatever the guild config says.

This example enables timeout actions for a moderator role.

```json
"serverAdmin": {
  "enabled": true,
  "allowedRoleIds": ["123456789012345678"],
  "scopes": { "memberModeration": true }
}
```

## Chat tools

Chat tools need `tools.discord: true` on the guild. When server admin is enabled, the system prompt also gets the server admin rules and a "Server Authority Context" block with the bot's permissions, the enabled scopes, and whether the requester is authorized.

| Tool | Who sees it | What it does |
| :--- | :--- | :--- |
| `discord_get_my_capabilities` | Anyone, when server admin is enabled | Returns the bot's permissions, highest role, enabled scopes, and the requester's authorization. |
| `discord_get_audit_logs` | Authorized operators in the configured audit channel, when the bot has View Audit Log | Returns up to 25 recent audit entries with optional type and executor filters. The tool includes target IDs, omits raw Discord objects and change payloads, and removes Discord webhook URLs from reasons. |
| `discord_admin_member_manage` | Authorized operators, when `memberModeration` is on | Stages `timeout` or `clear_timeout`. The bot posts a confirmation card after its reply, up to 3 cards per message. |

The requester is the author of the message the bot answers. The bot treats messages from other people as read-only context. Voice Companion requests cannot use operator tools. Restrict access to the audit channel in Discord because bot replies there can include audit details.

## `/admin` command

| Subcommand | Options | Result |
| :--- | :--- | :--- |
| `/admin timeout` | `user`, `minutes`, optional `reason` | Posts a public confirmation card. |
| `/admin untimeout` | `user`, optional `reason` | Posts a public confirmation card to clear the timeout. |
| `/admin capabilities` | none | Shows the power snapshot to you only. |

Members with a configured role can use `/admin` without holding the Discord Moderate Members permission themselves. Chat and `/admin` use the same authorization, role hierarchy, and scope checks. Slash command denials reply only to the caller. Register the command with `pnpm --prefix app deploy-commands <guildId>`.
