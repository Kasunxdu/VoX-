import React, { useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import {
  AnimationStyle,
  AudioSourceMode,
  CaptionLanguage,
  CaptionSegment,
  CaptionStyleSettings,
  CustomUserPreset,
  ScreenPosition,
  TextAlignment,
} from "../types/caption";
import { CAPTION_STYLE_PRESETS } from "../data/presets";
import { GeminiModelOption } from "../data/models";
import { TranscriptEditor } from "./TranscriptEditor";

export interface PremiereTargetInfo {
  hostConnected: boolean;
  status: "ok" | "warn";
  label: string;
  detail: string;
}

interface PremierePanelInspectorProps {
  language: CaptionLanguage;
  sourceMode: AudioSourceMode;
  premiereTarget: PremiereTargetInfo;
  selectedPresetId: string;
  settings: CaptionStyleSettings;
  availableFonts: string[];
  scannedFontCount: number;
  segments: CaptionSegment[];
  cleanFillers: boolean;
  customPresets: CustomUserPreset[];
  apiConnected: boolean;
  testingConnection: boolean;
  connectionNote: string | null;
  transcribing: boolean;
  progress: number;
  statusMessage: string;
  statusIsError: boolean;
  selectedModel: string;
  availableModels: GeminiModelOption[];
  timelineAppliedMessage: string | null;
  onChangeLanguage: (lang: CaptionLanguage) => void;
  onChangeSourceMode: (mode: AudioSourceMode) => void;
  onRefreshPremiereTarget: () => void;
  onScanLocalFonts: () => void;
  onLoadFontFile: (file: File) => void;
  onChangeModel: (model: string) => void;
  onAddCustomModel: (rawModel: string) => void;
  onGenerateCaptions: () => void;
  onCancelTranscription: () => void;
  onTestConnection: () => void;
  onSelectPreset: (presetId: string) => void;
  onUpdateSetting: <K extends keyof CaptionStyleSettings>(
    key: K,
    val: CaptionStyleSettings[K]
  ) => void;
  onSaveCustomPreset: (name: string) => void;
  onLoadCustomPreset: (preset: CustomUserPreset) => void;
  onDeleteCustomPreset: (id: string) => void;
  onToggleCleanFillers: (val: boolean) => void;
  onUpdateSegment: (id: string, patch: Partial<CaptionSegment>) => void;
  onDeleteSegment: (id: string) => void;
  onAddSegment: () => void;
  onExportSrt: () => void;
  onExportJson: () => void;
  onApplyToTimeline: () => void;
}

interface AccordionSectionProps {
  title: string;
  defaultOpen?: boolean;
  rightLabel?: string;
  children: React.ReactNode;
}

const AccordionSection: React.FC<AccordionSectionProps> = ({
  title,
  defaultOpen = true,
  rightLabel,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="liquid-glass-card rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full px-3.5 py-2.5 bg-white/[0.03] hover:bg-white/[0.06] flex items-center justify-between text-left border-b border-white/[0.07] transition-colors"
      >
        <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-white/95">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-white/55" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-white/55" />
          )}
          {title}
        </span>
        {rightLabel && (
          <span className="text-[10.5px] text-white/55">{rightLabel}</span>
        )}
      </button>
      {open && <div className="p-3 flex flex-col gap-3">{children}</div>}
    </div>
  );
};

