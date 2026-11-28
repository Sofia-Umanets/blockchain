// node task5_send.js [адрес] [сумма в ETH]
const { web3, NODE_ADDRESS, eth, metamaskAccount, printNode, sendTx, printTxInfo, run } = require('./common');

run(async () => {
  const to = process.argv[2] ?? NODE_ADDRESS;
  const amount = process.argv[3] ?? '10';
  if (!web3.utils.isAddress(to)) throw new Error(`Неверный адрес получателя: ${to}`);

  await printNode();
  const sender = metamaskAccount();
  console.log(`Отправитель (MetaMask): ${sender.address}, баланс ${eth(await web3.eth.getBalance(sender.address))}`);
  console.log(`Получатель:             ${to}, баланс ${eth(await web3.eth.getBalance(to))}`);
  console.log(`Сумма перевода:         ${amount} ETH\n`);

  const receipt = await sendTx(sender, { to, value: web3.utils.toWei(amount, 'ether') });
  await printTxInfo(receipt.transactionHash);

  console.log('\n=== Балансы после перевода ===');
  console.log(`Отправитель: ${eth(await web3.eth.getBalance(sender.address))}`);
  console.log(`Получатель:  ${eth(await web3.eth.getBalance(to))}`);
});
