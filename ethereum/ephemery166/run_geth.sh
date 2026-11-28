#!/usr/bin/env bash
# Задания 5–7 (Ephemery, цикл 166). Нода исполнения (geth) в тестовой сети Ephemery.
# Хранит блоки и состояние, выполняет транзакции.
cd "$(dirname "$0")"
META=config
CHAIN_ID=$(grep -oE '^CHAIN_ID="[0-9]+"' $META/nodevars_env.txt | grep -oE '[0-9]+')
BOOTNODES=$(paste -sd, $META/enodes.txt)

exec geth \
  --datadir geth \
  --networkid "$CHAIN_ID" \
  --syncmode full \
  --bootnodes "$BOOTNODES" \
  --authrpc.addr 127.0.0.1 --authrpc.port 8551 --authrpc.jwtsecret jwt.hex \
  --http --http.addr 127.0.0.1 --http.port 8545 --http.api eth,net,web3,txpool \
  --http.corsdomain 'moz-extension://*' \
  --cache 512
