/**
 * VoXසිංහල by kxcore — Gemini Sinhala Speech-to-Text Service (CEP Node.js)
 * Reads user API key from %APPDATA%\VoXSinhala_by_kxcore\config.json,
 * tests connection, and transcribes lightweight mono audio to timed Sinhala Unicode segments.
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var https = typeof require === "function" ? require("https") : null;
  var os = typeof require === "function" ? require("os") : null;

  // ============================================================================
  // CENTRAL MODEL CONFIG — Add or reorder Gemini models here in one place.
  // Any custom model IDs added in the UI are also saved to config.json.
  // ============================================================================
  var DEFAULT_MODEL = "gemini-3.5-flash-lite";

  var AVAILABLE_MODELS = [
    { id: "gemini-3.5-flash-lite", label: "gemini-3.5-flash-lite (Fast Recommended)" },
    { id: "gemini-4-hydrogen", label: "gemini-4-hydrogen (Gemini 4 Flash)" },
    { id: "gemini-3.5-transcribe", label: "gemini-3.5-transcribe (Speech Model)" },
    { id: "gemini-4-neon", label: "gemini-4-neon (Pro Accuracy)" }
  ];

  var DEPRECATED_MODEL_FALLBACKS = {
    "gemini-2.5-flash": "gemini-3.5-flash-lite",
    "gemini-2.5-pro": "gemini-4-neon",
    "gemini-2.0-flash": "gemini-3.5-flash-lite",
    "gemini-2.0-pro": "gemini-4-neon",
    "gemini-2.0-flash-thinking": "gemini-3.5-flash-lite",
    "gemini-1.5-flash": "gemini-3.5-flash-lite",
    "gemini-1.5-pro": "gemini-4-neon",
    "gemini-pro": "gemini-3.5-flash-lite"
  };

  /**
   * Normalizes model IDs so inputs like "models/gemini-3.5-flash-lite",
   * "gemini-3.5-flash-lite:generateContent", or legacy IDs work cleanly.
   */
  function normalizeModelId(rawModel) {
    if (!rawModel || typeof rawModel !== "string") return DEFAULT_MODEL;
    var cleaned = rawModel.trim().replace(/^models\//i, "");
    cleaned = cleaned.split(/[?:]/)[0].trim();
    if (!cleaned) return DEFAULT_MODEL;
    var lower = cleaned.toLowerCase();
    if (DEPRECATED_MODEL_FALLBACKS[lower]) {
      return DEPRECATED_MODEL_FALLBACKS[lower];
    }
    return cleaned;
  }

  function getConfigDir() {
    if (!os || !path) return "";
    var appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, "VoXSinhala_by_kxcore");
  }

  function getConfigPath() {
    if (!path) return "";
    return path.join(getConfigDir(), "config.json");
  }

  function loadConfig() {
    var fallback = {
      geminiApiKey: "",
      model: DEFAULT_MODEL,
      customModels: [],
      defaultFont: "Nirmala UI",
      defaultLanguage: "si",
      customPresets: []
    };
    if (!fs) return fallback;
    try {
      var cfgPath = getConfigPath();
      if (fs.existsSync(cfgPath)) {
        var raw = fs.readFileSync(cfgPath, "utf8");
        var parsed = JSON.parse(raw);
        var merged = Object.assign(fallback, parsed);
        merged.model = normalizeModelId(merged.model);
        merged.customModels = Array.isArray(merged.customModels)
          ? merged.customModels.map(normalizeModelId).filter(Boolean)
          : [];
        return merged;
      }
    } catch (err) {
      // Ignore corrupt config and return safe defaults
    }
    return fallback;
  }

  function saveConfig(nextConfig) {
    if (!fs) return false;
    var dir = getConfigDir();
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    var current = loadConfig();
    var merged = Object.assign(current, nextConfig);
    if (typeof merged.model === "string") {
      merged.model = normalizeModelId(merged.model);
    }
    if (Array.isArray(merged.customModels)) {
      merged.customModels = merged.customModels.map(normalizeModelId).filter(Boolean);
    }
    fs.writeFileSync(getConfigPath(), JSON.stringify(merged, null, 2), "utf8");
    return true;
  }

  function getAllModels() {
    var cfg = loadConfig();
    var seen = {};
    var list = [];

    AVAILABLE_MODELS.forEach(function (m) {
      var id = normalizeModelId(m.id);
      if (!seen[id]) {
        seen[id] = true;
        list.push({ id: id, label: m.label || id, custom: false });
      }
    });

    (cfg.customModels || []).forEach(function (rawId) {
      var id = normalizeModelId(rawId);
      if (id && !seen[id]) {
        seen[id] = true;
        list.push({ id: id, label: id + " (Custom)", custom: true });
      }
    });

    if (cfg.model && !seen[cfg.model]) {
      seen[cfg.model] = true;
      list.push({ id: cfg.model, label: cfg.model + " (Custom)", custom: true });
    }

    return list;
  }

  function addCustomModel(rawModel) {
    var id = normalizeModelId(rawModel);
    if (!id) return null;
    var cfg = loadConfig();
    var customList = Array.isArray(cfg.customModels) ? cfg.customModels.slice() : [];
    var isBuiltIn = AVAILABLE_MODELS.some(function (m) { return m.id === id; });
    if (!isBuiltIn && customList.indexOf(id) === -1) {
      customList.push(id);
    }
    saveConfig({ customModels: customList, model: id });
    return id;
  }

  /**
   * Removes hesitation fillers for Sinhala, English, or Tamil and normalizes punctuation/spacing.
   */
  function cleanFillerWords(text, language) {
    if (!text) return "";
    var out = text;
    if (language === "en") {
      out = out.replace(/(^|\s)(um+|uh+|uhh+|erm+|er+|ah+|hmm+)(\.{2,}|…|,|\s|$)/gi, " ");
    } else if (language === "ta") {
      out = out.replace(/(^|\s)(ஆ+|ம்+|உம்+|அஹ்+|ஏ+)(\.{2,}|…|\s|$)/g, " ");
    } else {
      out = out.replace(/(^|\s)(ආ+|ම්+|හ්ම්+|ඒ+|ඌ+|අහ්+)(\.{2,}|…|\s|$)/g, " ");
    }
    return out
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.\?!;:])/g, "$1")
      .trim();
  }

  function cleanSinhalaFillerWords(text) {
    return cleanFillerWords(text, "si");
  }

  function httpsPostJson(urlString, bodyObj, signal) {
    return new Promise(function (resolve, reject) {
      if (!https) {
        return reject(new Error("Node.js https module is unavailable. Ensure --enable-nodejs is set in manifest.xml."));
      }
      var url = new URL(urlString);
      var payload = JSON.stringify(bodyObj);

      var req = https.request(
        {
          hostname: url.hostname,
          path: url.pathname + url.search,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(payload)
          }
        },
        function (res) {
          var chunks = [];
          res.on("data", function (d) { chunks.push(d); });
          res.on("end", function () {
            var raw = Buffer.concat(chunks).toString("utf8");
            try {
              var parsed = JSON.parse(raw);
              if (res.statusCode >= 400) {
                var msg = (parsed && parsed.error && parsed.error.message) ? parsed.error.message : ("HTTP " + res.statusCode);
                return reject(new Error(msg));
              }
              resolve(parsed);
            } catch (parseErr) {
              reject(new Error("Invalid JSON from Gemini API: " + raw.slice(0, 200)));
            }
          });
        }
      );

      req.on("error", function (err) {
        reject(err);
      });

      if (signal) {
        if (signal.aborted) {
          req.destroy();
          return reject(new Error("Transcription cancelled by user."));
        }
        signal.addEventListener("abort", function () {
          req.destroy();
          reject(new Error("Transcription cancelled by user."));
        });
      }

      req.write(payload);
      req.end();
    });
  }

  /**
   * Fast key verification against Gemini API.
   */
  async function testConnection(apiKey, model) {
    if (!apiKey || !apiKey.trim()) {
      throw new Error("Missing Gemini API key.");
    }
    var targetModel = normalizeModelId(model);
    var endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(targetModel) + ":generateContent?key=" + encodeURIComponent(apiKey.trim());

    var response = await httpsPostJson(endpoint, {
      contents: [{ parts: [{ text: "Reply with OK only." }] }],
      generationConfig: { maxOutputTokens: 8 }
    });

    var text = response && response.candidates && response.candidates[0] &&
      response.candidates[0].content && response.candidates[0].content.parts &&
      response.candidates[0].content.parts[0] && response.candidates[0].content.parts[0].text;

    return { ok: true, model: targetModel, reply: (text || "OK").trim() };
  }

  function splitPlainTextToSegments(rawText, wordsPerGroup, language, cleanFillers) {
    var cleaned = cleanFillers ? cleanFillerWords(rawText, language) : (rawText || "").trim();
    var tokens = cleaned.split(/\s+/).filter(Boolean);
    var groupSize = Math.max(2, Math.min(6, Number(wordsPerGroup) || 3));
    var defaultSpeaker = language === "en" ? "Speaker 1" : language === "ta" ? "பேச்சாளர் 1" : "කථික 1";
    var segments = [];
    for (var i = 0; i < tokens.length; i += groupSize) {
      var slice = tokens.slice(i, i + groupSize);
      var idx = Math.floor(i / groupSize);
      var start = Number((idx * 2.2).toFixed(2));
      var end = Number((start + Math.max(1.2, slice.length * 0.55)).toFixed(2));
      segments.push({
        id: "seg-" + (idx + 1),
        start: start,
        end: end,
        speaker: defaultSpeaker,
        text: slice.join(" "),
        words: slice.map(function (w, wi) {
          return {
            word: w,
            start: Number((start + wi * 0.45).toFixed(2)),
            end: Number((start + (wi + 1) * 0.45).toFixed(2))
          };
        })
      });
    }
    return segments;
  }

  /**
   * Transcribes a lightweight mono audio file into structured Unicode caption segments.
   */
  async function transcribeAudioFile(options) {
    var audioFilePath = options.audioFilePath;
    var mimeType = options.mimeType || "audio/mp3";
    var apiKey = options.apiKey;
    var model = normalizeModelId(options.model);
    var language = options.language || "si";
    var wordsPerGroup = options.wordsPerGroup || 4;
    var cleanFillers = Boolean(options.cleanFillers);
    var signal = options.signal;

    if (!apiKey || !apiKey.trim()) {
      throw new Error("Gemini API key is missing. Click 'Change Key' to configure it.");
    }
    if (!fs || !fs.existsSync(audioFilePath)) {
      throw new Error("Extracted audio file not found: " + audioFilePath);
    }

    var base64Audio = fs.readFileSync(audioFilePath).toString("base64");
    var endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(apiKey.trim());

    var langInstruction = language === "en"
      ? "Transcribe the spoken English audio accurately into clean, properly punctuated English captions."
      : language === "ta"
      ? "Transcribe the spoken Tamil audio accurately into clean Tamil Unicode script (தமிழ் யூனிகோட்) with natural punctuation."
      : "Transcribe the spoken Sinhala audio accurately into clean Sinhala Unicode script (සිංහල යුනිකෝඩ්) with natural punctuation.";

    var isSpeechOnlyModel = model === "gemini-3.5-transcribe";

    var prompt = isSpeechOnlyModel
      ? langInstruction
      : [
          "You are an expert multilingual broadcast captioner and speech-to-text engine.",
          langInstruction,
          "Break the transcript into natural video subtitle segments of roughly " + wordsPerGroup + " words per segment.",
          "Include accurate start and end timestamps in seconds (e.g., 0.45, 2.80), natural punctuation,",
          "and word-level timings inside each segment's `words` array so Karaoke/Pop/Box animations sync smoothly.",
          "Return ONLY valid JSON matching the requested schema."
        ].join(" ");

    var body = {
      contents: [
        {
          parts: [
            {
              inlineData: {
                mimeType: mimeType,
                data: base64Audio
              }
            },
            { text: prompt }
          ]
        }
      ]
    };

    if (!isSpeechOnlyModel) {
      body.generationConfig = {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            segments: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  start: { type: "NUMBER" },
                  end: { type: "NUMBER" },
                  speaker: { type: "STRING" },
                  text: { type: "STRING" },
                  words: {
                    type: "ARRAY",
                    items: {
                      type: "OBJECT",
                      properties: {
                        word: { type: "STRING" },
                        start: { type: "NUMBER" },
                        end: { type: "NUMBER" }
                      },
                      required: ["word", "start", "end"]
                    }
                  }
                },
                required: ["start", "end", "text"]
              }
            }
          },
          required: ["segments"]
        }
      };
    }

    var json = await httpsPostJson(endpoint, body, signal);
    var textOut = json && json.candidates && json.candidates[0] &&
      json.candidates[0].content && json.candidates[0].content.parts &&
      json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text;

    if (!textOut) {
      throw new Error("Gemini returned an empty transcription payload.");
    }

    if (isSpeechOnlyModel) {
      return splitPlainTextToSegments(textOut, wordsPerGroup, language, cleanFillers);
    }

    var parsed;
    try {
      var trimmed = textOut.replace(/^```json\s*/i, "").replace(/\s*```$/i, "").trim();
      parsed = JSON.parse(trimmed);
    } catch (jsonErr) {
      return splitPlainTextToSegments(textOut, wordsPerGroup, language, cleanFillers);
    }

    var segments = Array.isArray(parsed.segments) ? parsed.segments : [];

    return segments.map(function (seg, idx) {
      var cleanedText = cleanFillers ? cleanFillerWords(seg.text, language) : (seg.text || "").trim();
      return {
        id: "seg-" + (idx + 1),
        start: Math.max(0, Number(seg.start) || 0),
        end: Math.max(Number(seg.start) + 0.3, Number(seg.end) || 0.5),
        speaker: seg.speaker || "",
        text: cleanedText,
        words: Array.isArray(seg.words) ? seg.words : []
      };
    }).filter(function (s) { return s.text.length > 0; });
  }

  window.VoxGeminiService = {
    DEFAULT_MODEL: DEFAULT_MODEL,
    AVAILABLE_MODELS: AVAILABLE_MODELS,
    normalizeModelId: normalizeModelId,
    getAllModels: getAllModels,
    addCustomModel: addCustomModel,
    getConfigPath: getConfigPath,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    cleanFillerWords: cleanFillerWords,
    cleanSinhalaFillerWords: cleanSinhalaFillerWords,
    testConnection: testConnection,
    transcribeAudioFile: transcribeAudioFile
  };
})();
