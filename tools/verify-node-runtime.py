#!/usr/bin/env python3
"""Phase 7G verify-only runtime QA. Runs as Dale, never sudo. No install."""
import hashlib
import argparse
import shutil
import stat
import os
import platform
import subprocess
import tarfile
import tempfile
import time
from pathlib import Path

VERSION = "v24.24.0"
ARCHIVE = "node-" + VERSION + "-linux-x64.tar.xz"
MEMBER = "node-" + VERSION + "-linux-x64/bin/node"
ARCHIVE_SHA256 = "e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17"
QUALIFIED_BINARY_SHA256 = "33a44002e9325102d5c6b62ded489d780fa5de598991538bc3c83187718ce48f"
FINGERPRINT = "5BE8A3F6C8A5C01D106C0AD820B1A390B168D356"
BASE = "https://nodejs.org/dist/" + VERSION + "/"
KEY = "https://raw.githubusercontent.com/nodejs/release-keys/main/keys/" + FINGERPRINT + ".asc"
ENV = {"PATH": "/usr/bin:/bin", "LANG": "C", "LC_ALL": "C"}

def require(value):
    if not value:
        raise ValueError("Verification failed")

def call(*args, cwd, timeout=20):
    return subprocess.check_output(args, cwd=cwd, env=ENV, stderr=subprocess.DEVNULL,
                                   timeout=timeout, text=True)

def fetch(url, out, limit, timeout=90):
    call("curl", "-q", "--fail", "--silent", "--show-error", "--proto", "=https",
         "--tlsv1.2", "--max-time", str(timeout), "--max-filesize", str(limit),
         "--output", str(out), url, cwd=out.parent, timeout=timeout+5)
    require(0 < out.stat().st_size <= limit)

def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def check_key_listing(listing):
    # One and only one primary public key, exactly the pinned fingerprint.
    records = [line.split(":") for line in listing.splitlines()]
    fingerprints = []
    awaiting = False
    for fields in records:
        if fields[0] == "pub":
            require(not awaiting and len(fields) > 6 and fields[1] not in ("r", "e", "d", "i"))
            require(not fields[6] or (fields[6].isdigit() and int(fields[6]) > time.time()))
            awaiting = True
        elif fields[0] == "fpr" and awaiting:
            require(len(fields) > 9)
            fingerprints.append(fields[9])
            awaiting = False
    require(not awaiting and fingerprints == [FINGERPRINT])

def check_signature_status(status):
    records = [line.split() for line in status.splitlines() if line.startswith("[GNUPG:] ")]
    require(not any(len(x) > 1 and x[1] in
                    ("BADSIG", "ERRSIG", "EXPSIG", "EXPKEYSIG", "REVKEYSIG", "KEYEXPIRED", "SIGEXPIRED", "NO_PUBKEY", "FAILURE")
                    for x in records))
    good = [x for x in records if len(x) >= 3 and x[1] == "VALIDSIG"]
    # The attested release uses the pinned primary key itself, not an unknown subkey.
    require(len(good) == 1 and good[0][2] == FINGERPRINT)

def check_manifest(text):
    expected = [line.split() for line in text.splitlines()
                if len(line.split()) == 2 and line.split()[1] == ARCHIVE]
    require(expected == [[ARCHIVE_SHA256, ARCHIVE]])

def extract_binary(archive, target):
    # Called only after signature and archive digest are verified.
    # Never unpack arbitrary pathnames/symlinks from the archive.
    with tarfile.open(archive, mode="r:xz") as t:
        matches = [m for m in t if m.name == MEMBER]
        require(len(matches) == 1 and matches[0].isreg() and 0 < matches[0].size <= 200 * 2**20)
        source = t.extractfile(matches[0])
        require(source is not None)
        with source, target.open("xb") as dest:
            while chunk := source.read(1024 * 1024):
                dest.write(chunk)
        require(target.stat().st_size == matches[0].size)
    target.chmod(0o500)

def stage_verified_binary(binary, output):
    # Optional owner-approved install handoff, never a global install.
    # Require an exact, fresh filename in a private owner-owned directory.
    parent = output.parent.lstat()
    require(output.is_absolute() and output.name == "verified-node"
            and stat.S_ISDIR(parent.st_mode) and parent.st_uid == os.geteuid()
            and stat.S_IMODE(parent.st_mode) == 0o700
            and output.parent.resolve() == output.parent)
    require(digest(binary) == QUALIFIED_BINARY_SHA256)
    created = False
    try:
        with output.open("xb") as out:
            created = True
            with binary.open("rb") as source:
                shutil.copyfileobj(source, out, 1024 * 1024)
            out.flush()
            os.fsync(out.fileno())
        require(digest(output) == QUALIFIED_BINARY_SHA256)
    except Exception:
        if created:
            output.unlink()
        raise

def verify(output=None):
    require(os.geteuid() != 0 and platform.system() == "Linux" and platform.machine() == "x86_64")
    os.umask(0o077)
    with tempfile.TemporaryDirectory(prefix="fundraiser-runtime-verify-", dir="/tmp") as d:
        root = Path(d)
        ghome = root / "gpg"
        ghome.mkdir(mode=0o700)
        gpg = ("gpg", "--no-options", "--homedir", str(ghome), "--batch", "--no-tty",
               "--no-auto-key-retrieve", "--no-autostart")
        key, asc, manifest, archive, binary = [root / name for name in
            ("key.asc", "SHASUMS256.txt.asc", "SHASUMS256.txt", ARCHIVE, "node")]
        fetch(KEY, key, 100000, 30)
        fetch(BASE + asc.name, asc, 100000, 30)
        # Inspect and dearmor the public key without importing it or starting an agent.
        check_key_listing(call(*gpg, "--with-colons", "--fingerprint", "--show-keys", str(key), cwd=root))
        keyring = root / "pinned-key.gpg"
        call(*gpg, "--dearmor", "--output", str(keyring), str(key), cwd=root)
        check_signature_status(call("gpgv", "--homedir", str(ghome), "--keyring", str(keyring),
                                    "--status-fd", "1", "--output", str(manifest), str(asc), cwd=root))
        check_manifest(manifest.read_text(encoding="utf-8"))
        fetch(BASE + ARCHIVE, archive, 80 * 2**20)
        require(digest(archive) == ARCHIVE_SHA256)
        extract_binary(archive, binary)
        binary_sha256 = digest(binary)
        require(call(str(binary), "--version", cwd=root, timeout=10).strip() == VERSION)
        require(digest(binary) == binary_sha256)
        if output is not None:
            stage_verified_binary(binary, output)
        return binary_sha256

if __name__ == "__main__":
    try:
        print("=== FUNDRAISER 7G VERIFY-ONLY NODE RUNTIME ===", flush=True)
        parser = argparse.ArgumentParser(allow_abbrev=False)
        parser.add_argument("--stage-binary", type=Path)
        args = parser.parse_args()
        result = verify(args.stage_binary)
        print("NODE_RUNTIME_VERIFIED", VERSION)
        print("SIGNER_FINGERPRINT", FINGERPRINT)
        print("ARCHIVE_SHA256", ARCHIVE_SHA256)
        print("BINARY_SHA256", result)
        if args.stage_binary is not None:
            print("VERIFIED_PRIVATE_HANDOFF_CREATED")
        print("=== END RUNTIME VERIFICATION — verifier temporary files removed; nothing installed ===")
    except Exception:
        raise SystemExit("RUNTIME VERIFICATION UNAVAILABLE — stop; do not install.")
