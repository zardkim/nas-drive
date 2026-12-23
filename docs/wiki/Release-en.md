# Build and release

[한국어](Release-ko)

GitHub Actions does all the testing, building and releasing.

```text
scripts/release.sh
  1. Push the commit to GitHub
  2. GitHub Actions: test and build on Windows, an Apple silicon Mac and an Intel Mac. Each Mac file is built on a Mac with that CPU
  3. If both pass, publish all 6 files at once as a GitHub release
```

If anything fails, nothing is published.

## Releasing a version

1. Raise the version in `package.json` and run `npm install --package-lock-only`.
2. Describe the changes in `CHANGELOG.md` under a `## version` heading. This becomes the release description.
3. Commit and run `scripts/release.sh`. If it stops partway, run it again to continue.

You can also publish with Actions > 릴리스 > Run workflow and `publish` turned on.

## Test builds

Push a branch starting with `ci/` to GitHub, or use Run workflow with `publish` off. Installers and test screenshots are kept with the run for 14 days.

## Files

| File | Purpose |
|---|---|
| `x64.exe` | Windows installer, also used by in-app updates |
| `x64.zip` | Windows without installation |
| `mac-arm64.dmg`, `mac-x64.dmg` | Mac disk images |
| `mac-arm64.zip`, `mac-x64.zip` | In-app updates on Mac |

The app checks the latest GitHub release. If the file names change, installed apps can't find the update.

## Signing

There is no paid certificate. Windows files are unsigned and the Mac app has only an ad-hoc signature, so a warning appears on first launch.

## Included software

- Licenses of npm packages are collected into `dist/licenses.json` during the build. The build stops if a package has no license file.
- FFmpeg is built from official sources (`scripts/build-ffmpeg.sh`, the **FFmpeg 빌드** workflow). Source hashes are pinned after checking their signatures. Each build is checked on a real computer for each OS, then published with the sources as the prerelease `ffmpeg-<version>-<number>`. When the app is built, `scripts/ffmpeg.ts` downloads those files and checks their hashes.
- To update FFmpeg: change the version and hashes in `build-ffmpeg.sh`, run the workflow with publish, then update the version in `src/shared/ffmpeg.ts` and the number and hashes in `scripts/ffmpeg.ts`.
