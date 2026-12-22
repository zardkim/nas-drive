# Testing

[한국어](Testing-ko)

| Test | Where | What it checks |
|---|---|---|
| `npm test` | Every OS | Sign-in, file operations, transfers, search and translations against a fake DSM |
| `tests/e2e/app.ts` | Linux (Docker), Windows, Mac | Main features, by clicking through the built app |
| `tests/e2e/win-install.ts` | Windows on GitHub | Install, launch, automatic start, update and uninstall |
| `tests/e2e/mac-update.ts` | Mac on GitHub | Update replacement and signature |
| `npm run probe` | A real NAS | What the fake DSM can't tell us |

`win-install.ts` installs and removes the app on the computer, so it runs only in GitHub Actions.

## The fake DSM

`tests/mock-dsm.ts` is a small server written from the official specification. It serves a temporary folder as shared folders and can imitate unusual setups, such as a proxy that blocks file requests. It doesn't prove that a real DSM behaves the same way.

`tests/mock-graph.ts` imitates Microsoft sign-in (OAuth, PKCE) and the OneDrive Graph file API. It tests chunked uploads, token expiry and rotation, and partial downloads. `tests/mock-clouds.ts` imitates Dropbox, Google Drive and Box with in-memory folders, and the three services run through the same scenario. Signing in with a real account still needs checking by hand.

## App tests

```bash
npm run build
scripts/e2e.sh /tmp/shots
SIZE=1024x700 scripts/e2e.sh   # a small screen, like the Mac on GitHub
```

They run in a container without a network, so nothing is sent outside.

## Checking a real NAS

1. In DSM, create a shared folder for testing and an account that can read and write only that folder. The account needs permission to use File Station.
2. To check OTP, turn on 2-factor authentication for the account.
3. Run `npm run probe` and answer the questions. The prompts are in Korean.

The tool creates a new folder inside the one you choose, works only there, and deletes it. Results are saved to `probe-result.json` without addresses, accounts or passwords. Afterwards you can remove "NAS Drive 확인 도구" from the trusted devices in DSM.
