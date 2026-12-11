/**
 * VoXSinhala by kxcore - ExtendScript Host Bridge (ES3 Compatible)
 * Runs inside Adobe Premiere Pro's shared ExtendScript engine.
 * Encapsulated inside $._VOX to avoid global namespace collisions; pure ASCII + JSON-only returns.
 */
if (typeof $ === "undefined") {
  $ = {};
}
$._VOX = (function () {

function voxEscapeJsonString(str) {
  var s = String(str);
  var out = "";
  var i, code, hex;
  for (i = 0; i < s.length; i++) {
    code = s.charCodeAt(i);
    if (code === 34) {
      out += '\\"';
    } else if (code === 92) {
      out += "\\\\";
    } else if (code === 8) {
      out += "\\b";
    } else if (code === 12) {
      out += "\\f";
    } else if (code === 10) {
      out += "\\n";
    } else if (code === 13) {
      out += "\\r";
    } else if (code === 9) {
      out += "\\t";
    } else if (code < 32 || code === 8232 || code === 8233) {
      hex = code.toString(16);
      while (hex.length < 4) hex = "0" + hex;
      out += "\\u" + hex;
    } else {
      out += s.charAt(i);
    }
  }
  return '"' + out + '"';
}

function voxIsArray(val) {
  if (!val || typeof val !== "object") return false;
  if (val.constructor === Array) return true;
  try {
    return Object.prototype.toString.call(val) === "[object Array]";
  } catch (eArr) {
    return false;
  }
}

function voxJsonStringify(obj) {
  var t = typeof obj;
  if (obj === null || t === "undefined" || t === "function" || t === "unknown") {
    return "null";
  }
  if (t === "boolean") {
    return obj ? "true" : "false";
  }
  if (t === "number") {
    return isFinite(obj) ? String(obj) : "null";
  }
  if (t === "string") {
    return voxEscapeJsonString(obj);
  }
  if (t !== "object") {
    return voxEscapeJsonString(String(obj));
  }

  var i, k, v, vt, parts, hasOwn;
  if (voxIsArray(obj)) {
    parts = [];
    for (i = 0; i < obj.length; i++) {
      v = obj[i];
      vt = typeof v;
      if (vt === "undefined" || vt === "function" || vt === "unknown") {
        parts.push("null");
      } else {
        parts.push(voxJsonStringify(v));
      }
    }
    return "[" + parts.join(",") + "]";
  }

  parts = [];
  for (k in obj) {
    try {
      hasOwn = true;
      if (typeof Object.prototype.hasOwnProperty === "function") {
        hasOwn = Object.prototype.hasOwnProperty.call(obj, k);
      }
      if (hasOwn) {
        v = obj[k];
        vt = typeof v;
        if (vt === "undefined" || vt === "function" || vt === "unknown") {
          continue;
        }
        parts.push(voxEscapeJsonString(String(k)) + ":" + voxJsonStringify(v));
      }
    } catch (eProp) {}
  }
  return "{" + parts.join(",") + "}";
}

function voxSafeReturnJson(payload) {
  try {
    return voxJsonStringify(payload);
  } catch (err) {
    return '{"ok":false,"error":' + voxEscapeJsonString("JSON serialization error: " + String(err)) + "}";
  }
}

function voxJsonParse(str) {
  if (typeof str !== "string") {
    throw new Error("Expected JSON string, got " + typeof str);
  }
  var trimmed = str
    .replace(/^\uFEFF/, "")
    .replace(/^[\s\u00A0]+|[\s\u00A0]+$/g, "")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
  if (!trimmed) {
    throw new Error("Empty JSON string.");
  }
  if (typeof JSON !== "undefined" && typeof JSON.parse === "function") {
    try {
      return JSON.parse(trimmed);
    } catch (eNative) {}
  }
  return eval("(" + trimmed + ")");
}

var VOX_TICKS_PER_SEC = 254016000000;
var VOX_INVALID_TICKS = "-101606400000000";

function voxFiniteNumber(val, fallback) {
  var n = Number(val);
  return isFinite(n) ? n : fallback;
}

function voxGetSequenceDimensions(seq) {
  var w = 1920;
  var h = 1080;
  try {
    if (seq) {
      var rawW = Number(seq.frameSizeHorizontal);
      var rawH = Number(seq.frameSizeVertical);
      if (isFinite(rawW) && rawW >= 120) w = rawW;
      if (isFinite(rawH) && rawH >= 120) h = rawH;
    }
  } catch (eDim) {}
  return { width: w, height: h };
}

function voxGetSequenceFps(seq) {
  var fps = 25;
  try {
    if (seq && seq.timebase) {
      var tb = parseFloat(seq.timebase);
      if (isFinite(tb) && tb > 0) {
        var computed = Math.round((VOX_TICKS_PER_SEC / tb) * 100) / 100;
        if (isFinite(computed) && computed > 0) fps = computed;
      }
    }
  } catch (eFps) {}
  return fps;
}

function voxTicksOrTimeToSeconds(val) {
  try {
    if (val === null || typeof val === "undefined") return NaN;
    if (typeof val === "object") {
      if (typeof val.seconds === "number" && isFinite(val.seconds)) {
        return val.seconds;
      }
      if (typeof val.ticks !== "undefined") {
        var tkObj = parseFloat(val.ticks);
        return isFinite(tkObj) ? (tkObj / VOX_TICKS_PER_SEC) : NaN;
      }
    }
    if (typeof val === "number") {
      return isFinite(val) ? val : NaN;
    }
    var parsed = parseFloat(val);
    if (!isFinite(parsed)) return NaN;
    if (Math.abs(parsed) > 10000000) {
      return parsed / VOX_TICKS_PER_SEC;
    }
    return parsed;
  } catch (eTime) {
    return NaN;
  }
}

function voxIsValidTimeObject(timeObj) {
  if (!timeObj) return false;
  try {
    if (typeof timeObj.ticks !== "undefined" && String(timeObj.ticks) === VOX_INVALID_TICKS) {
      return false;
    }
  } catch (e) {}
  var sec = voxTicksOrTimeToSeconds(timeObj);
  if (isNaN(sec) || !isFinite(sec) || sec < 0 || sec > 8640000) return false;
  return true;
}

function voxReadSequencePointSeconds(seq, pointType) {
  try {
    if (pointType === "in") {
      if (typeof seq.getInPointAsTime === "function") {
        var inTime = seq.getInPointAsTime();
        if (voxIsValidTimeObject(inTime)) return voxTicksOrTimeToSeconds(inTime);
      }
      if (typeof seq.getInPoint === "function") {
        var rawIn = seq.getInPoint();
        if (String(rawIn) !== VOX_INVALID_TICKS) {
          var sIn = voxTicksOrTimeToSeconds(rawIn);
          if (!isNaN(sIn) && isFinite(sIn) && sIn >= 0 && sIn < 8640000) return sIn;
        }
      }
    } else {
      if (typeof seq.getOutPointAsTime === "function") {
        var outTime = seq.getOutPointAsTime();
        if (voxIsValidTimeObject(outTime)) return voxTicksOrTimeToSeconds(outTime);
      }
      if (typeof seq.getOutPoint === "function") {
        var rawOut = seq.getOutPoint();
        if (String(rawOut) !== VOX_INVALID_TICKS) {
          var sOut = voxTicksOrTimeToSeconds(rawOut);
          if (!isNaN(sOut) && isFinite(sOut) && sOut >= 0 && sOut < 8640000) return sOut;
        }
      }
    }
  } catch (e) {}
  return NaN;
}

function voxComputeSequenceDurationSeconds(seq) {
  var maxEnd = 0;
  try {
    var endSec = voxTicksOrTimeToSeconds(seq.end);
    if (!isNaN(endSec) && isFinite(endSec) && endSec > 0 && endSec < 8640000) {
      return endSec;
    }
    var t, c, track, clip, cEnd;
    if (seq.videoTracks) {
      for (t = 0; t < seq.videoTracks.numTracks; t++) {
        track = seq.videoTracks[t];
        if (!track || !track.clips) continue;
        for (c = 0; c < track.clips.numItems; c++) {
          clip = track.clips[c];
          if (clip && clip.end) {
            cEnd = voxTicksOrTimeToSeconds(clip.end);
            if (!isNaN(cEnd) && isFinite(cEnd) && cEnd > maxEnd) maxEnd = cEnd;
          }
        }
      }
    }
    if (seq.audioTracks) {
      for (t = 0; t < seq.audioTracks.numTracks; t++) {
        track = seq.audioTracks[t];
        if (!track || !track.clips) continue;
        for (c = 0; c < track.clips.numItems; c++) {
          clip = track.clips[c];
          if (clip && clip.end) {
            cEnd = voxTicksOrTimeToSeconds(clip.end);
            if (!isNaN(cEnd) && isFinite(cEnd) && cEnd > maxEnd) maxEnd = cEnd;
          }
        }
      }
    }
  } catch (eDur) {}
  return maxEnd;
}

/**
 * Lightweight Premiere Pro host ping to confirm live CEP <-> ExtendScript connection.
 */
function voxPingHost() {
  try {
    var hasProject = Boolean(typeof app !== "undefined" && app && app.project);
    var seq = hasProject ? app.project.activeSequence : null;
    return voxSafeReturnJson({
      ok: true,
      appVersion: (typeof app !== "undefined" && app && app.version) ? String(app.version) : "",
      projectName: hasProject ? String(app.project.name || "Untitled") : "",
      hasSequence: Boolean(seq),
      sequenceName: seq ? String(seq.name || "") : ""
    });
  } catch (err) {
    return voxSafeReturnJson({ ok: false, error: String(err) });
  }
}

/**
 * Inspects the active Premiere Pro sequence for:
 *   - "selected_clips": currently selected clip(s) on the active timeline
 *   - "selected_sequence": active sequence currently being edited (full unmuted audio range)
 *   - "in_out_range": currently marked In/Out range on the active sequence
 */
function voxGetSequenceContext(sourceMode) {
  try {
    if (typeof app === "undefined" || !app || !app.project) {
      return voxSafeReturnJson({
        ok: false,
        errorCode: "NO_PROJECT",
        error: "No Premiere Pro project is open."
      });
    }

    if (!app.project.activeSequence) {
      return voxSafeReturnJson({
        ok: false,
        errorCode: "NO_SEQUENCE",
        projectName: String(app.project.name || ""),
        error: "No active sequence open in Premiere Pro. Open a sequence first."
      });
    }

    var seq = app.project.activeSequence;
    var projectName = String(app.project.name || "Premiere Project");
    var sequenceName = String(seq.name || "Sequence");
    var fps = voxGetSequenceFps(seq);
    var dims = voxGetSequenceDimensions(seq);

    if (sourceMode === "selected_clips" || sourceMode === "selected_clip") {
      var selection = [];
      try {
        selection = (typeof seq.getSelection === "function") ? (seq.getSelection() || []) : [];
      } catch (eSel) {
        selection = [];
      }
      if (!selection || selection.length === 0) {
        return voxSafeReturnJson({
          ok: false,
          mode: "selected_clips",
          errorCode: "NO_CLIP_SELECTED",
          projectName: projectName,
          sequenceName: sequenceName,
          fps: fps,
          error: "No clip selected on timeline '" + sequenceName + "'. Select clip(s) or switch to Selected Sequence / In-Out Range."
        });
      }

      var rawSelected = [];
      var dedupMap = {};
      var offlineCount = 0;

      for (var i = 0; i < selection.length; i++) {
        var item = selection[i];
        if (!item || !item.projectItem) continue;

        var mPath = "";
        try {
          mPath = item.projectItem.getMediaPath ? String(item.projectItem.getMediaPath() || "") : "";
        } catch (mpErr) {
          mPath = "";
        }

        if (!mPath) {
          offlineCount++;
          continue;
        }

        var sIn = item.inPoint ? voxFiniteNumber(voxTicksOrTimeToSeconds(item.inPoint), 0) : 0;
        var sOut = item.outPoint ? voxFiniteNumber(voxTicksOrTimeToSeconds(item.outPoint), 0) : 0;
        var tlStart = item.start ? voxFiniteNumber(voxTicksOrTimeToSeconds(item.start), 0) : 0;
        var tlEnd = item.end ? voxFiniteNumber(voxTicksOrTimeToSeconds(item.end), 0) : 0;
        var rawDur = (tlEnd > tlStart) ? (tlEnd - tlStart) : (sOut > sIn ? (sOut - sIn) : 0.1);
        var dur = Math.max(0.1, voxFiniteNumber(rawDur, 0.1));
        if (tlEnd <= tlStart) {
          tlEnd = tlStart + dur;
        }

        var key = mPath + "|" + tlStart.toFixed(3) + "|" + tlEnd.toFixed(3);
        var mType = String(item.mediaType || "");
        var itemName = String(item.name || "Clip");

        if (!dedupMap[key]) {
          dedupMap[key] = {
            clipName: itemName,
            mediaType: mType,
            mediaPath: mPath,
            sourceInSeconds: sIn,
            sourceOutSeconds: sOut > sIn ? sOut : (sIn + dur),
            extractStartSeconds: sIn,
            extractDurationSeconds: dur,
            durationSeconds: dur,
            timelineStartSeconds: tlStart,
            timelineEndSeconds: tlEnd
          };
          rawSelected.push(dedupMap[key]);
        } else if (mType === "Audio") {
          dedupMap[key].mediaType = "Audio";
          dedupMap[key].clipName = itemName;
        }
      }

      if (rawSelected.length === 0) {
        return voxSafeReturnJson({
          ok: false,
          mode: "selected_clips",
          errorCode: "NO_MEDIA_PATH",
          projectName: projectName,
          sequenceName: sequenceName,
          fps: fps,
          error: offlineCount > 0
            ? "Selected item has no extractable media file (nested sequence, graphic, or offline clip)."
            : "Selected timeline item(s) do not reference a media file."
        });
      }

      rawSelected.sort(function (a, b) {
        return a.timelineStartSeconds - b.timelineStartSeconds;
      });

      var primary = rawSelected[0];
      var totalSelectedDur = 0;
      for (var k = 0; k < rawSelected.length; k++) {
        totalSelectedDur += voxFiniteNumber(rawSelected[k].durationSeconds, 0);
      }

      return voxSafeReturnJson({
        ok: true,
        mode: "selected_clips",
        projectName: projectName,
        sequenceName: sequenceName,
        fps: fps,
        frameWidth: dims.width,
        frameHeight: dims.height,
        selectedCount: rawSelected.length,
        clipName: primary.clipName,
        mediaPath: primary.mediaPath,
        sourceInSeconds: primary.sourceInSeconds,
        sourceOutSeconds: primary.sourceOutSeconds,
        durationSeconds: Math.max(0.1, voxFiniteNumber(totalSelectedDur, 0.1)),
        timelineStartSeconds: primary.timelineStartSeconds,
        timelineEndSeconds: rawSelected[rawSelected.length - 1].timelineEndSeconds,
        selectedClips: rawSelected
      });
    }

    // Selected Sequence or In-Out Range mode
    var seqTotalDur = voxFiniteNumber(voxComputeSequenceDurationSeconds(seq), 0);
    var seqIn = 0;
    var seqOut = seqTotalDur;
    var resolvedMode = sourceMode === "in_out_range" ? "in_out_range" : "selected_sequence";
    var inOutState = "full_sequence";

    if (resolvedMode === "in_out_range") {
      var inPt = voxReadSequencePointSeconds(seq, "in");
      var outPt = voxReadSequencePointSeconds(seq, "out");
      var hasIn = !isNaN(inPt) && isFinite(inPt);
      var hasOut = !isNaN(outPt) && isFinite(outPt);

      if (hasIn && hasOut) {
        if (outPt <= inPt) {
          return voxSafeReturnJson({
            ok: false,
            mode: "in_out_range",
            errorCode: "INVALID_IN_OUT_RANGE",
            projectName: projectName,
            sequenceName: sequenceName,
            fps: fps,
            error: "Out point must be after In point on sequence '" + sequenceName + "'."
          });
        }
        seqIn = inPt;
        seqOut = outPt;
        inOutState = "explicit_in_out";
      } else if (hasIn && !hasOut && seqTotalDur > inPt) {
        seqIn = inPt;
        seqOut = seqTotalDur;
        inOutState = "in_to_end";
      } else if (!hasIn && hasOut && outPt > 0) {
        seqIn = 0;
        seqOut = outPt;
        inOutState = "start_to_out";
      } else {
        return voxSafeReturnJson({
          ok: false,
          mode: "in_out_range",
          errorCode: "NO_IN_OUT_RANGE",
          projectName: projectName,
          sequenceName: sequenceName,
          fps: fps,
          error: "No In/Out range marked on '" + sequenceName + "'. Press I and O on the timeline, or switch to Selected Sequence."
        });
      }
    }

    var audioSegments = [];
    if (seq.audioTracks && seq.audioTracks.numTracks > 0) {
      for (var t = 0; t < seq.audioTracks.numTracks; t++) {
        var track = seq.audioTracks[t];
        if (!track) continue;
        var muted = false;
        try {
          muted = (typeof track.isMuted === "function") ? Boolean(track.isMuted()) : Boolean(track.isMuted);
        } catch (eMute) {
          muted = false;
        }
        if (muted || !track.clips) continue;

        for (var c = 0; c < track.clips.numItems; c++) {
          var clip = track.clips[c];
          if (!clip || !clip.projectItem) continue;

          var clipPath = "";
          try {
            clipPath = clip.projectItem.getMediaPath ? String(clip.projectItem.getMediaPath() || "") : "";
          } catch (cpErr) {
            clipPath = "";
          }
          if (!clipPath) continue;

          var cStart = voxTicksOrTimeToSeconds(clip.start);
          var cEnd = voxTicksOrTimeToSeconds(clip.end);
          var cIn = clip.inPoint ? voxFiniteNumber(voxTicksOrTimeToSeconds(clip.inPoint), 0) : 0;
          var cOut = clip.outPoint ? voxFiniteNumber(voxTicksOrTimeToSeconds(clip.outPoint), cEnd - cStart) : (cEnd - cStart);

          if (isFinite(cStart) && isFinite(cEnd) && cEnd > seqIn && cStart < seqOut) {
            var overlapStart = Math.max(seqIn, cStart);
            var overlapEnd = Math.min(seqOut, cEnd);
            var overlapDur = overlapEnd - overlapStart;
            if (!isFinite(overlapDur) || overlapDur < 0.05) continue;

            var extractStart = Math.max(0, cIn + (overlapStart - cStart));
            audioSegments.push({
              trackIndex: t,
              clipName: String(clip.name || "Audio Clip"),
              mediaPath: clipPath,
              clipStartSeconds: cStart,
              clipEndSeconds: cEnd,
              sourceInSeconds: cIn,
              sourceOutSeconds: isFinite(cOut) ? cOut : overlapDur,
              extractStartSeconds: voxFiniteNumber(extractStart, 0),
              extractDurationSeconds: voxFiniteNumber(overlapDur, 0.1),
              timelineStartSeconds: voxFiniteNumber(overlapStart, 0),
              timelineEndSeconds: voxFiniteNumber(overlapEnd, overlapStart + 0.1)
            });
          }
        }
      }
    }

    audioSegments.sort(function (a, b) {
      return a.timelineStartSeconds - b.timelineStartSeconds;
    });

    if (audioSegments.length === 0) {
      return voxSafeReturnJson({
        ok: false,
        mode: resolvedMode,
        errorCode: "NO_AUDIO_IN_RANGE",
        projectName: projectName,
        sequenceName: sequenceName,
        fps: fps,
        rangeInSeconds: voxFiniteNumber(seqIn, 0),
        rangeOutSeconds: voxFiniteNumber(seqOut, 0),
        durationSeconds: Math.max(0.1, voxFiniteNumber(seqOut - seqIn, 0.1)),
        error: "No unmuted audio clips with valid media files found in " +
          (resolvedMode === "in_out_range" ? "the marked In-Out range." : "sequence '" + sequenceName + "'.")
      });
    }

    return voxSafeReturnJson({
      ok: true,
      mode: resolvedMode,
      inOutState: inOutState,
      projectName: projectName,
      sequenceName: sequenceName,
      fps: fps,
      frameWidth: dims.width,
      frameHeight: dims.height,
      rangeInSeconds: voxFiniteNumber(seqIn, 0),
      rangeOutSeconds: voxFiniteNumber(seqOut, 0),
      durationSeconds: Math.max(0.1, voxFiniteNumber(seqOut - seqIn, 0.1)),
      timelineStartSeconds: voxFiniteNumber(seqIn, 0),
      audioSegments: audioSegments
    });
  } catch (err) {
    return voxSafeReturnJson({
      ok: false,
      errorCode: "EXTENDSCRIPT_ERROR",
      error: "ExtendScript error reading sequence context: " + String(err)
    });
  }
}

/**
 * Returns active sequence display geometry (width, height, fps) for 1:1 PNG overlay rendering.
 */
function voxGetSequenceDisplayInfo() {
  try {
    if (typeof app === "undefined" || !app || !app.project || !app.project.activeSequence) {
      return voxSafeReturnJson({
        ok: false,
        frameWidth: 1920,
        frameHeight: 1080,
        fps: 25,
        error: "No active sequence open in Premiere Pro."
      });
    }
    var seq = app.project.activeSequence;
    var dims = voxGetSequenceDimensions(seq);
    var fps = voxGetSequenceFps(seq);
    return voxSafeReturnJson({
      ok: true,
      sequenceName: String(seq.name || "Sequence"),
      frameWidth: dims.width,
      frameHeight: dims.height,
      fps: fps,
      videoTrackCount: seq.videoTracks ? Number(seq.videoTracks.numTracks) : 0
    });
  } catch (err) {
    return voxSafeReturnJson({
      ok: false,
      frameWidth: 1920,
      frameHeight: 1080,
      fps: 25,
      error: String(err)
    });
  }
}

/**
 * Finds or creates a dedicated bin for VoXSinhala caption imports.
 */
function voxGetOrCreateBin(binName) {
  var root = app.project.rootItem;
  for (var i = 0; i < root.children.numItems; i++) {
    var item = root.children[i];
    if (item.type === ProjectItemType.BIN && item.name === binName) {
      return item;
    }
  }
  return root.createBin(binName);
}

function voxFindBin(binName) {
  var root = app.project.rootItem;
  for (var i = 0; i < root.children.numItems; i++) {
    var item = root.children[i];
    if (item.type === ProjectItemType.BIN && item.name === binName) {
      return item;
    }
  }
  return null;
}

function voxIsVoxCaptionTrackItem(clip) {
  if (!clip) return false;
  try {
    if (clip.name && clip.name.indexOf("VOXCAP_") === 0) return true;
    if (clip.projectItem && clip.projectItem.getMediaPath) {
      var p = (clip.projectItem.getMediaPath() || "").toLowerCase();
      if (p.indexOf("voxcap_") !== -1) return true;
    }
  } catch (e) {}
  return false;
}

function voxRemoveExistingCaptionClips(seq) {
  var removedCount = 0;
  var lastTrackIdx = -1;
  if (!seq || !seq.videoTracks) return { removed: 0, trackIndex: -1 };

  for (var t = 0; t < seq.videoTracks.numTracks; t++) {
    var track = seq.videoTracks[t];
    if (!track || !track.clips) continue;
    for (var c = track.clips.numItems - 1; c >= 0; c--) {
      var clip = track.clips[c];
      if (voxIsVoxCaptionTrackItem(clip)) {
        lastTrackIdx = t;
        try {
          clip.remove(false, false);
          removedCount++;
        } catch (e) {}
      }
    }
  }
  return { removed: removedCount, trackIndex: lastTrackIdx };
}

function voxResetCaptionBin(binName) {
  var existing = voxFindBin(binName);
  if (existing && typeof existing.deleteBin === "function") {
    try {
      existing.deleteBin();
    } catch (e) {}
  }
  return voxGetOrCreateBin(binName);
}

function voxEnsureCaptionVideoTrack(seq, preferredTrackIndex) {
  if (!seq || !seq.videoTracks) return { track: null, trackIndex: -1 };

  if (preferredTrackIndex >= 0 && preferredTrackIndex < seq.videoTracks.numTracks) {
    return { track: seq.videoTracks[preferredTrackIndex], trackIndex: preferredTrackIndex };
  }

  // Prefer an empty video track above V1 if one already exists
  for (var t = 1; t < seq.videoTracks.numTracks; t++) {
    if (seq.videoTracks[t] && seq.videoTracks[t].clips && seq.videoTracks[t].clips.numItems === 0) {
      return { track: seq.videoTracks[t], trackIndex: t };
    }
  }

  // Otherwise try adding a dedicated top video track via QE DOM so existing video on V1 is untouched
  try {
    if (typeof app.enableQE === "function") {
      app.enableQE();
      if (typeof qe !== "undefined" && qe.project && typeof qe.project.getActiveSequence === "function") {
        var qeSeq = qe.project.getActiveSequence();
        if (qeSeq && typeof qeSeq.addTracks === "function") {
          qeSeq.addTracks(1, seq.videoTracks.numTracks, 0, 0);
          seq = app.project.activeSequence;
          var newIdx = seq.videoTracks.numTracks - 1;
          return { track: seq.videoTracks[newIdx], trackIndex: newIdx };
        }
      }
    }
  } catch (qeErr) {}

  var fallbackIdx = Math.max(0, seq.videoTracks.numTracks - 1);
  return { track: seq.videoTracks[fallbackIdx], trackIndex: fallbackIdx };
}

function voxSetComponentKey(prop, sec, value) {
  if (!prop) return;
  try {
    if (typeof prop.setTimeVarying === "function") {
      prop.setTimeVarying(true);
    }
    var kt = new Time();
    kt.seconds = sec;
    if (typeof prop.addKey === "function") {
      prop.addKey(kt);
    }
    if (typeof prop.setValueAtKey === "function") {
      prop.setValueAtKey(kt, value, true);
    }
    if (typeof prop.setInterpolationTypeAtKey === "function") {
      try {
        prop.setInterpolationTypeAtKey(kt, 5, true);
      } catch (eInt) {}
    }
  } catch (e) {}
}

function voxApplyClipMotionKeyframes(trackItem, clipSpec) {
  if (!trackItem || !trackItem.components) return;
  var style = clipSpec.animationStyle || "none";
  if (style === "none") return;

  var speed = Math.max(0.25, Math.min(3.0, Number(clipSpec.animationSpeed) || 1.0));
  var startSec = Number(clipSpec.startSeconds) || 0;
  var endSec = Math.max(startSec + 0.12, Number(clipSpec.endSeconds) || (startSec + 1.0));
  var dur = endSec - startSec;
  var anchorY = typeof clipSpec.anchorY === "number" ? clipSpec.anchorY : 0.84;

  var motionComp = null;
  var opacityComp = null;

  for (var i = 0; i < trackItem.components.numItems; i++) {
    var comp = trackItem.components[i];
    if (!comp) continue;
    if (comp.matchName === "ADBE Motion" || comp.displayName === "Motion") {
      motionComp = comp;
    } else if (comp.matchName === "ADBE Opacity" || comp.displayName === "Opacity") {
      opacityComp = comp;
    }
  }

  var posProp = null;
  var scaleProp = null;
  var anchorProp = null;
  var opacityProp = null;

  if (motionComp && motionComp.properties) {
    for (var p = 0; p < motionComp.properties.numItems; p++) {
      var mProp = motionComp.properties[p];
      if (!mProp) continue;
      if (mProp.displayName === "Position") posProp = mProp;
      else if (mProp.displayName === "Scale") scaleProp = mProp;
      else if (mProp.displayName === "Anchor Point") anchorProp = mProp;
    }
  }

  if (opacityComp && opacityComp.properties) {
    for (var op = 0; op < opacityComp.properties.numItems; op++) {
      var oProp = opacityComp.properties[op];
      if (oProp && oProp.displayName === "Opacity") {
        opacityProp = oProp;
        break;
      }
    }
  }

  if (style === "pop") {
    try {
      if (anchorProp) anchorProp.setValue([0.5, anchorY], true);
      if (posProp) posProp.setValue([0.5, anchorY], true);
    } catch (eAnc) {}
    if (scaleProp) {
      var peakT = startSec + Math.min(dur * 0.42, 0.11 / speed);
      var settleT = startSec + Math.min(dur * 0.82, 0.22 / speed);
      voxSetComponentKey(scaleProp, startSec, 72);
      voxSetComponentKey(scaleProp, peakT, 113);
      voxSetComponentKey(scaleProp, settleT, 100);
    }
    if (opacityProp) {
      var opInT = startSec + Math.min(dur * 0.3, 0.08 / speed);
      voxSetComponentKey(opacityProp, startSec, 0);
      voxSetComponentKey(opacityProp, opInT, 100);
    }
  } else if (style === "slide") {
    try {
      if (anchorProp) anchorProp.setValue([0.5, anchorY], true);
    } catch (eAnc2) {}
    if (posProp) {
      var slideEndT = startSec + Math.min(dur * 0.65, 0.22 / speed);
      voxSetComponentKey(posProp, startSec, [0.5, Math.min(0.96, anchorY + 0.045)]);
      voxSetComponentKey(posProp, slideEndT, [0.5, anchorY]);
    }
    if (opacityProp) {
      var slideOpT = startSec + Math.min(dur * 0.45, 0.14 / speed);
      voxSetComponentKey(opacityProp, startSec, 0);
      voxSetComponentKey(opacityProp, slideOpT, 100);
    }
  } else if (style === "fade") {
    if (opacityProp) {
      var fadeInT = startSec + Math.min(dur * 0.35, 0.18 / speed);
      var fadeOutStartT = Math.max(fadeInT + 0.02, endSec - Math.min(dur * 0.28, 0.14 / speed));
      voxSetComponentKey(opacityProp, startSec, 0);
      voxSetComponentKey(opacityProp, fadeInT, 100);
      voxSetComponentKey(opacityProp, fadeOutStartT, 100);
      voxSetComponentKey(opacityProp, endSec, 0);
    }
  } else if (style === "glow-highlight") {
    try {
      if (anchorProp) anchorProp.setValue([0.5, anchorY], true);
      if (posProp) posProp.setValue([0.5, anchorY], true);
    } catch (eAnc3) {}
    if (scaleProp) {
      var gMidT = startSec + Math.min(dur * 0.45, 0.10 / speed);
      var gEndT = startSec + Math.min(dur * 0.85, 0.18 / speed);
      voxSetComponentKey(scaleProp, startSec, 92);
      voxSetComponentKey(scaleProp, gMidT, 103);
      voxSetComponentKey(scaleProp, gEndT, 100);
    }
    if (opacityProp) {
      var gOpT = startSec + Math.min(dur * 0.35, 0.08 / speed);
      voxSetComponentKey(opacityProp, startSec, 35);
      voxSetComponentKey(opacityProp, gOpT, 100);
    }
  }
}

function voxFindPlacedTrackItem(track, projItem, startSec) {
  if (!track || !track.clips) return null;
  var targetPath = "";
  try {
    targetPath = (projItem && projItem.getMediaPath) ? (projItem.getMediaPath() || "").toLowerCase() : "";
  } catch (e) {}

  for (var i = track.clips.numItems - 1; i >= 0; i--) {
    var c = track.clips[i];
    if (!c) continue;
    var cs = voxTicksOrTimeToSeconds(c.start);
    if (!isNaN(cs) && Math.abs(cs - startSec) < 0.03) {
      if (c.projectItem && projItem) {
        if (c.projectItem.nodeId && projItem.nodeId && c.projectItem.nodeId === projItem.nodeId) {
          return c;
        }
        try {
          if (c.projectItem.getMediaPath && c.projectItem.getMediaPath().toLowerCase() === targetPath) {
            return c;
          }
        } catch (e2) {}
      }
      return c;
    }
  }
  return null;
}

/**
 * Clears all previously placed VoXSinhala graphic caption clips from the active sequence.
 */
function voxClearAnimatedCaptions() {
  try {
    if (typeof app === "undefined" || !app || !app.project || !app.project.activeSequence) {
      return voxSafeReturnJson({ ok: false, error: "No active sequence open in Premiere Pro." });
    }
    var seq = app.project.activeSequence;
    var res = voxRemoveExistingCaptionClips(seq);
    voxResetCaptionBin("VoXSinhala_Captions");
    try {
      var pos = seq.getPlayerPosition();
      if (pos) seq.setPlayerPosition(pos.ticks);
    } catch (eRef) {}
    return voxSafeReturnJson({ ok: true, removedCount: voxFiniteNumber(res.removed, 0) });
  } catch (err) {
    return voxSafeReturnJson({ ok: false, error: String(err) });
  }
}

/**
 * Real-time all-in-one timeline caption builder & updater:
 * Cleans old VOXCAP_ clips, ensures a dedicated Video Track, batch-imports the newly rendered
 * transparent RGBA caption PNGs, places them chronologically with exact durations,
 * applies native Motion/Opacity keyframes, and forces Program Monitor refresh.
 */
function voxSyncAnimatedCaptions(clipsJson) {
  try {
    if (typeof app === "undefined" || !app || !app.project || !app.project.activeSequence) {
      return voxSafeReturnJson({
        ok: false,
        error: "No active sequence open in Premiere Pro."
      });
    }

    var clips;
    try {
      clips = voxJsonParse(clipsJson);
    } catch (parseErr) {
      return voxSafeReturnJson({
        ok: false,
        error: "Invalid caption frame payload: " + String(parseErr)
      });
    }
    if (!voxIsArray(clips)) {
      clips = [];
    }

    var seq = app.project.activeSequence;
    var prevCleanup = voxRemoveExistingCaptionClips(seq);
    var bin = voxResetCaptionBin("VoXSinhala_Captions");

    if (clips.length === 0) {
      try {
        var emptyPos = seq.getPlayerPosition();
        if (emptyPos) seq.setPlayerPosition(emptyPos.ticks);
      } catch (e0) {}
      return voxSafeReturnJson({
        ok: true,
        placedCount: 0,
        removedCount: voxFiniteNumber(prevCleanup.removed, 0),
        sequenceName: String(seq.name || "Sequence"),
        note: "Cleared VoXSinhala caption track."
      });
    }

    var trackInfo = voxEnsureCaptionVideoTrack(seq, prevCleanup.trackIndex);
    seq = app.project.activeSequence;
    var targetTrack = trackInfo.track;
    if (!targetTrack) {
      return voxSafeReturnJson({
        ok: false,
        error: "Could not locate or create a dedicated Video Track for captions."
      });
    }

    var importPaths = [];
    for (var i = 0; i < clips.length; i++) {
      if (clips[i] && clips[i].pngPath) {
        importPaths.push(String(clips[i].pngPath));
      }
    }
    if (importPaths.length === 0) {
      return voxSafeReturnJson({ ok: false, error: "No rendered caption frames provided." });
    }

    var imported = app.project.importFiles(importPaths, true, bin, false);
    if (!imported) {
      return voxSafeReturnJson({ ok: false, error: "Premiere Pro failed to import rendered caption PNGs." });
    }

    var itemByPath = {};
    var itemByName = {};
    for (var b = 0; b < bin.children.numItems; b++) {
      var child = bin.children[b];
      if (!child) continue;
      if (child.name) {
        itemByName[String(child.name).toLowerCase()] = child;
      }
      try {
        if (child.getMediaPath) {
          var mp = child.getMediaPath();
          if (mp) itemByPath[String(mp).toLowerCase()] = child;
        }
      } catch (ePath) {}
    }

    clips.sort(function (a, b) {
      return voxFiniteNumber(a && a.startSeconds, 0) - voxFiniteNumber(b && b.startSeconds, 0);
    });

    var placedCount = 0;
    for (var k = 0; k < clips.length; k++) {
      var spec = clips[k];
      if (!spec) continue;
      var pKey = String(spec.pngPath || "").toLowerCase();
      var projItem = itemByPath[pKey];
      if (!projItem) {
        var pathParts = String(spec.pngPath || "").split(/[\\/]/);
        var baseName = (pathParts.length > 0 ? String(pathParts[pathParts.length - 1]) : "").toLowerCase();
        projItem = itemByName[baseName] || itemByName[String(spec.id || "").toLowerCase()];
      }
      if (!projItem) continue;

      var startSec = Math.max(0, voxFiniteNumber(spec.startSeconds, 0));
      var endSec = Math.max(startSec + 0.08, voxFiniteNumber(spec.endSeconds, startSec + 1.0));

      targetTrack.overwriteClip(projItem, startSec);

      var placedItem = voxFindPlacedTrackItem(targetTrack, projItem, startSec);
      if (placedItem) {
        var endTime = new Time();
        endTime.seconds = endSec;
        try {
          placedItem.end = endTime;
        } catch (eEnd) {}
        try {
          placedItem.name = spec.id ? String(spec.id) : ("VOXCAP_" + (k + 1));
        } catch (eName) {}
        voxApplyClipMotionKeyframes(placedItem, spec);
        placedCount++;
      }
    }

    try {
      var curPos = seq.getPlayerPosition();
      if (curPos) {
        seq.setPlayerPosition(curPos.ticks);
      }
    } catch (eRefresh) {}

    var resolvedTrackName = String(targetTrack.name || ("V" + (trackInfo.trackIndex + 1)));
    return voxSafeReturnJson({
      ok: true,
      placedCount: placedCount,
      removedCount: voxFiniteNumber(prevCleanup.removed, 0),
      trackIndex: voxFiniteNumber(trackInfo.trackIndex, 0),
      trackName: resolvedTrackName,
      sequenceName: String(seq.name || "Sequence"),
      note: "Synced " + placedCount + " animated caption clip(s) to " + resolvedTrackName + "."
    });
  } catch (err) {
    return voxSafeReturnJson({
      ok: false,
      error: "Failed to sync animated captions: " + String(err)
    });
  }
}

/**
 * Imports the generated .srt file into the project bin and attaches it
 * to the active sequence caption track (or top video track fallback).
 */
function voxApplyCaptionsToTimeline(srtFilePath, startOffsetSeconds, styleSummaryJson) {
  try {
    if (typeof app === "undefined" || !app || !app.project || !app.project.activeSequence) {
      return voxSafeReturnJson({
        ok: false,
        error: "No active sequence open in Premiere Pro."
      });
    }

    var seq = app.project.activeSequence;
    var bin = voxGetOrCreateBin("VoXSinhala_Captions");
    var srtPathStr = String(srtFilePath || "");

    var importOk = app.project.importFiles([srtPathStr], true, bin, false);
    if (!importOk) {
      return voxSafeReturnJson({
        ok: false,
        error: "Premiere Pro could not import SRT file: " + srtPathStr
      });
    }

    var srtItem = null;
    for (var i = bin.children.numItems - 1; i >= 0; i--) {
      var candidate = bin.children[i];
      if (candidate && candidate.getMediaPath && String(candidate.getMediaPath()).toLowerCase() === srtPathStr.toLowerCase()) {
        srtItem = candidate;
        break;
      }
    }
    if (!srtItem && bin.children.numItems > 0) {
      srtItem = bin.children[bin.children.numItems - 1];
    }

    var offsetTime = new Time();
    offsetTime.seconds = voxFiniteNumber(parseFloat(startOffsetSeconds), 0);

    var attachedToCaptionTrack = false;
    var methodNote = "";

    if (typeof seq.createCaptionTrack === "function" && srtItem) {
      try {
        seq.createCaptionTrack(srtItem, offsetTime.ticks);
        attachedToCaptionTrack = true;
        methodNote = "Created native Caption Track on sequence '" + String(seq.name || "Sequence") + "'.";
      } catch (capErr) {
        methodNote = "seq.createCaptionTrack fallback triggered: " + String(capErr);
      }
    }

    if (!attachedToCaptionTrack && srtItem && seq.videoTracks && seq.videoTracks.numTracks > 0) {
      try {
        var topTrack = seq.videoTracks[seq.videoTracks.numTracks - 1];
        topTrack.insertClip(srtItem, offsetTime.seconds);
        attachedToCaptionTrack = true;
        methodNote = "Inserted SRT caption clip onto top video track (" + String(topTrack.name || "Track") + ").";
      } catch (insErr) {
        methodNote = "Imported SRT into 'VoXSinhala_Captions' bin. Drag onto Caption track manually if prompted (" + String(insErr) + ").";
      }
    }

    return voxSafeReturnJson({
      ok: true,
      attachedToCaptionTrack: attachedToCaptionTrack,
      sequenceName: String(seq.name || "Sequence"),
      binName: "VoXSinhala_Captions",
      srtFilePath: srtPathStr,
      note: methodNote || "SRT imported into 'VoXSinhala_Captions' bin."
    });
  } catch (err) {
    return voxSafeReturnJson({
      ok: false,
      error: "Failed to apply captions to timeline: " + String(err)
    });
  }
}

/**
 * Optional: Applies an animated Essential Graphics (.mogrt) template per segment
 * onto a target Video Track so glow, pop, karaoke, and drop-shadow styles
 * render natively in Premiere Pro's Program Monitor.
 */
function voxApplyStyledMogrt(mogrtPath, segmentsJson, targetVideoTrackIndex) {
  try {
    if (typeof app === "undefined" || !app || !app.project || !app.project.activeSequence) {
      return voxSafeReturnJson({ ok: false, error: "No active sequence." });
    }
    var seq = app.project.activeSequence;
    var segments = voxJsonParse(segmentsJson);
    if (!voxIsArray(segments)) {
      return voxSafeReturnJson({ ok: false, error: "Invalid segments JSON array." });
    }
    var trackIdx = typeof targetVideoTrackIndex === "number" ? targetVideoTrackIndex : 1;
    var created = 0;

    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      if (!seg) continue;
      var startTime = new Time();
      startTime.seconds = voxFiniteNumber(seg.start, 0);
      var endTime = new Time();
      endTime.seconds = Math.max(startTime.seconds + 0.1, voxFiniteNumber(seg.end, startTime.seconds + 1.0));

      var trackItem = seq.importMGT(mogrtPath, startTime.ticks, trackIdx, 0);
      if (trackItem) {
        trackItem.end = endTime;
        var mgtComp = trackItem.getMGTComponent();
        if (mgtComp && mgtComp.properties) {
          for (var p = 0; p < mgtComp.properties.numItems; p++) {
            var prop = mgtComp.properties[p];
            if (prop.displayName === "Source Text" || prop.displayName === "Caption Text") {
              prop.setValue(String(seg.text || ""), true);
            }
          }
        }
        created++;
      }
    }

    return voxSafeReturnJson({
      ok: true,
      createdClips: created,
      trackIndex: trackIdx
    });
  } catch (err) {
    return voxSafeReturnJson({
      ok: false,
      error: "MOGRT apply error: " + String(err)
    });
  }
}

  return {
    pingHost: voxPingHost,
    getSequenceContext: voxGetSequenceContext,
    getSequenceDisplayInfo: voxGetSequenceDisplayInfo,
    clearAnimatedCaptions: voxClearAnimatedCaptions,
    syncAnimatedCaptions: voxSyncAnimatedCaptions,
    applyCaptionsToTimeline: voxApplyCaptionsToTimeline,
    applyStyledMogrt: voxApplyStyledMogrt
  };
})();

function voxPingHost() {
  return $._VOX.pingHost();
}
function voxGetSequenceContext(sourceMode) {
  return $._VOX.getSequenceContext(sourceMode);
}
function voxGetSequenceDisplayInfo() {
  return $._VOX.getSequenceDisplayInfo();
}
function voxClearAnimatedCaptions() {
  return $._VOX.clearAnimatedCaptions();
}
function voxSyncAnimatedCaptions(clipsJson) {
  return $._VOX.syncAnimatedCaptions(clipsJson);
}
function voxApplyCaptionsToTimeline(srtFilePath, startOffsetSeconds, styleSummaryJson) {
  return $._VOX.applyCaptionsToTimeline(srtFilePath, startOffsetSeconds, styleSummaryJson);
}
function voxApplyStyledMogrt(mogrtPath, segmentsJson, targetVideoTrackIndex) {
  return $._VOX.applyStyledMogrt(mogrtPath, segmentsJson, targetVideoTrackIndex);
}
