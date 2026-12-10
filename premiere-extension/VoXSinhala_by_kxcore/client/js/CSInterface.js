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
  if (window.__adobe_cep__) {
    return window.__adobe_cep__.getSystemPath(pathType);
  }
  return "";
};

CSInterface.prototype.addEventListener = function (type, listener, obj) {
  if (window.__adobe_cep__) {
    window.__adobe_cep__.addEventListener(type, listener, obj);
  }
};

CSInterface.prototype.getHostEnvironment = function () {
  if (window.__adobe_cep__) {
    return JSON.parse(window.__adobe_cep__.getHostEnvironment());
  }
  return { appName: "PPRO", appVersion: "24.0" };
};

CSInterface.SystemPath = {
  USER_DATA: "userData",
  COMMON_FILES: "commonFiles",
  MY_DOCUMENTS: "myDocuments",
  EXTENSION: "extension"
};
