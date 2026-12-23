# Packaging and distribution

Release builds are made by `.github/workflows/release.yml` when release-please
creates a GitHub release. The workflow builds on `windows-latest` and
`ubuntu-latest` and uploads these files to the release:

- Windows x64: `Ghosthands-<version>-win-x64.exe` (NSIS installer, per-user,
  directory chooser) and `Ghosthands-<version>-win-x64.zip` (portable zip).
- Linux x64: `Ghosthands-<version>-linux-x86_64.AppImage`,
  `Ghosthands-<version>-linux-amd64.deb` and
  `Ghosthands-<version>-linux-x86_64.rpm`.
- `SHA256SUMS-windows.txt` and `SHA256SUMS-linux.txt` with the checksums.

Windows builds are unsigned for now. See the TODO in the release workflow:
SignPath Foundation signing can be added once the application is approved
(QUESTIONS.md #2). Until then SmartScreen warns on first run. macOS is not
built; contributions are welcome.

The local commands are `pnpm dist:win` (on Windows) and `pnpm dist:linux`
(on Linux). Each regenerates the icons from `scripts/make-icons.ts`, downloads
the pinned scrcpy-server, runs `pnpm build` and calls electron-builder.
electron-builder downloads Electron and its packaging tools on first use.
`pnpm build`, typecheck, lint and test do not need those downloads.

## Windows Package Manager (winget)

`packaging/winget/` holds templates for the package `Tctcl.Ghosthands`:
`Tctcl.Ghosthands.yaml`, `Tctcl.Ghosthands.installer.yaml` and
`Tctcl.Ghosthands.locale.en-US.yaml`. Replace `{{VERSION}}`,
`{{RELEASE_DATE}}` and `{{SHA256}}` with values from a release, run
`winget validate --manifest packaging/winget`, and open a pull request to
[microsoft/winget-pkgs](https://github.com/microsoft/winget-pkgs). That first
version has to be merged by hand: `vedantmgoyal9/winget-releaser` builds new
versions from the version that is already in winget-pkgs.

After that, `.github/workflows/winget.yml` runs when a GitHub release is
published (and can be started by hand with a tag) and opens a pull request to
winget-pkgs for the NSIS installer. It needs one repository secret:

- `WINGET_TOKEN`: a classic GitHub personal access token with `public_repo`
  and `workflow` scopes (fine-grained tokens are not supported by the action).
  Fork `microsoft/winget-pkgs` under the same account, or set `fork-user` in
  the workflow to the account that owns the fork. Never commit the token.

## Scoop

`packaging/scoop/ghosthands.json` is the manifest. It installs the portable
zip, puts `Ghosthands.exe` on `PATH`, creates a Start menu shortcut and has
`checkver` (GitHub releases) and `autoupdate` (zip plus the checksum in
`SHA256SUMS-windows.txt`).

To publish it, add the manifest to a Scoop bucket, for example a
`Tctcl/scoop-bucket` repository, or open a pull request to
[ScoopInstaller/Extras](https://github.com/ScoopInstaller/Extras). Update
`version`, `url` and `hash` to the first release, then let Scoop's
`checkver.ps1` and `autoupdate.ps1` (or a bucket workflow) keep it current.
Users can install it straight from the raw manifest URL as well. No GitHub
repository secret is needed; a bucket workflow may use `GITHUB_TOKEN` for
GitHub API rate limits.

## Arch User Repository (AUR)

`packaging/aur/` holds the `ghosthands-bin` PKGBUILD, its desktop file and
icon. It repackages the release AppImage for `x86_64` and does not need a
GitHub secret. To publish:

1. Wait for a release and copy the AppImage checksum from
   `SHA256SUMS-linux.txt`.
2. Set `pkgver` and replace the `sha256sums_x86_64=('SKIP')` line with the
   checksum in `PKGBUILD`.
3. Run `makepkg --printsrcinfo > .SRCINFO`.
4. Clone `ssh://aur@aur.archlinux.org/ghosthands-bin.git`, add `PKGBUILD`,
   `.SRCINFO`, `ghosthands.desktop` and `ghosthands.png`, and push with your
   own AUR SSH key. The key stays on your machine and is never a GitHub
   secret.

## Release secrets and signing

- `RELEASE_PLEASE_TOKEN`: already used by release-please to open release pull
  requests.
- `GITHUB_TOKEN`: provided by GitHub Actions; the build job has
  `contents: write` to upload assets to the release.
- `WINGET_TOKEN`: optional; only needed for `.github/workflows/winget.yml`.
- Code signing: no signing secrets are configured. SignPath Foundation
  credentials will be added to the Windows job only after approval. Never
  commit tokens, keys or certificates.
