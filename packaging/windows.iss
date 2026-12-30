[Setup]
AppId=Majkey25.DownloadMedia
AppName=Download Media
AppVersion=0.2.0
AppPublisher=Majkey25
AppPublisherURL=https://github.com/Majkey25/youtube_downloader
DefaultDirName={localappdata}\Programs\Download Media
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
DisableDirPage=yes
DisableProgramGroupPage=yes
WizardStyle=modern
ArchiveExtraction=full
Compression=lzma2/fast
SolidCompression=yes
OutputDir=..\dist
OutputBaseFilename=Download-Media-Windows-x64
SetupIconFile=..\bundle\download-media.ico
UninstallDisplayIcon={app}\download-media.ico

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "czech"; MessagesFile: "compiler:Languages\Czech.isl"

[Files]
Source: "..\bundle\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg-9.1-essentials_build.zip"; DestName: "ffmpeg.zip"; DestDir: "{app}"; ExternalSize: 480000000; Hash: "b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd"; Flags: external download extractarchive recursesubdirs ignoreversion

[Icons]
Name: "{userprograms}\Download Media"; Filename: "{app}\runtime\python.exe"; Parameters: "-EsB desktop.py"; WorkingDir: "{app}"; IconFilename: "{app}\download-media.ico"
Name: "{userdesktop}\Download Media"; Filename: "{app}\runtime\python.exe"; Parameters: "-EsB desktop.py"; WorkingDir: "{app}"; IconFilename: "{app}\download-media.ico"

[Run]
Filename: "{app}\runtime\python.exe"; Parameters: "-EsB desktop.py"; WorkingDir: "{app}"; Description: "{cm:LaunchProgram,Download Media}"; Flags: nowait postinstall skipifsilent
