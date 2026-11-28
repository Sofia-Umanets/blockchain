import fs from "fs";
import { Web3 } from "web3";

export const RPC_URL = "http://127.0.0.1:8545"; // своя нода geth
export const EXPLORER = "https://explorer.ephemery.dev";
export const web3 = new Web3(RPC_URL);

const NODE_DIR = new URL("../../ethereum/ephemery166/", import.meta.url);
const NODE_ADDRESS = "0xF06f50A60E1F2ff820EcF9830b8C06aa07CB2E3d";

export function loadArtifact() {
  const path = new URL("../artifacts/contracts/DAO.sol/DAO.json", import.meta.url);
  const { abi, bytecode } = JSON.parse(fs.readFileSync(path, "utf8"));
  return { abi, bytecode };
}

// адрес ноды из keystore geth, с него разворачиваем контракт
export async function nodeAccount() {
  const password = fs.readFileSync(new URL("node-pass.txt", NODE_DIR), "utf8").trim();
  const dir = new URL("geth/keystore/", NODE_DIR);
  const file = fs
    .readdirSync(dir)
    .find((f) => f.toLowerCase().endsWith(NODE_ADDRESS.slice(2).toLowerCase()));
  return web3.eth.accounts.decrypt(fs.readFileSync(new URL(file, dir), "utf8"), password);
}

export async function sendTx(account, tx) {
  const [chainId, nonce, latest, tip] = await Promise.all([
    web3.eth.getChainId(),
    web3.eth.getTransactionCount(account.address, "pending"),
    web3.eth.getBlock("latest"),
    web3.eth.getMaxPriorityFeePerGas(),
  ]);
  const full = { from: account.address, value: 0n, data: "0x", ...tx };
  const estimate = await web3.eth.estimateGas(full);
  const signed = await account.signTransaction({
    ...full,
    chainId,
    nonce,
    type: 2n,
    gas: (estimate * 12n) / 10n,
    maxPriorityFeePerGas: tip,
    maxFeePerGas: latest.baseFeePerGas * 2n + tip,
  });
  return web3.eth.sendSignedTransaction(signed.rawTransaction);
}

export function run(main) {
  main().then(
    () => process.exit(0),
    (err) => {
      console.error("Ошибка:", err.message);
      process.exit(1);
    },
  );
}
