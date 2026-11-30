# Native app build targets

Capacitor mobile builds use the bundled frontend in `dist`. They do not load the live Hostinger website. The backend is selected at build time, and the signed-in portal header shows the API host and whether it is a test or production API.

## Android and iOS

Choose one API target before building:

- Production: copy `.env.native.example` to `.env.native.local`.
- Testing: copy `.env.native.test.example` to `.env.native.local`.

Then, from `frontend`:

```powershell
npm run build:native
npx cap sync android
npx cap open android
```

Build and sign the Android package in Android Studio. For iOS, use a Mac with Xcode:

```powershell
npm run build:native
npx cap sync ios
npx cap open ios
```

Build the iOS package in Xcode with the organization's Apple signing profile. Android and iOS builds require separate release signing. Do not distribute a testing package as the production app.

The app requests foreground location only for offline attendance. Android declares coarse and fine location permissions; iOS provides the system permission explanation in `ios/App/App/Info.plist`. Online Talentino check-ins do not request GPS.

Installer downloads use a short-lived, single-purpose URL. Android's native download listener saves installer files through the system Downloads service. Verify iOS download/save behavior on a physical iPhone before distribution.

## Windows

For a Tauri Windows installer, use the same production or test `.env.native.local` selection and run:

```powershell
npm run tauri:build
```

The Tauri build includes the frontend and configured API target. Keep the API's `NATIVE_APP_ORIGINS` allowlist restricted to the exact origins used by the released desktop app.
