; Inno Setup script - builds RodTerminal-Setup.exe (installer with the R logo)
#define AppName "Rod Terminal"
#define AppVer "14"
[Setup]
AppId={{6F1C2D7A-52E1-4B7B-9C55-0A1B2C3D4E5F}
AppName={#AppName}
AppVersion={#AppVer}
AppPublisher=Rod
DefaultDirName={autopf}\Rod Terminal
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
DefaultGroupName=Rod Terminal
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\RodTerminal.exe
WizardImageFile=wizard-big.bmp
WizardSmallImageFile=wizard-small.bmp
OutputDir=..\out
OutputBaseFilename=RodTerminal-Setup
Compression=lzma2
SolidCompression=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DisableProgramGroupPage=yes
[Tasks]
Name: "desktopicon"; Description: "Create a Desktop shortcut"; Flags: checkedonce
[Files]
Source: "..\dist\RodTerminal\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
[Icons]
Name: "{autoprograms}\Rod Terminal"; Filename: "{app}\RodTerminal.exe"; IconFilename: "{app}\RodTerminal.exe"
Name: "{autodesktop}\Rod Terminal"; Filename: "{app}\RodTerminal.exe"; Tasks: desktopicon
[Run]
Filename: "{app}\RodTerminal.exe"; Description: "Open Rod Terminal"; Flags: nowait postinstall
