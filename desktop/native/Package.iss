; Native client and a relocatable Python/PostgreSQL runtime. No data files are build inputs.
[Setup]
AppId=ShirOS-Native
AppName=ShirOS Native
AppVersion={#Version}
VersionInfoVersion={#Version}.0
VersionInfoProductVersion={#Version}.0
DefaultDirName={localappdata}\Programs\ShirOS-Native
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DefaultGroupName=ShirOS Native
DisableProgramGroupPage=yes
AllowNoIcons=yes
OutputDir={#Output}
OutputBaseFilename=ShirOS-Native-{#Version}-Setup
SetupIconFile={#Project}\desktop\shiros-icon.ico
UninstallDisplayIcon={app}\ShirOS.Native.exe
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
CloseApplicationsFilter=ShirOS.Native.exe
[Tasks]
Name: desktopicon; Description: "创建桌面快捷方式"; Flags: unchecked
[Files]
Source: "{#Payload}\*"; DestDir: "{app}"; Excludes: "__pycache__,*.pyc"; Flags: recursesubdirs createallsubdirs ignoreversion
[Icons]
Name: "{group}\ShirOS Native"; Filename: "{app}\ShirOS.Native.exe"; WorkingDir: "{app}"
Name: "{userdesktop}\ShirOS Native"; Filename: "{app}\ShirOS.Native.exe"; WorkingDir: "{app}"; Tasks: desktopicon
[Run]
Filename: "{app}\ShirOS.Native.exe"; Description: "启动 ShirOS Native"; Flags: postinstall nowait skipifsilent
[UninstallDelete]
Type: files; Name: "{app}\workspace.path"
[Code]
var
  WorkspacePage: TInputQueryWizardPage;

function IsWorkspace(const S: String): Boolean;
begin
  Result := FileExists(AddBackslash(S) + 'scripts\local_db.py') and FileExists(AddBackslash(S) + 'src\shiros\cli.py') and FileExists(AddBackslash(S) + '.venv\Scripts\python.exe');
end;

procedure BrowseWorkspace(Sender: TObject);
var Folder: String;
begin
  Folder := WorkspacePage.Values[0];
  if BrowseForFolder('选择已有的 ShirOS 工作区', Folder, False) then WorkspacePage.Values[0] := Folder;
end;

procedure InitializeWizard;
var Candidate: String; Browse: TNewButton;
begin
  WorkspacePage := CreateInputQueryPage(wpSelectDir, '选择 ShirOS 工作区', '可以沿用已有 ShirOS 的资料', '选择已有工作区目录，或留空以使用原生版的本机资料库。');
  WorkspacePage.Add('已有工作区', False);
  WorkspacePage.Edits[0].Width := WorkspacePage.SurfaceWidth - ScaleX(82);
  Browse := TNewButton.Create(WorkspacePage);
  Browse.Parent := WorkspacePage.Surface;
  Browse.SetBounds(WorkspacePage.Edits[0].Width + ScaleX(8), WorkspacePage.Edits[0].Top,
                   ScaleX(74), WorkspacePage.Edits[0].Height);
  Browse.Caption := '浏览…';
  Browse.OnClick := @BrowseWorkspace;
  Candidate := GetPreviousData('Workspace', '<unset>');
  if Candidate = '<unset>' then Candidate := '{#WorkspaceHint}';
  if IsWorkspace(Candidate) then WorkspacePage.Values[0] := Candidate;
  WorkspacePage.Values[0] := ExpandConstant('{param:WORKSPACE|' + WorkspacePage.Values[0] + '}');
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if (CurPageID = WorkspacePage.ID) and (Trim(WorkspacePage.Values[0]) <> '') and not IsWorkspace(WorkspacePage.Values[0]) then begin
    SuppressibleMsgBox('请选择包含工作台、数据库脚本和 Python 环境的 ShirOS 目录。', mbError, MB_OK, IDOK);
    Result := False;
  end;
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'Workspace', WorkspacePage.Values[0]);
end;

procedure CurStepChanged(CurStep: TSetupStep);
var Value: String;
begin
  if CurStep = ssPostInstall then begin
    Value := Trim(WorkspacePage.Values[0]);
    if Value = '' then Value := '.';
    if not SaveStringToFile(ExpandConstant('{app}\workspace.path'), Utf8Encode(Value), False) then
      RaiseException('无法保存所选工作区。');
  end;
end;
