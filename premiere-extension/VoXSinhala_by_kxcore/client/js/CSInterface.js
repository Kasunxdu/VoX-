/**
 * Lightweight Adobe CEP CSInterface Bridge for VoXසිංහල by kxcore
 * Communicates with hostscript.jsx and queries CEP environment paths.
 */
function CSInterface() {}

CSInterface.prototype.evalScript = function (script, callback) {
  if (window.__adobe_cep__) {
    window.__adobe_cep__.evalScript(script, callback);
  } else if (typeof callback === "function") {
    callback(JSON.stringify({ ok: false, error: "Not running inside Adobe CEP host." }));
  }
};

CSInterface.prototype.getSystemPath = function (pathType) {
  if (!window.__adobe_cep__) {
    return "";
  }
  var sysPath = window.__adobe_cep__.getSystemPath(pathType) || "";
  if (!sysPath) {
    return "";
  }
  try {
    sysPath = decodeURIComponent(sysPath);
  } catch (e) {
    try {
      sysPath = decodeURI(sysPath);
    } catch (e2) {}
  }

  var isWindows =
    (typeof process !== "undefined" && process.platform === "win32") ||
    (typeof navigator !== "undefined" && /Win/i.test(navigator.platform || navigator.userAgent || ""));

  if (isWindows) {
    // CEP on Windows commonly returns file:///C:/Program%20Files%20(x86)/...
    sysPath = sysPath
      .replace(/^file:\/\/\/([a-zA-Z]:)/, "$1")
      .replace(/^file:\/\/localhost\/([a-zA-Z]:)/i, "$1")
      .replace(/^file:\/\//i, "\\\\")
      .replace(/\//g, "\\");
  } else {
    sysPath = sysPath.replace(/^file:\/\//i, "");
  }
  return sysPath;
};

CSInterface.prototype.addEventListener = function (type, listener, obj) {
  if (window.__adobe_cep__) {
    window.__adobe_cep__.addEventListener(type, listener, obj);
  }
};

CSInterface.prototype.getHostEnvironment = function () {
  if (window.__adobe_cep__) {
    var raw = window.__adobe_cep__.getHostEnvironment();
    try {
      return JSON.parse(raw);
    } catch (e) {
      if (typeof console !== "undefined" && console.error) {
        console.error("[VoXSinhala CSInterface] Failed to parse getHostEnvironment raw response:", raw, e);
      }
    }
  }
  return { appName: "PPRO", appVersion: "24.0" };
};

CSInterface.SystemPath = {
  USER_DATA: "userData",
  COMMON_FILES: "commonFiles",
  MY_DOCUMENTS: "myDocuments",
  EXTENSION: "extension"
};
