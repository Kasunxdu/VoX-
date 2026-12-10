/**
 * VoXසිංහල by kxcore — ExtendScript Host Bridge (ES3 Compatible)
 * Runs inside Adobe Premiere Pro's ExtendScript engine.
 * Safe ASCII identifiers; returns JSON strings back to the CEP panel.
 */

if (typeof JSON === "undefined") {
  JSON = {};
}
if (typeof JSON.stringify !== "function") {
  JSON.stringify = function (obj) {
    var t = typeof obj;
    if (t !== "object" || obj === null) {
      if (t === "string") {
        return '"' + obj.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r") + '"';
      }
      return String(obj);
    }
    var n, v, json = [], arr = (obj && obj.constructor === Array);
    for (n in obj) {
      if (obj.hasOwnProperty(n)) {
        v = obj[n];
        t = typeof v;
        if (t === "string") {
          v = '"' + v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r") + '"';
        } else if (t === "object" && v !== null) {
          v = JSON.stringify(v);
        }
        json.push((arr ? "" : '"' + n + '":') + String(v));
      }
    }
    return (arr ? "[" : "{") + String(json) + (arr ? "]" : "}");
  };
}
if (typeof JSON.parse !== "function") {
  JSON.parse = function (str) {
    return eval("(" + str + ")");
  };
}

var VOX_TICKS_PER_SEC = 254016000000;
var VOX_INVALID_TICKS = "-101606400000000";

function voxTicksOrTimeToSeconds(val) {
  if (val === null || typeof val === "undefined") return NaN;
  if (typeof val === "object") {
    if (typeof val.seconds === "number" && !isNaN(val.seconds)) {
      return val.seconds;
    }
    if (typeof val.ticks !== "undefined") {
      var tkObj = parseFloat(val.ticks);
      return isNaN(tkObj) ? NaN : (tkObj / VOX_TICKS_PER_SEC);
    }
  }
  if (typeof val === "number") {
    return val;
  }
  var parsed = parseFloat(val);
  if (isNaN(parsed)) return NaN;
  // Large values are Premiere ticks; smaller numbers are already seconds
  if (Math.abs(parsed) > 10000000) {
    return parsed / VOX_TICKS_PER_SEC;
  }
  return parsed;
}

function voxIsValidTimeObject(timeObj) {
  if (!timeObj) return false;
  if (typeof timeObj.ticks !== "undefined" && String(timeObj.ticks) === VOX_INVALID_TICKS) {
    return false;
  }
  var sec = voxTicksOrTimeToSeconds(timeObj);
  if (isNaN(sec) || sec < 0 || sec > 8640000) return false;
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
          if (!isNaN(sIn) && sIn >= 0 && sIn < 8640000) return sIn;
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
          if (!isNaN(sOut) && sOut >= 0 && sOut < 8640000) return sOut;
        }
      }
    }
  } catch (e) {}
  return NaN;
}

function voxComputeSequenceDurationSeconds(seq) {
  var endSec = voxTicksOrTimeToSeconds(seq.end);
  if (!isNaN(endSec) && endSec > 0 && endSec < 8640000) {
    return endSec;
  }
  var maxEnd = 0;
  var t, c, track, clip, cEnd;
  if (seq.videoTracks) {
    for (t = 0; t < seq.videoTracks.numTracks; t++) {
      track = seq.videoTracks[t];
      if (!track || !track.clips) continue;
      for (c = 0; c < track.clips.numItems; c++) {
        clip = track.clips[c];
        if (clip && clip.end) {
          cEnd = voxTicksOrTimeToSeconds(clip.end);
          if (!isNaN(cEnd) && cEnd > maxEnd) maxEnd = cEnd;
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
          if (!isNaN(cEnd) && cEnd > maxEnd) maxEnd = cEnd;
        }
      }
    }
  }
  return maxEnd;
}

/**
 * Lightweight Premiere Pro host ping to confirm live CEP <-> ExtendScript connection.
 */
