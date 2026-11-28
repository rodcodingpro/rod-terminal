; Rod Terminal - Windows installer (Inno Setup 6)
[Setup]
AppName=Rod Terminal
AppVersion=14
AppPublisher=Rod
DefaultDirName={autopf}\Rod Terminal
DefaultGroupName=Rod Terminal
OutputDir=..\out
OutputBaseFilename=RodTerminal-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\RodTerminal.exe
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=lowest
ArchitecturesInstallIn64BitMode=x64compatible

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\dist\RodTerminal\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Rod Terminal"; Filename: "{app}\RodTerminal.exe"
Name: "{autodesktop}\Rod Terminal"; Filename: "{app}\RodTerminal.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\RodTerminal.exe"; Description: "{cm:LaunchProgram,Rod Terminal}"; Flags: nowait postinstall skipifsilent
