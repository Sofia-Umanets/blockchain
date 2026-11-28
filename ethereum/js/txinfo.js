// node txinfo.js <хеш>
const { printNode, printTxInfo, run } = require('./common');

run(async () => {
  const hash = process.argv[2];
  if (!/^0x[0-9a-fA-F]{64}$/.test(hash ?? '')) throw new Error('Укажите хеш транзакции: node txinfo.js 0x…');
  await printNode();
  await printTxInfo(hash);
});
