# Mainpot for iPhone

The web app's local mode as a native app: one phone, no account, no network, with the running game on the lock screen and in the Dynamic Island. What comes next is in [PLAN.md](PLAN.md).

## Test

The ledger and settlement rules run anywhere Swift does:

```bash
docker run --rm -v "$PWD/Kit":/w -w /w swift:6.3 swift test
```

The app itself is built and walked through on GitHub by [ios.yml](../.github/workflows/ios.yml), which keeps a screenshot of every screen:

```bash
gh run download <run id> -n screenshots
```

`Shared/AceDrawing.swift` is generated from `components/ace/drawing.ts` by `node ios/scripts/ace.mjs`.

## Put it on an iPhone

You need a Mac with Xcode 27 and an iPhone on iOS 26 or later. A free Apple ID installs it for 7 days at a time; the paid Apple Developer Program lasts a year and is needed for TestFlight and the App Store.

1. `brew install xcodegen`, then `xcodegen generate` in this folder, and open `Mainpot.xcodeproj`.
2. In Xcode, Settings, Accounts: add your Apple ID.
3. Create `Local.xcconfig` next to `Signing.xcconfig`. Git ignores it.

   ```
   DEVELOPMENT_TEAM = <your team id>
   MAINPOT_ID = <a bundle id of your own>
   ```

4. Run `xcodegen generate` again.
5. On the iPhone, Settings, Privacy & Security: turn on Developer Mode. Connect it, choose it in Xcode and press Run.
6. With a free Apple ID, also trust yourself under Settings, General, VPN & Device Management.
