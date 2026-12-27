import {
  AlertCircle,
  CheckCircle,
  ExternalLink,
  Flame,
  Hash,
  Save,
  Send,
  Server,
  Shield,
  Smile,
  Sparkles,
  Users,
} from "lucide-react";
import type React from "react";
import { useEffect, useId, useState } from "react";
import { api } from "../lib/api";
import type { BotGuildConfig, JoinedGuildDetail } from "../types";
import { EmojiMappingTab } from "./EmojiMappingTab";

interface GuildsExplorerProps {
  guilds: JoinedGuildDetail[];
  botId: string;
  onDeployCommand: (botId: string, guildId: string) => Promise<void>;
  onDeployAll: (botId: string) => Promise<void>;
  canManage: boolean;
}

type GuildSettingsTab =
  | "channels"
  | "persona"
  | "smartReply"
  | "roast"
  | "emojis";

type SmartReplyMode = NonNullable<BotGuildConfig["smartReply"]>["mode"];

const DEFAULT_GUILD_CONFIG: BotGuildConfig = {
  replyChannelIds: [],
  ignoredChannelIds: [],
  respondToMentions: true,
  systemInstruction: "",
  tools: { googleSearch: true, discord: true },
  smartReply: {
    enabled: true,
    mode: "ambient_intent",
    ambientConfidenceThreshold: 0.75,
  },
  roast: {
    enabled: true,
    defaultLocale: "vi",
    maxIntensity: "savage",
    allowedChannelIds: [],
    ignoredChannelIds: [],
    targetShieldCooldownSeconds: 300,
    callerCooldownSeconds: 60,
    allowCounterRoast: true,
  },
};

function createDefaultGuildConfig(): BotGuildConfig {
  return structuredClone(DEFAULT_GUILD_CONFIG);
}

function normalizeLoadedGuildConfig(config: BotGuildConfig): BotGuildConfig {
  return {
    replyChannelIds: config.replyChannelIds || [],
    ignoredChannelIds: config.ignoredChannelIds || [],
    respondToMentions: config.respondToMentions ?? true,
    systemInstruction: config.systemInstruction || "",
    tools: config.tools || { googleSearch: true, discord: true },
    smartReply: config.smartReply || {
      enabled: true,
      mode: "ambient_intent",
      ambientConfidenceThreshold: 0.75,
    },
    roast: config.roast || {
      enabled: true,
      defaultLocale: "vi",
      maxIntensity: "savage",
      allowedChannelIds: [],
      ignoredChannelIds: [],
      targetShieldCooldownSeconds: 300,
      callerCooldownSeconds: 60,
      allowCounterRoast: true,
    },
  };
}

function toggleChannelIdList(
  current: readonly string[] | undefined,
  channelId: string,
): string[] {
  const list = current || [];
  return list.includes(channelId)
    ? list.filter((id) => id !== channelId)
    : [...list, channelId];
}

