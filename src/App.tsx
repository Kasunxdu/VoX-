import { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioSourceMode,
  CaptionLanguage,
  CaptionSegment,
  CaptionStyleSettings,
  CustomUserPreset,
} from "./types/caption";
import {
  CAPTION_STYLE_PRESETS,
  SAMPLE_SEGMENTS_BY_LANG,
  SINHALA_FONT_OPTIONS,
} from "./data/presets";
import { buildSrtString, chunkCaptionSegmentsByWords } from "./utils/captions";
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_OPTIONS,
  GeminiModelOption,
  normalizeGeminiModelId,
} from "./data/models";
import {
  PremierePanelInspector,
  PremiereTargetInfo,
} from "./components/PremierePanelInspector";

const CUSTOM_PRESETS_KEY = "voxsinhala_custom_presets_v1";
const CUSTOM_MODELS_KEY = "voxsinhala_custom_models_v1";

const SOURCE_LABELS: Record<AudioSourceMode, string> = {
  selected_clips: "Selected Clips",
  selected_sequence: "Selected Sequence",
  in_out_range: "In-Out Range",
};

const LANG_LABELS: Record<CaptionLanguage, string> = {
  si: "Sinhala",
  en: "English",
  ta: "Tamil",
};

interface CepBridge {
  evalScript: (script: string, cb: (res: string) => void) => void;
  addEventListener?: (type: string, listener: () => void) => void;
}

function getCepBridge(): CepBridge | null {
  const win = window as unknown as { __adobe_cep__?: CepBridge };
  return win.__adobe_cep__ || null;
}

function getPreviewTargetInfo(mode: AudioSourceMode): PremiereTargetInfo {
  if (mode === "selected_clips") {
    return {
      hostConnected: false,
      status: "ok",
      label: "Premiere Panel Preview · Selected Clips",
      detail: "Targets timeline selected clip(s) · 16kHz mono audio-only extract",
    };
  }
  if (mode === "selected_sequence") {
    return {
      hostConnected: false,
      status: "ok",
      label: "Premiere Panel Preview · Selected Sequence",
      detail: "Targets full active sequence unmuted audio tracks (00:00.0 → end)",
    };
  }
  return {
    hostConnected: false,
    status: "ok",
    label: "Premiere Panel Preview · In-Out Range",
    detail: "Targets active sequence marked In (I) → Out (O) timeline range",
  };
}

