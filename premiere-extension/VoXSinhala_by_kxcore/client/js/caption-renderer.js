/**
 * VoXසිංහල by kxcore — Shared Native Canvas Caption Renderer (CEP Chromium + Node.js)
 * Powers BOTH:
 *   1. Instant 60fps In-Panel Live Preview Monitor (with motion easing + word-level states)
 *   2. Sequence-matched transparent RGBA PNG caption overlays synced to Premiere Pro's Timeline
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
    var radius = Math.max(0, Math.min(r, w / 2, h / 2));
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

  function safeRemoveDirRecursive(dirPath) {
    if (!fs || !dirPath || !fs.existsSync(dirPath)) return;
    if (typeof fs.rmSync === "function") {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    }
    var entries = fs.readdirSync(dirPath);
    entries.forEach(function (entry) {
      var full = path.join(dirPath, entry);
      var stat = fs.statSync(full);
      if (stat.isDirectory()) {
        safeRemoveDirRecursive(full);
      } else {
        fs.unlinkSync(full);
      }
    });
    fs.rmdirSync(dirPath);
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
          safeRemoveDirRecursive(full);
        } catch (e) {
          // Windows/Premiere may lock an active frame briefly; ignore safely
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

    return lines;
  }

  /**
   * Shared 2-pass Canvas renderer (background box + shadows/glows/strokes, then foreground fills).
   * Used both for Live Preview Canvas and transparent PNG generation.
   */
  function drawCaptionFrame(canvas, ctx, frameOpts) {
    var W = canvas.width;
    var H = canvas.height;
    var scale = H / 1080;
    var s = frameOpts.settings || {};
    var words = frameOpts.words || [];
    var activeWordIdx = typeof frameOpts.activeWordIdx === "number" ? frameOpts.activeWordIdx : -1;
    var visibleCount = frameOpts.visibleCount;
    var isBoxHighlight = Boolean(frameOpts.isBoxHighlight);
    var isEmphasisZoom = Boolean(frameOpts.isEmphasisZoom);
    var clearCanvas = frameOpts.clearCanvas !== false;

    if (clearCanvas) {
      ctx.clearRect(0, 0, W, H);
    }

    var drawWords = typeof visibleCount === "number" ? words.slice(0, visibleCount) : words;
    if (drawWords.length === 0) {
      return false;
    }

    var fontSizePx = Math.max(12, Math.round((Number(s.fontSize) || 44) * scale * 1.35));
    var fontStack = "'" + String(s.fontFamily || "Nirmala UI").replace(/'/g, "\\'") +
      "', 'Noto Sans Sinhala', 'Noto Sans Tamil', 'Nirmala UI', 'Segoe UI', sans-serif";
    ctx.font = "700 " + fontSizePx + "px " + fontStack;
    ctx.textBaseline = "middle";

    var maxTextW = W * 0.84;
    var lines = layoutWordLines(ctx, drawWords, maxTextW, Number(s.maxLines) || 2);
    var lineHeight = Math.round(fontSizePx * 1.28);
    var spaceW = ctx.measureText(" ").width;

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

    // Optional motion transform for Live Preview playback
    var animScale = typeof frameOpts.previewScale === "number" ? frameOpts.previewScale : 1;
    var animOffsetY = typeof frameOpts.previewOffsetY === "number" ? frameOpts.previewOffsetY : 0;
    var animAlpha = typeof frameOpts.previewAlpha === "number" ? frameOpts.previewAlpha : 1;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, animAlpha));
    if (animScale !== 1 || animOffsetY !== 0) {
      ctx.translate(alignXCenter, blockCenterY + animOffsetY * scale);
      ctx.scale(animScale, animScale);
      ctx.translate(-alignXCenter, -blockCenterY);
    }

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

    var strokePx = Math.max(0, (Number(s.strokeWidth) || 0) * scale * 1.45);
    var glowIntensity = Math.max(0, Math.min(100, Number(s.glowIntensity) || 0));
    var glowRadius = Math.max(0, Number(s.glowRadius) || 0) * scale * 1.25;
    var glowSpread = Math.max(0, Number(s.glowSpread) || 0);

    // Flatten positioned words for clean 2-pass rendering (backdrop/stroke pass, then crisp fill pass)
    var wordDraws = [];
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
        wordDraws.push({
          word: item.wordObj.word,
          width: item.width,
          x: lineStartX + item.offsetX,
          y: cy,
          isActive: activeWordIdx === globalIdx
        });
      });
    });

    // Pass 1: Box Highlight pills, Drop Shadows, Outer Glow, and Stroke outlines
    wordDraws.forEach(function (wd) {
      ctx.save();
      if (wd.isActive && isEmphasisZoom) {
        var wordCx = wd.x + wd.width / 2;
        ctx.translate(wordCx, wd.y);
        ctx.scale(1.13, 1.13);
        ctx.translate(-wordCx, -wd.y);
      }

      if (wd.isActive && isBoxHighlight) {
        ctx.save();
        ctx.fillStyle = s.highlightColor || "#2563EB";
        var pillPadX = Math.round(10 * scale);
        var pillPadY = Math.round(6 * scale);
        drawRoundedRect(
          ctx,
          wd.x - pillPadX,
          wd.y - fontSizePx * 0.56 - pillPadY * 0.4,
          wd.width + pillPadX * 2,
          fontSizePx * 1.12 + pillPadY * 0.8,
          Math.round(10 * scale)
        );
        ctx.fill();
        ctx.restore();
      }

      if (s.dropShadowEnabled) {
        var rad = ((Number(s.shadowAngle) || 135) * Math.PI) / 180;
        var dist = (Number(s.shadowDistance) || 0) * scale * 1.25;
        ctx.save();
        ctx.shadowColor = hexToRgba(s.shadowColor || "#000000", s.shadowOpacity);
        ctx.shadowBlur = (Number(s.shadowBlur) || 0) * scale * 1.25;
        ctx.shadowOffsetX = Math.cos(rad) * dist;
        ctx.shadowOffsetY = Math.sin(rad) * dist;
        ctx.fillStyle = (wd.isActive && !isBoxHighlight)
          ? (s.highlightColor || "#FACC15")
          : (s.textColor || "#FFFFFF");
        ctx.fillText(wd.word, wd.x, wd.y);
        ctx.restore();
      }

      var applyGlow = glowIntensity > 0 && glowRadius > 0 && (wd.isActive || activeWordIdx === -1 || s.animationStyle === "glow-highlight");
      if (applyGlow) {
        var effectiveAlpha = wd.isActive ? glowIntensity : Math.round(glowIntensity * 0.35);
        ctx.save();
        ctx.shadowColor = hexToRgba(s.highlightColor || "#FACC15", effectiveAlpha);
        ctx.shadowBlur = glowRadius + (glowSpread / 100) * (18 * scale);
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 0;
        ctx.fillStyle = (wd.isActive && !isBoxHighlight)
          ? (s.highlightColor || "#FACC15")
          : (s.textColor || "#FFFFFF");
        ctx.fillText(wd.word, wd.x, wd.y);
        ctx.restore();
      }

      if (strokePx > 0) {
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        ctx.lineWidth = strokePx * 2;
        ctx.strokeStyle = s.strokeColor || "#000000";
        ctx.strokeText(wd.word, wd.x, wd.y);
      }
      ctx.restore();
    });

    // Pass 2: Crisp Foreground Text Fill (never occluded by adjacent word strokes/shadows)
    wordDraws.forEach(function (wd) {
      ctx.save();
      if (wd.isActive && isEmphasisZoom) {
        var wordCx = wd.x + wd.width / 2;
        ctx.translate(wordCx, wd.y);
        ctx.scale(1.13, 1.13);
        ctx.translate(-wordCx, -wd.y);
      }
      ctx.fillStyle = wd.isActive
        ? (isBoxHighlight ? "#FFFFFF" : (s.highlightColor || "#FACC15"))
        : (s.textColor || "#FFFFFF");
      ctx.fillText(wd.word, wd.x, wd.y);
      ctx.restore();
    });

    ctx.restore();
    return true;
  }

  function renderFrameToPngFile(canvas, ctx, frameOpts, outFilePath) {
    var ok = drawCaptionFrame(canvas, ctx, frameOpts);
    if (!ok) return false;
    var dataUrl = canvas.toDataURL("image/png");
    var base64Data = dataUrl.replace(/^data:image\/png;base64,/, "");
    fs.writeFileSync(outFilePath, Buffer.from(base64Data, "base64"));
    return true;
  }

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

    var manifestPath = path.join(batchDir, "sync_manifest.json");
    fs.writeFileSync(manifestPath, JSON.stringify(clips), "utf8");

    return {
      batchDir: batchDir,
      manifestPath: manifestPath,
      seqWidth: seqWidth,
      seqHeight: seqHeight,
      clips: clips
    };
  }

  window.VoxCaptionRenderer = {
    buildWordListForSegment: buildWordListForSegment,
    drawCaptionFrame: drawCaptionFrame,
    renderTimelineCaptionClips: renderTimelineCaptionClips
  };
})();