function GuildEmptyState({ inviteUrl }: { inviteUrl: string }) {
  return (
    <div className="glass-card rounded-2xl p-10 text-center border border-white/10 space-y-4">
      <Server className="w-12 h-12 text-discord-blurple mx-auto" />
      <h3 className="text-lg font-bold text-white">
        No Connected Discord Servers Found
      </h3>
      <p className="text-xs text-discord-muted max-w-md mx-auto">
        The bot has not joined any Discord servers yet. Use the invite link
        below to install the bot to your Discord server:
      </p>
      {inviteUrl && (
        <a
          href={inviteUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-discord-blurple text-white font-bold text-xs hover:bg-discord-blurple-hover transition-all shadow-lg shadow-discord-blurple/25"
        >
          <ExternalLink className="w-4 h-4" />
          Install Bot to Discord Server
        </a>
      )}
    </div>
  );
}

function GuildListSidebar({
  guilds,
  selectedGuildId,
  onSelectGuild,
}: {
  guilds: JoinedGuildDetail[];
  selectedGuildId: string | undefined;
  onSelectGuild: (guildId: string) => void;
}) {
  return (
    <div className="glass-card rounded-2xl p-4 border border-white/10 space-y-2">
      <div className="text-xs font-bold text-discord-muted uppercase tracking-wider px-2 mb-2 flex items-center justify-between">
        <span>Connected Servers</span>
        <span className="bg-discord-darkest px-2 py-0.5 rounded-full text-[10px]">
          {guilds.length}
        </span>
      </div>
      {guilds.map((g) => {
        const isSelected = g.id === selectedGuildId;
        return (
          <button
            type="button"
            key={g.id}
            onClick={() => onSelectGuild(g.id)}
            className={`w-full flex items-center justify-between p-3 rounded-xl text-left transition-all ${
              isSelected
                ? "bg-discord-blurple text-white shadow-md shadow-discord-blurple/20"
                : "bg-discord-darkest/50 hover:bg-discord-darker text-discord-text"
            }`}
          >
            <div className="flex items-center gap-3">
              {g.icon ? (
                <img
                  src={g.icon}
                  alt={g.name}
                  className="w-8 h-8 rounded-full"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-discord-dark flex items-center justify-center text-xs font-bold">
                  {g.name[0]}
                </div>
              )}
              <div>
                <div className="text-xs font-bold line-clamp-1">{g.name}</div>
                <div className="text-[11px] text-discord-muted flex items-center gap-1">
                  <Users className="w-3 h-3" />
                  {g.memberCount} members
                </div>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function GuildChannelsTab({
  channels,
  guildConfig,
  onToggleChannel,
}: {
  channels: JoinedGuildDetail["channels"];
  guildConfig: BotGuildConfig;
  onToggleChannel: (channelId: string, listType: "reply" | "ignored") => void;
}) {
  const textChannels = channels.filter((c) => c.isText);

  return (
    <div className="space-y-4">
      <div>
        <h4 className="text-xs font-bold text-discord-muted uppercase tracking-wider mb-1">
          Reply Channels Whitelist
        </h4>
        <p className="text-[11px] text-discord-muted mb-3">
          If configured, the bot will strictly only respond to messages in
          selected channels. (Leave empty to respond anywhere).
        </p>
        <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1 bg-discord-darkest/40 p-3 rounded-xl border border-white/5">
          {textChannels.map((c) => {
            const isWhitelisted = guildConfig.replyChannelIds?.includes(c.id);
            return (
              <label
                key={c.id}
                className={`flex items-center gap-2 p-2 rounded-lg text-xs cursor-pointer transition-all ${
                  isWhitelisted
                    ? "bg-discord-blurple/20 text-white border border-discord-blurple/40"
                    : "hover:bg-discord-darker text-discord-text"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isWhitelisted}
                  onChange={() => onToggleChannel(c.id, "reply")}
                  className="w-3.5 h-3.5 rounded bg-discord-darkest border-white/10 text-discord-blurple"
                />
                <Hash className="w-3.5 h-3.5 text-discord-muted" />
                <span className="truncate">{c.name}</span>
              </label>
            );
          })}
        </div>
      </div>

      <div>
        <h4 className="text-xs font-bold text-discord-muted uppercase tracking-wider mb-1">
          Ignored Channels Blacklist
        </h4>
        <p className="text-[11px] text-discord-muted mb-3">
          Channels where all bot triggers and ambient replies are completely
          muted.
        </p>
        <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1 bg-discord-darkest/40 p-3 rounded-xl border border-white/5">
          {textChannels.map((c) => {
            const isIgnored = guildConfig.ignoredChannelIds?.includes(c.id);
            return (
              <label
                key={c.id}
                className={`flex items-center gap-2 p-2 rounded-lg text-xs cursor-pointer transition-all ${
                  isIgnored
                    ? "bg-discord-red/20 text-white border border-discord-red/40"
                    : "hover:bg-discord-darker text-discord-text"
                }`}
              >
                <input
                  type="checkbox"
                  checked={isIgnored}
                  onChange={() => onToggleChannel(c.id, "ignored")}
                  className="w-3.5 h-3.5 rounded bg-discord-darkest border-white/10 text-discord-red"
                />
                <Hash className="w-3.5 h-3.5 text-discord-muted" />
                <span className="truncate">{c.name}</span>
              </label>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function GuildPersonaTab({
  systemInstruction,
  onChange,
}: {
  systemInstruction: string;
  onChange: (value: string) => void;
}) {
  const promptFieldId = useId();

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor={promptFieldId}
          className="block text-xs font-bold text-discord-muted uppercase tracking-wider mb-1.5"
        >
          Server System Prompt Override
        </label>
        <p className="text-[11px] text-discord-muted mb-2">
          Define custom personality traits, rules, or backstory for the AI
          specifically in this Discord server.
        </p>
        <textarea
          id={promptFieldId}
          rows={6}
          value={systemInstruction}
          onChange={(e) => onChange(e.target.value)}
          placeholder="e.g. You are a helpful technical assistant specialized in Roblox programming for this Discord guild..."
          className="w-full bg-discord-darkest border border-white/10 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-discord-blurple font-mono leading-relaxed"
        />
      </div>
    </div>
  );
}

function GuildSmartReplyTab({
  guildConfig,
  onUpdateConfig,
}: {
  guildConfig: BotGuildConfig;
  onUpdateConfig: (next: BotGuildConfig) => void;
}) {
  const modeFieldId = useId();
  const thresholdFieldId = useId();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-discord-darkest/40 p-4 rounded-xl border border-white/5 space-y-2">
          <label
            htmlFor={modeFieldId}
            className="text-xs font-bold text-white block"
          >
            Smart Reply Mode
          </label>
          <select
            id={modeFieldId}
            value={guildConfig.smartReply?.mode || "ambient_intent"}
            onChange={(e) =>
              onUpdateConfig({
                ...guildConfig,
                smartReply: {
                  ...guildConfig.smartReply,
                  mode: e.target.value as SmartReplyMode,
                },
              })
            }
            className="w-full bg-discord-dark border border-white/10 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-discord-blurple"
          >
            <option value="ambient_intent">
              Ambient Intent (AI decides when to reply)
            </option>
            <option value="mentions_and_vocative">
              Mentions &amp; Bot Name Only
            </option>
            <option value="disabled">Disabled</option>
          </select>
        </div>

        <div className="bg-discord-darkest/40 p-4 rounded-xl border border-white/5 space-y-2">
          <label
            htmlFor={thresholdFieldId}
            className="text-xs font-bold text-white block"
          >
            Ambient Confidence Threshold (
            {guildConfig.smartReply?.ambientConfidenceThreshold ?? 0.75})
          </label>
          <input
            id={thresholdFieldId}
            type="range"
            min="0.5"
            max="0.95"
            step="0.05"
            value={guildConfig.smartReply?.ambientConfidenceThreshold ?? 0.75}
            onChange={(e) =>
              onUpdateConfig({
                ...guildConfig,
                smartReply: {
                  ...guildConfig.smartReply,
                  ambientConfidenceThreshold: Number.parseFloat(e.target.value),
                },
              })
            }
            className="w-full accent-discord-blurple cursor-pointer"
          />
        </div>
      </div>

      <div className="bg-discord-darkest/40 p-4 rounded-xl border border-white/5 space-y-3">
        <h4 className="text-xs font-bold text-white uppercase tracking-wider">
          Tool Capabilities
        </h4>
        <div className="flex items-center gap-6">
          <label className="flex items-center gap-2 text-xs text-discord-text cursor-pointer">
            <input
              type="checkbox"
              checked={guildConfig.tools?.googleSearch ?? true}
              onChange={(e) =>
                onUpdateConfig({
                  ...guildConfig,
                  tools: {
                    ...guildConfig.tools,
                    googleSearch: e.target.checked,
                  },
                })
              }
              className="w-4 h-4 rounded bg-discord-dark border-white/10 text-discord-blurple"
            />
            Google Web Search Grounding
          </label>

          <label className="flex items-center gap-2 text-xs text-discord-text cursor-pointer">
            <input
              type="checkbox"
              checked={guildConfig.tools?.discord ?? true}
              onChange={(e) =>
                onUpdateConfig({
                  ...guildConfig,
                  tools: { ...guildConfig.tools, discord: e.target.checked },
                })
              }
              className="w-4 h-4 rounded bg-discord-dark border-white/10 text-discord-blurple"
            />
            Discord Server Operations
          </label>
        </div>
      </div>
    </div>
  );
}

function GuildRoastTab({
  guildConfig,
  onUpdateConfig,
}: {
  guildConfig: BotGuildConfig;
  onUpdateConfig: (next: BotGuildConfig) => void;
}) {
  const localeFieldId = useId();
  const intensityFieldId = useId();
  const callerCooldownFieldId = useId();
  const shieldDurationFieldId = useId();

  return (
    <div className="space-y-6">
      <div className="bg-discord-darkest/40 p-4 rounded-xl border border-white/5 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h4 className="text-sm font-bold text-white flex items-center gap-2">
              <Flame className="w-4 h-4 text-orange-400" />
              AI Roast Feature Toggle
            </h4>
            <p className="text-xs text-discord-muted">
              Enable or disable playful AI-powered roasts (/chan and /roast) in
              this server.
            </p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={guildConfig.roast?.enabled ?? true}
              onChange={(e) =>
                onUpdateConfig({
                  ...guildConfig,
                  roast: { ...guildConfig.roast, enabled: e.target.checked },
                })
              }
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-discord-dark peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-discord-green" />
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-discord-darkest/40 p-4 rounded-xl border border-white/5 space-y-2">
          <label
            htmlFor={localeFieldId}
            className="text-xs font-bold text-white uppercase tracking-wider block"
          >
            Default Locale / Language
          </label>
          <p className="text-[11px] text-discord-muted">
            Fallback language if Discord user and guild locales are
            uncalibrated.
          </p>
          <select
            id={localeFieldId}
            value={guildConfig.roast?.defaultLocale || "vi"}
            onChange={(e) =>
              onUpdateConfig({
                ...guildConfig,
                roast: {
                  ...guildConfig.roast,
                  defaultLocale: e.target.value as "vi" | "en-US",
                },
              })
            }
            className="w-full bg-discord-darkest border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-discord-blurple"
          >
            <option value="vi">Tiếng Việt (Default - "chan")</option>
            <option value="en-US">English ("roast")</option>
          </select>
        </div>

        <div className="bg-discord-darkest/40 p-4 rounded-xl border border-white/5 space-y-2">
          <label
            htmlFor={intensityFieldId}
            className="text-xs font-bold text-white uppercase tracking-wider block"
          >
            Maximum Intensity Cap
          </label>
          <p className="text-[11px] text-discord-muted">
            Cap the maximum spiciness tier allowed for members in this server.
          </p>
          <select
            id={intensityFieldId}
            value={guildConfig.roast?.maxIntensity || "savage"}
            onChange={(e) =>
              onUpdateConfig({
                ...guildConfig,
                roast: {
                  ...guildConfig.roast,
                  maxIntensity: e.target.value as "mild" | "medium" | "savage",
                },
              })
            }
            className="w-full bg-discord-darkest border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-discord-blurple"
          >
            <option value="mild">Mild / Nhẹ nhàng (Gentle ribbing)</option>
            <option value="medium">Medium / Vừa phải (Sarcastic banter)</option>
            <option value="savage">Savage / Cực gắt (Sharp burns)</option>
          </select>
        </div>
      </div>

      <div className="bg-discord-darkest/40 p-4 rounded-xl border border-white/5 space-y-4">
        <h4 className="text-xs font-bold text-white uppercase tracking-wider">
          Anti-Harassment &amp; Cooldown Controls
        </h4>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label
              htmlFor={callerCooldownFieldId}
              className="text-xs text-discord-text"
            >
              Caller Cooldown (Seconds)
            </label>
            <input
              id={callerCooldownFieldId}
              type="number"
              min="0"
              max="3600"
              value={guildConfig.roast?.callerCooldownSeconds ?? 60}
              onChange={(e) =>
                onUpdateConfig({
                  ...guildConfig,
                  roast: {
                    ...guildConfig.roast,
                    callerCooldownSeconds:
                      Number.parseInt(e.target.value, 10) || 0,
                  },
                })
              }
              className="w-full bg-discord-darkest border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-discord-blurple"
            />
            <p className="text-[10px] text-discord-muted">
              Default: 60s per user
            </p>
          </div>

          <div className="space-y-1">
            <label
              htmlFor={shieldDurationFieldId}
              className="text-xs text-discord-text"
            >
              Harassment Shield Duration (Seconds)
            </label>
            <input
              id={shieldDurationFieldId}
              type="number"
              min="0"
              max="3600"
              value={guildConfig.roast?.targetShieldCooldownSeconds ?? 300}
              onChange={(e) =>
                onUpdateConfig({
                  ...guildConfig,
                  roast: {
                    ...guildConfig.roast,
                    targetShieldCooldownSeconds:
                      Number.parseInt(e.target.value, 10) || 0,
                  },
                })
              }
              className="w-full bg-discord-darkest border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-discord-blurple"
            />
            <p className="text-[10px] text-discord-muted">
              Default: 300s (5 min) protection
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-white/5">
          <label className="flex items-center gap-2 text-xs text-discord-text cursor-pointer">
            <input
              type="checkbox"
              checked={guildConfig.roast?.allowCounterRoast ?? true}
              onChange={(e) =>
                onUpdateConfig({
                  ...guildConfig,
                  roast: {
                    ...guildConfig.roast,
                    allowCounterRoast: e.target.checked,
                  },
                })
              }
              className="w-4 h-4 rounded bg-discord-dark border-white/10 text-discord-blurple"
            />
            Enable Counter-Roast Duel Button ([🔄 Chan lại])
          </label>
        </div>
      </div>
    </div>
  );
}

const GUILD_SETTINGS_TABS: readonly {
  id: GuildSettingsTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  iconClass?: string;
}[] = [
  { id: "channels", label: "Channel Whitelist / Blacklist", icon: Hash },
  { id: "persona", label: "AI Persona & Prompts", icon: Sparkles },
  { id: "smartReply", label: "Smart Reply & Moderation", icon: Shield },
  {
    id: "roast",
    label: "AI Roast / Chan",
    icon: Flame,
    iconClass: "text-orange-400",
  },
  { id: "emojis", label: "Emoji Mapping", icon: Smile },
];

function GuildSettingsPanel({
  selectedGuild,
  guildConfig,
  activeTab,
  canManage,
  deploying,
  savingConfig,
  onSelectTab,
  onDeploy,
  onSaveConfig,
  onUpdateConfig,
  onToggleChannel,
}: {
  selectedGuild: JoinedGuildDetail;
  guildConfig: BotGuildConfig;
  activeTab: GuildSettingsTab;
  canManage: boolean;
  deploying: string | null;
  savingConfig: boolean;
  onSelectTab: (tab: GuildSettingsTab) => void;
  onDeploy: (guildId: string) => void;
  onSaveConfig: () => void;
  onUpdateConfig: (next: BotGuildConfig) => void;
  onToggleChannel: (channelId: string, listType: "reply" | "ignored") => void;
}) {
  return (
    <div className="md:col-span-2 glass-card rounded-2xl p-6 border border-white/10 space-y-6">
      <div className="flex items-center justify-between border-b border-white/5 pb-4">
        <div className="flex items-center gap-3">
          {selectedGuild.icon ? (
            <img
              src={selectedGuild.icon}
              alt={selectedGuild.name}
              className="w-12 h-12 rounded-xl"
            />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-discord-dark flex items-center justify-center text-base font-bold">
              {selectedGuild.name[0]}
            </div>
          )}
          <div>
            <h3 className="text-base font-bold text-white">
              {selectedGuild.name}
            </h3>
            <p className="text-xs text-discord-muted font-mono">
              ID: {selectedGuild.id}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canManage && (
            <button
              type="button"
              disabled={deploying === selectedGuild.id}
              onClick={() => onDeploy(selectedGuild.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-discord-dark hover:bg-discord-darker border border-white/10 text-white text-xs font-semibold transition-all disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5 text-discord-green" />
              {deploying === selectedGuild.id
                ? "Deploying..."
                : "Deploy Commands"}
            </button>
          )}

          {canManage && (
            <button
              type="button"
              disabled={savingConfig}
              onClick={onSaveConfig}
              className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-discord-green text-black text-xs font-bold hover:bg-discord-green/90 transition-all disabled:opacity-50 shadow-md shadow-discord-green/20"
            >
              <Save className="w-3.5 h-3.5" />
              {savingConfig ? "Saving..." : "Save Settings"}
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-white/5 pb-2">
        {GUILD_SETTINGS_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              type="button"
              key={tab.id}
              onClick={() => onSelectTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                isActive
                  ? "bg-discord-blurple text-white"
                  : "text-discord-muted hover:text-white"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${tab.iconClass ?? ""}`} />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "channels" && (
        <GuildChannelsTab
          channels={selectedGuild.channels}
          guildConfig={guildConfig}
          onToggleChannel={onToggleChannel}
        />
      )}

      {activeTab === "persona" && (
        <GuildPersonaTab
          systemInstruction={guildConfig.systemInstruction || ""}
          onChange={(value) =>
            onUpdateConfig({ ...guildConfig, systemInstruction: value })
          }
        />
      )}

      {activeTab === "smartReply" && (
        <GuildSmartReplyTab
          guildConfig={guildConfig}
          onUpdateConfig={onUpdateConfig}
        />
      )}

      {activeTab === "roast" && (
        <GuildRoastTab
          guildConfig={guildConfig}
          onUpdateConfig={onUpdateConfig}
        />
      )}

      {activeTab === "emojis" && (
        <EmojiMappingTab guild={selectedGuild} canManage={canManage} />
      )}
    </div>
  );
}

export const GuildsExplorer: React.FC<GuildsExplorerProps> = ({
  guilds,
  onDeployCommand,
  onDeployAll,
  canManage,
}) => {
  const [selectedGuildId, setSelectedGuildId] = useState<string>(
    guilds[0]?.id || "",
  );
  const [deploying, setDeploying] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string>("");
  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<GuildSettingsTab>("channels");
  const [guildConfig, setGuildConfig] = useState<BotGuildConfig>(
    createDefaultGuildConfig,
  );

  const selectedGuild =
    guilds.find((g) => g.id === selectedGuildId) || guilds[0];
  const activeGuildId = selectedGuild?.id;

  useEffect(() => {
    api.getInviteUrl().then((res) => {
      if (res.ok && res.inviteUrl) {
        setInviteUrl(res.inviteUrl);
      }
    });
  }, []);

  useEffect(() => {
    if (!activeGuildId) {
      return;
    }
    let active = true;
    setErrorMessage(null);
    api
      .getGuildConfig(activeGuildId)
      .then((res) => {
        if (!active) {
          return;
        }
        setGuildConfig(
          res.ok && res.config
            ? normalizeLoadedGuildConfig(res.config)
            : createDefaultGuildConfig(),
        );
      })
      .catch((err) => {
        if (!active) {
          return;
        }
        const msg =
          err instanceof Error
            ? err.message
            : "Failed to load guild configuration.";
        setErrorMessage(msg);
        setGuildConfig(createDefaultGuildConfig());
      });

    return () => {
      active = false;
    };
  }, [activeGuildId]);

  const handleSaveConfig = async () => {
    if (!selectedGuild) return;
    setSavingConfig(true);
    setSuccessMessage(null);
    setErrorMessage(null);
    try {
      const res = await api.updateGuildConfig(selectedGuild.id, guildConfig);
      if (res.persistedTo === "directus") {
        setSuccessMessage(
          `Configuration for '${selectedGuild.name}' persisted to Directus and live-reloaded!`,
        );
      } else {
        const modeLabel =
          res.persistedTo === "remote-config" ? "remote-config" : "local";
        setSuccessMessage(
          `Configuration for '${selectedGuild.name}' updated in memory (${modeLabel} mode — changes are not persisted to Directus).`,
        );
      }
      setTimeout(() => setSuccessMessage(null), 4000);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Failed to save guild configuration.";
      setErrorMessage(msg);
      console.error("Failed to save guild config:", err);
    } finally {
      setSavingConfig(false);
    }
  };

  const handleDeploy = async (guildId: string) => {
    setDeploying(guildId);
    setSuccessMessage(null);
    try {
      await onDeployCommand("bot", guildId);
      setSuccessMessage(
        `Slash commands successfully deployed to guild '${guildId}'!`,
      );
      setTimeout(() => setSuccessMessage(null), 4000);
    } finally {
      setDeploying(null);
    }
  };

  const handleDeployAll = async () => {
    setDeploying("ALL");
    setSuccessMessage(null);
    try {
      await onDeployAll("bot");
      setSuccessMessage("Slash commands deployed to all joined guilds!");
      setTimeout(() => setSuccessMessage(null), 4000);
    } finally {
      setDeploying(null);
    }
  };

  const toggleChannel = (channelId: string, listType: "reply" | "ignored") => {
    if (listType === "reply") {
      setGuildConfig({
        ...guildConfig,
        replyChannelIds: toggleChannelIdList(
          guildConfig.replyChannelIds,
          channelId,
        ),
      });
    } else {
      setGuildConfig({
        ...guildConfig,
        ignoredChannelIds: toggleChannelIdList(
          guildConfig.ignoredChannelIds,
          channelId,
        ),
      });
    }
  };

  if (guilds.length === 0) {
    return <GuildEmptyState inviteUrl={inviteUrl} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">
            Server Connection &amp; Settings Manager
          </h2>
          <p className="text-xs text-discord-muted">
            Manage per-server channel routing, custom AI personas, and slash
            command deployment
          </p>
        </div>

        <div className="flex items-center gap-3">
          {inviteUrl && (
            <a
              href={inviteUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-discord-dark hover:bg-discord-darker border border-white/10 text-xs font-semibold text-white transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5 text-discord-blurple" />
              Add Bot to New Server
            </a>
          )}

          {canManage && (
            <button
              type="button"
              disabled={deploying !== null}
              onClick={handleDeployAll}
              className="flex items-center gap-2 px-4 py-1.5 rounded-xl bg-discord-blurple text-white text-xs font-semibold hover:bg-discord-blurple-hover transition-colors disabled:opacity-50 shadow-md shadow-discord-blurple/20"
            >
              <Send className="w-3.5 h-3.5" />
              {deploying === "ALL" ? "Deploying..." : "Deploy All Commands"}
            </button>
          )}
        </div>
      </div>

      {successMessage && (
        <div className="p-3 bg-discord-green/10 border border-discord-green/20 rounded-xl text-xs text-discord-green flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0" />
          {successMessage}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="p-3 bg-discord-red/10 border border-discord-red/20 rounded-xl text-xs text-discord-red flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <GuildListSidebar
          guilds={guilds}
          selectedGuildId={selectedGuild?.id}
          onSelectGuild={setSelectedGuildId}
        />

        {selectedGuild && (
          <GuildSettingsPanel
            selectedGuild={selectedGuild}
            guildConfig={guildConfig}
            activeTab={activeTab}
            canManage={canManage}
            deploying={deploying}
            savingConfig={savingConfig}
            onSelectTab={setActiveTab}
            onDeploy={handleDeploy}
            onSaveConfig={handleSaveConfig}
            onUpdateConfig={setGuildConfig}
            onToggleChannel={toggleChannel}
          />
        )}
      </div>
    </div>
  );
};
