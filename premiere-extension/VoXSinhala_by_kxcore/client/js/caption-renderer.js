/**
 * VoXසිංහල by kxcore — Native Canvas Caption Frame Renderer (CEP Chromium + Node.js)
 * Renders sequence-matched transparent RGBA PNG caption overlays using the exact
 * installed Windows PC / .ttf/.otf font, Sinhala/Tamil/English complex-script shaping,
 * stroke, outer glow, drop shadow, rounded base tint box, and word-level states
 * (Karaoke Glow, Box Highlight, Neon Edge, Typewriter, Emphasis Zoom).
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;

  function hexToRgba(hex, opacityPercent) {
    var clean = String(hex || "#000000").replace("#", "");
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    var r = parseInt(clean.slice(0, 2), 16) || 0;
    var g = parseInt(clean.slice(2, 4), 16) || 0;
    var b = parseInt(clean.slice(4, 6), 16) || 0;
    var a = Math.max(0, Math.min(100, Number(opacityPercent) || 0)) / 100;
    return "rgba(" + r + "," + g + "," + b + "," + a.toFixed(3) + ")";
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function getRenderSessionRoot() {
    if (!path || !os) return "";
    return path.join(os.tmpdir(), "VoXSinhala_by_kxcore", "renders");
  }

  function pruneOldBatches(rootDir, keepBatchName) {
    if (!fs || !path || !rootDir) return;
    try {
      if (!fs.existsSync(rootDir)) return;
      var entries = fs.readdirSync(rootDir);
      entries.forEach(function (name) {
        if (name === keepBatchName) return;
        var full = path.join(rootDir, name);
        try {
          fs.rmSync(full, { recursive: true, force: true });
        } catch (e) {
          // Windows may still lock an active Premiere frame briefly; ignore safely
        }
      });
    } catch (e) {}
  }

  function buildWordListForSegment(seg, cleanFillers, language) {
    var rawText = String(seg.text || "").trim();
    var text = cleanFillers && window.VoxGeminiService
      ? window.VoxGeminiService.cleanFillerWords(rawText, language)
      : rawText;
    var tokens = text.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return [];

    var start = Math.max(0, Number(seg.start) || 0);
    var end = Math.max(start + 0.25, Number(seg.end) || start + 1.0);
    var srcWords = Array.isArray(seg.words) ? seg.words : [];

    if (srcWords.length === tokens.length) {
      var prev = start;
      return tokens.map(function (tok, idx) {
        var ws = Math.max(prev, Number(srcWords[idx].start) || prev);
        var we = idx === tokens.length - 1
          ? Math.max(ws + 0.08, end)
          : Math.max(ws + 0.08, Math.min(end, Number(srcWords[idx].end) || (ws + 0.35)));
        prev = we;
        return { word: tok, start: ws, end: we };
      });
    }

    var totalDur = end - start;
    var weights = tokens.map(function (t) { return Math.max(1, t.length) + 1.5; });
    var weightSum = weights.reduce(function (a, b) { return a + b; }, 0) || 1;
    var cursor = start;
    return tokens.map(function (tok, idx) {
      var share = (weights[idx] / weightSum) * totalDur;
      var ws = cursor;
      cursor = idx === tokens.length - 1 ? end : Math.min(end, cursor + share);
      return { word: tok, start: ws, end: Math.max(ws + 0.08, cursor) };
    });
  }

  function layoutWordLines(ctx, words, maxWidth, maxLines) {
    if (maxLines <= 1 || words.length <= 1) {
      return [words];
    }
    var spaceW = ctx.measureText(" ").width;
    var lines = [[]];
    var lineW = 0;

    for (var i = 0; i < words.length; i++) {
      var wObj = words[i];
      var wWidth = ctx.measureText(wObj.word).width;
      var needed = lines[lines.length - 1].length > 0 ? (spaceW + wWidth) : wWidth;
      if (lines[lines.length - 1].length > 0 && (lineW + needed) > maxWidth && lines.length < maxLines) {
        lines.push([wObj]);
        lineW = wWidth;
      } else {
        lines[lines.length - 1].push(wObj);
        lineW += needed;
      }
    }

    // Balance 2 lines cleanly if all words fit on 1 line only when user chose 2 lines & > 3 words?
    // Keep natural wrap unless overflow, so 2-3 short words stay crisp on 1 line.
    return lines;
  }

  function renderFrameToPngFile(canvas, ctx, frameOpts, outFilePath) {
    var W = canvas.width;
    var H = canvas.height;
    var scale = H / 1080;
    var s = frameOpts.settings;
    var words = frameOpts.words;
    var activeWordIdx = frameOpts.activeWordIdx;
    var visibleCount = frameOpts.visibleCount;
    var isBoxHighlight = frameOpts.isBoxHighlight;
    var isEmphasisZoom = frameOpts.isEmphasisZoom;

    ctx.clearRect(0, 0, W, H);

    var drawWords = typeof visibleCount === "number" ? words.slice(0, visibleCount) : words;
    if (drawWords.length === 0) {
      return false;
    }

    var fontSizePx = Math.max(16, Math.round((Number(s.fontSize) || 44) * scale * 1.35));
    var fontStack = "'" + String(s.fontFamily || "Nirmala UI").replace(/'/g, "\\'") +
      "', 'Noto Sans Sinhala', 'Noto Sans Tamil', 'Nirmala UI', sans-serif";
    ctx.font = "700 " + fontSizePx + "px " + fontStack;
    ctx.textBaseline = "middle";

    var maxTextW = W * 0.84;
    var lines = layoutWordLines(ctx, drawWords, maxTextW, Number(s.maxLines) || 2);
    var lineHeight = Math.round(fontSizePx * 1.28);
    var spaceW = ctx.measureText(" ").width;

    // Measure block bounds for Base Tint background
    var lineMetrics = lines.map(function (lineWords) {
      var width = 0;
      var items = lineWords.map(function (wObj, wi) {
        var ww = ctx.measureText(wObj.word).width;
        var item = {
          wordObj: wObj,
          width: ww,
          offsetX: width
        };
        width += ww + (wi < lineWords.length - 1 ? spaceW : 0);
        return item;
      });
      return { items: items, width: width };
    });

    var maxLineWidth = lineMetrics.reduce(function (m, lm) { return Math.max(m, lm.width); }, 0);
    var blockH = lines.length * lineHeight;

    var anchorYRatio = s.position === "top" ? 0.14 : s.position === "center" ? 0.50 : 0.84;
    var blockCenterY = H * anchorYRatio;
    var topY = blockCenterY - blockH / 2;

    var padX = Math.round(24 * scale);
    var padY = Math.round(14 * scale);

    var alignXCenter = s.alignment === "left"
      ? Math.max(W * 0.08 + maxLineWidth / 2, padX + 20 * scale + maxLineWidth / 2)
      : s.alignment === "right"
      ? Math.min(W * 0.92 - maxLineWidth / 2, W - padX - 20 * scale - maxLineWidth / 2)
      : W / 2;

    // 1. Optional Base Tint Card
    if ((Number(s.baseTintOpacity) || 0) > 0) {
      ctx.save();
      ctx.fillStyle = hexToRgba(s.baseTintColor || "#000000", s.baseTintOpacity);
      var boxX = alignXCenter - maxLineWidth / 2 - padX;
      var boxY = topY - padY;
      var boxW = maxLineWidth + padX * 2;
      var boxH = blockH + padY * 2;
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, Math.round(18 * scale));
      ctx.fill();
      ctx.restore();
    }

    // 2. Render each line & word
    var strokePx = Math.max(0, (Number(s.strokeWidth) || 0) * scale * 1.45);
    var glowIntensity = Math.max(0, Math.min(100, Number(s.glowIntensity) || 0));
    var glowRadius = Math.max(0, Number(s.glowRadius) || 0) * scale * 1.25;
    var glowSpread = Math.max(0, Number(s.glowSpread) || 0);

    var runningWordIdx = 0;
    lineMetrics.forEach(function (lm, lineIdx) {
      var lineStartX = s.alignment === "left"
        ? (alignXCenter - maxLineWidth / 2)
        : s.alignment === "right"
        ? (alignXCenter + maxLineWidth / 2 - lm.width)
        : (alignXCenter - lm.width / 2);
      var cy = topY + lineIdx * lineHeight + lineHeight / 2;

      lm.items.forEach(function (item) {
        var globalIdx = runningWordIdx++;
        var isActive = activeWordIdx === globalIdx;
        var wordX = lineStartX + item.offsetX;

        ctx.save();
        if (isActive && isEmphasisZoom) {
          var wordCx = wordX + item.width / 2;
          ctx.translate(wordCx, cy);
          ctx.scale(1.13, 1.13);
          ctx.translate(-wordCx, -cy);
        }

        // Solid Box Highlight Pill behind active word
        if (isActive && isBoxHighlight) {
          ctx.save();
          ctx.fillStyle = s.highlightColor || "#2563EB";
          var pillPadX = Math.round(10 * scale);
          var pillPadY = Math.round(6 * scale);
          drawRoundedRect(
            ctx,
            wordX - pillPadX,
            cy - fontSizePx * 0.56 - pillPadY * 0.4,
            item.width + pillPadX * 2,
            fontSizePx * 1.12 + pillPadY * 0.8,
            Math.round(10 * scale)
          );
          ctx.fill();
          ctx.restore();
        }

        // Drop Shadow Pass
        if (s.dropShadowEnabled) {
          var rad = ((Number(s.shadowAngle) || 135) * Math.PI) / 180;
          var dist = (Number(s.shadowDistance) || 0) * scale * 1.25;
          ctx.save();
          ctx.shadowColor = hexToRgba(s.shadowColor || "#000000", s.shadowOpacity);
          ctx.shadowBlur = (Number(s.shadowBlur) || 0) * scale * 1.25;
          ctx.shadowOffsetX = Math.cos(rad) * dist;
          ctx.shadowOffsetY = Math.sin(rad) * dist;
          ctx.fillStyle = (isActive && !isBoxHighlight)
            ? (s.highlightColor || "#FACC15")
            : (s.textColor || "#FFFFFF");
          ctx.fillText(item.wordObj.word, wordX, cy);
          ctx.restore();
        }

        // Glow Pass (stronger on active word when karaoke/glow-highlight, or ambient across text)
        var applyGlow = glowIntensity > 0 && glowRadius > 0 && (isActive || activeWordIdx === -1 || s.animationStyle === "glow-highlight");
        if (applyGlow) {
          var effectiveAlpha = isActive ? glowIntensity : Math.round(glowIntensity * 0.35);
          ctx.save();
          ctx.shadowColor = hexToRgba(s.highlightColor || "#FACC15", effectiveAlpha);
          ctx.shadowBlur = glowRadius + (glowSpread / 100) * (18 * scale);
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.fillStyle = (isActive && !isBoxHighlight)
            ? (s.highlightColor || "#FACC15")
            : (s.textColor || "#FFFFFF");
          ctx.fillText(item.wordObj.word, wordX, cy);
          ctx.restore();
        }

        // Stroke Outline Pass
        if (strokePx > 0) {
          ctx.lineJoin = "round";
          ctx.miterLimit = 2;
          ctx.lineWidth = strokePx * 2;
          ctx.strokeStyle = s.strokeColor || "#000000";
          ctx.strokeText(item.wordObj.word, wordX, cy);
        }

        // Crisp Foreground Fill Pass
        ctx.fillStyle = isActive
          ? (isBoxHighlight ? "#FFFFFF" : (s.highlightColor || "#FACC15"))
          : (s.textColor || "#FFFFFF");
        ctx.fillText(item.wordObj.word, wordX, cy);
        ctx.restore();
      });
    });

    var dataUrl = canvas.toDataURL("image/png");
    var base64Data = dataUrl.replace(/^data:image\/png;base64,/, "");
    fs.writeFileSync(outFilePath, Buffer.from(base64Data, "base64"));
    return true;
  }

  /**
   * Renders all caption chunks (including word-level states when active) to transparent PNGs
   * matched to the Premiere Pro sequence dimensions.
   */
  function renderTimelineCaptionClips(options) {
    if (!fs || !path || !os) {
      throw new Error("Node.js fs/path/os required for timeline caption rendering.");
    }

    var segments = Array.isArray(options.segments) ? options.segments : [];
    var settings = options.settings || {};
    var language = options.language || "si";
    var presetId = options.presetId || "";
    var cleanFillers = Boolean(options.cleanFillers);
    var seqWidth = Math.max(320, Number(options.seqWidth) || 1920);
    var seqHeight = Math.max(240, Number(options.seqHeight) || 1080);
    var timingOffset = Number(settings.timingOffset) || 0;

    var batchDir;
    if (options.outputDir) {
      batchDir = String(options.outputDir);
      if (!fs.existsSync(batchDir)) {
        fs.mkdirSync(batchDir, { recursive: true });
      }
    } else {
      var rootDir = getRenderSessionRoot();
      if (!fs.existsSync(rootDir)) {
        fs.mkdirSync(rootDir, { recursive: true });
      }
      var batchName = "batch_" + Date.now();
      batchDir = path.join(rootDir, batchName);
      fs.mkdirSync(batchDir, { recursive: true });
      pruneOldBatches(rootDir, batchName);
    }

    var canvas = document.createElement("canvas");
    canvas.width = seqWidth;
    canvas.height = seqHeight;
    var ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("2D Canvas rendering context unavailable.");
    }

    var isBoxHighlight = presetId === "box-highlight";
    var isTypewriter = presetId === "typewriter";
    var isEmphasisZoom = presetId === "emphasis-zoom";
    var usesWordStates =
      settings.animationStyle === "glow-highlight" ||
      isBoxHighlight ||
      isTypewriter ||
      isEmphasisZoom;

    var anchorYRatio = settings.position === "top" ? 0.14 : settings.position === "center" ? 0.50 : 0.84;

    var clips = [];
    var clipIndex = 1;

    segments.forEach(function (seg) {
      var segWords = buildWordListForSegment(seg, cleanFillers, language);
      if (segWords.length === 0) return;

      var segStart = Math.max(0, (Number(seg.start) || 0) + timingOffset);
      var segEnd = Math.max(segStart + 0.2, (Number(seg.end) || segStart + 1.0) + timingOffset);

      if (usesWordStates && segWords.length > 1) {
        for (var wi = 0; wi < segWords.length; wi++) {
          var wStart = wi === 0
            ? segStart
            : Math.max(segStart, (Number(segWords[wi].start) || segStart) + timingOffset);
          var wEnd = wi === segWords.length - 1
            ? segEnd
            : Math.max(wStart + 0.08, Math.min(segEnd, (Number(segWords[wi + 1].start) || segEnd) + timingOffset));

          if (wEnd <= wStart) continue;

          var clipId = "VOXCAP_" + String(clipIndex).padStart(4, "0");
          var pngPath = path.join(batchDir, clipId + ".png");

          var ok = renderFrameToPngFile(canvas, ctx, {
            settings: settings,
            words: segWords,
            activeWordIdx: wi,
            visibleCount: isTypewriter ? (wi + 1) : segWords.length,
            isBoxHighlight: isBoxHighlight,
            isEmphasisZoom: isEmphasisZoom
          }, pngPath);

          if (ok) {
            clips.push({
              id: clipId,
              pngPath: pngPath,
              startSeconds: Number(wStart.toFixed(3)),
              endSeconds: Number(wEnd.toFixed(3)),
              animationStyle: wi === 0 ? (settings.animationStyle || "none") : "none",
              animationSpeed: Number(settings.animationSpeed) || 1.0,
              anchorY: anchorYRatio
            });
            clipIndex++;
          }
        }
      } else {
        var singleId = "VOXCAP_" + String(clipIndex).padStart(4, "0");
        var singlePath = path.join(batchDir, singleId + ".png");
        var singleOk = renderFrameToPngFile(canvas, ctx, {
          settings: settings,
          words: segWords,
          activeWordIdx: settings.animationStyle === "glow-highlight" ? 0 : -1,
          visibleCount: segWords.length,
          isBoxHighlight: isBoxHighlight,
          isEmphasisZoom: isEmphasisZoom
        }, singlePath);

        if (singleOk) {
          clips.push({
            id: singleId,
            pngPath: singlePath,
            startSeconds: Number(segStart.toFixed(3)),
            endSeconds: Number(segEnd.toFixed(3)),
            animationStyle: settings.animationStyle || "none",
            animationSpeed: Number(settings.animationSpeed) || 1.0,
            anchorY: anchorYRatio
          });
          clipIndex++;
        }
      }
    });

    return {
      batchDir: batchDir,
      seqWidth: seqWidth,
      seqHeight: seqHeight,
      clips: clips
    };
  }

  window.VoxCaptionRenderer = {
    renderTimelineCaptionClips: renderTimelineCaptionClips
  };
})();
