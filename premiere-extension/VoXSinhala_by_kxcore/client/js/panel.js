/**
 * VoXසිංහල by kxcore — Main CEP Panel Controller
 * Wires Premiere Pro ExtendScript context (Selected Clips, Selected Sequence, In-Out Range),
 * Sinhala / English / Tamil Gemini transcription, Windows PC local font scanning & .ttf/.otf loading,
 * 10 visual presets, custom presets, typography/glow/drop-shadow/animation, SRT/JSON export, and timeline insertion.
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

  var csInterface = new CSInterface();
  var activeAbortController = null;

  var LANG_META = {
    si: {
      label: "Sinhala",
      generateBtn: "Generate Sinhala Captions",
      fillerLabel: "Filler Word Clean-up (ආ..., ම්...)",
      defaultLine: "නව සිංහල කැප්ෂන් පෙළක්",
      defaultSpeaker: "කථික 1"
    },
    en: {
      label: "English",
      generateBtn: "Generate English Captions",
      fillerLabel: "Filler Word Clean-up (um, uh...)",
      defaultLine: "New English caption line",
      defaultSpeaker: "Speaker 1"
    },
    ta: {
      label: "Tamil",
      generateBtn: "Generate Tamil Captions",
      fillerLabel: "Filler Word Clean-up (ஆ..., ம்...)",
      defaultLine: "புதிய தமிழ் வசன வரி",
      defaultSpeaker: "பேச்சாளர் 1"
    }
  };

  var DEFAULT_RAW_SAMPLES_BY_LANG = {
    si: [
      {
        id: "raw-1",
        start: 0.4,
        end: 3.1,
        speaker: "කථික 1",
        text: "සුභ උදෑසනක් යාළුවනේ, අද අපි VoXසිංහල ගැන කතා කරමු."
      },
      {
        id: "raw-2",
        start: 3.25,
        end: 6.4,
        speaker: "කථික 1",
        text: "වීඩියෝ සංස්කරණය කරන විට ඉතාම වේගයෙන් කැප්ෂන් හදාගන්න පුළුවන්."
      }
    ],
    en: [
      {
        id: "raw-1",
        start: 0.4,
        end: 3.1,
        speaker: "Speaker 1",
        text: "Welcome back everyone, today we are testing VoXSinhala captions."
      },
      {
        id: "raw-2",
        start: 3.25,
        end: 6.4,
        speaker: "Speaker 1",
        text: "Every slider updates your Premiere Pro timeline in real time."
      }
    ],
    ta: [
      {
        id: "raw-1",
        start: 0.4,
        end: 3.1,
        speaker: "பேச்சாளர் 1",
        text: "வணக்கம் நண்பர்களே, இன்று நாம் VoXසිංහල பற்றிப் பேசலாம்."
      },
      {
        id: "raw-2",
        start: 3.25,
        end: 6.4,
        speaker: "பேச்சாளர் 1",
        text: "இப்போது உங்கள் Premiere Pro திரையில் நேரடியாக வசனங்களைப் பார்க்கலாம்."
      }
    ]
  };

  function cloneSegmentList(list) {
    return (list || []).map(function (s, idx) {
      return {
        id: s.id || ("seg-" + (idx + 1)),
        start: Number(s.start) || 0,
        end: Number(s.end) || 0.5,
        speaker: s.speaker || "",
        text: String(s.text || ""),
        words: Array.isArray(s.words)
          ? s.words.map(function (w) {
              return { word: w.word, start: Number(w.start) || 0, end: Number(w.end) || 0 };
            })
          : []
      };
    });
  }

  var state = {
    language: "si",
    sourceMode: "selected_clips",
    selectedPresetId: "karaoke-glow",
    settings: Object.assign({}, window.VOX_STYLE_PRESETS[0].settings, {
      timingOffset: 0
    }),
    cleanFillers: true,
    liveTimelineSync: true,
    syncSrtTrack: false,
    hasTranscribed: false,
    hasTimelineCaptions: false,
    customPresets: [],
    lastPremiereCtx: null,
    localFontMap: {},
    localMediaPath: "",
    localMediaName: "",
    previewTimeSec: 0.6,
    previewPlaying: false,
    previewAspect: "16:9",
    rawSegments: cloneSegmentList(DEFAULT_RAW_SAMPLES_BY_LANG.si),
    segments: []
  };

  var bridgeState = {
    selfHealAttempted: false,
    startupRetryScheduled: false,
    lastDiagnostic: "",
    fullReport: ""
  };

  var syncDebounceTimer = null;
  var isSyncingTimeline = false;
  var pendingResync = false;
  var previewRafId = null;
  var previewLastTickMs = 0;

  function rechunkSegments() {
    if (window.VoxGeminiService && typeof window.VoxGeminiService.chunkSegmentsByWordsPerGroup === "function") {
      state.segments = window.VoxGeminiService.chunkSegmentsByWordsPerGroup(
        state.rawSegments,
        state.settings.wordsPerGroup,
        state.language,
        state.cleanFillers
      );
    } else {
      state.segments = cloneSegmentList(state.rawSegments);
    }
  }

  rechunkSegments();

  function el(id) {
    return document.getElementById(id);
  }

  function formatShortTime(seconds) {
    var safe = Math.max(0, Number(seconds) || 0);
    var m = Math.floor(safe / 60);
    var s = (safe % 60).toFixed(1).padStart(4, "0");
    return String(m).padStart(2, "0") + ":" + s;
  }

  function formatSrtTime(seconds) {
    var msTotal = Math.max(0, Math.round(seconds * 1000));
    var h = Math.floor(msTotal / 3600000);
    var m = Math.floor((msTotal % 3600000) / 60000);
    var s = Math.floor((msTotal % 60000) / 1000);
    var ms = msTotal % 1000;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" +
      String(s).padStart(2, "0") + "," + String(ms).padStart(3, "0");
  }

  function buildSrtContent() {
    var offset = Number(state.settings.timingOffset) || 0;
    return state.segments.map(function (seg, idx) {
      var start = Math.max(0, seg.start + offset);
      var end = Math.max(start + 0.25, seg.end + offset);
      var text = state.cleanFillers
        ? window.VoxGeminiService.cleanFillerWords(seg.text, state.language)
        : seg.text.trim();
      return (idx + 1) + "\n" + formatSrtTime(start) + " --> " + formatSrtTime(end) + "\n" + text + "\n";
    }).join("\n");
  }

  function setStatus(message, progressPercent, isError) {
    var statusEl = el("statusText");
    var barEl = el("progressFill");
    if (statusEl) {
      statusEl.textContent = message;
      statusEl.className = "status-text " + (isError ? "status-error" : "");
    }
    if (barEl && typeof progressPercent === "number") {
      barEl.style.width = Math.max(0, Math.min(100, progressPercent)) + "%";
    }
  }

  function escapeForExtendScriptString(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/"/g, '\\"')
      .replace(/\r/g, "\\r")
      .replace(/\n/g, "\\n")
      .replace(/\t/g, "\\t")
      .replace(/\u2028/g, "\\u2028")
      .replace(/\u2029/g, "\\u2029");
  }

  function formatRawExtendScriptPreview(raw) {
    if (raw === null) return "<null>";
    if (typeof raw === "undefined") return "<undefined>";
    var s = String(raw);
    if (!s) return "<empty>";
    return s.length > 220 ? (s.slice(0, 220) + "...") : s;
  }

  function parseExtendScriptJson(callLabel, raw) {
    var preview = formatRawExtendScriptPreview(raw);
    if (typeof raw !== "string" || !raw.replace(/^\uFEFF/, "").trim()) {
      console.error("[VoXSinhala Bridge] Non-string or empty ExtendScript response for " + callLabel + ". Raw:", raw);
      return {
        ok: false,
        parseError: true,
        rawResponse: preview,
        error: "Could not parse ExtendScript response (" + callLabel + "). Raw: " + preview
      };
    }

    var cleaned = raw.replace(/^\uFEFF/, "").trim();
    try {
      var parsed = JSON.parse(cleaned);
      if (!parsed || typeof parsed !== "object") {
        console.error("[VoXSinhala Bridge] Expected JSON object from " + callLabel + ". Raw:", raw);
        return {
          ok: false,
          parseError: true,
          rawResponse: preview,
          error: "Invalid JSON payload (" + callLabel + "). Raw: " + preview
        };
      }
      return parsed;
    } catch (e) {
      console.error("[VoXSinhala Bridge] JSON.parse failed for " + callLabel + ". Raw response:", raw, e);
      return {
        ok: false,
        parseError: true,
        rawResponse: preview,
        error: "Could not parse ExtendScript response (" + callLabel + "). Raw: " + preview
      };
    }
  }

  function getHostEnvSummary() {
    try {
      var env = csInterface.getHostEnvironment();
      if (env && env.appName) {
        return env.appName + " " + (env.appVersion || "");
      }
    } catch (e) {}
    return "PPRO";
  }

  function normalizeLocalPath(rawPath) {
    if (!rawPath) return "";
    if (window.VoxAudioExtractor && typeof window.VoxAudioExtractor.normalizeFsPath === "function") {
      return window.VoxAudioExtractor.normalizeFsPath(rawPath);
    }
    return String(rawPath).replace(/^file:\/\/\//i, "").replace(/%20/g, " ");
  }

  function resolveHostScriptFilePath() {
    var extRoot = normalizeLocalPath(csInterface.getSystemPath(CSInterface.SystemPath.EXTENSION));
    if (!extRoot && window.location && window.location.href && /^file:/i.test(window.location.href)) {
      var htmlPath = normalizeLocalPath(window.location.href.split(/[?#]/)[0]);
      if (htmlPath && path) extRoot = path.resolve(path.dirname(htmlPath), "..");
    }
    if (!extRoot) return "";
    var joined = path ? path.join(extRoot, "host", "hostscript.jsx") : (extRoot.replace(/[\\/]+$/, "") + "/host/hostscript.jsx");
    return joined.replace(/\\/g, "/");
  }

  function collectPremiereBridgeDiagnostics(probeLabel, rawProbe) {
    var hostDesc = getHostEnvSummary();
    var apiVer = csInterface.getCurrentApiVersion();
    var apiText = apiVer && typeof apiVer.major !== "undefined"
      ? (apiVer.major + "." + (apiVer.minor || 0) + "." + (apiVer.micro || 0))
      : "unknown";
    var extPath = csInterface.getSystemPath(CSInterface.SystemPath.EXTENSION) || resolveHostScriptFilePath() || "";
    var extId = csInterface.getExtensionID();

    var voxInstalls = [];
    var otherExts = [];
    var logHighlights = [];
    var latestLogFile = "";

    if (fs && path && typeof process !== "undefined") {
      try {
        var cepRoots = [
          process.env["ProgramFiles(x86)"] ? path.join(process.env["ProgramFiles(x86)"], "Common Files", "Adobe", "CEP", "extensions") : "",
          process.env.ProgramFiles ? path.join(process.env.ProgramFiles, "Common Files", "Adobe", "CEP", "extensions") : "",
          process.env.APPDATA ? path.join(process.env.APPDATA, "Adobe", "CEP", "extensions") : "",
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Adobe", "CEP", "extensions") : ""
        ];
        cepRoots.forEach(function (root) {
          if (!root || !fs.existsSync(root)) return;
          try {
            fs.readdirSync(root).forEach(function (entry) {
              var full = path.join(root, entry);
              if (/vox.*sinhala|com\.kxcore\.voxsinhala/i.test(entry)) {
                voxInstalls.push(full);
              } else {
                otherExts.push(entry);
              }
            });
          } catch (eDir) {}
        });
      } catch (eExtScan) {}

      try {
        var tempDirs = [
          os ? os.tmpdir() : "",
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Temp") : "",
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Temp", "CSXS") : "",
          process.env.APPDATA ? path.join(process.env.APPDATA, "Adobe", "CEP", "logs") : ""
        ];
        var candidateLogs = [];
        tempDirs.forEach(function (dir) {
          if (!dir || !fs.existsSync(dir)) return;
          try {
            fs.readdirSync(dir).forEach(function (name) {
              if (/^CEP\d*-PPRO.*\.log$/i.test(name) || /voxsinhala/i.test(name)) {
                var fp = path.join(dir, name);
                try {
                  var st = fs.statSync(fp);
                  if (st.isFile()) {
                    candidateLogs.push({ path: fp, mtimeMs: st.mtimeMs || 0 });
                  }
                } catch (eSt) {}
              }
            });
          } catch (eLd) {}
        });
        candidateLogs.sort(function (a, b) { return b.mtimeMs - a.mtimeMs; });
        if (candidateLogs.length > 0) {
          latestLogFile = candidateLogs[0].path;
          var logContent = fs.readFileSync(latestLogFile, "utf8");
          var tailLines = logContent.split(/\r?\n/).slice(-120).filter(Boolean);
          var matching = tailLines.filter(function (l) {
            return /EvalScript|ExtendScript|ScriptPath|hostscript|ScCore|PlugPlug|ERROR|Exception/i.test(l);
          });
          logHighlights = (matching.length > 0 ? matching : tailLines).slice(-5);
        }
      } catch (eLog) {}
    }

    var notes = [];
    if (voxInstalls.length > 1) {
      notes.push("Multiple copies found (" + voxInstalls.length + "): run Uninstall_VoXSinhala_Clean.bat then reinstall cleanly.");
    }
    if (logHighlights.length > 0) {
      var lastLog = logHighlights[logHighlights.length - 1];
      if (lastLog.length > 140) lastLog = lastLog.slice(0, 140) + "...";
      notes.push("CEP Log: " + lastLog);
    }
    if (notes.length === 0) {
      notes.push("Ensure Premiere Pro has a project/sequence ready and restart Premiere after clean install (or click Copy Info to share diagnostics).");
    }

    var summary = "ExtendScript bridge failed (" + hostDesc + ", CEP " + apiText + ", " + probeLabel + " -> " +
      formatRawExtendScriptPreview(rawProbe) + "). " + notes.join(" ");

    var reportLines = [
      "VoXSinhala Premiere Bridge Diagnostics",
      "Host: " + hostDesc + " | CEP API: " + apiText + " | ExtID: " + extId,
      "Extension Path: " + (extPath || "<unknown>"),
      "Probe: " + probeLabel + " -> " + formatRawExtendScriptPreview(rawProbe),
      "VoXSinhala Installs (" + voxInstalls.length + "): " + (voxInstalls.join(" ; ") || "<none>"),
      "Other CEP Extensions (" + otherExts.length + "): " + (otherExts.slice(0, 12).join(", ") || "<none>"),
      "Latest CEP Log: " + (latestLogFile || "<none found>")
    ];
    if (logHighlights.length > 0) {
      reportLines.push("Recent CEP Log Lines:");
      logHighlights.forEach(function (l) { reportLines.push("  " + l); });
    }
    bridgeState.fullReport = reportLines.join("\n");
    return summary;
  }

  function loadHostScriptIntoEngine(callback) {
    var jsxPath = resolveHostScriptFilePath();
    if (!jsxPath) {
      callback(false, "Could not locate host/hostscript.jsx inside extension directory.");
      return;
    }

    // Prefer native $.evalFile(f) so ExtendScript runs the file cleanly with exact line diagnostics
    var loaderScript = '(function(){ try { var f = new File("' + escapeForExtendScriptString(jsxPath) +
      '"); if (!f.exists) { return "MISSING:" + f.fsName; } $.evalFile(f); return (typeof voxGetSequenceContext === "function") ? "LOADED" : "NO_ENTRYPOINTS"; } catch(e) { return "JSX_ERR:" + String(e) + (e && e.line ? " (line " + e.line + ")" : ""); } })()';

    csInterface.evalScript(loaderScript, function (evalFileRaw) {
      var evalFileRes = typeof evalFileRaw === "string" ? evalFileRaw.trim() : "";
      if (evalFileRes === "LOADED") {
        callback(true, "LOADED");
        return;
      }

      // Secondary fallback via Node.js fs read if File() path lookup missed
      if (fs && /^MISSING:/i.test(evalFileRes)) {
        try {
          var fsPath = path ? path.normalize(jsxPath) : jsxPath;
          if (fs.existsSync(fsPath)) {
            var jsxSource = fs.readFileSync(fsPath, "utf8").replace(/^\uFEFF/, "");
            var directEval = jsxSource + '\n;(typeof voxGetSequenceContext === "function") ? "LOADED" : "NO_ENTRYPOINTS";';
            csInterface.evalScript(directEval, function (directRaw) {
              var directRes = typeof directRaw === "string" ? directRaw.trim() : "";
              if (directRes === "LOADED") {
                callback(true, "LOADED");
              } else {
                callback(false, "Failed to load hostscript.jsx (evalFile=" + formatRawExtendScriptPreview(evalFileRaw) + ", direct=" + formatRawExtendScriptPreview(directRaw) + ").");
              }
            });
            return;
          }
        } catch (eRead) {}
      }

      callback(false, "Failed to load hostscript.jsx (" + formatRawExtendScriptPreview(evalFileRaw) + ").");
    });
  }

  /**
   * Executes ExtendScript and loads hostscript.jsx cleanly on demand if not yet defined
   * in Premiere Pro's shared ExtendScript engine. Never loops or locks out UI.
   */
  function evalExtendScriptJson(callLabel, script, callback, forceReloadHost) {
    if (!window.__adobe_cep__) {
      if (typeof callback === "function") {
        callback({ ok: false, bridgeUnavailable: true, error: "Not running inside Adobe Premiere Pro CEP." }, "");
      }
      return;
    }

    function finishWithResult(raw) {
      var parsed = parseExtendScriptJson(callLabel, raw);
      if (typeof callback === "function") callback(parsed, raw);
    }

    csInterface.evalScript(script, function (raw) {
      var trimmed = typeof raw === "string" ? raw.trim() : "";
      var isEngineErr =
        trimmed === "EvalScript error." ||
        trimmed === "undefined" ||
        trimmed === "";

      if (!isEngineErr) {
        bridgeState.lastDiagnostic = "";
        bridgeState.fullReport = "";
        finishWithResult(raw);
        return;
      }

      if (bridgeState.selfHealAttempted && !forceReloadHost) {
        var hostDesc = getHostEnvSummary();
        var preview = formatRawExtendScriptPreview(raw);
        if (typeof callback === "function") {
          callback({
            ok: false,
            bridgeUnavailable: true,
            rawResponse: preview,
            error: bridgeState.lastDiagnostic || ("Premiere ExtendScript error (" + hostDesc + "): " + preview)
          }, raw);
        }
        return;
      }

      bridgeState.selfHealAttempted = true;

      // Step 1: Bare expression probe (no IIFE / no return) to test if ExtendScript engine responds
      csInterface.evalScript("1+1", function (bareRaw) {
        var bareTrim = typeof bareRaw === "string" ? bareRaw.trim() : "";
        if (bareTrim === "2") {
          loadHostScriptIntoEngine(function (loadedOk, loadDiag) {
            if (!loadedOk) {
              bridgeState.lastDiagnostic = loadDiag;
              if (typeof callback === "function") {
                callback({ ok: false, bridgeUnavailable: true, rawResponse: loadDiag, error: loadDiag }, loadDiag);
              }
              return;
            }
            csInterface.evalScript(script, function (retryRaw) {
              var retryTrim = typeof retryRaw === "string" ? retryRaw.trim() : "";
              if (retryTrim === "EvalScript error." || retryTrim === "undefined" || retryTrim === "") {
                var retryErr = "ExtendScript call " + callLabel + " failed (" + formatRawExtendScriptPreview(retryRaw) + ").";
                bridgeState.lastDiagnostic = retryErr;
                if (typeof callback === "function") {
                  callback({ ok: false, bridgeUnavailable: true, rawResponse: retryTrim, error: retryErr }, retryRaw);
                }
                return;
              }
              bridgeState.lastDiagnostic = "";
              bridgeState.fullReport = "";
              finishWithResult(retryRaw);
            });
          });
          return;
        }

        // Step 1b: Secondary IIFE probe + full CEP diagnostic inspection
        csInterface.evalScript("(function(){ return String(1+1); })()", function (iifeRaw) {
          var iifeTrim = typeof iifeRaw === "string" ? iifeRaw.trim() : "";
          if (iifeTrim === "2") {
            loadHostScriptIntoEngine(function (loadedOk, loadDiag) {
              if (!loadedOk) {
                bridgeState.lastDiagnostic = loadDiag;
                if (typeof callback === "function") {
                  callback({ ok: false, bridgeUnavailable: true, rawResponse: loadDiag, error: loadDiag }, loadDiag);
                }
                return;
              }
              csInterface.evalScript(script, function (retryRaw) {
                var retryTrim = typeof retryRaw === "string" ? retryRaw.trim() : "";
                if (retryTrim === "EvalScript error." || retryTrim === "undefined" || retryTrim === "") {
                  var retryErr = "ExtendScript call " + callLabel + " failed (" + formatRawExtendScriptPreview(retryRaw) + ").";
                  bridgeState.lastDiagnostic = retryErr;
                  if (typeof callback === "function") {
                    callback({ ok: false, bridgeUnavailable: true, rawResponse: retryTrim, error: retryErr }, retryRaw);
                  }
                  return;
                }
                bridgeState.lastDiagnostic = "";
                bridgeState.fullReport = "";
                finishWithResult(retryRaw);
              });
            });
            return;
          }

          var diag = collectPremiereBridgeDiagnostics("1+1", bareRaw);
          bridgeState.lastDiagnostic = diag;
          if (typeof callback === "function") {
            callback({
              ok: false,
              bridgeUnavailable: true,
              rawResponse: formatRawExtendScriptPreview(bareRaw),
              error: diag
            }, bareRaw);
          }
        });
      });
    });
  }

  function attachOptionalSrtTrack(callback) {
    if (!fs || !path || !os) {
      if (typeof callback === "function") callback({ ok: false, error: "File system unavailable." });
      return;
    }
    try {
      var tempDir = path.join(os.tmpdir(), "VoXSinhala_by_kxcore");
      if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });
      var srtPath = path.join(tempDir, "VoXSinhala_Captions_" + Date.now() + ".srt");
      fs.writeFileSync(srtPath, "\uFEFF" + buildSrtContent(), "utf8");

      var escapedPath = escapeForExtendScriptString(srtPath);
      var styleJson = escapeForExtendScriptString(JSON.stringify(state.settings));
      evalExtendScriptJson(
        "voxApplyCaptionsToTimeline",
        'voxApplyCaptionsToTimeline("' + escapedPath + '", 0, "' + styleJson + '")',
        function (res) {
          if (typeof callback === "function") callback(res);
        }
      );
    } catch (e) {
      if (typeof callback === "function") callback({ ok: false, error: e.message });
    }
  }

  /**
   * Renders sequence-matched transparent PNG caption overlays (including word-level states)
   * and pushes them + native Motion/Opacity keyframes onto a dedicated Premiere Video Track.
   */
  function syncAnimatedCaptionsToPremiere(isManualRebuild) {
    if (state.segments.length === 0) {
      if (isManualRebuild) {
        setStatus("Generate or add caption lines first.", 0, true);
      }
      return;
    }

    if (!window.__adobe_cep__) {
      if (isManualRebuild) {
        setStatus("Open this panel inside Adobe Premiere Pro to sync captions to the timeline.", 0, true);
      }
      return;
    }

    if (!window.VoxCaptionRenderer) {
      setStatus("Caption renderer script not loaded.", 0, true);
      return;
    }

    if (isSyncingTimeline) {
      pendingResync = true;
      return;
    }

    isSyncingTimeline = true;
    if (isManualRebuild) {
      setStatus("Rendering animated captions for Premiere Pro Program Monitor...", 85, false);
    }

    evalExtendScriptJson("voxGetSequenceDisplayInfo", "voxGetSequenceDisplayInfo()", function (info) {
      if (!info || !info.ok) {
        isSyncingTimeline = false;
        if (isManualRebuild || (info && (info.parseError || info.bridgeUnavailable))) {
          setStatus((info && info.error) || "Open an active sequence in Premiere Pro first.", 0, true);
        }
        if (pendingResync) {
          pendingResync = false;
          syncAnimatedCaptionsToPremiere(false);
        }
        return;
      }

      if (info && info.frameWidth && info.frameHeight) {
        var nextAspect = info.frameHeight > info.frameWidth ? "9:16" : "16:9";
        if (state.previewAspect !== nextAspect) {
          applyPreviewAspect(nextAspect);
        }
      }

      try {
        var renderRes = window.VoxCaptionRenderer.renderTimelineCaptionClips({
          segments: state.segments,
          settings: state.settings,
          language: state.language,
          presetId: state.selectedPresetId,
          cleanFillers: state.cleanFillers,
          seqWidth: info.frameWidth,
          seqHeight: info.frameHeight
        });

        var useFileSync = Boolean(renderRes.manifestPath);
        var syncLabel = useFileSync ? "voxSyncAnimatedCaptionsFromFile" : "voxSyncAnimatedCaptions";
        var syncCall = useFileSync
          ? ('voxSyncAnimatedCaptionsFromFile("' + escapeForExtendScriptString(renderRes.manifestPath.replace(/\\/g, "/")) + '")')
          : ('voxSyncAnimatedCaptions("' + escapeForExtendScriptString(JSON.stringify(renderRes.clips)) + '")');

        evalExtendScriptJson(
          syncLabel,
          syncCall,
          function (res) {
            try {
              if (res && res.ok) {
                state.hasTimelineCaptions = true;
                var doneMsg = res.note || ("Synced " + (res.placedCount || 0) + " caption frame(s) to Program Monitor.");
                if (state.syncSrtTrack && isManualRebuild) {
                  attachOptionalSrtTrack(function (srtRes) {
                    if (srtRes && srtRes.ok) {
                      setStatus(doneMsg + " (+ Native .SRT track attached)", 100, false);
                    } else {
                      setStatus(doneMsg + " (SRT note: " + ((srtRes && srtRes.error) || "skipped") + ")", 100, false);
                    }
                  });
                } else {
                  setStatus(doneMsg, 100, false);
                }
              } else {
                setStatus((res && res.error) || "Could not sync animated captions to timeline.", 0, true);
              }
            } finally {
              isSyncingTimeline = false;
              if (pendingResync) {
                pendingResync = false;
                syncAnimatedCaptionsToPremiere(false);
              }
            }
          }
        );
      } catch (renderErr) {
        isSyncingTimeline = false;
        setStatus("Caption frame render failed: " + renderErr.message, 0, true);
        if (pendingResync) {
          pendingResync = false;
          syncAnimatedCaptionsToPremiere(false);
        }
      }
    });
  }

  function getTotalCaptionDuration() {
    if (!state.segments || state.segments.length === 0) return 5.0;
    var offset = Number(state.settings.timingOffset) || 0;
    var maxEnd = 1.0;
    state.segments.forEach(function (seg) {
      var e = (Number(seg.end) || 0) + offset;
      if (e > maxEnd) maxEnd = e;
    });
    return maxEnd;
  }

  function applyPreviewAspect(aspect) {
    state.previewAspect = aspect === "9:16" ? "9:16" : "16:9";
    var wrap = el("previewStageWrap");
    var canvas = el("livePreviewCanvas");
    var sel = el("previewAspectSelect");
    if (wrap) wrap.classList.toggle("portrait", state.previewAspect === "9:16");
    if (sel) sel.value = state.previewAspect;
    if (canvas) {
      if (state.previewAspect === "9:16") {
        canvas.width = 540;
        canvas.height = 960;
      } else {
        canvas.width = 960;
        canvas.height = 540;
      }
    }
    renderLivePreviewAt(state.previewTimeSec);
  }

  function updatePreviewScrubBounds() {
    var range = el("previewScrubRange");
    if (!range) return;
    var total = Math.max(1.0, getTotalCaptionDuration());
    range.max = total.toFixed(2);
    if (state.previewTimeSec > total) {
      state.previewTimeSec = state.segments.length > 0
        ? Math.max(0, (Number(state.segments[0].start) || 0) + (Number(state.settings.timingOffset) || 0) + 0.15)
        : 0;
    }
    range.value = String(state.previewTimeSec.toFixed(2));
  }

  function renderLivePreviewAt(timeSec) {
    var canvas = el("livePreviewCanvas");
    if (!canvas || !window.VoxCaptionRenderer) return;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;

    var t = Math.max(0, Number(timeSec) || 0);
    state.previewTimeSec = t;

    var readout = el("previewTimeReadout");
    if (readout) {
      readout.textContent = formatShortTime(t);
    }
    var scrub = el("previewScrubRange");
    if (scrub && document.activeElement !== scrub) {
      scrub.value = String(t.toFixed(2));
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!state.segments || state.segments.length === 0) return;

    var offset = Number(state.settings.timingOffset) || 0;
    var activeSeg = null;
    for (var i = 0; i < state.segments.length; i++) {
      var s0 = Math.max(0, (Number(state.segments[i].start) || 0) + offset);
      var e0 = Math.max(s0 + 0.2, (Number(state.segments[i].end) || (s0 + 1.0)) + offset);
      if (t >= s0 && t <= e0) {
        activeSeg = state.segments[i];
        break;
      }
    }
    if (!activeSeg && !state.previewPlaying) {
      activeSeg = state.segments[0];
    }
    if (!activeSeg) return;

    var segWords = window.VoxCaptionRenderer.buildWordListForSegment(activeSeg, state.cleanFillers, state.language);
    if (segWords.length === 0) return;

    var segStart = Math.max(0, (Number(activeSeg.start) || 0) + offset);
    var segEnd = Math.max(segStart + 0.2, (Number(activeSeg.end) || (segStart + 1.0)) + offset);
    var elapsed = Math.max(0, t - segStart);
    var dur = Math.max(0.2, segEnd - segStart);

    var isBoxHighlight = state.selectedPresetId === "box-highlight";
    var isTypewriter = state.selectedPresetId === "typewriter";
    var isEmphasisZoom = state.selectedPresetId === "emphasis-zoom";
    var usesWordStates =
      state.settings.animationStyle === "glow-highlight" ||
      isBoxHighlight ||
      isTypewriter ||
      isEmphasisZoom;

    var activeWordIdx = usesWordStates ? 0 : -1;
    if (usesWordStates) {
      for (var wi = 0; wi < segWords.length; wi++) {
        var ws = (Number(segWords[wi].start) || segStart) + offset;
        var we = (Number(segWords[wi].end) || segEnd) + offset;
        if (t >= ws && t <= we) {
          activeWordIdx = wi;
          break;
        }
        if (t > we) {
          activeWordIdx = wi;
        }
      }
    }

    var speed = Math.max(0.25, Math.min(3.0, Number(state.settings.animationSpeed) || 1.0));
    var animStyle = state.settings.animationStyle || "none";
    var previewScale = 1;
    var previewOffsetY = 0;
    var previewAlpha = 1;

    if (animStyle === "pop") {
      var p1 = Math.min(dur * 0.42, 0.11 / speed);
      var p2 = Math.min(dur * 0.82, 0.22 / speed);
      if (elapsed < p1 && p1 > 0) {
        var k1 = elapsed / p1;
        previewScale = 0.78 + (1.12 - 0.78) * k1;
        previewAlpha = 0.35 + 0.65 * k1;
      } else if (elapsed < p2 && p2 > p1) {
        var k2 = (elapsed - p1) / (p2 - p1);
        previewScale = 1.12 + (1.0 - 1.12) * k2;
      }
    } else if (animStyle === "slide") {
      var sDur = Math.min(dur * 0.65, 0.22 / speed);
      if (elapsed < sDur && sDur > 0) {
        var ks = elapsed / sDur;
        var eased = 1 - Math.pow(1 - ks, 2);
        previewOffsetY = 38 * (1 - eased);
        previewAlpha = 0.3 + 0.7 * eased;
      }
    } else if (animStyle === "fade") {
      var fi = Math.min(dur * 0.35, 0.16 / speed);
      var fo = Math.min(dur * 0.28, 0.14 / speed);
      if (elapsed < fi && fi > 0) {
        previewAlpha = 0.15 + 0.85 * (elapsed / fi);
      } else if (t > segEnd - fo && fo > 0) {
        previewAlpha = 0.15 + 0.85 * Math.max(0, (segEnd - t) / fo);
      }
    }

    window.VoxCaptionRenderer.drawCaptionFrame(canvas, ctx, {
      settings: state.settings,
      words: segWords,
      activeWordIdx: activeWordIdx,
      visibleCount: isTypewriter ? (activeWordIdx + 1) : segWords.length,
      isBoxHighlight: isBoxHighlight,
      isEmphasisZoom: isEmphasisZoom,
      previewScale: previewScale,
      previewOffsetY: previewOffsetY,
      previewAlpha: previewAlpha,
      clearCanvas: false
    });
  }

  function stopPreviewPlayback() {
    state.previewPlaying = false;
    if (previewRafId) {
      cancelAnimationFrame(previewRafId);
      previewRafId = null;
    }
    if (el("previewPlayBtn")) el("previewPlayBtn").textContent = "Play";
  }

  function togglePreviewPlayback() {
    if (state.previewPlaying) {
      stopPreviewPlayback();
      renderLivePreviewAt(state.previewTimeSec);
      return;
    }
    state.previewPlaying = true;
    if (el("previewPlayBtn")) el("previewPlayBtn").textContent = "Pause";
    previewLastTickMs = performance.now();

    function step(nowMs) {
      if (!state.previewPlaying) return;
      var dt = Math.min(0.1, Math.max(0, (nowMs - previewLastTickMs) / 1000));
      previewLastTickMs = nowMs;
      var total = getTotalCaptionDuration();
      var nextT = state.previewTimeSec + dt;
      if (nextT > total + 0.15) nextT = 0;
      renderLivePreviewAt(nextT);
      previewRafId = requestAnimationFrame(step);
    }

    previewRafId = requestAnimationFrame(step);
  }

  function scheduleLiveTimelineSync(delayMs) {
    renderLivePreviewAt(state.previewTimeSec);
    if (!state.liveTimelineSync || !state.hasTimelineCaptions) return;
    if (!window.__adobe_cep__ || state.segments.length === 0) return;

    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
    }
    syncDebounceTimer = setTimeout(function () {
      syncDebounceTimer = null;
      syncAnimatedCaptionsToPremiere(false);
    }, typeof delayMs === "number" ? delayMs : 240);
  }

  function clearAnimatedCaptionsFromPremiere() {
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    if (!window.__adobe_cep__) {
      state.hasTimelineCaptions = false;
      setStatus("Open inside Premiere Pro to clear timeline caption clips.", 0, true);
      return;
    }
    evalExtendScriptJson("voxClearAnimatedCaptions", "voxClearAnimatedCaptions()", function (res) {
      if (res && res.ok) {
        state.hasTimelineCaptions = false;
        setStatus("Cleared " + (res.removedCount || 0) + " VoXSinhala caption clip(s) from sequence.", 0, false);
      } else {
        setStatus((res && res.error) || "Failed to clear caption track.", 0, true);
      }
    });
  }

  function populateModelSelect() {
    var sel = el("modelSelect");
    if (!sel || !window.VoxGeminiService) return;
    var cfg = window.VoxGeminiService.loadConfig();
    var models = window.VoxGeminiService.getAllModels();
    sel.innerHTML = "";
    models.forEach(function (m) {
      var opt = document.createElement("option");
      opt.value = m.id;
      opt.textContent = m.label || m.id;
      sel.appendChild(opt);
    });
    sel.value = window.VoxGeminiService.normalizeModelId(cfg.model);
  }

  function handleAddCustomModel() {
    var input = el("customModelInput");
    if (!input || !window.VoxGeminiService) return;
    var raw = (input.value || "").trim();
    if (!raw) return;
    var addedId = window.VoxGeminiService.addCustomModel(raw);
    populateModelSelect();
    if (el("modelSelect") && addedId) {
      el("modelSelect").value = addedId;
    }
    input.value = "";
    setStatus("Active Gemini model set to: " + addedId, 0, false);
  }

  function updateApiBadge() {
    var cfg = window.VoxGeminiService.loadConfig();
    var badge = el("apiStatusBadge");
    if (!badge) return;
    if (cfg.geminiApiKey && cfg.geminiApiKey.trim().length > 10) {
      badge.textContent = "Key Ready";
      badge.className = "status-badge connected";
    } else {
      badge.textContent = "Missing Key";
      badge.className = "status-badge missing";
    }
    if (el("modelSelect")) {
      populateModelSelect();
    }
  }

  function populateLocalPcFonts(forceRefresh) {
    if (!window.VoxFontScanner) return;
    var scan = window.VoxFontScanner.scanFontDirs(forceRefresh);
    var sel = el("fontSelect");
    var hint = el("fontScanHint");
    if (!sel) return;

    var currentVal = state.settings.fontFamily || "Nirmala UI";
    sel.innerHTML = "";
    state.localFontMap = {};

    (scan.entries || []).forEach(function (entry) {
      state.localFontMap[entry.family] = entry.filePath;
    });

    (scan.families || []).forEach(function (family) {
      var opt = document.createElement("option");
      opt.value = family;
      opt.textContent = state.localFontMap[family] ? (family + " (PC)") : family;
      sel.appendChild(opt);
    });

    ensureFontOptionExists(currentVal);
    sel.value = currentVal;

    if (state.localFontMap[currentVal]) {
      window.VoxFontScanner.ensureLocalFontCss(currentVal, state.localFontMap[currentVal]);
    }

    if (hint) {
      hint.textContent = scan.scanned ? (scan.count + " PC fonts") : "Standard fonts";
    }
    if (forceRefresh) {
      setStatus(scan.scanned ? ("Scanned " + scan.count + " local fonts from Windows Fonts folders.") : "Loaded universal Windows fonts.", 0, false);
    }
  }

  function switchLanguage(nextLang) {
    if (!LANG_META[nextLang]) return;
    state.language = nextLang;
    el("langSinhalaBtn").classList.toggle("active", nextLang === "si");
    el("langEnglishBtn").classList.toggle("active", nextLang === "en");
    el("langTamilBtn").classList.toggle("active", nextLang === "ta");

    if (el("generateBtn") && !el("generateBtn").disabled) {
      el("generateBtn").textContent = LANG_META[nextLang].generateBtn;
    }
    if (el("fillerCleanupLabel")) {
      el("fillerCleanupLabel").textContent = LANG_META[nextLang].fillerLabel;
    }

    if (!state.hasTranscribed && DEFAULT_RAW_SAMPLES_BY_LANG[nextLang]) {
      state.rawSegments = cloneSegmentList(DEFAULT_RAW_SAMPLES_BY_LANG[nextLang]);
      rechunkSegments();
    }

    window.VoxGeminiService.saveConfig({ defaultLanguage: nextLang });
    renderPresetGrid();
    renderTranscriptList();
    setStatus("Caption language set to " + LANG_META[nextLang].label + ".", 0, false);
    scheduleLiveTimelineSync(80);
  }

  /**
   * Queries Premiere Pro ExtendScript directly for the active source mode:
   *   - selected_clips
   *   - selected_sequence
   *   - in_out_range
   */
  function inspectPremiereTarget(announceInStatus, forceReloadHost) {
    var bar = el("premiereTargetBar");
    var dot = el("premiereHostDot");
    var label = el("premiereHostLabel");
    var detail = el("premiereTargetText");
    var copyBtn = el("copyBridgeDiagBtn");
    if (!bar || !dot || !label || !detail) return;

    if (state.sourceMode === "local_file") {
      bar.className = state.localMediaPath ? "premiere-target-bar ok" : "premiere-target-bar warn";
      dot.className = state.localMediaPath ? "host-dot online" : "host-dot warn";
      label.textContent = "Local Media File Mode";
      detail.textContent = state.localMediaPath
        ? ("Ready: " + (state.localMediaName || state.localMediaPath))
        : "Click 'Choose Video / Audio...' above to select a local media file.";
      if (copyBtn) copyBtn.classList.add("hidden");
      return;
    }

    if (!window.__adobe_cep__) {
      bar.className = "premiere-target-bar warn";
      dot.className = "host-dot offline";
      label.textContent = "Premiere CEP Not Detected";
      detail.textContent = "Open Window > Extensions > VoXසිංහල inside Adobe Premiere Pro (or switch to Local File).";
      if (copyBtn) copyBtn.classList.add("hidden");
      return;
    }

    evalExtendScriptJson(
      "voxGetSequenceContext",
      'voxGetSequenceContext("' + escapeForExtendScriptString(state.sourceMode) + '")',
      function (ctx) {
        state.lastPremiereCtx = ctx;

        if (!ctx || ctx.bridgeUnavailable || ctx.parseError) {
          bar.className = "premiere-target-bar warn";
          dot.className = "host-dot offline";
          label.textContent = "Premiere Bridge Error (" + getHostEnvSummary() + ")";
          detail.textContent = (ctx && ctx.error) || "Could not communicate with Premiere Pro ExtendScript.";
          detail.title = bridgeState.fullReport || detail.textContent;
          if (copyBtn) copyBtn.classList.remove("hidden");
          if (announceInStatus) {
            setStatus(detail.textContent, 0, true);
          } else if (!bridgeState.startupRetryScheduled) {
            bridgeState.startupRetryScheduled = true;
            setTimeout(function () {
              inspectPremiereTarget(false, true);
            }, 1400);
          }
          return;
        }

        if (copyBtn) copyBtn.classList.add("hidden");

        if (!ctx.ok) {
          bar.className = "premiere-target-bar warn";
          dot.className = "host-dot warn";
          label.textContent = ctx.sequenceName ? ("Premiere Connected · " + ctx.sequenceName) : "Premiere Connected · Action Needed";
          detail.textContent = ctx.error || "Check Premiere Pro timeline selection.";
          detail.title = detail.textContent;
          if (announceInStatus) {
            setStatus(ctx.error || "Premiere Pro target not ready.", 0, true);
          }
          return;
        }

        bar.className = "premiere-target-bar ok";
        dot.className = "host-dot online";

        if (ctx.mode === "selected_clips") {
          var count = ctx.selectedCount || (ctx.selectedClips ? ctx.selectedClips.length : 1);
          label.textContent = "Premiere Connected · " + ctx.sequenceName;
          detail.textContent = count > 1
            ? (count + " clips selected · " + ctx.clipName + " (" + ctx.durationSeconds.toFixed(1) + "s total)")
            : ("Selected Clip: " + ctx.clipName + " (" + formatShortTime(ctx.timelineStartSeconds) + " → " + formatShortTime(ctx.timelineEndSeconds) + ")");
        } else if (ctx.mode === "selected_sequence") {
          var segCount = ctx.audioSegments ? ctx.audioSegments.length : 0;
          label.textContent = "Premiere Connected · " + ctx.sequenceName + " (" + ctx.fps + "fps)";
          detail.textContent = "Full Sequence · " + formatShortTime(ctx.durationSeconds) + " · " + segCount + " unmuted audio clip(s)";
        } else {
          var ioCount = ctx.audioSegments ? ctx.audioSegments.length : 0;
          label.textContent = "Premiere Connected · " + ctx.sequenceName;
          detail.textContent = "In-Out Range: " + formatShortTime(ctx.rangeInSeconds) + " → " + formatShortTime(ctx.rangeOutSeconds) +
            " (" + ctx.durationSeconds.toFixed(1) + "s · " + ioCount + " clip(s))";
        }
        detail.title = detail.textContent;

        if (announceInStatus) {
          setStatus("Target synced: " + detail.textContent, 0, false);
        }
      },
      Boolean(forceReloadHost)
    );
  }

  function renderPresetGrid() {
    var grid = el("presetGrid");
    if (!grid) return;
    grid.innerHTML = "";

    window.VOX_STYLE_PRESETS.forEach(function (preset) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "preset-card" + (state.selectedPresetId === preset.id ? " active" : "");

      var words = (preset.sampleWordsByLang && preset.sampleWordsByLang[state.language]) || preset.sampleWords;
      var previewHtml = words.map(function (w, idx) {
        if (idx === preset.activeWordIndex) {
          if (preset.id === "box-highlight") {
            return '<span style="color:#FFFFFF;background:' + preset.settings.highlightColor + ';padding:0 4px;border-radius:4px;font-weight:700;">' + w + "</span>";
          }
          return '<span style="color:' + preset.settings.highlightColor + ';font-weight:700;">' + w + "</span>";
        }
        return '<span style="color:' + preset.settings.textColor + ';">' + w + "</span>";
      }).join(" ");

      card.innerHTML =
        '<div class="preset-preview" style="font-family:\'' + preset.settings.fontFamily + '\',\'Noto Sans Sinhala\',\'Noto Sans Tamil\',\'Nirmala UI\',sans-serif;">' + previewHtml + "</div>" +
        '<div class="preset-name">' + preset.name + "</div>";

      card.addEventListener("click", function () {
        var prevWordsPerGroup = state.settings.wordsPerGroup;
        state.selectedPresetId = preset.id;
        state.settings = Object.assign({}, preset.settings, { timingOffset: state.settings.timingOffset || 0 });
        if (state.settings.wordsPerGroup !== prevWordsPerGroup) {
          rechunkSegments();
          renderTranscriptList();
        }
        syncControlsFromState();
        renderPresetGrid();
        renderCustomPresets();
        scheduleLiveTimelineSync(60);
      });

      grid.appendChild(card);
    });
  }

  function renderCustomPresets() {
    var list = el("customPresetsList");
    if (!list) return;
    list.innerHTML = "";

    if (!state.customPresets || state.customPresets.length === 0) {
      var empty = document.createElement("div");
      empty.className = "status-text";
      empty.textContent = "Save your current font, glow, and shadow settings for reuse.";
      list.appendChild(empty);
      return;
    }

    state.customPresets.forEach(function (cp) {
      var row = document.createElement("div");
      row.className = "custom-preset-row" + (state.selectedPresetId === cp.id ? " active" : "");

      var loadBtn = document.createElement("button");
      loadBtn.type = "button";
      loadBtn.className = "custom-preset-load";
      loadBtn.textContent = cp.name;
      loadBtn.addEventListener("click", function () {
        var prevWordsPerGroup = state.settings.wordsPerGroup;
        state.selectedPresetId = cp.id;
        state.settings = Object.assign({}, cp.settings);
        if (state.settings.wordsPerGroup !== prevWordsPerGroup) {
          rechunkSegments();
          renderTranscriptList();
        }
        syncControlsFromState();
        renderPresetGrid();
        renderCustomPresets();
        setStatus("Loaded custom preset: " + cp.name, 0, false);
        scheduleLiveTimelineSync(60);
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "seg-delete-btn";
      delBtn.textContent = "×";
      delBtn.title = "Delete preset";
      delBtn.addEventListener("click", function () {
        state.customPresets = state.customPresets.filter(function (item) { return item.id !== cp.id; });
        window.VoxGeminiService.saveConfig({ customPresets: state.customPresets });
        if (state.selectedPresetId === cp.id) state.selectedPresetId = "";
        renderCustomPresets();
      });

      row.appendChild(loadBtn);
      row.appendChild(delBtn);
      list.appendChild(row);
    });
  }

  function updateTranscriptActionButtons() {
    var empty = state.segments.length === 0;
    if (el("exportSrtBtn")) el("exportSrtBtn").disabled = empty;
    if (el("exportJsonBtn")) el("exportJsonBtn").disabled = empty;
    if (el("applyTimelineBtn")) el("applyTimelineBtn").disabled = empty;
    if (el("captionCountHint")) {
      el("captionCountHint").textContent = state.segments.length + " chunks · " + state.settings.wordsPerGroup + "w";
    }
  }

  function syncRawSegmentsFromEditedChunks() {
    state.rawSegments = state.segments.map(function (seg, i) {
      return {
        id: "raw-" + (i + 1),
        start: Number(seg.start) || 0,
        end: Number(seg.end) || 0.5,
        speaker: seg.speaker || "",
        text: String(seg.text || ""),
        words: []
      };
    });
  }

  function renderTranscriptList() {
    var list = el("transcriptList");
    if (!list) return;
    list.innerHTML = "";
    updateTranscriptActionButtons();
    updatePreviewScrubBounds();
    renderLivePreviewAt(state.previewTimeSec);

    if (state.segments.length === 0) {
      var emptyMsg = document.createElement("div");
      emptyMsg.className = "status-text";
      emptyMsg.style.textAlign = "center";
      emptyMsg.style.padding = "14px 0";
      emptyMsg.textContent = "No caption segments yet.";
      list.appendChild(emptyMsg);
      return;
    }

    state.segments.forEach(function (seg, idx) {
      var row = document.createElement("div");
      row.className = "transcript-row";

      var timeRow = document.createElement("div");
      timeRow.className = "transcript-times";

      var indexLabel = document.createElement("span");
      indexLabel.className = "seg-index";
      indexLabel.textContent = "#" + (idx + 1);

      var startInput = document.createElement("input");
      startInput.type = "number";
      startInput.step = "0.05";
      startInput.value = seg.start.toFixed(2);
      startInput.className = "time-input";
      startInput.addEventListener("change", function () {
        var nextStart = Math.max(0, parseFloat(startInput.value) || 0);
        state.segments[idx].start = nextStart;
        if (state.segments[idx].end < nextStart + 0.2) {
          state.segments[idx].end = Number((nextStart + 0.2).toFixed(2));
          endInput.value = state.segments[idx].end.toFixed(2);
        }
        state.segments[idx].words = [];
        syncRawSegmentsFromEditedChunks();
        scheduleLiveTimelineSync(180);
      });

      var endInput = document.createElement("input");
      endInput.type = "number";
      endInput.step = "0.05";
      endInput.value = seg.end.toFixed(2);
      endInput.className = "time-input";
      endInput.addEventListener("change", function () {
        var nextEnd = Math.max(state.segments[idx].start + 0.2, parseFloat(endInput.value) || 0.5);
        state.segments[idx].end = nextEnd;
        endInput.value = nextEnd.toFixed(2);
        state.segments[idx].words = [];
        syncRawSegmentsFromEditedChunks();
        scheduleLiveTimelineSync(180);
      });

      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "seg-delete-btn";
      delBtn.textContent = "×";
      delBtn.title = "Delete segment";
      delBtn.addEventListener("click", function () {
        state.segments.splice(idx, 1);
        syncRawSegmentsFromEditedChunks();
        renderTranscriptList();
        scheduleLiveTimelineSync(120);
      });

      timeRow.appendChild(indexLabel);
      timeRow.appendChild(startInput);
      timeRow.appendChild(endInput);
      timeRow.appendChild(delBtn);

      var textArea = document.createElement("textarea");
      textArea.rows = 2;
      textArea.className = "seg-textarea";
      textArea.value = seg.text;

      var cleanedEl = document.createElement("p");
      cleanedEl.className = "cleaned-preview";

      function refreshCleanedHint() {
        var cleaned = window.VoxGeminiService.cleanFillerWords(state.segments[idx].text, state.language);
        if (state.cleanFillers && cleaned !== state.segments[idx].text) {
          cleanedEl.textContent = "Cleaned: " + cleaned;
          cleanedEl.style.display = "block";
        } else {
          cleanedEl.style.display = "none";
        }
      }

      textArea.addEventListener("focus", function () {
        var offset = Number(state.settings.timingOffset) || 0;
        renderLivePreviewAt(Math.max(0, (Number(state.segments[idx].start) || 0) + offset + 0.1));
      });
      textArea.addEventListener("input", function () {
        state.segments[idx].text = textArea.value;
        state.segments[idx].words = [];
        syncRawSegmentsFromEditedChunks();
        refreshCleanedHint();
        scheduleLiveTimelineSync(320);
      });

      refreshCleanedHint();
      row.appendChild(timeRow);
      row.appendChild(textArea);
      row.appendChild(cleanedEl);
      list.appendChild(row);
    });
  }

  function updateShadowControlsEnabled() {
    var enabled = Boolean(state.settings.dropShadowEnabled);
    var shadowNodes = document.querySelectorAll(".shadow-ctrl");
    for (var i = 0; i < shadowNodes.length; i++) {
      if (enabled) {
        shadowNodes[i].classList.remove("is-disabled");
      } else {
        shadowNodes[i].classList.add("is-disabled");
      }
    }
  }

  function ensureFontOptionExists(fontName) {
    var sel = el("fontSelect");
    if (!sel || !fontName) return;
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === fontName) return;
    }
    var opt = document.createElement("option");
    opt.value = fontName;
    opt.textContent = fontName;
    sel.appendChild(opt);
  }

  function syncControlsFromState() {
    var s = state.settings;
    ensureFontOptionExists(s.fontFamily);
    if (window.VoxFontScanner && state.localFontMap[s.fontFamily]) {
      window.VoxFontScanner.ensureLocalFontCss(s.fontFamily, state.localFontMap[s.fontFamily]);
    }

    var map = {
      fontSelect: s.fontFamily,
      fontSizeRange: s.fontSize,
      wordsPerGroupRange: s.wordsPerGroup,
      textColorPicker: s.textColor,
      highlightColorPicker: s.highlightColor,
      baseTintPicker: s.baseTintColor,
      baseTintOpacityRange: s.baseTintOpacity || 0,
      strokeColorPicker: s.strokeColor,
      strokeWidthRange: s.strokeWidth,
      glowIntensityRange: s.glowIntensity,
      glowRadiusRange: s.glowRadius,
      glowSpreadRange: s.glowSpread,
      dropShadowToggle: s.dropShadowEnabled,
      shadowColorPicker: s.shadowColor,
      shadowAngleRange: s.shadowAngle,
      shadowDistanceRange: s.shadowDistance,
      shadowBlurRange: s.shadowBlur,
      shadowOpacityRange: s.shadowOpacity,
      animationStyleSelect: s.animationStyle,
      animationSpeedRange: s.animationSpeed,
      timingOffsetRange: s.timingOffset,
      positionSelect: s.position,
      alignmentSelect: s.alignment,
      maxLinesSelect: String(s.maxLines)
    };

    Object.keys(map).forEach(function (id) {
      var node = el(id);
      if (!node) return;
      if (node.type === "checkbox") {
        node.checked = Boolean(map[id]);
      } else {
        node.value = map[id];
      }
    });

    if (el("fontSizeVal")) el("fontSizeVal").textContent = s.fontSize + "px";
    if (el("wordsPerGroupVal")) el("wordsPerGroupVal").textContent = String(s.wordsPerGroup);
    if (el("baseTintOpacityVal")) el("baseTintOpacityVal").textContent = (s.baseTintOpacity || 0) + "%";
    if (el("strokeWidthVal")) el("strokeWidthVal").textContent = s.strokeWidth + "px";
    if (el("glowIntensityVal")) el("glowIntensityVal").textContent = s.glowIntensity + "%";
    if (el("glowRadiusVal")) el("glowRadiusVal").textContent = s.glowRadius + "px";
    if (el("glowSpreadVal")) el("glowSpreadVal").textContent = s.glowSpread + "%";
    if (el("shadowAngleVal")) el("shadowAngleVal").textContent = s.shadowAngle + "°";
    if (el("shadowDistanceVal")) el("shadowDistanceVal").textContent = s.shadowDistance + "px";
    if (el("shadowBlurVal")) el("shadowBlurVal").textContent = s.shadowBlur + "px";
    if (el("shadowOpacityVal")) el("shadowOpacityVal").textContent = s.shadowOpacity + "%";
    if (el("animationSpeedVal")) el("animationSpeedVal").textContent = Number(s.animationSpeed).toFixed(2) + "x";
    if (el("timingOffsetVal")) el("timingOffsetVal").textContent = (s.timingOffset >= 0 ? "+" : "") + Number(s.timingOffset).toFixed(2) + "s";

    updateShadowControlsEnabled();
  }

  function bindControl(id, settingKey, parser, labelId, suffix, onAfterUpdate) {
    var node = el(id);
    if (!node) return;
    var eventName = (node.tagName === "SELECT" || node.type === "checkbox") ? "change" : "input";
    node.addEventListener(eventName, function () {
      var val = node.type === "checkbox" ? node.checked : parser(node.value);
      state.settings[settingKey] = val;
      if (labelId && el(labelId)) {
        var formatted = settingKey === "animationSpeed"
          ? Number(val).toFixed(2)
          : settingKey === "timingOffset"
          ? ((val >= 0 ? "+" : "") + Number(val).toFixed(2))
          : String(val);
        el(labelId).textContent = formatted + (suffix || "");
      }
      if (typeof onAfterUpdate === "function") {
        onAfterUpdate(val);
      }
      scheduleLiveTimelineSync(eventName === "change" ? 60 : 240);
    });
  }

  function buildExtractionQueue(ctx) {
    if (ctx.mode === "selected_clips") {
      var clips = Array.isArray(ctx.selectedClips) && ctx.selectedClips.length > 0
        ? ctx.selectedClips
        : [{
            clipName: ctx.clipName || "Selected Clip",
            mediaPath: ctx.mediaPath,
            extractStartSeconds: ctx.sourceInSeconds || 0,
            extractDurationSeconds: ctx.durationSeconds || 10,
            timelineStartSeconds: ctx.timelineStartSeconds || 0
          }];
      return clips.map(function (c) {
        return {
          label: c.clipName || "Clip",
          mediaPath: c.mediaPath,
          startSec: Number(c.extractStartSeconds != null ? c.extractStartSeconds : c.sourceInSeconds) || 0,
          durationSec: Math.max(0.25, Number(c.extractDurationSeconds != null ? c.extractDurationSeconds : c.durationSeconds) || 10),
          timelineOffsetSec: Number(c.timelineStartSeconds) || 0
        };
      });
    }

    var audioSegs = Array.isArray(ctx.audioSegments) ? ctx.audioSegments : [];
    return audioSegs.map(function (seg) {
      return {
        label: seg.clipName || "Audio Segment",
        mediaPath: seg.mediaPath,
        startSec: Number(seg.extractStartSeconds != null ? seg.extractStartSeconds : seg.sourceInSeconds) || 0,
        durationSec: Math.max(0.25, Number(seg.extractDurationSeconds) || 10),
        timelineOffsetSec: Number(seg.timelineStartSeconds) || 0
      };
    });
  }

  function offsetSegmentList(list, offsetSec) {
    return (list || []).map(function (s, idx) {
      return {
        id: "raw-" + (idx + 1),
        start: Number(((Number(s.start) || 0) + offsetSec).toFixed(2)),
        end: Number(((Number(s.end) || 0.5) + offsetSec).toFixed(2)),
        speaker: s.speaker || "",
        text: String(s.text || ""),
        words: Array.isArray(s.words)
          ? s.words.map(function (w) {
              return {
                word: w.word,
                start: Number(((Number(w.start) || 0) + offsetSec).toFixed(3)),
                end: Number(((Number(w.end) || 0) + offsetSec).toFixed(3))
              };
            })
          : []
      };
    });
  }

  function parseSrtTimeToSeconds(tc) {
    var m = String(tc || "").trim().match(/^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
    if (!m) return NaN;
    var hh = parseInt(m[1], 10) || 0;
    var mm = parseInt(m[2], 10) || 0;
    var ss = parseInt(m[3], 10) || 0;
    var msStr = (m[4] + "00").slice(0, 3);
    var ms = parseInt(msStr, 10) || 0;
    return hh * 3600 + mm * 60 + ss + ms / 1000;
  }

  function parseSrtContent(rawText) {
    var normalized = String(rawText || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    if (!normalized) return [];
    var blocks = normalized.split(/\n{2,}/);
    var out = [];
    blocks.forEach(function (blk, idx) {
      var lines = blk.split("\n").map(function (l) { return l.trim(); }).filter(Boolean);
      if (lines.length < 2) return;
      var timeIdx = lines[0].indexOf("-->") !== -1 ? 0 : (lines[1].indexOf("-->") !== -1 ? 1 : -1);
      if (timeIdx === -1) return;
      var parts = lines[timeIdx].split("-->");
      var sSec = parseSrtTimeToSeconds(parts[0]);
      var eSec = parseSrtTimeToSeconds(parts[1]);
      var text = lines.slice(timeIdx + 1).join(" ").replace(/<[^>]+>/g, "").trim();
      if (!isNaN(sSec) && !isNaN(eSec) && text) {
        out.push({
          id: "raw-" + (idx + 1),
          start: Number(Math.max(0, sSec).toFixed(2)),
          end: Number(Math.max(sSec + 0.25, eSec).toFixed(2)),
          speaker: "",
          text: text,
          words: []
        });
      }
    });
    return out;
  }

  function importCaptionsFromContent(fileName, contentStr) {
    var lower = String(fileName || "").toLowerCase();
    var importedRaw = [];
    try {
      if (lower.slice(-5) === ".json" || contentStr.trim().charAt(0) === "{") {
        var parsed = JSON.parse(contentStr.replace(/^\uFEFF/, ""));
        if (parsed && parsed.settings && typeof parsed.settings === "object") {
          state.settings = Object.assign({}, state.settings, parsed.settings);
          syncControlsFromState();
        }
        if (parsed && parsed.language && LANG_META[parsed.language]) {
          switchLanguage(parsed.language);
        }
        var srcList = Array.isArray(parsed && parsed.segments) ? parsed.segments : (Array.isArray(parsed) ? parsed : []);
        importedRaw = cloneSegmentList(srcList);
      } else {
        importedRaw = parseSrtContent(contentStr);
      }
    } catch (err) {
      setStatus("Could not parse caption file: " + err.message, 0, true);
      return;
    }

    if (importedRaw.length === 0) {
      setStatus("No valid caption lines found in " + fileName + ".", 0, true);
      return;
    }

    state.rawSegments = importedRaw;
    state.hasTranscribed = true;
    rechunkSegments();
    renderTranscriptList();
    setStatus("Imported " + state.segments.length + " caption chunk(s) from " + fileName + ".", 100, false);
    if (state.hasTimelineCaptions) {
      scheduleLiveTimelineSync(80);
    }
  }

  function pickImportCaptionsFile() {
    if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function" && fs) {
      try {
        var dlg = window.cep.fs.showOpenDialogEx(false, false, "Import .SRT or .JSON Captions", "", ["srt", "json"]);
        if (dlg && dlg.err === 0 && dlg.data && dlg.data.length > 0 && dlg.data[0]) {
          var content = fs.readFileSync(dlg.data[0], "utf8");
          importCaptionsFromContent(path ? path.basename(dlg.data[0]) : dlg.data[0], content);
          return;
        }
        return;
      } catch (e) {}
    }
    if (el("importCaptionsInput")) {
      el("importCaptionsInput").click();
    }
  }

  async function processAudioExtractionQueue(queue, cfg, langName) {
    var cleanupQueue = [];
    try {
      var selectedModel = el("modelSelect") ? el("modelSelect").value : (cfg.model || window.VoxGeminiService.DEFAULT_MODEL);
      var allRawSegments = [];

      for (var i = 0; i < queue.length; i++) {
        if (activeAbortController && activeAbortController.signal.aborted) {
          throw new Error("Transcription cancelled by user.");
        }
        var item = queue[i];
        var stepBase = 15 + Math.round((i / queue.length) * 65);

        setStatus("Extracting 16kHz mono audio (" + (i + 1) + "/" + queue.length + "): " + item.label + "...", stepBase, false);
        var extractorResult = await window.VoxAudioExtractor.extractAudioOnly({
          mediaPath: item.mediaPath,
          startSec: item.startSec,
          durationSec: item.durationSec,
          extensionRoot: csInterface.getSystemPath(CSInterface.SystemPath.EXTENSION),
          signal: activeAbortController ? activeAbortController.signal : null
        });
        cleanupQueue.push(extractorResult.cleanup);

        setStatus("Transcribing " + langName + " speech (" + (i + 1) + "/" + queue.length + ")...", stepBase + 15, false);
        var segs = await window.VoxGeminiService.transcribeAudioFile({
          audioFilePath: extractorResult.audioFilePath,
          mimeType: extractorResult.mimeType,
          apiKey: cfg.geminiApiKey,
          model: selectedModel,
          language: state.language,
          wordsPerGroup: state.settings.wordsPerGroup,
          cleanFillers: state.cleanFillers,
          clipDurationSec: item.durationSec > 0 ? item.durationSec : undefined,
          signal: activeAbortController ? activeAbortController.signal : null
        });

        var rawBatch = Array.isArray(segs.rawSegments) && segs.rawSegments.length > 0
          ? segs.rawSegments
          : segs;
        allRawSegments = allRawSegments.concat(offsetSegmentList(rawBatch, item.timelineOffsetSec));
      }

      allRawSegments.sort(function (a, b) { return a.start - b.start; });
      state.rawSegments = allRawSegments;
      state.hasTranscribed = true;
      rechunkSegments();
      renderTranscriptList();

      if (window.__adobe_cep__) {
        state.hasTimelineCaptions = true;
        setStatus(
          "Transcribed " + state.segments.length + " " + langName + " chunks (" +
          state.settings.wordsPerGroup + "w/group). Syncing to Premiere Pro timeline...",
          88,
          false
        );
        syncAnimatedCaptionsToPremiere(true);
      } else {
        setStatus("Transcribed " + state.segments.length + " " + langName + " chunks.", 100, false);
      }
    } catch (err) {
      var isCancel = activeAbortController && activeAbortController.signal.aborted;
      setStatus(err.message || "Transcription failed.", 0, !isCancel);
    } finally {
      cleanupQueue.forEach(function (fn) {
        try { if (typeof fn === "function") fn(); } catch (e) {}
      });
      el("generateBtn").disabled = false;
      el("generateBtn").textContent = (LANG_META[state.language] && LANG_META[state.language].generateBtn) || "Generate Captions";
      el("cancelBtn").disabled = true;
      activeAbortController = null;
    }
  }

  async function runTranscription() {
    var cfg = window.VoxGeminiService.loadConfig();
    if (!cfg.geminiApiKey) {
      setStatus("Missing Gemini API Key. Click 'Change Key' first.", 0, true);
      el("apiKeyModal").classList.remove("hidden");
      return;
    }

    var langName = (LANG_META[state.language] && LANG_META[state.language].label) || "Sinhala";

    if (state.sourceMode === "local_file") {
      if (!state.localMediaPath) {
        setStatus("Choose a local video or audio file first.", 0, true);
        return;
      }
      var startVal = Math.max(0, parseFloat(el("localStartSecInput") ? el("localStartSecInput").value : 0) || 0);
      var durVal = Math.max(0, parseFloat(el("localDurSecInput") ? el("localDurSecInput").value : 0) || 0);
      activeAbortController = new AbortController();
      el("cancelBtn").disabled = false;
      el("generateBtn").disabled = true;
      await processAudioExtractionQueue(
        [{
          label: state.localMediaName || "Local File",
          mediaPath: state.localMediaPath,
          startSec: startVal,
          durationSec: durVal,
          timelineOffsetSec: 0
        }],
        cfg,
        langName
      );
      return;
    }

    activeAbortController = new AbortController();
    el("cancelBtn").disabled = false;
    el("generateBtn").disabled = true;
    setStatus("Reading active Premiere Pro timeline (" + state.sourceMode.replace(/_/g, " ") + ")...", 12, false);

    evalExtendScriptJson(
      "voxGetSequenceContext",
      'voxGetSequenceContext("' + escapeForExtendScriptString(state.sourceMode) + '")',
      async function (ctx) {
        if (!ctx || !ctx.ok) {
          el("generateBtn").disabled = false;
          el("generateBtn").textContent = (LANG_META[state.language] && LANG_META[state.language].generateBtn) || "Generate Captions";
          el("cancelBtn").disabled = true;
          activeAbortController = null;
          setStatus((ctx && ctx.error) || "Failed to read Premiere Pro timeline.", 0, true);
          inspectPremiereTarget(false, false);
          return;
        }

        inspectPremiereTarget(false, false);
        var queue = buildExtractionQueue(ctx);
        if (queue.length === 0) {
          el("generateBtn").disabled = false;
          el("generateBtn").textContent = (LANG_META[state.language] && LANG_META[state.language].generateBtn) || "Generate Captions";
          el("cancelBtn").disabled = true;
          activeAbortController = null;
          setStatus("No extractable audio clips found in the selected source.", 0, true);
          return;
        }

        await processAudioExtractionQueue(queue, cfg, langName);
      },
      true
    );
  }

  function saveExportFile(defaultFilename, contentStr, mimeType) {
    if (window.cep && window.cep.fs && typeof window.cep.fs.showSaveDialogEx === "function" && fs) {
      try {
        var ext = path ? path.extname(defaultFilename).replace(".", "") : "";
        var dlg = window.cep.fs.showSaveDialogEx("Save " + defaultFilename, "", [ext], defaultFilename);
        if (dlg && dlg.err === 0 && dlg.data) {
          fs.writeFileSync(dlg.data, contentStr, "utf8");
          setStatus("Saved: " + dlg.data, 100, false);
          return;
        }
        if (dlg && !dlg.data) {
          return;
        }
      } catch (e) {}
    }
    var blob = new Blob([contentStr], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = defaultFilename;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    setStatus("Exported " + defaultFilename, 100, false);
  }

  function applyCustomFont(customVal) {
    var input = el("customFontInput");
    var val = (typeof customVal === "string" ? customVal : (input ? input.value : "")).trim();
    if (!val) return;
    state.settings.fontFamily = val;
    ensureFontOptionExists(val);
    if (el("fontSelect")) el("fontSelect").value = val;
    if (window.VoxFontScanner && state.localFontMap[val]) {
      window.VoxFontScanner.ensureLocalFontCss(val, state.localFontMap[val]);
    }
    if (input && typeof customVal !== "string") input.value = "";
    setStatus("Applied font: " + val, 0, false);
    scheduleLiveTimelineSync(80);
  }

  function handleBrowseFontFile() {
    if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function" && window.VoxFontScanner) {
      try {
        var dlg = window.cep.fs.showOpenDialogEx(false, false, "Select Local Font (.ttf / .otf)", "", ["ttf", "otf", "ttc"]);
        if (dlg && dlg.err === 0 && dlg.data && dlg.data.length > 0) {
          var filePath = dlg.data[0];
          var family = window.VoxFontScanner.inspectFontFile(filePath);
          if (family) {
            state.localFontMap[family] = filePath;
            applyCustomFont(family);
            return;
          }
        }
      } catch (e) {}
    }
    if (el("fontFileInput")) {
      el("fontFileInput").click();
    }
  }

  function saveCurrentAsCustomPreset() {
    var input = el("newPresetNameInput");
    if (!input) return;
    var name = (input.value || "").trim();
    if (!name) return;

    var nextPreset = {
      id: "custom-" + Date.now(),
      name: name,
      createdAt: new Date().toISOString(),
      settings: Object.assign({}, state.settings)
    };
    state.customPresets = [nextPreset].concat(state.customPresets || []);
    state.selectedPresetId = nextPreset.id;
    window.VoxGeminiService.saveConfig({ customPresets: state.customPresets });
    input.value = "";
    renderPresetGrid();
    renderCustomPresets();
    setStatus("Saved custom preset: " + name, 0, false);
  }

  function setSelectedLocalMedia(filePath) {
    if (!filePath) return;
    var norm = normalizeLocalPath(filePath);
    state.localMediaPath = norm;
    state.localMediaName = path ? path.basename(norm) : norm;
    if (el("localFileNameText")) {
      el("localFileNameText").textContent = state.localMediaName;
      el("localFileNameText").title = norm;
    }
    inspectPremiereTarget(false, false);
    setStatus("Selected local media: " + state.localMediaName, 0, false);
  }

  function pickLocalMediaFile() {
    if (window.cep && window.cep.fs && typeof window.cep.fs.showOpenDialogEx === "function") {
      try {
        var dlg = window.cep.fs.showOpenDialogEx(
          false,
          false,
          "Choose Video or Audio File",
          "",
          ["mp4", "mov", "mkv", "avi", "m4v", "mp3", "wav", "m4a", "aac", "flac"]
        );
        if (dlg && dlg.err === 0 && dlg.data && dlg.data.length > 0 && dlg.data[0]) {
          setSelectedLocalMedia(dlg.data[0]);
          return;
        }
        if (dlg && dlg.err === 0) return;
      } catch (e) {}
    }
    if (el("localFileInput")) {
      el("localFileInput").click();
    }
  }

  function switchSourceMode(nextMode) {
    state.sourceMode = nextMode;
    el("sourceSelectedBtn").classList.toggle("active", nextMode === "selected_clips");
    el("sourceSequenceBtn").classList.toggle("active", nextMode === "selected_sequence");
    el("sourceInOutBtn").classList.toggle("active", nextMode === "in_out_range");
    if (el("sourceLocalFileBtn")) {
      el("sourceLocalFileBtn").classList.toggle("active", nextMode === "local_file");
    }
    if (el("localFilePanel")) {
      el("localFilePanel").classList.toggle("hidden", nextMode !== "local_file");
    }
    inspectPremiereTarget(true);
  }

  function init() {
    var cfg = window.VoxGeminiService.loadConfig();
    state.customPresets = Array.isArray(cfg.customPresets) ? cfg.customPresets : [];
    if (cfg.defaultFont) {
      state.settings.fontFamily = cfg.defaultFont;
    }
    if (cfg.defaultLanguage && LANG_META[cfg.defaultLanguage]) {
      state.language = cfg.defaultLanguage;
    }

    updateApiBadge();
    populateLocalPcFonts(false);
    renderPresetGrid();
    renderCustomPresets();
    syncControlsFromState();
    switchLanguage(state.language);
    updatePreviewScrubBounds();
    renderLivePreviewAt(state.previewTimeSec);

    el("langSinhalaBtn").addEventListener("click", function () { switchLanguage("si"); });
    el("langEnglishBtn").addEventListener("click", function () { switchLanguage("en"); });
    el("langTamilBtn").addEventListener("click", function () { switchLanguage("ta"); });

    el("sourceSelectedBtn").addEventListener("click", function () { switchSourceMode("selected_clips"); });
    el("sourceSequenceBtn").addEventListener("click", function () { switchSourceMode("selected_sequence"); });
    el("sourceInOutBtn").addEventListener("click", function () { switchSourceMode("in_out_range"); });
    if (el("sourceLocalFileBtn")) {
      el("sourceLocalFileBtn").addEventListener("click", function () { switchSourceMode("local_file"); });
    }
    if (el("chooseLocalFileBtn")) {
      el("chooseLocalFileBtn").addEventListener("click", pickLocalMediaFile);
    }
    if (el("localFileInput")) {
      el("localFileInput").addEventListener("change", function (e) {
        var file = e.target.files && e.target.files[0];
        if (file && file.path) {
          setSelectedLocalMedia(file.path);
        }
        e.target.value = "";
      });
    }
    if (el("previewPlayBtn")) {
      el("previewPlayBtn").addEventListener("click", togglePreviewPlayback);
    }
    if (el("previewScrubRange")) {
      el("previewScrubRange").addEventListener("input", function (e) {
        if (state.previewPlaying) stopPreviewPlayback();
        renderLivePreviewAt(parseFloat(e.target.value) || 0);
      });
    }
    if (el("previewAspectSelect")) {
      el("previewAspectSelect").addEventListener("change", function (e) {
        applyPreviewAspect(e.target.value);
      });
    }
    el("refreshPremiereBtn").addEventListener("click", function () { inspectPremiereTarget(true, true); });
    if (el("copyBridgeDiagBtn")) {
      el("copyBridgeDiagBtn").addEventListener("click", function () {
        var text = bridgeState.fullReport || (el("premiereTargetText") ? el("premiereTargetText").textContent : "") || "";
        if (!text) return;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          navigator.clipboard.writeText(text).then(function () {
            setStatus("Copied Premiere CEP bridge diagnostics to clipboard.", 0, false);
          }, function () {
            setStatus(text, 0, false);
          });
        } else {
          var ta = document.createElement("textarea");
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          try { document.execCommand("copy"); } catch (eCp) {}
          document.body.removeChild(ta);
          setStatus("Copied Premiere CEP bridge diagnostics to clipboard.", 0, false);
        }
      });
    }

    if (el("scanFontsBtn")) {
      el("scanFontsBtn").addEventListener("click", function () { populateLocalPcFonts(true); });
    }
    if (el("browseFontFileBtn")) {
      el("browseFontFileBtn").addEventListener("click", handleBrowseFontFile);
    }
    if (el("fontFileInput")) {
      el("fontFileInput").addEventListener("change", function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        if (file.path && window.VoxFontScanner) {
          var family = window.VoxFontScanner.inspectFontFile(file.path);
          if (family) {
            state.localFontMap[family] = file.path;
            applyCustomFont(family);
          }
        } else {
          var fallbackName = file.name.replace(/\.(ttf|otf|ttc|woff|woff2)$/i, "");
          applyCustomFont(fallbackName);
        }
        e.target.value = "";
      });
    }

    if (el("modelSelect")) {
      el("modelSelect").addEventListener("change", function (e) {
        var norm = window.VoxGeminiService.normalizeModelId(e.target.value);
        window.VoxGeminiService.saveConfig({ model: norm });
        setStatus("Gemini model switched to: " + norm, 0, false);
      });
    }
    if (el("addModelBtn")) {
      el("addModelBtn").addEventListener("click", handleAddCustomModel);
    }
    if (el("customModelInput")) {
      el("customModelInput").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          handleAddCustomModel();
        }
      });
    }

    el("generateBtn").addEventListener("click", runTranscription);
    el("cancelBtn").addEventListener("click", function () {
      if (activeAbortController) activeAbortController.abort();
    });

    el("changeKeyBtn").addEventListener("click", function () {
      var latest = window.VoxGeminiService.loadConfig();
      el("apiKeyInput").value = latest.geminiApiKey || "";
      el("apiKeyModal").classList.remove("hidden");
    });

    el("closeKeyModalBtn").addEventListener("click", function () {
      el("apiKeyModal").classList.add("hidden");
    });

    el("saveKeyBtn").addEventListener("click", function () {
      var key = el("apiKeyInput").value.trim();
      window.VoxGeminiService.saveConfig({ geminiApiKey: key });
      updateApiBadge();
      el("apiKeyModal").classList.add("hidden");
      setStatus("Gemini API key saved to config.json.", 100, false);
    });

    el("testConnectionBtn").addEventListener("click", async function () {
      var latest = window.VoxGeminiService.loadConfig();
      var model = el("modelSelect") ? el("modelSelect").value : latest.model;
      setStatus("Testing Gemini API & Premiere Pro bridge...", 50, false);
      inspectPremiereTarget(false);
      try {
        var res = await window.VoxGeminiService.testConnection(latest.geminiApiKey, model);
        setStatus("Gemini Connection OK (" + res.model + ").", 100, false);
        updateApiBadge();
      } catch (err) {
        setStatus("Connection failed: " + err.message, 0, true);
      }
    });

    el("fillerCleanupToggle").addEventListener("change", function (e) {
      state.cleanFillers = e.target.checked;
      rechunkSegments();
      renderTranscriptList();
      scheduleLiveTimelineSync(80);
    });

    if (el("liveTimelineSyncToggle")) {
      el("liveTimelineSyncToggle").checked = state.liveTimelineSync;
      el("liveTimelineSyncToggle").addEventListener("change", function (e) {
        state.liveTimelineSync = Boolean(e.target.checked);
        setStatus(
          state.liveTimelineSync
            ? "Live Program Monitor sync enabled."
            : "Live Program Monitor sync paused — click 'Rebuild Timeline Captions' to push edits.",
          0,
          false
        );
        if (state.liveTimelineSync && state.hasTimelineCaptions) {
          syncAnimatedCaptionsToPremiere(false);
        }
      });
    }

    if (el("syncSrtTrackToggle")) {
      el("syncSrtTrackToggle").checked = state.syncSrtTrack;
      el("syncSrtTrackToggle").addEventListener("change", function (e) {
        state.syncSrtTrack = Boolean(e.target.checked);
      });
    }

    el("addLineBtn").addEventListener("click", function () {
      var meta = LANG_META[state.language] || LANG_META.si;
      var lastEnd = state.segments.length > 0 ? state.segments[state.segments.length - 1].end : 0;
      state.rawSegments.push({
        id: "raw-" + Date.now(),
        start: Number((lastEnd + 0.15).toFixed(2)),
        end: Number((lastEnd + 2.4).toFixed(2)),
        speaker: meta.defaultSpeaker,
        text: meta.defaultLine,
        words: []
      });
      rechunkSegments();
      renderTranscriptList();
      scheduleLiveTimelineSync(120);
    });

    if (el("importCaptionsBtn")) {
      el("importCaptionsBtn").addEventListener("click", pickImportCaptionsFile);
    }
    if (el("importCaptionsInput")) {
      el("importCaptionsInput").addEventListener("change", function (e) {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        if (file.path && fs) {
          try {
            importCaptionsFromContent(file.name, fs.readFileSync(file.path, "utf8"));
          } catch (err) {
            setStatus("Failed to read file: " + err.message, 0, true);
          }
        } else {
          var reader = new FileReader();
          reader.onload = function () {
            importCaptionsFromContent(file.name, String(reader.result || ""));
          };
          reader.readAsText(file, "utf8");
        }
        e.target.value = "";
      });
    }

    el("exportSrtBtn").addEventListener("click", function () {
      saveExportFile("VoXSinhala_captions.srt", "\uFEFF" + buildSrtContent(), "text/plain;charset=utf-8");
    });

    el("exportJsonBtn").addEventListener("click", function () {
      var payload = JSON.stringify({ language: state.language, preset: state.selectedPresetId, settings: state.settings, segments: state.segments }, null, 2);
      saveExportFile("VoXSinhala_backup.json", payload, "application/json;charset=utf-8");
    });

    if (el("clearTimelineBtn")) {
      el("clearTimelineBtn").addEventListener("click", clearAnimatedCaptionsFromPremiere);
    }

    el("applyTimelineBtn").addEventListener("click", function () {
      if (window.__adobe_cep__) {
        state.hasTimelineCaptions = true;
      }
      syncAnimatedCaptionsToPremiere(true);
    });

    if (el("applyCustomFontBtn")) {
      el("applyCustomFontBtn").addEventListener("click", function () { applyCustomFont(); });
    }
    if (el("customFontInput")) {
      el("customFontInput").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          applyCustomFont();
        }
      });
    }

    if (el("saveCustomPresetBtn")) {
      el("saveCustomPresetBtn").addEventListener("click", saveCurrentAsCustomPreset);
    }
    if (el("newPresetNameInput")) {
      el("newPresetNameInput").addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          saveCurrentAsCustomPreset();
        }
      });
    }

    bindControl("fontSelect", "fontFamily", String, null, null, function (val) {
      if (window.VoxFontScanner && state.localFontMap[val]) {
        window.VoxFontScanner.ensureLocalFontCss(val, state.localFontMap[val]);
      }
    });
    bindControl("fontSizeRange", "fontSize", Number, "fontSizeVal", "px");
    bindControl("wordsPerGroupRange", "wordsPerGroup", Number, "wordsPerGroupVal", "", function () {
      rechunkSegments();
      renderTranscriptList();
    });
    bindControl("textColorPicker", "textColor", String);
    bindControl("highlightColorPicker", "highlightColor", String);
    bindControl("baseTintPicker", "baseTintColor", String);
    bindControl("baseTintOpacityRange", "baseTintOpacity", Number, "baseTintOpacityVal", "%");
    bindControl("strokeColorPicker", "strokeColor", String);
    bindControl("strokeWidthRange", "strokeWidth", Number, "strokeWidthVal", "px");
    bindControl("glowIntensityRange", "glowIntensity", Number, "glowIntensityVal", "%");
    bindControl("glowRadiusRange", "glowRadius", Number, "glowRadiusVal", "px");
    bindControl("glowSpreadRange", "glowSpread", Number, "glowSpreadVal", "%");
    bindControl("dropShadowToggle", "dropShadowEnabled", Boolean, null, null, updateShadowControlsEnabled);
    bindControl("shadowColorPicker", "shadowColor", String);
    bindControl("shadowAngleRange", "shadowAngle", Number, "shadowAngleVal", "°");
    bindControl("shadowDistanceRange", "shadowDistance", Number, "shadowDistanceVal", "px");
    bindControl("shadowBlurRange", "shadowBlur", Number, "shadowBlurVal", "px");
    bindControl("shadowOpacityRange", "shadowOpacity", Number, "shadowOpacityVal", "%");
    bindControl("animationStyleSelect", "animationStyle", String);
    bindControl("animationSpeedRange", "animationSpeed", Number, "animationSpeedVal", "x");
    bindControl("timingOffsetRange", "timingOffset", Number, "timingOffsetVal", "s");
    bindControl("positionSelect", "position", String);
    bindControl("alignmentSelect", "alignment", String);
    bindControl("maxLinesSelect", "maxLines", Number);

    // Give Premiere Pro CEP PlugPlug host brief moment after DOMContentLoaded before initial probe
    setTimeout(function () {
      inspectPremiereTarget(false, false);
    }, 650);
    window.addEventListener("focus", function () {
      inspectPremiereTarget(false, false);
    });
    window.addEventListener("vox-font-loaded", function () {
      renderLivePreviewAt(state.previewTimeSec);
    });
    csInterface.addEventListener("com.adobe.csxs.events.SequenceSelectionChanged", function () {
      inspectPremiereTarget(false, false);
    });
    csInterface.addEventListener("com.adobe.csxs.events.SequenceChanged", function () {
      inspectPremiereTarget(false, false);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
