; SPDX-License-Identifier: GPL-3.0-or-later
#ifndef AppVersion
  #error Pass the SDK version with /DAppVersion=x.y.z
#endif

[Setup]
AppId=VulgarSDK.VulgarDemo
AppName=Vulgar Demo
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}.0
DefaultDirName={localappdata}\Programs\VulgarDemo
DefaultGroupName=Vulgar Demo
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableProgramGroupPage=yes
WizardStyle=modern
OutputDir=..\..\build\release-v{#AppVersion}
OutputBaseFilename=VulgarDemo-{#AppVersion}-win-x64-Setup
Compression=lzma2/fast
SolidCompression=yes
UninstallDisplayIcon={app}\VulgarDemo.exe
Uninstallable=not IsPortable
CreateUninstallRegKey=not IsPortable

[Files]
Source: "..\..\build\demo\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\Vulgar Demo"; Filename: "{app}\VulgarDemo.exe"; WorkingDir: "{app}"; Check: not IsPortable

[Code]
// /PORTABLE=1 extracts the files for verification without registering an installation.
function IsPortable: Boolean;
begin
  Result := ExpandConstant('{param:PORTABLE|0}') = '1';
end;
