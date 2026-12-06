import { requestNotificationPermission } from "@/lib/notify";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { type Bot } from "@/state/store";
import { BOT_TTS_PROVIDERS, type BotTtsProvider } from "../../../shared/wire";
import { Select } from "../Select";
import { BotLiveVoiceSelect } from "../BotLiveVoiceSelect";
import { Switch } from "../SettingsPrimitives";
import { VoiceSettings } from "../VoiceSettings";
import type { useBotSettingsDerived } from "./useBotSettingsDerived";
import { useBotEditor } from "./BotEditorContext";
import { sameFields, useStoreSelector } from "@/state/store-select";

const TTS_LABEL: Record<(typeof BOT_TTS_PROVIDERS)[number], () => string> = {
  elevenlabs: () => t("voice.elevenlabs.label"),
  fish: () => t("voice.fish.label"),
  system: () => t("voice.macBuiltIn"),
  chatterbox: () => t("voice.chatterboxLocal"),
  xai: () => t("voice.grok.label"),
  gemini: () => "Gemini",
  openai: () => "OpenAI",
  deepseek: () => "DeepSeek",
  cartesia: () => "Cartesia",
};

export function VoiceSection({
  bot,
  derived,
}: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
}) {
  const { patch } = derived;
  const { draft } = useBotEditor();
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const live = state.config?.live;
  const advanced = useAdvancedMode();
  const override = bot.liveOverride;
  // Simple mode still shows a choice already made, so it can be undone there.
  const canChooseService = useOwnerOrAdmin() === true && (advanced || override !== undefined);
  const canChooseTts = useOwnerOrAdmin() === true && (advanced || bot.ttsProvider !== undefined);
  const provider = override?.provider ?? live?.provider;
  const liveVoicePicker = (override || live?.configured) && provider !== "fish" && provider !== "elevenlabs";
  const callSpeechPicker = provider === "gemini" || bot.callSpeech !== undefined;
  const fishAgentId = override?.provider === "fish" ? override.fishAgentId ?? "" : "";
  const tts = bot.ttsProvider;

  return (
    <div className="flex flex-col gap-4">
      <VoiceSettings bot={bot} onPatch={patch} />

      {!draft && canChooseTts && (
        <div data-bot-tts className="flex flex-col gap-2 rounded-xl bg-card p-4 text-[13px]">
          <div>
            <div className="text-[15px] font-medium text-ink">{t("voice.botService")}</div>
            <div className="mt-0.5 text-ink-secondary">{t("voice.botService.help")}</div>
          </div>
          <label className="flex items-center justify-between gap-2">
            <span className="text-ink-secondary">{t("voice.botService")}</span>
            <Select size="sm" value={tts?.provider ?? ""} onChange={(event) => {
              const next = event.target.value;
              if (!next) {
                patch({ ttsProvider: null });
                return;
              }
              const provider = next as BotTtsProvider["provider"];
              patch({ ttsProvider: provider === "chatterbox" ? { provider, baseUrl: tts?.baseUrl ?? "http://kokoro:8880", model: tts?.model ?? "kokoro" } : { provider } });
            }}>
              <option value="">{t("voice.botService.app")}</option>
              {BOT_TTS_PROVIDERS.map((name) => <option key={name} value={name}>{TTS_LABEL[name]()}</option>)}
            </Select>
          </label>
          {tts?.provider === "chatterbox" && <label className="flex flex-col gap-1 text-ink-secondary">
            {t("voice.botService.address")}
            <input key={`${bot.id}:${tts.baseUrl ?? ""}`} defaultValue={tts.baseUrl ?? ""} type="url" maxLength={2048}
              className="rounded-lg border border-hairline bg-inset px-3 py-2 text-ink invalid:border-danger"
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }}
              onBlur={(event) => {
                const baseUrl = event.currentTarget.value.trim();
                event.currentTarget.value = baseUrl;
                if (!event.currentTarget.reportValidity() || baseUrl === (tts.baseUrl ?? "")) return;
                if (baseUrl && !/^https?:\/\//i.test(baseUrl)) return;
                patch({ ttsProvider: { provider: "chatterbox", baseUrl, ...(tts.model ? { model: tts.model } : {}) } });
              }} />
            {t("voice.botService.model")}
            <input key={`${bot.id}:model:${tts.model ?? ""}`} defaultValue={tts.model ?? ""} type="text" maxLength={200}
              className="rounded-lg border border-hairline bg-inset px-3 py-2 text-ink"
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }}
              onBlur={(event) => {
                const model = event.currentTarget.value.trim();
                event.currentTarget.value = model;
                if (model === (tts.model ?? "")) return;
                patch({ ttsProvider: { provider: "chatterbox", baseUrl: tts.baseUrl ?? "http://kokoro:8880", ...(model ? { model } : {}) } });
              }} />
          </label>}
        </div>
      )}

      {!draft && (canChooseService || liveVoicePicker) && (
        <div data-live-call-voice className="flex flex-col gap-2 rounded-xl bg-card p-4 text-[13px]">
          <div>
            <div className="text-[15px] font-medium text-ink">{t("voice.liveCall.title")}</div>
            <div className="mt-0.5 text-ink-secondary">{t("voice.liveCall.help")}</div>
          </div>
          {canChooseService && <label className="flex items-center justify-between gap-2">
            <span className="text-ink-secondary">{t("call.live.provider")}</span>
            <Select size="sm" value={override?.provider ?? ""} onChange={(event) => {
              const provider = event.target.value;
              patch({ liveOverride: provider === "fish" || provider === "openai" ? { provider } : null });
            }}>
              <option value="">{t("voice.liveCall.workspaceProvider")}</option>
              <option value="openai">{t("call.live.provider.openai")}</option>
              <option value="fish">{t("call.live.provider.fish")}</option>
            </Select>
          </label>}
          {canChooseService && override?.provider === "fish" && <label className="flex flex-col gap-1 text-ink-secondary">
            {t("voice.liveCall.fishAgentId")}
            <input key={`${bot.id}:${fishAgentId}`} defaultValue={fishAgentId} type="text" maxLength={128} pattern="[A-Za-z0-9_\-]{1,128}"
              className="rounded-lg border border-hairline bg-inset px-3 py-2 text-ink invalid:border-danger"
              onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) event.currentTarget.blur(); }}
              onBlur={(event) => {
                const id = event.currentTarget.value.trim();
                event.currentTarget.value = id;
                if (!event.currentTarget.reportValidity() || id === fishAgentId) return;
                patch({ liveOverride: id ? { provider: "fish", fishAgentId: id } : { provider: "fish" } });
              }} />
            <span className="text-[12px] text-ink-tertiary">{t("voice.liveCall.fishAgentHelp")}</span>
          </label>}
          {liveVoicePicker && <BotLiveVoiceSelect bot={bot} gemini={provider === "gemini"} onChange={(liveVoice) => patch({ liveVoice })} />}
          {callSpeechPicker && <label className="flex items-center justify-between gap-2">
            <span className="text-ink-secondary">{t("voice.callSpeech")}</span>
            <Select size="sm" value={bot.callSpeech ?? ""} onChange={(event) => patch({ callSpeech: event.target.value === "own-voice" || event.target.value === "gemini-live" ? event.target.value : null })}>
              <option value="">{t("voice.callSpeech.app")}</option>
              <option value="gemini-live">{t("voice.callSpeech.gemini")}</option>
              <option value="own-voice">{t("voice.callSpeech.own", { name: bot.name })}</option>
            </Select>
          </label>}
          {callSpeechPicker && <div className="text-[12px] text-ink-tertiary">{t("voice.callSpeech.help")}</div>}
          <div className="text-[12px] text-ink-tertiary">{t("call.live.voiceNext")}</div>
        </div>
      )}

      <div className="flex items-center justify-between gap-4 rounded-xl bg-card p-4">
        <div>
          <div className="text-[15px] font-medium text-ink">{t("voice.notifications.title")}</div>
          <div className="mt-0.5 text-[13px] text-ink-secondary">
            {t("voice.notifications.help")}
          </div>
        </div>
        <Switch
          checked={bot.notifications}
          aria-label={t("voice.notifications.label")}
          onClick={() => {
            const enabled = !bot.notifications;
            if (enabled && !draft) void requestNotificationPermission();
            patch({ notifications: enabled });
          }}
        />
      </div>
    </div>
  );
}
