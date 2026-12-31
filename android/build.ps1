# Builds and signs the AAB and APK. The key and tools live outside the repo.
param([string]$Root = "$env:USERPROFILE\orca\mainpot-play")
$ErrorActionPreference = 'Stop'
function Assert-Ran { if ($LASTEXITCODE -ne 0) { throw "Build step failed ($LASTEXITCODE)" } }

$env:JAVA_HOME = (Get-ChildItem "$Root\tools" -Directory -Filter 'jdk-17*')[0].FullName
$env:ANDROID_HOME = "$Root\tools\sdk"
$env:ANDROID_USER_HOME = "$Root\tools\android-user"
$env:GRADLE_USER_HOME = "$Root\tools\gradle-home"
$tools = "$env:ANDROID_HOME\build-tools\36.0.0"
$key = "$Root\upload.keystore"
$pass = "$Root\upload-password.txt"
$out = "$Root\out"
New-Item -ItemType Directory -Force $out | Out-Null

Push-Location $PSScriptRoot
try { & .\gradlew.bat --no-daemon --quiet bundleRelease assembleRelease; Assert-Ran } finally { Pop-Location }

$build = "$PSScriptRoot\app\build\outputs"
& "$tools\zipalign.exe" -f -P 16 4 "$build\apk\release\app-release-unsigned.apk" "$out\mainpot-aligned.apk"; Assert-Ran
& "$tools\apksigner.bat" sign --ks $key --ks-key-alias upload --ks-pass "file:$pass" --v4-signing-enabled false --out "$out\mainpot.apk" "$out\mainpot-aligned.apk"; Assert-Ran
Remove-Item "$out\mainpot-aligned.apk"
& "$env:JAVA_HOME\bin\jarsigner.exe" -keystore $key "-storepass:file" $pass -sigalg SHA256withRSA -digestalg SHA-256 -signedjar "$out\mainpot.aab" "$build\bundle\release\app-release.aab" upload | Out-Null; Assert-Ran
Write-Host "Built $out\mainpot.aab and $out\mainpot.apk"
