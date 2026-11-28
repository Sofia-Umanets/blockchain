const { web3, cs, eth, nodeAccount, printNode, sendTx, printTxInfo, loadArtifact, saveDeployed, run } = require('./common');

run(async () => {
  await printNode();
  const { abi, bytecode } = loadArtifact('HelloWorld');
  console.log(`Байт-код HelloWorld: ${(bytecode.length - 2) / 2} байт (build/HelloWorld.bin)`);

  const deployer = await nodeAccount();
  console.log(`Развертывает: ${deployer.address}, баланс ${eth(await web3.eth.getBalance(deployer.address))}\n`);

  const data = new web3.eth.Contract(abi).deploy({ data: bytecode }).encodeABI();
  const receipt = await sendTx(deployer, { data });
  await printTxInfo(receipt.transactionHash);

  saveDeployed('HelloWorld', receipt.contractAddress);
  console.log(`\nАдрес контракта сохранен в deployed.json: ${cs(receipt.contractAddress)}`);
});
