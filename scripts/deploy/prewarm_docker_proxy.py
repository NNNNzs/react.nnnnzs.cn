#!/usr/bin/env python3
"""Pre-warm the Cloudflare Worker + R2 docker-proxy cache for an image.

After GitHub Actions pushes a new image to Docker Hub, the VPS pulls it
through docker-proxy.nnnnzs.cn. The new layers are always cache misses, so
the first pull pays Worker -> Docker Hub fetch + R2 write + cross-border
transfer all at once. This script runs on the Actions runner (fast network)
right after the push: it fetches the manifest and every blob through the
proxy in parallel and discards the bodies, forcing the Worker to populate
its R2 cache. The VPS deploy pull then hits the warm cache.

Usage: prewarm_docker_proxy.py [repo] [tag-or-digest] [proxy_host]
Pass the pushed digest (sha256:...) when available: the proxy caches
tag manifests, so warming by tag can warm the previous image instead.
Defaults: nnnnzs/react-nnnnzs-cn latest docker-proxy.nnnnzs.cn
Exit code is always 0 unless arguments are invalid: pre-warming is an
optimization and must never block a deployment.
"""

import concurrent.futures
import json
import sys
import time
import urllib.parse
import urllib.request

REPO = sys.argv[1] if len(sys.argv) > 1 else "nnnnzs/react-nnnnzs-cn"
TAG = sys.argv[2] if len(sys.argv) > 2 else "latest"
PROXY = sys.argv[3] if len(sys.argv) > 3 else "docker-proxy.nnnnzs.cn"
BASE = f"https://{PROXY}/v2/{REPO}"
ACCEPT = ", ".join(
    [
        "application/vnd.oci.image.index.v1+json",
        "application/vnd.docker.distribution.manifest.list.v2+json",
        "application/vnd.oci.image.manifest.v1+json",
        "application/vnd.docker.distribution.manifest.v2+json",
    ]
)
TIMEOUT = 240
UA = "docker/27.0.0"  # Cloudflare 403s the default python-urllib agent
PARALLEL = 4


def get_token() -> str:
    qs = urllib.parse.urlencode(
        {"service": "registry.docker.io", "scope": f"repository:{REPO}:pull"}
    )
    req = urllib.request.Request(f"https://{PROXY}/token?{qs}", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    return data.get("token") or data.get("access_token") or ""


def fetch_json(url: str, token: str) -> dict:
    req = urllib.request.Request(
        url, headers={"Authorization": f"Bearer {token}", "Accept": ACCEPT, "User-Agent": UA}
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def warm_blob(digest: str, size: int, token: str) -> str:
    start = time.time()
    req = urllib.request.Request(
        f"{BASE}/blobs/{digest}", headers={"Authorization": f"Bearer {token}", "User-Agent": UA}
    )
    got = 0
    cache = "?"
    with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
        cache = r.headers.get("X-Cache", "?")
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            got += len(chunk)
    elapsed = time.time() - start
    return (
        f"{digest[7:19]} {got / 1e6:6.2f}MB x-cache={cache} "
        f"{elapsed:5.1f}s {got / max(elapsed, 0.01) / 1e6:.2f}MB/s"
    )


def main() -> int:
    overall = time.time()
    token = get_token()
    manifest = fetch_json(f"{BASE}/manifests/{TAG}", token)
    if "manifests" in manifest:  # index / manifest list: pick linux/amd64
        digest = next(
            m["digest"]
            for m in manifest["manifests"]
            if m.get("platform", {}).get("architecture") == "amd64"
            and m.get("platform", {}).get("os") == "linux"
        )
        manifest = fetch_json(f"{BASE}/manifests/{digest}", token)
    blobs = [(manifest["config"]["digest"], manifest["config"].get("size", 0))]
    blobs += [(layer["digest"], layer.get("size", 0)) for layer in manifest["layers"]]
    total_mb = sum(size for _, size in blobs) / 1e6
    print(f"prewarm {REPO}:{TAG} via {PROXY}: {len(blobs)} blobs, {total_mb:.1f}MB")
    with concurrent.futures.ThreadPoolExecutor(max_workers=PARALLEL) as pool:
        futures = {pool.submit(warm_blob, d, s, token): d for d, s in blobs}
        for future in concurrent.futures.as_completed(futures):
            try:
                print(" ", future.result())
            except Exception as exc:  # noqa: BLE001 - never block deploy
                print(f"  {futures[future][7:19]} FAILED: {exc}")
    print(f"prewarm done in {time.time() - overall:.1f}s")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:  # noqa: BLE001 - never block deploy
        print(f"prewarm skipped: {exc}")
        sys.exit(0)