export const PremierePanelInspector: React.FC<PremierePanelInspectorProps> = ({
  language,
  sourceMode,
  premiereTarget,
  selectedPresetId,
  settings,
  availableFonts,
  scannedFontCount,
  segments,
  cleanFillers,
  customPresets,
  apiConnected,
  testingConnection,
  connectionNote,
  transcribing,
  progress,
  statusMessage,
  statusIsError,
  selectedModel,
  availableModels,
  timelineAppliedMessage,
  onChangeLanguage,
  onChangeSourceMode,
  onRefreshPremiereTarget,
  onScanLocalFonts,
  onLoadFontFile,
  onChangeModel,
  onAddCustomModel,
  onGenerateCaptions,
  onCancelTranscription,
  onTestConnection,
  onSelectPreset,
  onUpdateSetting,
  onSaveCustomPreset,
  onLoadCustomPreset,
  onDeleteCustomPreset,
  onToggleCleanFillers,
  onUpdateSegment,
  onDeleteSegment,
  onAddSegment,
  onExportSrt,
  onExportJson,
  onApplyToTimeline,
}) => {
  const [customFontInput, setCustomFontInput] = useState("");
  const [customModelDraft, setCustomModelDraft] = useState("");
  const [newPresetName, setNewPresetName] = useState("");
  const fontFileRef = useRef<HTMLInputElement>(null);

  const generateLabel =
    language === "en"
      ? "Generate English Captions"
      : language === "ta"
      ? "Generate Tamil Captions"
      : "Generate Sinhala Captions";

  return (
    <div className="liquid-glass-shell w-full max-w-[476px] mx-auto rounded-3xl flex flex-col overflow-hidden">
      {/* Liquid Glass Header with Untouched Brand PNG Logo */}
      <header className="bg-white/[0.04] border-b border-white/[0.10] px-4 py-3 flex items-center justify-between gap-3 shrink-0">
        <div className="w-[225px] sm:w-[255px] h-[60px] overflow-hidden flex items-center justify-center shrink-0">
          <img
            src="/assets/aistudio/Vox_Logo_8958bd17.png"
            alt="VoXසිංහල by kxcore"
            className="w-full h-auto max-w-none select-none pointer-events-none"
          />
        </div>

        <div className="flex flex-col items-end gap-1.5 shrink-0">
          <span
            className={`text-[11px] font-semibold ${
              apiConnected ? "text-emerald-300" : "text-amber-300"
            }`}
          >
            {apiConnected ? "Connected" : "Offline"}
          </span>
          <button
            type="button"
            onClick={onTestConnection}
            disabled={testingConnection}
            className="liquid-glass-btn inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] text-white/90 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3 h-3 ${testingConnection ? "animate-spin" : ""}`}
            />
            Test Connection
          </button>
        </div>
      </header>

      {/* Panel Body */}
      <div className="p-3.5 flex flex-col gap-3">
        {connectionNote && (
          <div className="text-[11px] px-3 py-1.5 rounded-xl bg-black/30 border border-white/[0.10] text-white/85">
            {connectionNote}
          </div>
        )}

        {/* 1. Audio Source & Transcription */}
        <AccordionSection title="Audio Source & Transcription" rightLabel="16kHz Mono">
          {/* Language Selector (Sinhala / English / Tamil) */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-white/65 shrink-0">Language</span>
            <div className="flex-1 grid grid-cols-3 gap-1 bg-black/30 p-1 border border-white/[0.08] rounded-xl">
              <button
                type="button"
                onClick={() => onChangeLanguage("si")}
                className={`py-1 px-2 rounded-lg text-[10.5px] transition-all whitespace-nowrap ${
                  language === "si"
                    ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                    : "text-white/55 hover:text-white"
                }`}
              >
                සිංහල
              </button>
              <button
                type="button"
                onClick={() => onChangeLanguage("en")}
                className={`py-1 px-2 rounded-lg text-[10.5px] transition-all whitespace-nowrap ${
                  language === "en"
                    ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                    : "text-white/55 hover:text-white"
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => onChangeLanguage("ta")}
                className={`py-1 px-2 rounded-lg text-[10.5px] transition-all whitespace-nowrap ${
                  language === "ta"
                    ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                    : "text-white/55 hover:text-white"
                }`}
              >
                தமிழ்
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1 bg-black/30 p-1 border border-white/[0.08] rounded-xl">
            <button
              type="button"
              onClick={() => onChangeSourceMode("selected_clips")}
              className={`py-1.5 px-2 rounded-lg text-[10.5px] transition-all whitespace-nowrap ${
                sourceMode === "selected_clips"
                  ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                  : "text-white/55 hover:text-white"
              }`}
            >
              Selected Clips
            </button>
            <button
              type="button"
              onClick={() => onChangeSourceMode("selected_sequence")}
              className={`py-1.5 px-2 rounded-lg text-[10.5px] transition-all whitespace-nowrap ${
                sourceMode === "selected_sequence"
                  ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                  : "text-white/55 hover:text-white"
              }`}
            >
              Selected Sequence
            </button>
            <button
              type="button"
              onClick={() => onChangeSourceMode("in_out_range")}
              className={`py-1.5 px-2 rounded-lg text-[10.5px] transition-all whitespace-nowrap ${
                sourceMode === "in_out_range"
                  ? "bg-white/[0.16] text-white font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                  : "text-white/55 hover:text-white"
              }`}
            >
              In-Out Range
            </button>
          </div>

          <div
            className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 bg-black/25 border ${
              premiereTarget.status === "warn"
                ? "border-amber-400/35"
                : "border-white/[0.09]"
            }`}
          >
            <div className="min-w-0 flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    premiereTarget.status === "warn"
                      ? "bg-amber-400"
                      : premiereTarget.hostConnected
                      ? "bg-emerald-400"
                      : "bg-[#60A5FA]"
                  }`}
                />
                <span className="text-[10px] font-semibold text-white/90 truncate">
                  {premiereTarget.label}
                </span>
              </div>
              <span className="text-[10px] text-white/55 truncate">
                {premiereTarget.detail}
              </span>
            </div>
            <button
              type="button"
              onClick={onRefreshPremiereTarget}
              className="liquid-glass-btn px-2.5 py-1 rounded-full text-[10px] text-white/85 shrink-0 whitespace-nowrap"
              title="Re-check Premiere Pro active selection or In-Out range"
            >
              Refresh
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] text-white/65 shrink-0">Gemini Model</label>
              <select
                value={selectedModel}
                onChange={(e) => onChangeModel(e.target.value)}
                className="flex-1 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                aria-label="Transcription Model"
              >
                {availableModels.map((m) => (
                  <option key={m.id} value={m.id} className="bg-[#14161D]">
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={customModelDraft}
                onChange={(e) => setCustomModelDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customModelDraft.trim()) {
                    e.preventDefault();
                    onAddCustomModel(customModelDraft);
                    setCustomModelDraft("");
                  }
                }}
                placeholder="Add model (e.g. models/gemini-3.5-flash-lite)"
                className="flex-1 min-w-0 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1 text-[10.5px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/30"
                aria-label="Custom Gemini Model"
              />
              <button
                type="button"
                onClick={() => {
                  if (!customModelDraft.trim()) return;
                  onAddCustomModel(customModelDraft);
                  setCustomModelDraft("");
                }}
                className="liquid-glass-btn px-2.5 py-1 rounded-full text-[10.5px] text-white/90 shrink-0"
              >
                Add
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onGenerateCaptions}
              disabled={transcribing}
              className="liquid-glass-primary flex-1 py-2 px-4 rounded-full disabled:opacity-50 text-xs font-semibold text-white whitespace-nowrap"
            >
              {transcribing ? "Transcribing..." : generateLabel}
            </button>
            {transcribing && (
              <button
                type="button"
                onClick={onCancelTranscription}
                className="liquid-glass-btn px-3.5 py-2 rounded-full text-xs text-white/90 whitespace-nowrap"
              >
                Cancel
              </button>
            )}
          </div>

          <div className="w-full h-1.5 bg-black/35 rounded-full overflow-hidden border border-white/[0.06]">
            <div
              className="h-full bg-gradient-to-r from-[#60A5FA] to-[#A78BFA] transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p
            className={`text-[11px] leading-snug ${
              statusIsError ? "text-[#FB7185]" : "text-white/60"
            }`}
          >
            {statusMessage}
          </p>
        </AccordionSection>

        {/* 2. 10 Visual Caption Style Presets */}
        <AccordionSection title="Caption Style Presets (10)" defaultOpen={true}>
          <div className="grid grid-cols-2 gap-2">
            {CAPTION_STYLE_PRESETS.map((preset) => {
              const active = selectedPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onSelectPreset(preset.id)}
                  className={`text-left rounded-xl p-2 border transition-all flex flex-col gap-1.5 ${
                    active
                      ? "bg-[#3B82F6]/20 border-[#60A5FA]/70 shadow-[inset_0_1px_1px_rgba(255,255,255,0.28),0_0_20px_rgba(59,130,246,0.18)]"
                      : "bg-black/25 border-white/[0.09] hover:bg-white/[0.06] hover:border-white/[0.18]"
                  }`}
                >
                  <div
                    className="w-full rounded-lg py-1.5 px-2 text-center text-[11px] font-sinhala truncate border border-white/[0.06]"
                    style={{
                      fontFamily: `"${preset.settings.fontFamily}", "Noto Sans Sinhala", "Noto Sans Tamil", "Nirmala UI", sans-serif`,
                      backgroundColor:
                        preset.id === "glass-card"
                          ? "rgba(30, 41, 59, 0.72)"
                          : preset.id === "lower-third-clean"
                          ? "rgba(10, 10, 12, 0.85)"
                          : "rgba(8, 9, 13, 0.75)",
                    }}
                  >
                    {(preset.sampleWordsByLang[language] || preset.sampleWords).map((w, wi) => (
                      <span
                        key={wi}
                        className="mx-0.5"
                        style={{
                          color:
                            wi === preset.activeWordIndex
                              ? preset.id === "box-highlight"
                                ? "#FFFFFF"
                                : preset.settings.highlightColor
                              : preset.settings.textColor,
                          backgroundColor:
                            preset.id === "box-highlight" &&
                            wi === preset.activeWordIndex
                              ? preset.settings.highlightColor
                              : "transparent",
                          padding:
                            preset.id === "box-highlight" &&
                            wi === preset.activeWordIndex
                              ? "0 4px"
                              : undefined,
                          borderRadius: "4px",
                          textShadow:
                            preset.settings.glowIntensity > 50
                              ? `0 0 8px ${preset.settings.highlightColor}`
                              : undefined,
                        }}
                      >
                        {w}
                      </span>
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <span className="text-[10.5px] font-medium text-white/90 truncate">
                      {preset.name}
                    </span>
                    {active && (
                      <Check className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </AccordionSection>

        {/* 3. Font, Typography & Colors */}
        <AccordionSection
          title="Font, Typography & Colors"
          rightLabel={scannedFontCount > 0 ? `${scannedFontCount} PC fonts` : "Local Fonts"}
          defaultOpen={true}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label className="text-[10.5px] text-white/60">Installed PC Font</label>
                <button
                  type="button"
                  onClick={onScanLocalFonts}
                  className="liquid-glass-btn px-2 py-0.5 rounded-full text-[9.5px] text-white/85 whitespace-nowrap"
                >
                  Scan PC
                </button>
              </div>
              <select
                value={settings.fontFamily}
                onChange={(e) => onUpdateSetting("fontFamily", e.target.value)}
                className="bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
              >
                {availableFonts.map((f) => (
                  <option key={f} value={f} className="bg-[#14161D]">
                    {f}
                  </option>
                ))}
                {!availableFonts.includes(settings.fontFamily) && (
                  <option value={settings.fontFamily} className="bg-[#14161D]">
                    {settings.fontFamily}
                  </option>
                )}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label className="text-[10.5px] text-white/60">Custom / .TTF Font</label>
                <button
                  type="button"
                  onClick={() => fontFileRef.current?.click()}
                  className="liquid-glass-btn px-2 py-0.5 rounded-full text-[9.5px] text-white/85 whitespace-nowrap"
                >
                  Load .TTF/.OTF
                </button>
              </div>
              <input
                ref={fontFileRef}
                type="file"
                accept=".ttf,.otf,.ttc,.woff,.woff2"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onLoadFontFile(file);
                  e.target.value = "";
                }}
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  placeholder="e.g. FM Bindumathi"
                  value={customFontInput}
                  onChange={(e) => setCustomFontInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customFontInput.trim()) {
                      e.preventDefault();
                      onUpdateSetting("fontFamily", customFontInput.trim());
                      setCustomFontInput("");
                    }
                  }}
                  className="flex-1 min-w-0 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (customFontInput.trim()) {
                      onUpdateSetting("fontFamily", customFontInput.trim());
                      setCustomFontInput("");
                    }
                  }}
                  className="liquid-glass-btn px-3 py-1 rounded-xl text-[10.5px] text-white"
                >
                  Use
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Font Size</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.fontSize}px
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={96}
                value={settings.fontSize}
                onChange={(e) => onUpdateSetting("fontSize", Number(e.target.value))}
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Words / Group</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.wordsPerGroup}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={8}
                value={settings.wordsPerGroup}
                onChange={(e) =>
                  onUpdateSetting("wordsPerGroup", Number(e.target.value))
                }
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between bg-black/25 border border-white/[0.10] rounded-xl px-3 py-1.5">
              <span className="text-[11px] text-white/85">Text Color</span>
              <input
                type="color"
                value={settings.textColor}
                onChange={(e) => onUpdateSetting("textColor", e.target.value)}
                className="w-6 h-5 bg-transparent border-0 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between bg-black/25 border border-white/[0.10] rounded-xl px-3 py-1.5">
              <span className="text-[11px] text-white/85">Highlight / Glow</span>
              <input
                type="color"
                value={settings.highlightColor}
                onChange={(e) =>
                  onUpdateSetting("highlightColor", e.target.value)
                }
                className="w-6 h-5 bg-transparent border-0 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between bg-black/25 border border-white/[0.10] rounded-xl px-3 py-1.5">
              <span className="text-[11px] text-white/85">Base Tint</span>
              <input
                type="color"
                value={settings.baseTintColor}
                onChange={(e) => onUpdateSetting("baseTintColor", e.target.value)}
                className="w-6 h-5 bg-transparent border-0 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between bg-black/25 border border-white/[0.10] rounded-xl px-3 py-1.5">
              <span className="text-[11px] text-white/85">Stroke Color</span>
              <input
                type="color"
                value={settings.strokeColor}
                onChange={(e) => onUpdateSetting("strokeColor", e.target.value)}
                className="w-6 h-5 bg-transparent border-0 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Base Tint Opacity</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.baseTintOpacity}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={settings.baseTintOpacity}
                onChange={(e) =>
                  onUpdateSetting("baseTintOpacity", Number(e.target.value))
                }
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Stroke Thickness</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.strokeWidth}px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                value={settings.strokeWidth}
                onChange={(e) =>
                  onUpdateSetting("strokeWidth", Number(e.target.value))
                }
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>
          </div>
        </AccordionSection>

        {/* 4. Drop Shadow & Advanced Glow */}
        <AccordionSection title="Drop Shadow & Advanced Glow" defaultOpen={false}>
          <label className="inline-flex items-center justify-between text-[11px] text-white/90 cursor-pointer">
            <span>Enable Drop Shadow</span>
            <input
              type="checkbox"
              checked={settings.dropShadowEnabled}
              onChange={(e) =>
                onUpdateSetting("dropShadowEnabled", e.target.checked)
              }
              className="accent-[#60A5FA]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Glow Intensity</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.glowIntensity}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={settings.glowIntensity}
                onChange={(e) =>
                  onUpdateSetting("glowIntensity", Number(e.target.value))
                }
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Glow Radius</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.glowRadius}px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={40}
                value={settings.glowRadius}
                onChange={(e) =>
                  onUpdateSetting("glowRadius", Number(e.target.value))
                }
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-2">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Glow Flow / Spread</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.glowSpread}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={settings.glowSpread}
                onChange={(e) =>
                  onUpdateSetting("glowSpread", Number(e.target.value))
                }
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>

            {settings.dropShadowEnabled && (
              <>
                <div className="flex items-center justify-between bg-black/25 border border-white/[0.10] rounded-xl px-3 py-1.5">
                  <span className="text-[11px] text-white/85">Shadow Color</span>
                  <input
                    type="color"
                    value={settings.shadowColor}
                    onChange={(e) =>
                      onUpdateSetting("shadowColor", e.target.value)
                    }
                    className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10.5px] text-white/60">
                    <span>Shadow Angle</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {settings.shadowAngle}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    value={settings.shadowAngle}
                    onChange={(e) =>
                      onUpdateSetting("shadowAngle", Number(e.target.value))
                    }
                    className="accent-[#60A5FA] h-1.5 cursor-pointer"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10.5px] text-white/60">
                    <span>Distance</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {settings.shadowDistance}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={30}
                    value={settings.shadowDistance}
                    onChange={(e) =>
                      onUpdateSetting("shadowDistance", Number(e.target.value))
                    }
                    className="accent-[#60A5FA] h-1.5 cursor-pointer"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-[10.5px] text-white/60">
                    <span>Blur / Softness</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {settings.shadowBlur}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    value={settings.shadowBlur}
                    onChange={(e) =>
                      onUpdateSetting("shadowBlur", Number(e.target.value))
                    }
                    className="accent-[#60A5FA] h-1.5 cursor-pointer"
                  />
                </div>

                <div className="flex flex-col gap-1 sm:col-span-2">
                  <div className="flex justify-between text-[10.5px] text-white/60">
                    <span>Shadow Intensity / Opacity</span>
                    <span className="font-mono-tabular text-[#93C5FD]">
                      {settings.shadowOpacity}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={settings.shadowOpacity}
                    onChange={(e) =>
                      onUpdateSetting("shadowOpacity", Number(e.target.value))
                    }
                    className="accent-[#60A5FA] h-1.5 cursor-pointer"
                  />
                </div>
              </>
            )}
          </div>
        </AccordionSection>

        {/* 5. Animation, Timing & Position */}
        <AccordionSection title="Animation, Timing & Position" defaultOpen={false}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label className="text-[10.5px] text-white/60">Animation</label>
              <select
                value={settings.animationStyle}
                onChange={(e) =>
                  onUpdateSetting("animationStyle", e.target.value as AnimationStyle)
                }
                className="bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
              >
                <option value="glow-highlight" className="bg-[#14161D]">
                  Glow Highlight
                </option>
                <option value="pop" className="bg-[#14161D]">
                  Pop
                </option>
                <option value="slide" className="bg-[#14161D]">
                  Slide
                </option>
                <option value="fade" className="bg-[#14161D]">
                  Fade
                </option>
                <option value="none" className="bg-[#14161D]">
                  None
                </option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Speed</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.animationSpeed.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.0}
                step={0.05}
                value={settings.animationSpeed}
                onChange={(e) =>
                  onUpdateSetting("animationSpeed", Number(e.target.value))
                }
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1 sm:col-span-2">
              <div className="flex justify-between text-[10.5px] text-white/60">
                <span>Timing Offset</span>
                <span className="font-mono-tabular text-[#93C5FD]">
                  {settings.timingOffset >= 0 ? "+" : ""}
                  {settings.timingOffset.toFixed(2)}s
                </span>
              </div>
              <input
                type="range"
                min={-2.0}
                max={2.0}
                step={0.05}
                value={settings.timingOffset}
                onChange={(e) =>
                  onUpdateSetting("timingOffset", Number(e.target.value))
                }
                className="accent-[#60A5FA] h-1.5 cursor-pointer"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[10.5px] text-white/60">Position</label>
              <select
                value={settings.position}
                onChange={(e) =>
                  onUpdateSetting("position", e.target.value as ScreenPosition)
                }
                className="bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
              >
                <option value="bottom" className="bg-[#14161D]">
                  Bottom Safe Area
                </option>
                <option value="center" className="bg-[#14161D]">
                  Center
                </option>
                <option value="top" className="bg-[#14161D]">
                  Top
                </option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[10.5px] text-white/60">Align & Lines</label>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={settings.alignment}
                  onChange={(e) =>
                    onUpdateSetting("alignment", e.target.value as TextAlignment)
                  }
                  className="bg-black/30 border border-white/[0.12] rounded-xl px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                >
                  <option value="center" className="bg-[#14161D]">
                    Center
                  </option>
                  <option value="left" className="bg-[#14161D]">
                    Left
                  </option>
                  <option value="right" className="bg-[#14161D]">
                    Right
                  </option>
                </select>
                <select
                  value={settings.maxLines}
                  onChange={(e) =>
                    onUpdateSetting("maxLines", Number(e.target.value) as 1 | 2)
                  }
                  className="bg-black/30 border border-white/[0.12] rounded-xl px-2 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
                >
                  <option value={1} className="bg-[#14161D]">
                    1 Line
                  </option>
                  <option value={2} className="bg-[#14161D]">
                    2 Lines
                  </option>
                </select>
              </div>
            </div>
          </div>
        </AccordionSection>

        {/* 6. Custom Saved Presets */}
        <AccordionSection title="Custom Presets" defaultOpen={false}>
          <div className="flex gap-1.5">
            <input
              type="text"
              placeholder="Preset name (e.g. Vlog Gold)"
              value={newPresetName}
              onChange={(e) => setNewPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newPresetName.trim()) {
                  e.preventDefault();
                  onSaveCustomPreset(newPresetName.trim());
                  setNewPresetName("");
                }
              }}
              className="flex-1 min-w-0 bg-black/30 border border-white/[0.12] rounded-xl px-2.5 py-1.5 text-[11px] text-white focus:outline-none focus:border-white/30"
            />
            <button
              type="button"
              onClick={() => {
                if (newPresetName.trim()) {
                  onSaveCustomPreset(newPresetName.trim());
                  setNewPresetName("");
                }
              }}
              className="liquid-glass-btn inline-flex items-center gap-1 px-3 py-1 rounded-xl text-[11px] text-white whitespace-nowrap"
            >
              <Save className="w-3 h-3" />
              Save
            </button>
          </div>

          {customPresets.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {customPresets.map((cp) => (
                <div
                  key={cp.id}
                  className={`flex items-center justify-between px-3 py-1.5 rounded-xl border ${
                    selectedPresetId === cp.id
                      ? "bg-[#3B82F6]/20 border-[#60A5FA]/60"
                      : "bg-black/25 border-white/[0.09]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onLoadCustomPreset(cp)}
                    className="flex items-center gap-1.5 text-[11px] text-white/90 hover:text-[#93C5FD] truncate"
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0 text-[#FACC15]" />
                    <span className="truncate">{cp.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCustomPreset(cp.id)}
                    className="p-0.5 text-white/45 hover:text-[#FB7185]"
                    aria-label={`Delete custom preset ${cp.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-[10.5px] text-white/55">
              Save your current font, glow, and shadow settings for reuse.
            </p>
          )}
        </AccordionSection>

        {/* 7. Editable Transcripts & Apply to Timeline */}
        <AccordionSection
          title="Captions & Apply to Timeline"
          rightLabel={`${segments.length} lines`}
          defaultOpen={true}
        >
          <TranscriptEditor
            language={language}
            segments={segments}
            cleanFillers={cleanFillers}
            timingOffset={settings.timingOffset}
            timelineAppliedMessage={timelineAppliedMessage}
            onToggleCleanFillers={onToggleCleanFillers}
            onUpdateSegment={onUpdateSegment}
            onDeleteSegment={onDeleteSegment}
            onAddSegment={onAddSegment}
            onExportSrt={onExportSrt}
            onExportJson={onExportJson}
            onApplyToTimeline={onApplyToTimeline}
          />
        </AccordionSection>
      </div>
    </div>
  );
};