function voxPingHost() {
  try {
    var hasProject = Boolean(app.project);
    var seq = hasProject ? app.project.activeSequence : null;
    return JSON.stringify({
      ok: true,
      appVersion: app.version || "",
      projectName: hasProject ? (app.project.name || "Untitled") : "",
      hasSequence: Boolean(seq),
      sequenceName: seq ? seq.name : ""
    });
  } catch (err) {
    return JSON.stringify({ ok: false, error: String(err) });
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
    if (!app.project) {
      return JSON.stringify({
        ok: false,
        errorCode: "NO_PROJECT",
        error: "No Premiere Pro project is open."
      });
    }

    if (!app.project.activeSequence) {
      return JSON.stringify({
        ok: false,
        errorCode: "NO_SEQUENCE",
        projectName: app.project.name || "",
        error: "No active sequence open in Premiere Pro. Open a sequence first."
      });
    }

    var seq = app.project.activeSequence;
    var projectName = app.project.name || "Premiere Project";
    var fps = 25;
    if (seq.timebase) {
      var tb = parseFloat(seq.timebase);
      if (tb > 0) {
        fps = Math.round((VOX_TICKS_PER_SEC / tb) * 100) / 100;
      }
    }

    if (sourceMode === "selected_clips" || sourceMode === "selected_clip") {
      var selection = seq.getSelection ? seq.getSelection() : [];
      if (!selection || selection.length === 0) {
        return JSON.stringify({
          ok: false,
          mode: "selected_clips",
          errorCode: "NO_CLIP_SELECTED",
          projectName: projectName,
          sequenceName: seq.name,
          fps: fps,
          error: "No clip selected on timeline '" + seq.name + "'. Select clip(s) or switch to Selected Sequence / In-Out Range."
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
          mPath = item.projectItem.getMediaPath ? (item.projectItem.getMediaPath() || "") : "";
        } catch (mpErr) {
          mPath = "";
        }

        if (!mPath) {
          offlineCount++;
          continue;
        }

        var sIn = item.inPoint ? voxTicksOrTimeToSeconds(item.inPoint) : 0;
        var sOut = item.outPoint ? voxTicksOrTimeToSeconds(item.outPoint) : 0;
        var tlStart = item.start ? voxTicksOrTimeToSeconds(item.start) : 0;
        var tlEnd = item.end ? voxTicksOrTimeToSeconds(item.end) : 0;
        var dur = Math.max(0.1, (!isNaN(tlEnd) && !isNaN(tlStart) && tlEnd > tlStart) ? (tlEnd - tlStart) : (sOut - sIn));

        var key = mPath + "|" + tlStart.toFixed(3) + "|" + tlEnd.toFixed(3);
        var mType = item.mediaType || "";

        if (!dedupMap[key]) {
          dedupMap[key] = {
            clipName: item.name,
            mediaType: mType,
            mediaPath: mPath,
            sourceInSeconds: isNaN(sIn) ? 0 : sIn,
            sourceOutSeconds: isNaN(sOut) ? dur : sOut,
            extractStartSeconds: isNaN(sIn) ? 0 : sIn,
            extractDurationSeconds: dur,
            durationSeconds: dur,
            timelineStartSeconds: isNaN(tlStart) ? 0 : tlStart,
            timelineEndSeconds: isNaN(tlEnd) ? dur : tlEnd
          };
          rawSelected.push(dedupMap[key]);
        } else if (mType === "Audio") {
          // Prefer audio track item bounds when V+A linked clips are both selected
          dedupMap[key].mediaType = "Audio";
          dedupMap[key].clipName = item.name;
        }
      }

      if (rawSelected.length === 0) {
        return JSON.stringify({
          ok: false,
          mode: "selected_clips",
          errorCode: "NO_MEDIA_PATH",
          projectName: projectName,
          sequenceName: seq.name,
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
        totalSelectedDur += rawSelected[k].durationSeconds;
      }

      return JSON.stringify({
        ok: true,
        mode: "selected_clips",
        projectName: projectName,
        sequenceName: seq.name,
        fps: fps,
        frameWidth: Number(seq.frameSizeHorizontal) || 1920,
        frameHeight: Number(seq.frameSizeVertical) || 1080,
        selectedCount: rawSelected.length,
        clipName: primary.clipName,
        mediaPath: primary.mediaPath,
        sourceInSeconds: primary.sourceInSeconds,
        sourceOutSeconds: primary.sourceOutSeconds,
        durationSeconds: Math.max(0.1, totalSelectedDur),
        timelineStartSeconds: primary.timelineStartSeconds,
        timelineEndSeconds: rawSelected[rawSelected.length - 1].timelineEndSeconds,
        selectedClips: rawSelected
      });
    }

    // Selected Sequence or In-Out Range mode
    var seqTotalDur = voxComputeSequenceDurationSeconds(seq);
    var seqIn = 0;
    var seqOut = seqTotalDur;
    var resolvedMode = sourceMode === "in_out_range" ? "in_out_range" : "selected_sequence";
    var inOutState = "full_sequence";

    if (resolvedMode === "in_out_range") {
      var inPt = voxReadSequencePointSeconds(seq, "in");
      var outPt = voxReadSequencePointSeconds(seq, "out");
      var hasIn = !isNaN(inPt);
      var hasOut = !isNaN(outPt);

      if (hasIn && hasOut) {
        if (outPt <= inPt) {
          return JSON.stringify({
            ok: false,
            mode: "in_out_range",
            errorCode: "INVALID_IN_OUT_RANGE",
            projectName: projectName,
            sequenceName: seq.name,
            fps: fps,
            error: "Out point must be after In point on sequence '" + seq.name + "'."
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
        return JSON.stringify({
          ok: false,
          mode: "in_out_range",
          errorCode: "NO_IN_OUT_RANGE",
          projectName: projectName,
          sequenceName: seq.name,
          fps: fps,
          error: "No In/Out range marked on '" + seq.name + "'. Press I and O on the timeline, or switch to Selected Sequence."
        });
      }
    }

    var audioSegments = [];
    if (seq.audioTracks && seq.audioTracks.numTracks > 0) {
      for (var t = 0; t < seq.audioTracks.numTracks; t++) {
        var track = seq.audioTracks[t];
        if (!track || track.isMuted()) continue;
        for (var c = 0; c < track.clips.numItems; c++) {
          var clip = track.clips[c];
          if (!clip || !clip.projectItem) continue;

          var clipPath = "";
          try {
            clipPath = clip.projectItem.getMediaPath ? (clip.projectItem.getMediaPath() || "") : "";
          } catch (cpErr) {
            clipPath = "";
          }
          if (!clipPath) continue;

          var cStart = voxTicksOrTimeToSeconds(clip.start);
          var cEnd = voxTicksOrTimeToSeconds(clip.end);
          var cIn = clip.inPoint ? voxTicksOrTimeToSeconds(clip.inPoint) : 0;
          var cOut = clip.outPoint ? voxTicksOrTimeToSeconds(clip.outPoint) : (cEnd - cStart);

          if (!isNaN(cStart) && !isNaN(cEnd) && cEnd > seqIn && cStart < seqOut) {
            var overlapStart = Math.max(seqIn, cStart);
            var overlapEnd = Math.min(seqOut, cEnd);
            var overlapDur = overlapEnd - overlapStart;
            if (overlapDur < 0.05) continue;

            var extractStart = Math.max(0, (isNaN(cIn) ? 0 : cIn) + (overlapStart - cStart));
            audioSegments.push({
              trackIndex: t,
              clipName: clip.name,
              mediaPath: clipPath,
              clipStartSeconds: cStart,
              clipEndSeconds: cEnd,
              sourceInSeconds: isNaN(cIn) ? 0 : cIn,
              sourceOutSeconds: isNaN(cOut) ? overlapDur : cOut,
              extractStartSeconds: extractStart,
              extractDurationSeconds: overlapDur,
              timelineStartSeconds: overlapStart,
              timelineEndSeconds: overlapEnd
            });
          }
        }
      }
    }

    audioSegments.sort(function (a, b) {
      return a.timelineStartSeconds - b.timelineStartSeconds;
    });

    if (audioSegments.length === 0) {
      return JSON.stringify({
        ok: false,
        mode: resolvedMode,
        errorCode: "NO_AUDIO_IN_RANGE",
        projectName: projectName,
        sequenceName: seq.name,
        fps: fps,
        rangeInSeconds: seqIn,
        rangeOutSeconds: seqOut,
        durationSeconds: Math.max(0.1, seqOut - seqIn),
        error: "No unmuted audio clips with valid media files found in " +
          (resolvedMode === "in_out_range" ? "the marked In-Out range." : "sequence '" + seq.name + "'.")
      });
    }

    return JSON.stringify({
      ok: true,
      mode: resolvedMode,
      inOutState: inOutState,
      projectName: projectName,
      sequenceName: seq.name,
      fps: fps,
      frameWidth: Number(seq.frameSizeHorizontal) || 1920,
      frameHeight: Number(seq.frameSizeVertical) || 1080,
      rangeInSeconds: seqIn,
      rangeOutSeconds: seqOut,
      durationSeconds: Math.max(0.1, seqOut - seqIn),
      timelineStartSeconds: seqIn,
      audioSegments: audioSegments
    });
  } catch (err) {
    return JSON.stringify({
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
    if (!app.project || !app.project.activeSequence) {
      return JSON.stringify({
        ok: false,
        frameWidth: 1920,
        frameHeight: 1080,
        fps: 25,
        error: "No active sequence open in Premiere Pro."
      });
    }
    var seq = app.project.activeSequence;
    var fps = 25;
    if (seq.timebase) {
      var tb = parseFloat(seq.timebase);
      if (tb > 0) fps = Math.round((VOX_TICKS_PER_SEC / tb) * 100) / 100;
    }
    return JSON.stringify({
      ok: true,
      sequenceName: seq.name,
      frameWidth: Number(seq.frameSizeHorizontal) || 1920,
      frameHeight: Number(seq.frameSizeVertical) || 1080,
      fps: fps,
      videoTrackCount: seq.videoTracks ? seq.videoTracks.numTracks : 0
    });
  } catch (err) {
    return JSON.stringify({ ok: false, frameWidth: 1920, frameHeight: 1080, fps: 25, error: String(err) });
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
    if (!app.project || !app.project.activeSequence) {
      return JSON.stringify({ ok: false, error: "No active sequence open in Premiere Pro." });
    }
    var seq = app.project.activeSequence;
    var res = voxRemoveExistingCaptionClips(seq);
    voxResetCaptionBin("VoXSinhala_Captions");
    try {
      var pos = seq.getPlayerPosition();
      if (pos) seq.setPlayerPosition(pos.ticks);
    } catch (eRef) {}
    return JSON.stringify({ ok: true, removedCount: res.removed });
  } catch (err) {
    return JSON.stringify({ ok: false, error: String(err) });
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
    if (!app.project || !app.project.activeSequence) {
      return JSON.stringify({
        ok: false,
        error: "No active sequence open in Premiere Pro."
      });
    }

    var clips = JSON.parse(clipsJson);
    var seq = app.project.activeSequence;

    var prevCleanup = voxRemoveExistingCaptionClips(seq);
    var bin = voxResetCaptionBin("VoXSinhala_Captions");

    if (!clips || clips.length === 0) {
      try {
        var emptyPos = seq.getPlayerPosition();
        if (emptyPos) seq.setPlayerPosition(emptyPos.ticks);
      } catch (e0) {}
      return JSON.stringify({
        ok: true,
        placedCount: 0,
        removedCount: prevCleanup.removed,
        sequenceName: seq.name,
        note: "Cleared VoXSinhala caption track."
      });
    }

    var trackInfo = voxEnsureCaptionVideoTrack(seq, prevCleanup.trackIndex);
    seq = app.project.activeSequence;
    var targetTrack = trackInfo.track;
    if (!targetTrack) {
      return JSON.stringify({
        ok: false,
        error: "Could not locate or create a dedicated Video Track for captions."
      });
    }

    // Batch import all PNG frames at once
    var importPaths = [];
    for (var i = 0; i < clips.length; i++) {
      if (clips[i] && clips[i].pngPath) {
        importPaths.push(clips[i].pngPath);
      }
    }
    if (importPaths.length === 0) {
      return JSON.stringify({ ok: false, error: "No rendered caption frames provided." });
    }

    var imported = app.project.importFiles(importPaths, true, bin, false);
    if (!imported) {
      return JSON.stringify({ ok: false, error: "Premiere Pro failed to import rendered caption PNGs." });
    }

    // Index imported items by lowercased path and name
    var itemByPath = {};
    var itemByName = {};
    for (var b = 0; b < bin.children.numItems; b++) {
      var child = bin.children[b];
      if (!child) continue;
      if (child.name) {
        itemByName[child.name.toLowerCase()] = child;
      }
      try {
        if (child.getMediaPath) {
          var mp = child.getMediaPath();
          if (mp) itemByPath[mp.toLowerCase()] = child;
        }
      } catch (ePath) {}
    }

    // Ensure chronological placement so trimming trackItem.end never collides with the next frame
    clips.sort(function (a, b) {
      return (Number(a.startSeconds) || 0) - (Number(b.startSeconds) || 0);
    });

    var placedCount = 0;
    for (var k = 0; k < clips.length; k++) {
      var spec = clips[k];
      var pKey = String(spec.pngPath || "").toLowerCase();
      var projItem = itemByPath[pKey];
      if (!projItem) {
        var baseName = String(spec.pngPath || "").split(/[\\/]/).pop().toLowerCase();
        projItem = itemByName[baseName] || itemByName[String(spec.id || "").toLowerCase()];
      }
      if (!projItem) continue;

      var startSec = Math.max(0, Number(spec.startSeconds) || 0);
      var endSec = Math.max(startSec + 0.08, Number(spec.endSeconds) || (startSec + 1.0));

      targetTrack.overwriteClip(projItem, startSec);

      var placedItem = voxFindPlacedTrackItem(targetTrack, projItem, startSec);
      if (placedItem) {
        var endTime = new Time();
        endTime.seconds = endSec;
        try {
          placedItem.end = endTime;
        } catch (eEnd) {}
        try {
          placedItem.name = spec.id || ("VOXCAP_" + (k + 1));
        } catch (eName) {}
        voxApplyClipMotionKeyframes(placedItem, spec);
        placedCount++;
      }
    }

    // Refresh Program Monitor frame immediately
    try {
      var curPos = seq.getPlayerPosition();
      if (curPos) {
        seq.setPlayerPosition(curPos.ticks);
      }
    } catch (eRefresh) {}

    return JSON.stringify({
      ok: true,
      placedCount: placedCount,
      removedCount: prevCleanup.removed,
      trackIndex: trackInfo.trackIndex,
      trackName: targetTrack.name || ("V" + (trackInfo.trackIndex + 1)),
      sequenceName: seq.name,
      note: "Synced " + placedCount + " animated caption clip(s) to " + (targetTrack.name || ("V" + (trackInfo.trackIndex + 1))) + "."
    });
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: "Failed to sync animated captions: " + String(err)
    });
  }
}

/**
 * Imports the generated Sinhala .srt file into the project bin and attaches it
 * to the active sequence caption track (or top video track fallback).
 */
function voxApplyCaptionsToTimeline(srtFilePath, startOffsetSeconds, styleSummaryJson) {
  try {
    if (!app.project || !app.project.activeSequence) {
      return JSON.stringify({
        ok: false,
        error: "No active sequence open in Premiere Pro."
      });
    }

    var seq = app.project.activeSequence;
    var bin = voxGetOrCreateBin("VoXSinhala_Captions");

    var importOk = app.project.importFiles([srtFilePath], true, bin, false);
    if (!importOk) {
      return JSON.stringify({
        ok: false,
        error: "Premiere Pro could not import SRT file: " + srtFilePath
      });
    }

    var srtItem = null;
    for (var i = bin.children.numItems - 1; i >= 0; i--) {
      var candidate = bin.children[i];
      if (candidate && candidate.getMediaPath && candidate.getMediaPath().toLowerCase() === srtFilePath.toLowerCase()) {
        srtItem = candidate;
        break;
      }
    }
    if (!srtItem && bin.children.numItems > 0) {
      srtItem = bin.children[bin.children.numItems - 1];
    }

    var offsetTime = new Time();
    offsetTime.seconds = parseFloat(startOffsetSeconds) || 0;

    var attachedToCaptionTrack = false;
    var methodNote = "";

    if (typeof seq.createCaptionTrack === "function" && srtItem) {
      try {
        seq.createCaptionTrack(srtItem, offsetTime.ticks);
        attachedToCaptionTrack = true;
        methodNote = "Created native Caption Track on sequence '" + seq.name + "'.";
      } catch (capErr) {
        methodNote = "seq.createCaptionTrack fallback triggered: " + String(capErr);
      }
    }

    if (!attachedToCaptionTrack && srtItem && seq.videoTracks && seq.videoTracks.numTracks > 0) {
      try {
        var topTrack = seq.videoTracks[seq.videoTracks.numTracks - 1];
        topTrack.insertClip(srtItem, offsetTime.seconds);
        attachedToCaptionTrack = true;
        methodNote = "Inserted SRT caption clip onto top video track (" + topTrack.name + ").";
      } catch (insErr) {
        methodNote = "Imported SRT into 'VoXSinhala_Captions' bin. Drag onto Caption track manually if prompted (" + String(insErr) + ").";
      }
    }

    return JSON.stringify({
      ok: true,
      attachedToCaptionTrack: attachedToCaptionTrack,
      sequenceName: seq.name,
      binName: "VoXSinhala_Captions",
      srtFilePath: srtFilePath,
      note: methodNote || "SRT imported into 'VoXSinhala_Captions' bin."
    });
  } catch (err) {
    return JSON.stringify({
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
    var seq = app.project.activeSequence;
    if (!seq) {
      return JSON.stringify({ ok: false, error: "No active sequence." });
    }
    var segments = eval("(" + segmentsJson + ")");
    var trackIdx = typeof targetVideoTrackIndex === "number" ? targetVideoTrackIndex : 1;
    var created = 0;

    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      var startTime = new Time();
      startTime.seconds = seg.start;
      var endTime = new Time();
      endTime.seconds = seg.end;

      var trackItem = seq.importMGT(mogrtPath, startTime.ticks, trackIdx, 0);
      if (trackItem) {
        trackItem.end = endTime;
        var mgtComp = trackItem.getMGTComponent();
        if (mgtComp && mgtComp.properties) {
          for (var p = 0; p < mgtComp.properties.numItems; p++) {
            var prop = mgtComp.properties[p];
            if (prop.displayName === "Source Text" || prop.displayName === "Caption Text") {
              prop.setValue(seg.text, true);
            }
          }
        }
        created++;
      }
    }

    return JSON.stringify({
      ok: true,
      createdClips: created,
      trackIndex: trackIdx
    });
  } catch (err) {
    return JSON.stringify({
      ok: false,
      error: "MOGRT apply error: " + String(err)
    });
  }
}
