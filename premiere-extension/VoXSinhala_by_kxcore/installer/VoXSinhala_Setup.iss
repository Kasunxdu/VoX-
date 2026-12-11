; ============================================================================
; VoXSinhala_by_kxcore — Windows Inno Setup 6 Script
; Builds: VoXSinhala_by_kxcore_Setup.exe
; Installs Adobe Premiere Pro CEP Extension + writes %APPDATA%\VoXSinhala_by_kxcore\config.json
; ============================================================================

#define MyAppName "VoXSinhala by kxcore"
#define MyAppDisplay "VoXසිංහල by kxcore"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "kxcore"
#define MyAppId "{{9E4A2F7B-7B1D-4C62-9F8E-3A5C8B71D204}"
#define ExtFolderName "VoXSinhala_by_kxcore"

[Setup]
AppId={#MyAppId}
AppName={#MyAppDisplay}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
; Premiere Pro scans 32-bit Common Files on 64-bit Windows:
; C:\Program Files (x86)\Common Files\Adobe\CEP\extensions\VoXSinhala_by_kxcore
DefaultDirName={commoncf32}\Adobe\CEP\extensions\{#ExtFolderName}
DisableDirPage=yes
DisableProgramGroupPage=yes
OutputDir=.\output
OutputBaseFilename=VoXSinhala_by_kxcore_Setup
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
UninstallDisplayName={#MyAppDisplay}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
; Copy CEP Extension files relative to this .iss script (parent directory)
Source: "..\CSXS\*"; DestDir: "{app}\CSXS"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\client\*"; DestDir: "{app}\client"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\host\*"; DestDir: "{app}\host"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\.debug"; DestDir: "{app}"; Flags: ignoreversion
; Bundled static ffmpeg.exe for 0%-GPU audio-only extraction on any Windows PC
Source: "..\bin\*"; DestDir: "{app}\bin"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist

[Registry]
; Enable CEP PlayerDebugMode across Premiere Pro CC 2019-2026+ (CSXS 9 through 14)
Root: HKCU; Subkey: "Software\Adobe\CSXS.9"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.10"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.11"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.12"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.13"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.14"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.15"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.16"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue

[Code]
var
  ApiConfigPage: TWizardPage;
  ApiKeyEdit: TNewEdit;
  LangCombo: TNewComboBox;
  ModelCombo: TNewComboBox;
  FontCombo: TNewComboBox;

function EscapeJsonString(const S: string): string;
var
  I: Integer;
  Ch: Char;
begin
  Result := '';
  for I := 1 to Length(S) do
  begin
    Ch := S[I];
    if Ch = '\' then
      Result := Result + '\\'
    else if Ch = '"' then
      Result := Result + '\"'
    else if (Ch <> #13) and (Ch <> #10) then
      Result := Result + Ch;
  end;
end;

function MapLangCode(const LabelText: string): string;
begin
  if Pos('English', LabelText) > 0 then
    Result := 'en'
  else if Pos('Tamil', LabelText) > 0 then
    Result := 'ta'
  else
    Result := 'si';
end;

function NormalizeModelId(const Raw: string): string;
var
  S: string;
begin
  S := Trim(Raw);
  if Pos('models/', Lowercase(S)) = 1 then
    Delete(S, 1, 7);
  if S = '' then
    S := 'gemini-3.5-flash-lite';
  Result := S;
end;

procedure InitializeWizard();
var
  LblKey, LblLang, LblModel, LblFont, LblHint: TNewStaticText;
begin
  ApiConfigPage := CreateCustomPage(
    wpSelectTasks,
    'Gemini API & Caption Preferences',
    'Configure your Google Gemini API key, default caption language, and font for Premiere Pro.'
  );

  LblKey := TNewStaticText.Create(ApiConfigPage);
  LblKey.Parent := ApiConfigPage.Surface;
  LblKey.Left := 0;
  LblKey.Top := 2;
  LblKey.Caption := 'Gemini API Key (saved locally to %APPDATA%\VoXSinhala_by_kxcore\config.json):';

  ApiKeyEdit := TNewEdit.Create(ApiConfigPage);
  ApiKeyEdit.Parent := ApiConfigPage.Surface;
  ApiKeyEdit.Left := 0;
  ApiKeyEdit.Top := 20;
  ApiKeyEdit.Width := ApiConfigPage.SurfaceWidth;
  ApiKeyEdit.PasswordChar := '*';
  ApiKeyEdit.Text := '';

  LblLang := TNewStaticText.Create(ApiConfigPage);
  LblLang.Parent := ApiConfigPage.Surface;
  LblLang.Left := 0;
  LblLang.Top := 50;
  LblLang.Caption := 'Default Caption Language:';

  LangCombo := TNewComboBox.Create(ApiConfigPage);
  LangCombo.Parent := ApiConfigPage.Surface;
  LangCombo.Left := 0;
  LangCombo.Top := 68;
  LangCombo.Width := ApiConfigPage.SurfaceWidth;
  LangCombo.Style := csDropDownList;
  LangCombo.Items.Add('Sinhala (si)');
  LangCombo.Items.Add('English (en)');
  LangCombo.Items.Add('Tamil (ta)');
  LangCombo.ItemIndex := 0;

  LblModel := TNewStaticText.Create(ApiConfigPage);
  LblModel.Parent := ApiConfigPage.Surface;
  LblModel.Left := 0;
  LblModel.Top := 98;
  LblModel.Caption := 'Default Gemini Transcription Model (select or type custom ID):';

  ModelCombo := TNewComboBox.Create(ApiConfigPage);
  ModelCombo.Parent := ApiConfigPage.Surface;
  ModelCombo.Left := 0;
  ModelCombo.Top := 116;
  ModelCombo.Width := ApiConfigPage.SurfaceWidth;
  ModelCombo.Style := csDropDown;
  ModelCombo.Items.Add('gemini-3.5-flash-lite');
  ModelCombo.Items.Add('gemini-4-hydrogen');
  ModelCombo.Items.Add('gemini-3.5-transcribe');
  ModelCombo.Items.Add('gemini-4-neon');
  ModelCombo.ItemIndex := 0;

  LblFont := TNewStaticText.Create(ApiConfigPage);
  LblFont.Parent := ApiConfigPage.Surface;
  LblFont.Left := 0;
  LblFont.Top := 146;
  LblFont.Caption := 'Default Caption Font (Windows PC Fonts are auto-scanned in panel):';

  FontCombo := TNewComboBox.Create(ApiConfigPage);
  FontCombo.Parent := ApiConfigPage.Surface;
  FontCombo.Left := 0;
  FontCombo.Top := 164;
  FontCombo.Width := ApiConfigPage.SurfaceWidth;
  FontCombo.Style := csDropDownList;
  FontCombo.Items.Add('Nirmala UI');
  FontCombo.Items.Add('Noto Sans Sinhala');
  FontCombo.Items.Add('Iskoola Pota');
  FontCombo.Items.Add('Latha');
  FontCombo.Items.Add('Segoe UI');
  FontCombo.ItemIndex := 0;

  LblHint := TNewStaticText.Create(ApiConfigPage);
  LblHint.Parent := ApiConfigPage.Surface;
  LblHint.Left := 0;
  LblHint.Top := 196;
  LblHint.Width := ApiConfigPage.SurfaceWidth;
  LblHint.WordWrap := True;
  LblHint.Caption := 'You can skip entering the key now and set/test it anytime inside the VoXසිංහල panel in Premiere Pro.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ConfigDir, ConfigFile, JsonBody, ApiKeyVal, LangCodeVal, ModelVal, FontVal: string;
begin
  if CurStep = ssPostInstall then
  begin
    ConfigDir := ExpandConstant('{userappdata}\{#ExtFolderName}');
    if not DirExists(ConfigDir) then
      ForceDirectories(ConfigDir);

    ConfigFile := ConfigDir + '\config.json';
    ApiKeyVal := Trim(ApiKeyEdit.Text);
    LangCodeVal := MapLangCode(LangCombo.Text);
    ModelVal := NormalizeModelId(ModelCombo.Text);
    FontVal := FontCombo.Text;

    // Preserve existing config.json if upgrading and user left API key blank
    if (ApiKeyVal = '') and FileExists(ConfigFile) then
      Exit;

    JsonBody :=
      '{' + #13#10 +
      '  "geminiApiKey": "' + EscapeJsonString(ApiKeyVal) + '",' + #13#10 +
      '  "defaultLanguage": "' + EscapeJsonString(LangCodeVal) + '",' + #13#10 +
      '  "model": "' + EscapeJsonString(ModelVal) + '",' + #13#10 +
      '  "customModels": [],' + #13#10 +
      '  "defaultFont": "' + EscapeJsonString(FontVal) + '",' + #13#10 +
      '  "customPresets": []' + #13#10 +
      '}' + #13#10;

    SaveStringToFile(ConfigFile, JsonBody, False);
  end;
end;