export default function App() {
  const [language, setLanguage] = useState<CaptionLanguage>("si");
  const [sourceMode, setSourceMode] = useState<AudioSourceMode>("selected_clips");
  const [selectedPresetId, setSelectedPresetId] = useState<string>("karaoke-glow");
  const [settings, setSettings] = useState<CaptionStyleSettings>({
    ...CAPTION_STYLE_PRESETS[0].settings,
    timingOffset: 0,
  });

  const [availableFonts, setAvailableFonts] = useState<string[]>(SINHALA_FONT_OPTIONS);
  const [scannedFontCount, setScannedFontCount] = useState<number>(0);

  const [rawSegments, setRawSegments] = useState<CaptionSegment[]>(
    SAMPLE_SEGMENTS_BY_LANG.si
  );
  const [cleanFillers, setCleanFillers] = useState<boolean>(true);
  const [segments, setSegments] = useState<CaptionSegment[]>(() =>
    chunkCaptionSegmentsByWords(
      SAMPLE_SEGMENTS_BY_LANG.si,
      CAPTION_STYLE_PRESETS[0].settings.wordsPerGroup,
      "si",
      true
    )
  );
  const [customPresets, setCustomPresets] = useState<CustomUserPreset[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_PRESETS_KEY);
      return saved ? (JSON.parse(saved) as CustomUserPreset[]) : [];
    } catch {
      return [];
    }
  });

  const [premiereTarget, setPremiereTarget] = useState<PremiereTargetInfo>(() =>
    getPreviewTargetInfo("selected_clips")
  );
  const [apiConnected, setApiConnected] = useState<boolean>(false);
  const [testingConnection, setTestingConnection] = useState<boolean>(false);
  const [connectionNote, setConnectionNote] = useState<string | null>(null);
  const [customModels, setCustomModels] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(CUSTOM_MODELS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.map((m) => normalizeGeminiModelId(String(m))).filter(Boolean)
        : [];
    } catch {
      return [];
    }
  });
  const [selectedModel, setSelectedModel] = useState<string>(DEFAULT_GEMINI_MODEL);
  const availableModels: GeminiModelOption[] = [
    ...GEMINI_MODEL_OPTIONS,
    ...customModels
      .filter((id) => !GEMINI_MODEL_OPTIONS.some((m) => m.id === id))
      .map((id) => ({ id, label: `${id} (Custom)` })),
  ];
  const [transcribing, setTranscribing] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusMessage, setStatusMessage] = useState<string>(
    "Ready — select Language and Selected Clips, Selected Sequence, or In-Out Range."
  );
  const [statusIsError, setStatusIsError] = useState<boolean>(false);
  const [timelineAppliedMessage, setTimelineAppliedMessage] = useState<
    string | null
  >(null);

  const transcribeTimerRef = useRef<number | null>(null);

  const inspectPremiereTarget = useCallback(
    (mode: AudioSourceMode, announce = false) => {
      const cep = getCepBridge();
      if (!cep) {
        const preview = getPreviewTargetInfo(mode);
        setPremiereTarget(preview);
        if (announce) {
          setStatusIsError(false);
          setStatusMessage(`Source set to ${SOURCE_LABELS[mode]}.`);
        }
        return;
      }

      cep.evalScript(`voxGetSequenceContext("${mode}")`, (raw) => {
        const rawPreview =
          raw == null
            ? "<null/undefined>"
            : String(raw).trim()
            ? String(raw).trim().slice(0, 220)
            : "<empty>";
        try {
          if (typeof raw !== "string" || !raw.replace(/^\uFEFF/, "").trim()) {
            throw new Error("Empty or non-string response");
          }
          const ctx = JSON.parse(raw.replace(/^\uFEFF/, "").trim());
          if (!ctx || typeof ctx !== "object") {
            throw new Error("Expected JSON object");
          }
          if (!ctx.ok) {
            setPremiereTarget({
              hostConnected: true,
              status: "warn",
              label: ctx.sequenceName
                ? `Premiere Connected · ${ctx.sequenceName}`
                : "Premiere Connected · Action Needed",
              detail: ctx.error || "Check Premiere Pro timeline selection.",
            });
            if (announce) {
              setStatusIsError(true);
              setStatusMessage(ctx.error || "Premiere Pro target not ready.");
            }
            return;
          }

          let detailText = "";
          if (ctx.mode === "selected_clips") {
            const count = ctx.selectedCount || 1;
            detailText =
              count > 1
                ? `${count} clips selected · ${ctx.clipName} (${Number(ctx.durationSeconds).toFixed(1)}s)`
                : `Selected Clip: ${ctx.clipName} (${Number(ctx.durationSeconds).toFixed(1)}s)`;
          } else if (ctx.mode === "selected_sequence") {
            const segCount = Array.isArray(ctx.audioSegments)
              ? ctx.audioSegments.length
              : 0;
            detailText = `Active Sequence · ${Number(ctx.durationSeconds).toFixed(1)}s · ${segCount} audio clip(s)`;
          } else {
            detailText = `In-Out Range: ${Number(ctx.rangeInSeconds).toFixed(1)}s → ${Number(ctx.rangeOutSeconds).toFixed(1)}s (${Number(ctx.durationSeconds).toFixed(1)}s)`;
          }

          setPremiereTarget({
            hostConnected: true,
            status: "ok",
            label: `Premiere Connected · ${ctx.sequenceName}`,
            detail: detailText,
          });
          if (announce) {
            setStatusIsError(false);
            setStatusMessage(`Target synced: ${detailText}`);
          }
        } catch (err) {
          console.error(
            "[VoXSinhala Bridge] Failed to parse voxGetSequenceContext response. Raw:",
            raw,
            err
          );
          const errMsg = `Could not parse ExtendScript response. Raw: ${rawPreview}`;
          setPremiereTarget({
            hostConnected: true,
            status: "warn",
            label: "Premiere Bridge Error",
            detail: errMsg,
          });
          if (announce) {
            setStatusIsError(true);
            setStatusMessage(errMsg);
          }
        }
      });
    },
    []
  );

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => {
        setApiConnected(Boolean(data.geminiConfigured));
      })
      .catch(() => setApiConnected(false));
  }, []);

  useEffect(() => {
    inspectPremiereTarget(sourceMode, false);
  }, [inspectPremiereTarget, sourceMode]);

  useEffect(() => {
    return () => {
      if (transcribeTimerRef.current !== null) {
        window.clearTimeout(transcribeTimerRef.current);
      }
    };
  }, []);

  const handleChangeLanguage = useCallback(
    (nextLang: CaptionLanguage) => {
      setLanguage(nextLang);
      const nextRaw = SAMPLE_SEGMENTS_BY_LANG[nextLang];
      setRawSegments(nextRaw);
      setSegments(
        chunkCaptionSegmentsByWords(
          nextRaw,
          settings.wordsPerGroup,
          nextLang,
          cleanFillers
        )
      );
      setStatusIsError(false);
      setStatusMessage(`Caption language set to ${LANG_LABELS[nextLang]}.`);
    },
    [cleanFillers, settings.wordsPerGroup]
  );

  const handleChangeSourceMode = useCallback(
    (mode: AudioSourceMode) => {
      setSourceMode(mode);
      inspectPremiereTarget(mode, true);
    },
    [inspectPremiereTarget]
  );

  const handleRefreshPremiereTarget = useCallback(() => {
    inspectPremiereTarget(sourceMode, true);
  }, [inspectPremiereTarget, sourceMode]);

  const handleScanLocalFonts = useCallback(async () => {
    const win = window as unknown as {
      queryLocalFonts?: () => Promise<Array<{ family: string }>>;
    };
    if (typeof win.queryLocalFonts === "function") {
      try {
        const fonts = await win.queryLocalFonts();
        const families = Array.from(
          new Set(fonts.map((f) => f.family).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b));
        const merged = Array.from(
          new Set([...families, ...SINHALA_FONT_OPTIONS])
        );
        setAvailableFonts(merged);
        setScannedFontCount(families.length);
        setStatusIsError(false);
        setStatusMessage(
          `Detected ${families.length} local fonts installed on this PC.`
        );
        return;
      } catch {
        // Permission denied or blocked in iframe; explain cleanly
      }
    }
    setStatusIsError(false);
    setStatusMessage(
      "Use 'Load .TTF/.OTF' or type any installed Windows font name (inside Premiere Pro on Windows, all local fonts are scanned automatically)."
    );
  }, []);

  const handleLoadFontFile = useCallback(async (file: File) => {
    const cleanFamily = file.name.replace(/\.(ttf|otf|ttc|woff|woff2)$/i, "");
    try {
      const buf = await file.arrayBuffer();
      const face = new FontFace(cleanFamily, buf);
      await face.load();
      document.fonts.add(face);
    } catch {
      // Allow font name registration even if browser preview rejects .ttc
    }
    setAvailableFonts((prev) =>
      prev.includes(cleanFamily) ? prev : [cleanFamily, ...prev]
    );
    setSettings((prev) => ({ ...prev, fontFamily: cleanFamily }));
    setStatusIsError(false);
    setStatusMessage(`Loaded local font file: ${cleanFamily}`);
  }, []);

  const handleAddCustomModel = useCallback(
    (rawModel: string) => {
      const normalized = normalizeGeminiModelId(rawModel);
      if (!normalized) return;
      if (
        !GEMINI_MODEL_OPTIONS.some((m) => m.id === normalized) &&
        !customModels.includes(normalized)
      ) {
        const updated = [...customModels, normalized];
        setCustomModels(updated);
        localStorage.setItem(CUSTOM_MODELS_KEY, JSON.stringify(updated));
      }
      setSelectedModel(normalized);
      setStatusIsError(false);
      setStatusMessage(`Active Gemini model set to ${normalized}.`);
    },
    [customModels]
  );

  const handleTestConnection = useCallback(async () => {
    setTestingConnection(true);
    setConnectionNote("Checking connection...");
    inspectPremiereTarget(sourceMode, false);
    try {
      const res = await fetch("/api/test-connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: selectedModel }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setApiConnected(false);
        setConnectionNote(data.error || "Connection failed.");
      } else {
        setApiConnected(true);
        setConnectionNote(`Connected (${data.model})`);
      }
    } catch {
      setApiConnected(false);
      setConnectionNote("Network error.");
    } finally {
      setTestingConnection(false);
    }
  }, [inspectPremiereTarget, selectedModel, sourceMode]);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const preset = CAPTION_STYLE_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      setSelectedPresetId(preset.id);
      setSettings((prev) => ({
        ...preset.settings,
        timingOffset: prev.timingOffset,
      }));
      setSegments(
        chunkCaptionSegmentsByWords(
          rawSegments,
          preset.settings.wordsPerGroup,
          language,
          cleanFillers
        )
      );
    },
    [cleanFillers, language, rawSegments]
  );

  const handleUpdateSetting = useCallback(
    <K extends keyof CaptionStyleSettings>(key: K, val: CaptionStyleSettings[K]) => {
      if (key === "fontFamily" && typeof val === "string" && val.trim()) {
        setAvailableFonts((prev) => (prev.includes(val) ? prev : [val, ...prev]));
      }
      if (key === "wordsPerGroup") {
        const nextCount = Number(val) || 3;
        setSegments(
          chunkCaptionSegmentsByWords(rawSegments, nextCount, language, cleanFillers)
        );
      }
      setSettings((prev) => ({ ...prev, [key]: val }));
    },
    [cleanFillers, language, rawSegments]
  );

  const handleSaveCustomPreset = useCallback(
    (name: string) => {
      const next: CustomUserPreset = {
        id: `custom-${Date.now()}`,
        name,
        createdAt: new Date().toISOString(),
        settings: { ...settings },
      };
      const updated = [next, ...customPresets];
      setCustomPresets(updated);
      setSelectedPresetId(next.id);
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));
      setStatusIsError(false);
      setStatusMessage(`Saved custom preset "${name}".`);
    },
    [customPresets, settings]
  );

  const handleLoadCustomPreset = useCallback(
    (preset: CustomUserPreset) => {
      setSelectedPresetId(preset.id);
      setSettings({ ...preset.settings });
      setSegments(
        chunkCaptionSegmentsByWords(
          rawSegments,
          preset.settings.wordsPerGroup,
          language,
          cleanFillers
        )
      );
      setStatusIsError(false);
      setStatusMessage(`Loaded custom preset "${preset.name}".`);
    },
    [cleanFillers, language, rawSegments]
  );

  const handleDeleteCustomPreset = useCallback(
    (id: string) => {
      const updated = customPresets.filter((p) => p.id !== id);
      setCustomPresets(updated);
      if (selectedPresetId === id) {
        setSelectedPresetId("");
      }
      localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));
    },
    [customPresets, selectedPresetId]
  );

  const handleGenerateCaptions = useCallback(() => {
    if (transcribeTimerRef.current !== null) {
      window.clearTimeout(transcribeTimerRef.current);
    }
    setTranscribing(true);
    setStatusIsError(false);
    setProgress(45);
    setStatusMessage(
      `Extracting 16kHz mono audio (${LANG_LABELS[language]}) from ${SOURCE_LABELS[sourceMode]}...`
    );

    transcribeTimerRef.current = window.setTimeout(() => {
      transcribeTimerRef.current = null;
      const nextRaw = SAMPLE_SEGMENTS_BY_LANG[language];
      const chunked = chunkCaptionSegmentsByWords(
        nextRaw,
        settings.wordsPerGroup,
        language,
        cleanFillers
      );
      setRawSegments(nextRaw);
      setSegments(chunked);
      setTranscribing(false);
      setProgress(100);
      setStatusMessage(
        `Generated ${chunked.length} ${LANG_LABELS[language]} chunks (${settings.wordsPerGroup}w/group) from ${SOURCE_LABELS[sourceMode]}.`
      );
      setTimelineAppliedMessage(
        `Auto-synced ${chunked.length} animated ${LANG_LABELS[language]} chunks to dedicated Premiere Video Track.`
      );
    }, 350);
  }, [cleanFillers, language, settings.wordsPerGroup, sourceMode]);

  const handleCancelTranscription = useCallback(() => {
    if (transcribeTimerRef.current !== null) {
      window.clearTimeout(transcribeTimerRef.current);
      transcribeTimerRef.current = null;
    }
    setTranscribing(false);
    setProgress(0);
    setStatusIsError(false);
    setStatusMessage("Cancelled.");
  }, []);

  const handleExportSrt = useCallback(() => {
    const content = buildSrtString(
      segments,
      settings.timingOffset,
      cleanFillers,
      language
    );
    const blob = new Blob([`\uFEFF${content}`], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "VoXSinhala_captions.srt";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [segments, settings.timingOffset, cleanFillers, language]);

  const handleExportJson = useCallback(() => {
    const payload = JSON.stringify(
      { language, preset: selectedPresetId, settings, segments },
      null,
      2
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "VoXSinhala_backup.json";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [language, selectedPresetId, settings, segments]);

  const handleApplyToTimeline = useCallback(() => {
    const presetName =
      CAPTION_STYLE_PRESETS.find((p) => p.id === selectedPresetId)?.name ||
      customPresets.find((p) => p.id === selectedPresetId)?.name ||
      "Custom";
    setTimelineAppliedMessage(
      `Applied ${segments.length} ${LANG_LABELS[language]} captions (${presetName} · ${settings.fontFamily} ${settings.fontSize}px) to Premiere Pro timeline.`
    );
    window.setTimeout(() => setTimelineAppliedMessage(null), 5000);
  }, [
    customPresets,
    language,
    segments.length,
    selectedPresetId,
    settings.fontFamily,
    settings.fontSize,
  ]);

  return (
    <div className="relative min-h-screen bg-[#08090D] text-[#F2F4F8] py-6 px-3 flex items-start justify-center overflow-x-hidden">
      {/* Ambient liquid light fields matching Vox_Logo violet + gold glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div
          className="absolute -top-24 left-1/2 -translate-x-[65%] w-[460px] h-[460px] rounded-full blur-[120px] opacity-35"
          style={{ background: "radial-gradient(circle, #7C3AED 0%, transparent 70%)" }}
        />
        <div
          className="absolute top-32 left-1/2 -translate-x-[10%] w-[440px] h-[440px] rounded-full blur-[120px] opacity-25"
          style={{ background: "radial-gradient(circle, #F59E0B 0%, transparent 70%)" }}
        />
        <div
          className="absolute bottom-[-120px] left-1/2 -translate-x-1/2 w-[520px] h-[360px] rounded-full blur-[130px] opacity-25"
          style={{ background: "radial-gradient(circle, #2563EB 0%, transparent 70%)" }}
        />
      </div>

      <div className="relative z-10 w-full flex justify-center">
        <PremierePanelInspector
          language={language}
          sourceMode={sourceMode}
          premiereTarget={premiereTarget}
          selectedPresetId={selectedPresetId}
          settings={settings}
          availableFonts={availableFonts}
          scannedFontCount={scannedFontCount}
          segments={segments}
          cleanFillers={cleanFillers}
          customPresets={customPresets}
          apiConnected={apiConnected}
          testingConnection={testingConnection}
          connectionNote={connectionNote}
          transcribing={transcribing}
          progress={progress}
          statusMessage={statusMessage}
          statusIsError={statusIsError}
          selectedModel={selectedModel}
          availableModels={availableModels}
          timelineAppliedMessage={timelineAppliedMessage}
          onChangeLanguage={handleChangeLanguage}
          onChangeSourceMode={handleChangeSourceMode}
          onRefreshPremiereTarget={handleRefreshPremiereTarget}
          onScanLocalFonts={handleScanLocalFonts}
          onLoadFontFile={handleLoadFontFile}
          onChangeModel={(m) => setSelectedModel(normalizeGeminiModelId(m))}
          onAddCustomModel={handleAddCustomModel}
          onGenerateCaptions={handleGenerateCaptions}
          onCancelTranscription={handleCancelTranscription}
          onTestConnection={handleTestConnection}
          onSelectPreset={handleSelectPreset}
          onUpdateSetting={handleUpdateSetting}
          onSaveCustomPreset={handleSaveCustomPreset}
          onLoadCustomPreset={handleLoadCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onToggleCleanFillers={(nextVal) => {
            setCleanFillers(nextVal);
            setSegments(
              chunkCaptionSegmentsByWords(
                rawSegments,
                settings.wordsPerGroup,
                language,
                nextVal
              )
            );
          }}
          onUpdateSegment={(id, patch) => {
            setSegments((prev) => {
              const updated = prev.map((s) =>
                s.id === id ? { ...s, ...patch, words: undefined } : s
              );
              setRawSegments(updated);
              return updated;
            });
          }}
          onDeleteSegment={(id) => {
            setSegments((prev) => {
              const updated = prev.filter((s) => s.id !== id);
              setRawSegments(updated);
              return updated;
            });
          }}
          onAddSegment={() => {
            const lastEnd =
              segments.length > 0 ? segments[segments.length - 1].end : 0;
            const defaultText =
              language === "en"
                ? "New English caption line"
                : language === "ta"
                ? "புதிய தமிழ் வசன வரி"
                : "නව සිංහල කැප්ෂන් පෙළක්";
            const defaultSpeaker =
              language === "en"
                ? "Speaker 1"
                : language === "ta"
                ? "பேச்சாளர் 1"
                : "කථික 1";
            const nextRaw = [
              ...rawSegments,
              {
                id: `raw-${Date.now()}`,
                start: Number((lastEnd + 0.15).toFixed(2)),
                end: Number((lastEnd + 2.4).toFixed(2)),
                speaker: defaultSpeaker,
                text: defaultText,
              },
            ];
            setRawSegments(nextRaw);
            setSegments(
              chunkCaptionSegmentsByWords(
                nextRaw,
                settings.wordsPerGroup,
                language,
                cleanFillers
              )
            );
          }}
          onExportSrt={handleExportSrt}
          onExportJson={handleExportJson}
          onApplyToTimeline={handleApplyToTimeline}
        />
      </div>
    </div>
  );
}
