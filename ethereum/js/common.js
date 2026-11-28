const fs = require('fs');
const path = require('path');
const { Web3 } = require('web3');

const RPC_URL = 'http://127.0.0.1:8545'; // своя нода geth
const EXPLORER = 'https://explorer.ephemery.dev';
const BUILD_DIR = path.join(__dirname, 'build');
const DEPLOYED_FILE = path.join(__dirname, 'deployed.json');

// адрес из keystore ноды (geth account new)
const NODE_ADDRESS = '0xF06f50A60E1F2ff820EcF9830b8C06aa07CB2E3d';
const KEYSTORE_DIR = path.join(__dirname, '..', 'ephemery166', 'geth', 'keystore');
const PASSWORD_FILE = path.join(__dirname, '..', 'ephemery166', 'node-pass.txt');

const web3 = new Web3(RPC_URL);

function loadEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return {};
  const env = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

// ключ MetaMask лежит в .env
function metamaskAccount() {
  let key = loadEnv().PRIVATE_KEY;
  if (!key) throw new Error('В файле .env не задан PRIVATE_KEY (закрытый ключ аккаунта MetaMask)');
  if (!key.startsWith('0x')) key = '0x' + key;
  return web3.eth.accounts.privateKeyToAccount(key);
}

async function nodeAccount() {
  const password = fs.readFileSync(PASSWORD_FILE, 'utf8').replace(/\r?\n$/, '');
  const suffix = NODE_ADDRESS.slice(2).toLowerCase();
  const file = fs.readdirSync(KEYSTORE_DIR).find((f) => f.toLowerCase().endsWith(suffix));
  if (!file) throw new Error(`Ключ ${NODE_ADDRESS} не найден в ${KEYSTORE_DIR}`);
  const keystore = fs.readFileSync(path.join(KEYSTORE_DIR, file), 'utf8');
  return web3.eth.accounts.decrypt(keystore, password);
}

const cs = (a) => (a ? web3.utils.toChecksumAddress(a) : a);
const eth = (wei) => `${web3.utils.fromWei(wei, 'ether')} ETH`;
const gwei = (wei) => `${web3.utils.fromWei(wei, 'gwei')} gwei`;

async function printNode() {
  const [client, chainId, block, peers] = await Promise.all([
    web3.eth.getNodeInfo(),
    web3.eth.getChainId(),
    web3.eth.getBlockNumber(),
    web3.eth.net.getPeerCount(),
  ]);
  console.log(`Нода:     ${RPC_URL} (${client})`);
  console.log(`Сеть:     chain ID ${chainId}, последний блок ${block}, соседей ${peers}\n`);
}

// подписываем локально, отправляем через свою ноду
async function sendTx(account, tx) {
  const [chainId, nonce, latest, tip] = await Promise.all([
    web3.eth.getChainId(),
    web3.eth.getTransactionCount(account.address, 'pending'),
    web3.eth.getBlock('latest'),
    web3.eth.getMaxPriorityFeePerGas(),
  ]);
  const full = { from: account.address, value: 0n, data: '0x', ...tx };
  const estimate = await web3.eth.estimateGas(full);
  const signed = await account.signTransaction({
    ...full,
    chainId,
    nonce,
    type: 2n,
    gas: (estimate * 12n) / 10n, // +20% запас
    maxPriorityFeePerGas: tip,
    maxFeePerGas: latest.baseFeePerGas * 2n + tip,
  });
  console.log(`Транзакция подписана, nonce ${nonce}, оценка газа ${estimate}`);
  console.log(`Хеш:      ${signed.transactionHash}`);
  console.log('Отправлена через ноду, ждем включения в блок...\n');
  return web3.eth.sendSignedTransaction(signed.rawTransaction);
}

async function printTxInfo(hash) {
  const tx = await web3.eth.getTransaction(hash);
  const receipt = await web3.eth.getTransactionReceipt(hash);
  const block = await web3.eth.getBlock(receipt.blockNumber);
  const fee = receipt.gasUsed * receipt.effectiveGasPrice;

  console.log('=== Транзакция ===');
  console.log(`Хеш:            ${tx.hash}`);
  console.log(`От:             ${cs(tx.from)}`);
  console.log(`Кому:           ${cs(tx.to) ?? '(создание контракта)'}`);
  if (receipt.contractAddress) console.log(`Адрес контракта: ${cs(receipt.contractAddress)}`);
  console.log(`Сумма:          ${eth(tx.value)}`);
  console.log(`Nonce:          ${tx.nonce}`);
  console.log(`Тип:            ${tx.type} (EIP-1559)`);
  console.log(`Лимит газа:     ${tx.gas}`);
  if (tx.input && tx.input !== '0x') {
    const len = (tx.input.length - 2) / 2;
    console.log(`Данные (input): ${tx.input.slice(0, 74)}${len > 36 ? '…' : ''} (${len} байт)`);
  }
  console.log('=== Квитанция ===');
  console.log(`Статус:         ${receipt.status === 1n ? '1 (успешно)' : '0 (ошибка)'}`);
  console.log(`Газ:            ${receipt.gasUsed}`);
  console.log(`Цена газа:      ${gwei(receipt.effectiveGasPrice)}`);
  console.log(`Комиссия:       ${eth(fee)}`);
  console.log(`Событий (logs): ${receipt.logs.length}`);
  console.log('=== Блок ===');
  console.log(`Номер:          ${block.number}`);
  console.log(`Хеш:            ${block.hash}`);
  console.log(`Родитель:       ${block.parentHash}`);
  console.log(`Время:          ${new Date(Number(block.timestamp) * 1000).toLocaleString('ru-RU')}`);
  console.log(`Транзакций:     ${block.transactions.length}`);
  console.log(`Газ блока:      ${block.gasUsed} из ${block.gasLimit}`);
  console.log(`Base fee:       ${gwei(block.baseFeePerGas)}`);
  console.log('=== Эксплорер ===');
  console.log(`${EXPLORER}/tx/${tx.hash}`);
  console.log(`${EXPLORER}/block/${block.number}`);
  if (receipt.contractAddress) console.log(`${EXPLORER}/address/${cs(receipt.contractAddress)}`);
  return receipt;
}

function loadArtifact(name) {
  const abi = JSON.parse(fs.readFileSync(path.join(BUILD_DIR, `${name}.abi`), 'utf8'));
  const bin = fs.readFileSync(path.join(BUILD_DIR, `${name}.bin`), 'utf8').trim();
  if (!bin) throw new Error(`build/${name}.bin пуст: сначала выполните npm run build`);
  return { abi, bytecode: '0x' + bin };
}

function loadDeployed() {
  return fs.existsSync(DEPLOYED_FILE) ? JSON.parse(fs.readFileSync(DEPLOYED_FILE, 'utf8')) : {};
}

function saveDeployed(name, address) {
  const all = loadDeployed();
  all[name] = cs(address);
  fs.writeFileSync(DEPLOYED_FILE, JSON.stringify(all, null, 2) + '\n');
}

function deployedAddress(name) {
  const address = loadDeployed()[name];
  if (!address) throw new Error(`Контракт ${name} еще не развернут (нет записи в deployed.json)`);
  return address;
}

function run(main) {
  main().then(
    () => process.exit(0),
    (err) => {
      console.error('Ошибка:', err.message);
      process.exit(1);
    },
  );
}

module.exports = {
  web3, EXPLORER, NODE_ADDRESS, eth, cs,
  metamaskAccount, nodeAccount, printNode, sendTx, printTxInfo,
  loadArtifact, saveDeployed, deployedAddress, run,
};
