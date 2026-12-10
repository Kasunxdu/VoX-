import { CaptionLanguage, CaptionSegment, CaptionStyleSettings } from "../types/caption";

export function cleanCaptionFillerWords(
  text: string,
  language: CaptionLanguage = "si"
): string {
  if (!text) return "";
  let out = text;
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

export function cleanSinhalaFillerWords(text: string): string {
  return cleanCaptionFillerWords(text, "si");
}

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.floor((safe % 1) * 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(ms).padStart(2, "0")}`;
}

export function formatSrtTime(seconds: number): string {
  const msTotal = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(msTotal / 3600000);
  const m = Math.floor((msTotal % 3600000) / 60000);
  const s = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

export function buildSrtString(
  segments: CaptionSegment[],
  timingOffset: number,
  cleanFillers: boolean,
  language: CaptionLanguage = "si"
): string {
  return segments
    .map((seg, idx) => {
      const start = Math.max(0, seg.start + timingOffset);
      const end = Math.max(start + 0.25, seg.end + timingOffset);
      const text = cleanFillers
        ? cleanCaptionFillerWords(seg.text, language)
        : seg.text.trim();
      return `${idx + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(end)}\n${text}\n`;
    })
    .join("\n");
}

export function hexToRgba(hex: string, opacityPercent: number): string {
  let clean = (hex || "#000000").replace("#", "");
  if (clean.length === 3) {
    clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
  }
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const a = Math.max(0, Math.min(100, opacityPercent)) / 100;
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
}

export function computeCaptionTextShadow(s: CaptionStyleSettings): string {
  const layers: string[] = [];
  if (s.glowIntensity > 0 && s.glowRadius > 0) {
    const spreadPx = Math.round((s.glowSpread / 100) * 24);
    layers.push(`0 0 ${s.glowRadius}px ${hexToRgba(s.highlightColor, s.glowIntensity)}`);
    layers.push(
      `0 0 ${s.glowRadius + spreadPx}px ${hexToRgba(s.highlightColor, Math.round(s.glowIntensity * 0.55))}`
    );
  }
  if (s.dropShadowEnabled) {
    const rad = (s.shadowAngle * Math.PI) / 180;
    const dx = Math.round(Math.cos(rad) * s.shadowDistance);
    const dy = Math.round(Math.sin(rad) * s.shadowDistance);
    layers.push(`${dx}px ${dy}px ${s.shadowBlur}px ${hexToRgba(s.shadowColor, s.shadowOpacity)}`);
  }
  return layers.length > 0 ? layers.join(", ") : "none";
}

/**
 * Low-GPU browser-side audio-only extractor:
 * Decodes uploaded audio/video clip into a lightweight 16kHz mono WAV base64 buffer
 * so uploads stay tiny and fast.
 */
export async function extractLightweightMonoAudioBase64(file: File): Promise<{
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  sizeKb: number;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();

  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const targetRate = 16000;
    const length = Math.max(1, Math.floor(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, length, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);

    const rendered = await offline.startRendering();
    const pcm = rendered.getChannelData(0);
    const wavBuffer = encodeMono16BitWav(pcm, targetRate);
    const bytes = new Uint8Array(wavBuffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }

    return {
      audioBase64: btoa(binary),
      mimeType: "audio/wav",
      durationSec: decoded.duration,
      sizeKb: Math.round(bytes.length / 1024),
    };
  } catch {
    // Fallback: send raw file bytes if browser cannot decode container natively
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return {
      audioBase64: btoa(binary),
      mimeType: file.type && file.type.startsWith("audio/") ? file.type : "audio/mp3",
      durationSec: 10,
      sizeKb: Math.round(bytes.length / 1024),
    };
  } finally {
    await ctx.close();
  }
}

function encodeMono16BitWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return buffer;
}
