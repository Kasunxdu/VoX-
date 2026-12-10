/**
 * VoXසිංහල by kxcore — Low-GPU Audio-Only Extractor
 * Extracts a tiny mono 16kHz 24kbps MP3 file directly from the source clip
 * using FFmpeg (-vn skips all video decoding/rendering, minimal CPU/GPU/RAM).
 */
(function () {
  var fs = typeof require === "function" ? require("fs") : null;
  var path = typeof require === "function" ? require("path") : null;
  var os = typeof require === "function" ? require("os") : null;
  var childProcess = typeof require === "function" ? require("child_process") : null;

  function resolveFfmpegBinary(extensionRoot) {
    if (fs && path) {
      var candidates = [];
      if (extensionRoot) {
        candidates.push(path.join(extensionRoot, "bin", "ffmpeg.exe"));
      }
      var appData = process.env.APPDATA || (os ? path.join(os.homedir(), "AppData", "Roaming") : "");
      if (appData) {
        candidates.push(path.join(appData, "VoXSinhala_by_kxcore", "bin", "ffmpeg.exe"));
      }
      var localAppData = process.env.LOCALAPPDATA || (os ? path.join(os.homedir(), "AppData", "Local") : "");
      if (localAppData) {
        candidates.push(path.join(localAppData, "Microsoft", "WinGet", "Links", "ffmpeg.exe"));
      }
      candidates.push("C:\\ffmpeg\\bin\\ffmpeg.exe");
      candidates.push("C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe");

      for (var i = 0; i < candidates.length; i++) {
        try {
          if (fs.existsSync(candidates[i])) return candidates[i];
        } catch (e) {}
      }
    }
    return "ffmpeg";
  }

  function extractAudioOnly(options) {
    return new Promise(function (resolve, reject) {
      if (!childProcess || !fs || !path || !os) {
        return reject(new Error("Node.js runtime modules are required for audio extraction."));
      }

      var mediaPath = options.mediaPath;
      var startSec = Math.max(0, Number(options.startSec) || 0);
      var durationSec = Math.max(0.5, Number(options.durationSec) || 10);
      var extensionRoot = options.extensionRoot || "";
      var signal = options.signal;

      if (!mediaPath || !fs.existsSync(mediaPath)) {
        return reject(new Error("Source media file is offline or inaccessible: " + mediaPath));
      }

      var tempDir = path.join(os.tmpdir(), "VoXSinhala_by_kxcore");
      if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
      }

      var outFile = path.join(tempDir, "vox_extract_" + Date.now() + ".mp3");
      var ffmpegBin = resolveFfmpegBinary(extensionRoot);

      // -vn: disable video stream completely (0% GPU decode/render load)
      // -ac 1: mono channel; -ar 16000: 16kHz speech rate; -b:a 24k: fast small upload
      var args = [
        "-y",
        "-ss", String(startSec.toFixed(3)),
        "-t", String(durationSec.toFixed(3)),
        "-i", mediaPath,
        "-vn",
        "-ac", "1",
        "-ar", "16000",
        "-b:a", "24k",
        "-f", "mp3",
        outFile
      ];

      var proc = childProcess.spawn(ffmpegBin, args, { windowsHide: true });
      var stderrLog = "";

      proc.stderr.on("data", function (chunk) {
        stderrLog += chunk.toString();
      });

      if (signal) {
        if (signal.aborted) {
          proc.kill("SIGTERM");
          return reject(new Error("Audio extraction cancelled."));
        }
        signal.addEventListener("abort", function () {
          proc.kill("SIGTERM");
          reject(new Error("Audio extraction cancelled."));
        });
      }

      proc.on("error", function (err) {
        reject(new Error("Failed to launch FFmpeg (" + ffmpegBin + "). Place ffmpeg.exe in extension/bin or system PATH. Details: " + err.message));
      });

      proc.on("close", function (code) {
        if (code === 0 && fs.existsSync(outFile)) {
          resolve({
            audioFilePath: outFile,
            mimeType: "audio/mp3",
            cleanup: function () {
              try {
                if (fs.existsSync(outFile)) fs.unlinkSync(outFile);
              } catch (e) {}
            }
          });
        } else {
          reject(new Error("FFmpeg audio extraction failed (exit " + code + "): " + stderrLog.slice(-240)));
        }
      });
    });
  }

  window.VoxAudioExtractor = {
    extractAudioOnly: extractAudioOnly
  };
})();
