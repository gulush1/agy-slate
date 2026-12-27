#!/usr/bin/env bash
set -euo pipefail

REPO="gulush1/agy-slate"
TARGET_DIR=""
TMP_DIR=""

die() {
  printf 'Error: %s\n' "$1" >&2
  exit 1
}

cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}

print_usage() {
  printf 'Usage: install.sh [--uninstall] [--version <vX.Y.Z>]\n'
}

normalize_tag() {
  local raw="${1#[vV]}"
  raw="v${raw}"
  if [[ ! "$raw" =~ ^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
    die "Invalid version tag: $raw (expected vX.Y.Z)."
  fi
  printf '%s\n' "$raw"
}

require_deps() {
  command -v curl >/dev/null 2>&1 || die "curl is required but not installed."
  command -v node >/dev/null 2>&1 || die "Node.js 20+ is required (https://nodejs.org)."
  local node_major
  node_major="$(node -p "parseInt(process.versions.node.split('.')[0], 10)" 2>/dev/null || true)"
  if [[ ! "$node_major" =~ ^[0-9]+$ ]] || [ "$node_major" -lt 20 ]; then
    die "Node.js 20+ is required (found: $(node -v 2>/dev/null || printf 'unknown'))."
  fi
}

parse_release_json() {
  local json_path="$1"
  RELEASE_JSON_PATH="$json_path" node -e '
const fs = require("node:fs");
const data = JSON.parse(fs.readFileSync(process.env.RELEASE_JSON_PATH, "utf8"));
const tag = typeof data.tag_name === "string" ? data.tag_name.trim() : "";
if (!tag || /[\r\n]/.test(tag)) {
  throw new Error("Missing or invalid tag_name in release metadata.");
}
const assets = Array.isArray(data.assets) ? data.assets : [];
const zipNameRe = /^agy-slate-v[0-9A-Za-z._-]+\.zip$/;
const exactZipName = `agy-slate-${tag}.zip`;
let zipAssets = assets.filter((a) => a && a.name === exactZipName);
if (zipAssets.length === 0) {
  zipAssets = assets.filter((a) => a && typeof a.name === "string" && zipNameRe.test(a.name));
}
if (zipAssets.length !== 1 || zipAssets[0].name.includes("..")) {
  throw new Error(`Expected exactly one valid agy-slate-v*.zip asset, found ${zipAssets.length}.`);
}
const sumsAssets = assets.filter((a) => a && a.name === "SHA256SUMS.txt");
if (sumsAssets.length !== 1) {
  throw new Error(`Expected exactly one SHA256SUMS.txt asset, found ${sumsAssets.length}.`);
}
function checkUrl(raw, label) {
  if (typeof raw !== "string" || !raw || /[\r\n]/.test(raw)) {
    throw new Error(`Missing ${label} download URL.`);
  }
  const u = new URL(raw);
  if (u.protocol !== "https:") {
    throw new Error(`${label} URL must use HTTPS.`);
  }
  const h = u.hostname.toLowerCase();
  const allowed =
    h === "github.com" ||
    h.endsWith(".github.com") ||
    h === "githubusercontent.com" ||
    h.endsWith(".githubusercontent.com");
  if (!allowed) {
    throw new Error(`${label} URL host is not allowlisted: ${h}`);
  }
  return u.toString();
}
const zipAsset = zipAssets[0];
const sumsAsset = sumsAssets[0];
process.stdout.write([
  tag,
  zipAsset.name,
  checkUrl(zipAsset.browser_download_url, "release archive"),
  checkUrl(sumsAsset.browser_download_url, "SHA256SUMS.txt"),
].join("\n") + "\n");
'
}

verify_sha256() {
  local zip_path="$1"
  local sums_path="$2"
  local zip_name="$3"
  ZIP_PATH="$zip_path" SUMS_PATH="$sums_path" ZIP_NAME="$zip_name" node -e '
const crypto = require("node:crypto");
const fs = require("node:fs");
const target = process.env.ZIP_NAME.toLowerCase();
const lines = fs.readFileSync(process.env.SUMS_PATH, "utf8").split(/\r?\n/);
const matches = [];
for (const line of lines) {
  const m = /^([0-9a-fA-F]{64})\s+\*?(.+)$/.exec(line.trim());
  if (!m) continue;
  const name = m[2].trim().replace(/^(?:\.\/)+/, "").toLowerCase();
  if (name === target) {
    matches.push(m[1].toLowerCase());
  }
}
if (matches.length === 0) {
  throw new Error(`No SHA-256 entry found for ${process.env.ZIP_NAME} in SHA256SUMS.txt.`);
}
if (new Set(matches).size !== 1) {
  throw new Error(`Conflicting SHA-256 entries found for ${process.env.ZIP_NAME}.`);
}
const expected = matches[0];
const actual = crypto.createHash("sha256").update(fs.readFileSync(process.env.ZIP_PATH)).digest("hex").toLowerCase();
if (actual !== expected) {
  throw new Error(`SHA-256 mismatch for ${process.env.ZIP_NAME}: expected ${expected}, got ${actual}.`);
}
'
}

extract_zip() {
  local zip_path="$1"
  local dest_dir="$2"
  mkdir -p "$dest_dir"
  if command -v unzip >/dev/null 2>&1; then
    unzip -q "$zip_path" -d "$dest_dir" </dev/null
  elif command -v python3 >/dev/null 2>&1; then
    python3 -m zipfile -e "$zip_path" "$dest_dir" </dev/null
  else
    die "Either unzip or python3 is required to extract the release archive."
  fi
}

locate_installer() {
  local extract_dir="$1"
  if [ -f "$extract_dir/tools/install-plugin.mjs" ]; then
    printf '%s\n' "$extract_dir/tools/install-plugin.mjs"
    return 0
  fi
  local candidate=""
  local dir_count=0
  local entry
  for entry in "$extract_dir"/*; do
    [ -e "$entry" ] || continue
    if [ "$(basename "$entry")" = "__MACOSX" ]; then
      continue
    fi
    if [ -d "$entry" ] && [ ! -L "$entry" ]; then
      dir_count=$((dir_count + 1))
      if [ -f "$entry/tools/install-plugin.mjs" ]; then
        candidate="$entry/tools/install-plugin.mjs"
      fi
    fi
  done
  if [ "$dir_count" -ne 1 ] || [ -z "$candidate" ]; then
    die "Could not locate tools/install-plugin.mjs in release archive."
  fi
  printf '%s\n' "$candidate"
}

uninstall_slate() {
  local installer="$TARGET_DIR/tools/install-plugin.mjs"
  if [ -f "$installer" ] && command -v node >/dev/null 2>&1; then
    node "$installer" --uninstall </dev/null
    return 0
  fi
  if [ -e "$TARGET_DIR" ]; then
    rm -rf "$TARGET_DIR"
    printf 'Removed %s\n' "$TARGET_DIR"
    return 0
  fi
  printf 'agy-slate is not installed at %s\n' "$TARGET_DIR"
}

print_completion_message() {
  local tag_name="$1"
  local os_name
  local cdp_file
  local launch_cmd
  os_name="$(uname -s)"
  if [ "$os_name" = "Darwin" ]; then
    cdp_file="$HOME/Library/Application Support/Antigravity/DevToolsActivePort"
    launch_cmd="open -a Antigravity --args --remote-debugging-port=0"
  else
    cdp_file="${XDG_CONFIG_HOME:-$HOME/.config}/Antigravity/DevToolsActivePort"
    launch_cmd="antigravity --remote-debugging-port=0"
  fi
  printf '\nagy-slate %s installed to %s\n' "$tag_name" "$TARGET_DIR"
  if [ -s "$cdp_file" ]; then
    printf 'CDP status: DevToolsActivePort detected (%s).\n' "$cdp_file"
  else
    printf 'CDP status: DevToolsActivePort not found. Launch Antigravity with:\n  %s\n' "$launch_cmd"
  fi
  printf 'Next step: enable Slate in Antigravity Customizations / Plugins.\n'
}

install_slate() {
  local requested_version="$1"
  require_deps
  TMP_DIR="$(mktemp -d)"

  local api_url
  if [ -n "$requested_version" ]; then
    local tag
    tag="$(normalize_tag "$requested_version")"
    api_url="https://api.github.com/repos/${REPO}/releases/tags/${tag}"
  else
    api_url="https://api.github.com/repos/${REPO}/releases/latest"
  fi

  local release_json="$TMP_DIR/release.json"
  printf 'Fetching release metadata from %s...\n' "$api_url"
  curl -fsSL --proto '=https' --proto-redir '=https' \
    -H 'User-Agent: agy-slate-installer' \
    -H 'Accept: application/vnd.github+json' \
    "$api_url" -o "$release_json" </dev/null

  local meta
  meta="$(parse_release_json "$release_json")"
  local tag_name=""
  local zip_name=""
  local zip_url=""
  local sums_url=""
  {
    IFS= read -r tag_name
    IFS= read -r zip_name
    IFS= read -r zip_url
    IFS= read -r sums_url
  } <<< "$meta"
  if [ -z "$tag_name" ] || [ -z "$zip_name" ] || [ -z "$zip_url" ] || [ -z "$sums_url" ]; then
    die "Failed to parse release metadata."
  fi

  local zip_path="$TMP_DIR/$zip_name"
  local sums_path="$TMP_DIR/SHA256SUMS.txt"
  printf 'Downloading %s and SHA256SUMS.txt...\n' "$zip_name"
  curl -fsSL --proto '=https' --proto-redir '=https' \
    -H 'User-Agent: agy-slate-installer' \
    "$zip_url" -o "$zip_path" </dev/null
  curl -fsSL --proto '=https' --proto-redir '=https' \
    -H 'User-Agent: agy-slate-installer' \
    "$sums_url" -o "$sums_path" </dev/null

  verify_sha256 "$zip_path" "$sums_path" "$zip_name"
  printf 'Verified SHA-256 for %s.\n' "$zip_name"

  local extract_dir="$TMP_DIR/extract"
  extract_zip "$zip_path" "$extract_dir"
  local installer
  installer="$(locate_installer "$extract_dir")"
  node "$installer" --install </dev/null
  print_completion_message "$tag_name"
}

main() {
  trap cleanup EXIT
  [ -n "${HOME:-}" ] || die "HOME is not set."
  TARGET_DIR="$HOME/.gemini/config/plugins/agy-slate"

  local do_uninstall=0
  local requested_version=""
  while [ "$#" -gt 0 ]; do
    case "$1" in
      --uninstall)
        do_uninstall=1
        ;;
      --version)
        shift
        [ "$#" -gt 0 ] || die "Missing value for --version."
        requested_version="$1"
        ;;
      --version=*)
        requested_version="${1#--version=}"
        [ -n "$requested_version" ] || die "Missing value for --version."
        ;;
      -h|--help)
        print_usage
        exit 0
        ;;
      *)
        die "Unknown option: $1"
        ;;
    esac
    shift
  done

  if [ "$do_uninstall" -eq 1 ]; then
    if [ -n "$requested_version" ]; then
      die "Cannot combine --uninstall and --version."
    fi
    uninstall_slate
  else
    install_slate "$requested_version"
  fi
}

main "$@"
