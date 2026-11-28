// node task6_call.js         - прочитать
// node task6_call.js "текст"  - записать
const { web3, nodeAccount, printNode, sendTx, printTxInfo, loadArtifact, deployedAddress, run } = require('./common');

run(async () => {
  const { abi } = loadArtifact('HelloWorld');
  const address = deployedAddress('HelloWorld');
  const contract = new web3.eth.Contract(abi, address);
  const text = process.argv[2];

  await printNode();
  console.log(`Контракт HelloWorld: ${address}`);
  console.log(`getMessage() → "${await contract.methods.getMessage().call()}" (вызов eth_call, без транзакции)\n`);
  if (text === undefined) return;

  const sender = await nodeAccount();
  console.log(`setMessage("${text}") с адреса ${sender.address}`);
  const data = contract.methods.setMessage(text).encodeABI();
  const receipt = await sendTx(sender, { to: address, data });
  await printTxInfo(receipt.transactionHash);

  console.log(`\ngetMessage() → "${await contract.methods.getMessage().call()}"`);
});
