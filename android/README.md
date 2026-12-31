# Mainpot for Android

A Trusted Web Activity: it shows https://mainpot.app full screen. The website is the only app code, so website changes need no store update. Package `app.mainpot` can never change.

## Build

On Windows, from the repo root:

```powershell
powershell -ExecutionPolicy Bypass -File android\build.ps1
```

It needs JDK 17 (`tools\jdk-17*`) and the Android SDK (`tools\sdk`: platform 36, build-tools 36.0.0) under `%USERPROFILE%\orca\mainpot-play`, or pass `-Root <folder>`. It writes a signed `out\mainpot.aab` (for Play) and `out\mainpot.apk` (for a phone) there.

## Raise the version

Edit `app/build.gradle`: add 1 to `versionCode` (Play rejects a reused number) and change `versionName`.

## Secret

`upload.keystore` and `upload-password.txt` in the root folder above. Keep a backup, and never commit them. This is only the upload key: Google Play holds the app signing key, so a lost upload key can be reset in Play Console.

## Links opening the app

`public/.well-known/assetlinks.json` must list the SHA-256 fingerprint of every key that signs the app, or the app shows a browser bar. The upload key is there. After the first upload, copy the fingerprint from Play Console → Test and release → Setup → App signing → "App signing key certificate", add it to `sha256_cert_fingerprints`, and deploy the website.

## Regenerating

The project was generated once with Bubblewrap 1.28.1 from `twa-manifest.json`. `bubblewrap update` overwrites these hand edits: the `/game/` and `/join` link filter in `AndroidManifest.xml`, the `monochrome` layer in `ic_launcher.xml`, `source=play` in `LauncherActivity.java`, `mavenCentral()` in `build.gradle`, and the version numbers.

## Icons

`node scripts/icons.mts` from the repo root redraws every icon, these included.
