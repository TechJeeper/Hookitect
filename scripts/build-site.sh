#!/usr/bin/env bash
# Copies the site to $1 and writes its public address ($2) into the link preview tags,
# because Facebook, Slack and others only accept absolute image addresses.
set -euo pipefail
out="$1"; url="${2%/}"; url="${url/#http:/https:}" # GitHub reports http until Enforce HTTPS is on
mkdir -p "$out"
cp -r index.html sw.js manifest.webmanifest css js vendor fonts icons "$out/"
sed -i "s|content=\"icons/share.png\"|content=\"$url/icons/share.png\"|g; s|<!-- site-url -->|<link rel=\"canonical\" href=\"$url/\"><meta property=\"og:url\" content=\"$url/\">|" "$out/index.html"
printf 'User-agent: *\nAllow: /\nSitemap: %s/sitemap.xml\n' "$url" > "$out/robots.txt"
printf '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>%s/</loc></url></urlset>\n' "$url" > "$out/sitemap.xml"
# The version people see under Settings, such as 2027.01.01 (a4fcb1a)
shown="$(git log -1 --date=format:%Y.%m.%d --format='%cd (%h)')"
sed -i "s|VERSION = 'local copy'|VERSION = '$shown'|" "$out/js/pwa.js"
grep -qF "$shown" "$out/js/pwa.js"
# A new version stamp whenever any published file changes, so installed copies know to update
version="$(cd "$out" && find . -type f ! -name sw.js | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-12)"
sed -i "s|const VERSION = 'dev'|const VERSION = '$version'|" "$out/sw.js"
grep -q "$version" "$out/sw.js"
