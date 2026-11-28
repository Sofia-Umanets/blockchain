// node scripts/testnet-check.js - проверка DAO в тестнете на временных учредителях
import { web3, EXPLORER, loadArtifact, nodeAccount, sendTx, run } from "./lib.js";

let step = 0;
function check(ok, text) {
  if (!ok) throw new Error(`проверка не прошла: ${text}`);
  console.log(`  OK ${text}`);
}

async function tx(title, account, contract, method, ...args) {
  const data = contract.methods[method](...args).encodeABI();
  const r = await sendTx(account, { to: contract.options.address, data });
  console.log(
    `${++step}. ${title}\n   ${r.transactionHash} (блок ${r.blockNumber}, газ ${r.gasUsed})`,
  );
  return r;
}

run(async () => {
  const { abi, bytecode } = loadArtifact();
  const node = await nodeAccount();
  const [x, y, z, w] = [1, 2, 3, 4].map(() => web3.eth.accounts.create());
  console.log(`Учредители: X ${x.address} (50), Y ${y.address} (30), Z ${z.address} (20)`);
  console.log(`Новый учредитель: W ${w.address}\n`);

  for (const a of [x, y, z]) {
    await sendTx(node, { to: a.address, value: web3.utils.toWei("0.05", "ether") });
  }
  console.log("Учредителям переведено по 0.05 ETH на комиссии");

  const deploy = await sendTx(node, {
    data: new web3.eth.Contract(abi)
      .deploy({
        data: bytecode,
        arguments: [
          [x.address, y.address, z.address],
          [50, 30, 20],
        ],
      })
      .encodeABI(),
  });
  const daoAddress = web3.utils.toChecksumAddress(deploy.contractAddress);
  const dao = new web3.eth.Contract(abi, daoAddress);
  console.log(
    `${++step}. Развертывание DAO ${daoAddress}\n   ${deploy.transactionHash} (блок ${deploy.blockNumber}, газ ${deploy.gasUsed})`,
  );
  check(
    (await dao.methods.totalVotes().call()) === 100n,
    "учредители получили 100 голосов (50 + 30 + 20)",
  );

  const now = Number((await web3.eth.getBlock("latest")).timestamp);
  const deadline = now + 120;
  await tx(
    "X создает голосование 0 со сроком 2 минуты",
    x,
    dao,
    "createProposal",
    "Голосование по сроку",
    ["Да", "Нет"],
    deadline,
  );
  await tx(
    "X создает голосование 1 на сутки",
    x,
    dao,
    "createProposal",
    "Голосование всех учредителей",
    ["Сервер", "Реклама"],
    now + 86400,
  );

  await tx("X голосует в голосовании 0 за 'Да'", x, dao, "vote", 0, 0);
  await tx("Y голосует в голосовании 0 за 'Нет'", y, dao, "vote", 0, 1);
  let res = await dao.methods.getResult(0).call();
  check(!res.finished, "до срока голосование 0 не завершено");

  await tx("X голосует в голосовании 1 за 'Реклама'", x, dao, "vote", 1, 1);
  await tx("Y голосует в голосовании 1 за 'Сервер'", y, dao, "vote", 1, 0);
  const last = await tx("Z голосует в голосовании 1 за 'Реклама'", z, dao, "vote", 1, 1);
  res = await dao.methods.getResult(1).call();
  check(
    res.finished && res.winner === 1n && res.tally[1] === 70n,
    "проголосовали все - итоги подведены автоматически: 'Реклама' 70 против 30",
  );
  check(last.logs.length === 2, "последний голос записал события Voted и ProposalFinalized");

  process.stdout.write("   ждем окончания срока голосования 0");
  while (Number((await web3.eth.getBlock("latest")).timestamp) < deadline) {
    process.stdout.write(".");
    await new Promise((r) => setTimeout(r, 6000));
  }
  console.log();
  res = await dao.methods.getResult(0).call();
  check(
    res.finished && res.winner === 0n,
    "после срока итоги видны без транзакции: 'Да' 50 против 30",
  );
  await tx("Z фиксирует итоги голосования 0 (finalize)", z, dao, "finalize", 0);

  await tx(
    "Y просит передать 10 голосов новому учредителю W",
    y,
    dao,
    "requestTransfer",
    w.address,
    10,
  );
  check(
    (await dao.methods.approvalVotes(0).call()) === 30n,
    "согласны 30 голосов из 100 - передача не выполнена",
  );
  await tx("Z одобряет передачу", z, dao, "approveTransfer", 0);
  check(
    !(await dao.methods.transfers(0).call()).executed,
    "согласны 50 из 100 (ровно половина) - передача не выполнена",
  );
  await tx("X одобряет передачу", x, dao, "approveTransfer", 0);
  check(
    (await dao.methods.votesOf(w.address).call()) === 10n &&
      (await dao.methods.votesOf(y.address).call()) === 20n,
    "согласны 100 из 100 - W получил 10 голосов, у Y осталось 20",
  );
  const founders = await dao.methods.getFounders().call();
  check(founders.addrs.includes(w.address), "W добавлен в список учредителей");

  console.log(`\nВсе проверки пройдены. Контракт: ${EXPLORER}/address/${daoAddress}`);
});
