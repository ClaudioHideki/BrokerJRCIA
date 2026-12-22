#!/bin/sh
set -eu
cd "$(dirname "$0")"
tag=${1:?revision required}
case "$tag" in *[!a-f0-9]*|'') exit 2;; esac
base=ghcr.io/claudiohideki/brokerjrcia-api@sha256:e4575a00c4cc0400b5000a697f075a99e13b802701f2e89d71bbdcbf958995e0
w=jrc-broker-broker-ophydn-worker-1
test "$(docker inspect -f '{{.Config.Image}}' "$w")" = "$base"
test "$(docker inspect -f '{{.Image}}' "$w")" = "$(docker image inspect -f '{{.Id}}' "$base")"
mkdir -p build/dist/commands build/dist/modules/integrations
while read -r checksum file; do
 docker cp "$w:/app/apps/api/dist/$file" "build/dist/$file"
done < before.sha256
(cd build/dist && sha256sum -c ../../before.sha256 && patch --batch --fuzz=0 -p1 < ../../worker.patch && sha256sum -c ../../after.sha256)
printf 'FROM %s\nCOPY --chown=node:node dist/ /app/apps/api/dist/\n' "$base" > build/Dockerfile
docker build --network none --pull=false -t "jrc-branef-rt:$tag" build
docker run --rm --network none --read-only --cap-drop ALL --entrypoint node "jrc-branef-rt:$tag" -e "import('./apps/api/dist/commands/messaging-worker.js').then(()=>console.log('IMPORT_OK'))"
