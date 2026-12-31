# Putting CastGame on Google Play

The words and answers to paste are in [listing.md](listing.md), and the pictures are in `out/`.

## Before anything else

1. **Merge to main**, and check https://benostein.github.io/castgame/privacy/ opens. The app and the Play Console both link to it.
2. **Publish the Cast receiver** at https://cast.google.com/publish. Until then only TVs registered for testing can show a game, which leaves out Google's reviewers and every tester. It needs:
   - Android package name: `com.benostein.castgame`
   - Title (50 characters): `CastGame`
   - Description (80 characters): `Games night on your TV, with everyone playing on their own phone.`
   - `out/play-icon.png`, a category, and every country

   To check it's out: https://clients3.google.com/cast/chromecast/device/app?a=FCD8D024 says "Not Found" until it's published. Then cast to a TV that was never registered.

## Signing key

Once, and keep it out of the repo. It asks for a password: make one in 1Password and save the keystore there too.

```
keytool -genkeypair -v -keystore ~/keys/castgame-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

This is the upload key. Google holds the one the app is really signed with (Play App Signing), so a lost upload key can be reset.

## Build

**Check the quiz's songs first.** Any in `engine/src/main/resources/quiz/songs.txt` go in the bundle, and git ignores that file, so nothing else will remind you. Only build with ones we have permission for. Without the file the quiz has its 60 old tunes, so if in doubt move it out of the folder.

Raise `versionCode` in `app/build.gradle.kts` for every upload, and `versionName` when people should notice.

```
export CASTGAME_KEYSTORE=~/keys/castgame-upload.jks
read -rs CASTGAME_KEYSTORE_PASSWORD && export CASTGAME_KEYSTORE_PASSWORD && ./gradlew :app:bundleRelease
```

`read` waits for the password without showing it or leaving it in the shell's history. The bundle is `app/build/outputs/bundle/release/app-release.aab`. Without the key it still builds, but Play won't take it.

## Play Console

1. Create the app: a free game, in English (United Kingdom).
2. App content: everything in listing.md, including the foreground service video.
3. Store listing: the words, `out/play-icon.png`, `out/feature-graphic.png`, `out/phone/` in order, and `out/foldable/` if it offers the slot.
4. Upload the bundle to internal testing. Install it from Play and play a whole game on a real TV, with the host's screen off for part of it. This is the first time the shrunk, Play-signed build runs.
5. Closed testing. A personal account made after 13 November 2023 needs at least 12 testers opted in for 14 days in a row before it can ask for production. The Console says if that applies.
6. Apply for production.
