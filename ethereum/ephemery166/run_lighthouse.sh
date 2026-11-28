#!/usr/bin/env bash
# Задания 5–7 (Ephemery, цикл 166). Клиент консенсуса (Lighthouse) для сети Ephemery.
# Следит за Proof-of-Stake: какой блок принят сетью, и передаёт его geth.
cd "$(dirname "$0")"

# Живые узлы сети из обозревателя Dora (beaconlight.ephemery.dev):
# ENR для поиска соседей и прямые TCP-адреса, если поиск по UDP не работает.
EXTRA=()
[ -s peers_enr.txt ] && EXTRA+=(--boot-nodes "$(paste -sd, peers_enr.txt)")
[ -s peers_multiaddr.txt ] && EXTRA+=(--libp2p-addresses "$(paste -sd, peers_multiaddr.txt)")

exec lighthouse bn "${EXTRA[@]}" \
  --testnet-dir lh-testnet \
  --datadir lighthouse \
  --execution-endpoint http://127.0.0.1:8551 \
  --execution-jwt jwt.hex \
  --checkpoint-sync-url https://checkpoint-sync.ephemery.ethpandaops.io \
  --http --http-address 127.0.0.1 --http-port 5052

  
