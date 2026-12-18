#!/usr/bin/env bash
# GetLightdInfo on mainnet and testnet public servers; print the raw protobuf as hex for decoding.
for h in zec.rocks:443 testnet.zec.rocks:443; do
  printf '\x00\x00\x00\x00\x00' > /tmp/empty.grpc
  rm -f /tmp/resp.bin
  curl -sS -m 20 --http2 -o /tmp/resp.bin -H 'content-type: application/grpc' -H 'te: trailers' \
    --data-binary @/tmp/empty.grpc "https://$h/cash.z.wallet.sdk.rpc.CompactTxStreamer/GetLightdInfo"
  echo "$h $(xxd -p /tmp/resp.bin | tr -d '\n')"
done
