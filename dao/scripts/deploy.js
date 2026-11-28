// npx hardhat build && node scripts/deploy.js   (учредители - в founders.json)
import fs from "fs";
import { web3, EXPLORER, loadArtifact, nodeAccount, sendTx, run } from "./lib.js";

run(async () => {
  const founders = JSON.parse(
    fs.readFileSync(new URL("../founders.json", import.meta.url), "utf8"),
  );
  const addrs = founders.map((f) => web3.utils.toChecksumAddress(f.address));
  const votes = founders.map((f) => f.votes);
  const { abi, bytecode } = loadArtifact();
  const deployer = await nodeAccount();

  console.log(`Сеть: chain ID ${await web3.eth.getChainId()}, развертывает ${deployer.address}`);
  founders.forEach((f, i) =>
    console.log(`  учредитель ${addrs[i]}: ${votes[i]} голосов${f.name ? ` (${f.name})` : ""}`),
  );

  const data = new web3.eth.Contract(abi)
    .deploy({ data: bytecode, arguments: [addrs, votes] })
    .encodeABI();
  const receipt = await sendTx(deployer, { data });
  const address = web3.utils.toChecksumAddress(receipt.contractAddress);

  console.log(`\nКонтракт DAO: ${address}`);
  console.log(`Транзакция: ${receipt.transactionHash}`);
  console.log(`Блок: ${receipt.blockNumber}, газ: ${receipt.gasUsed}`);
  console.log(`${EXPLORER}/address/${address}`);

  const config = {
    address,
    chainId: "0x" + (await web3.eth.getChainId()).toString(16),
    chainName: "Ephemery 166",
    rpcUrl: "https://rpc.ephemery.dev",
    explorer: EXPLORER,
    abi,
  };
  fs.writeFileSync(
    new URL("../web/dao-config.js", import.meta.url),
    `window.DAO = ${JSON.stringify(config, null, 2)};\n`,
  );
  console.log("Адрес и ABI записаны в web/dao-config.js");
});
