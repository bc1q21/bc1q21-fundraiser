#!/usr/bin/env bash
# Temporary synthetic-only preview. Run unprivileged through an already
# authenticated SSH session with a local loopback tunnel. No installs or sudo.
set -euo pipefail
umask 077
test "$(id -u)" -ne 0
test "$(uname -m)" = x86_64
test "$#" = 2
commit="$1"; manifest="$2"
[[ "$commit" =~ ^[0-9a-f]{40}$ && "$manifest" =~ ^[0-9a-f]{64}$ ]]
d="$(mktemp -d)"
trap 'cd /; rm -rf -- "$d"' EXIT
trap 'exit 1' HUP INT TERM
cd "$d"
base="https://raw.githubusercontent.com/bc1q21/bc1q21-fundraiser/$commit"
echo "Preparing private Fundraiser preview..."
curl -q -fsS --proto '=https' --tlsv1.2 --max-time 30 --max-filesize 16384 "$base/tools/owner-beta-preview.sha256" -o preview.sha256
printf '%s  preview.sha256\n' "$manifest" | sha256sum --strict -c -
while read -r hash f; do
    [[ "$hash" =~ ^[0-9a-f]{64}$ && "$f" =~ ^(package\.json|[a-zA-Z0-9_-]+/[a-zA-Z0-9_.-]+)$ ]]
    mkdir -p "$(dirname "$f")"
    curl -q -fsS --proto '=https' --tlsv1.2 --max-time 30 --max-filesize 1048576 "$base/$f" -o "$f"
done < preview.sha256
sha256sum --strict -c preview.sha256
echo "Preparing verified temporary runtime..."
curl -q -fsS --proto '=https' --tlsv1.2 --max-time 180 --max-filesize 67108864 https://nodejs.org/dist/v24.24.0/node-v24.24.0-linux-x64.tar.xz -o node.tar.xz
echo "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17  node.tar.xz" | sha256sum --strict -c -
tar -xJOf node.tar.xz node-v24.24.0-linux-x64/bin/node > node
echo "33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f  node" | sha256sum --strict -c -
chmod 700 node
rm node.tar.xz
env -i PATH=/usr/bin:/bin HOME="$d" LANG=C LC_ALL=C "$d/node" tools/serve-owner-beta-preview.mjs --synthetic-owner-preview-only
