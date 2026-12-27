#!/bin/bash
# Releases the web app and the Android app together, from the same commit and with the same version number.
#   1. Raise VERSION in weather/js/version.js and commit everything on main.
#   2. ./release.sh notes.md
# The web app goes live first and is checked. Only then is the APK released, so a failure never leaves the APK ahead.
# If it stops halfway, fix the cause and run it again.
set -euo pipefail
NOTES="$(cd "$(dirname "${1:?Usage: ./release.sh notes.md}")" && pwd)/$(basename "$1")"
[ -s "$NOTES" ] || { echo "No release notes in $NOTES"; exit 1; }
cd "$(dirname "$0")"
stop() { echo "Stopped: $1"; exit 1; }
VERSION="$(sed -nE "s/^export const VERSION = '([0-9.]+)';.*/\1/p" weather/js/version.js)"
[ -n "$VERSION" ] || stop "no version in weather/js/version.js"
[ "$(git branch --show-current)" = main ] || stop "switch to main first"
[ -z "$(git status --porcelain)" ] || stop "commit your changes first"
git fetch -q --tags origin
git merge-base --is-ancestor origin/main HEAD || stop "main on GitHub has newer commits; pull them first"
if git rev-parse -q --verify "refs/tags/v$VERSION" >/dev/null; then stop "$VERSION is already released; raise VERSION in weather/js/version.js"; fi

echo "== Testing and building $VERSION"
(cd weather && node --test >/dev/null) || stop "tests failed; run: cd weather && node --test"
android/build.sh

echo "== Publishing the web app"
git push -q origin main
COMMIT="$(git rev-parse HEAD)"
RUN=""
for _ in $(seq 15); do
  RUN="$(gh run list --workflow web.yml --commit "$COMMIT" -L 1 --json databaseId --jq '.[0].databaseId // empty')"
  [ -n "$RUN" ] && break
  sleep 2
done
[ -n "$RUN" ] || { gh workflow run web.yml --ref main; stop "the web app wasn't publishing, so it was started by hand. Run this again in a minute"; }
gh run watch "$RUN" --exit-status --interval 5 >/dev/null || stop "the web app failed to publish: gh run view $RUN"
SITE="$(gh api 'repos/{owner}/{repo}/pages' --jq .html_url)"
for _ in $(seq 12); do
  LIVE="$(curl -fsS -m 10 "${SITE}js/version.js?at=$(date +%s)" || true)"
  [[ "$LIVE" == *"'$VERSION'"* ]] && break
  LIVE=""; sleep 5
done
[ -n "$LIVE" ] || stop "$SITE isn't showing $VERSION yet. Run this again in a minute"

echo "== Releasing the APK"
printf '%s\n\nSHA-256: `%s`\n' "$(cat "$NOTES")" "$(shasum -a 256 Skies.apk | cut -d' ' -f1)" |
  gh release create "v$VERSION" Skies.apk --target "$COMMIT" --title "Skies $VERSION" --notes-file -
echo "Skies $VERSION is live on the web ($SITE) and as an APK."
