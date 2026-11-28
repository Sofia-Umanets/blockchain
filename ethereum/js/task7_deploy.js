// node task7_deploy.js [выпуск, по умолчанию 1000000]
const { web3, cs, nodeAccount, printNode, sendTx, printTxInfo, loadArtifact, saveDeployed, run } = require('./common');

run(async () => {
  const supply = process.argv[2] ?? '1000000';
  await printNode();
  const { abi, bytecode } = loadArtifact('MyToken');
  const deployer = await nodeAccount();
  console.log(`Развертывает: ${deployer.address}`);
  console.log(`Выпуск:       ${supply} токенов (decimals = 18)\n`);

  const data = new web3.eth.Contract(abi)
    .deploy({ data: bytecode, arguments: [web3.utils.toWei(supply, 'ether')] })
    .encodeABI();
  const receipt = await sendTx(deployer, { data });
  await printTxInfo(receipt.transactionHash);
  saveDeployed('MyToken', receipt.contractAddress);

  const token = new web3.eth.Contract(abi, receipt.contractAddress);
  const [name, symbol, decimals, total, balance] = await Promise.all([
    token.methods.name().call(),
    token.methods.symbol().call(),
    token.methods.decimals().call(),
    token.methods.totalSupply().call(),
    token.methods.balanceOf(deployer.address).call(),
  ]);
  console.log('\n=== Токен ===');
  console.log(`Адрес:        ${cs(receipt.contractAddress)} (сохранен в deployed.json)`);
  console.log(`Название:     ${name} (${symbol}), decimals ${decimals}`);
  console.log(`Выпущено:     ${web3.utils.fromWei(total, 'ether')} ${symbol}`);
  console.log(`Баланс ноды:  ${web3.utils.fromWei(balance, 'ether')} ${symbol}`);
});
