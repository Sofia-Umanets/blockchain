// node task7_transfer.js [сумма] [адрес], по умолчанию 1000 ELT на MetaMask
const { web3, nodeAccount, metamaskAccount, printNode, sendTx, printTxInfo, loadArtifact, deployedAddress, run } = require('./common');

run(async () => {
  const amount = process.argv[2] ?? '1000';
  const to = process.argv[3] ?? metamaskAccount().address;
  if (!web3.utils.isAddress(to)) throw new Error(`Неверный адрес получателя: ${to}`);

  const { abi } = loadArtifact('MyToken');
  const address = deployedAddress('MyToken');
  const token = new web3.eth.Contract(abi, address);
  const symbol = await token.methods.symbol().call();
  const sender = await nodeAccount();
  const balances = async () => {
    const [a, b] = await Promise.all([
      token.methods.balanceOf(sender.address).call(),
      token.methods.balanceOf(to).call(),
    ]);
    console.log(`Отправитель ${sender.address}: ${web3.utils.fromWei(a, 'ether')} ${symbol}`);
    console.log(`Получатель  ${to}: ${web3.utils.fromWei(b, 'ether')} ${symbol}`);
  };

  await printNode();
  console.log(`Токен ${symbol}: ${address}\n=== Балансы до перевода ===`);
  await balances();
  console.log(`\ntransfer(${to}, ${amount} ${symbol})`);

  const data = token.methods.transfer(to, web3.utils.toWei(amount, 'ether')).encodeABI();
  const receipt = await sendTx(sender, { to: address, data });
  await printTxInfo(receipt.transactionHash);

  const [ev] = await token.getPastEvents('Transfer', {
    fromBlock: receipt.blockNumber,
    toBlock: receipt.blockNumber,
    filter: { from: sender.address },
  });
  if (ev) {
    const { from, to: evTo, value } = ev.returnValues;
    console.log(`\nСобытие Transfer: from ${from}, to ${evTo}, value ${web3.utils.fromWei(value, 'ether')} ${symbol}`);
  }
  console.log('\n=== Балансы после перевода ===');
  await balances();
});
