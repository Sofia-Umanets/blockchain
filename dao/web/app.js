const cfg = window.DAO;
const $ = (id) => document.getElementById(id);

let web3 = new Web3(cfg.rpcUrl); // до подключения кошелька только чтение через публичный RPC
let dao = new web3.eth.Contract(cfg.abi, cfg.address);
let account = null;
let myVotes = 0n;

const ERRORS = {
  "not a founder": "вы не учредитель",
  "voting is closed": "голосование уже закрыто",
  "already voted": "вы уже голосовали",
  "no votes in this proposal":
    "у вас нет голосов в этом голосовании (вы стали учредителем после его начала)",
  "bad option": "нет такого варианта",
  "need at least 2 options": "нужно минимум два варианта",
  "deadline in the past": "срок должен быть в будущем",
  "voting is not over yet": "срок голосования еще не вышел",
  "already finalized": "итоги уже зафиксированы",
  "bad recipient": "неверный адрес получателя",
  "bad amount": "неверное количество голосов",
  "already approved": "вы уже согласились",
  "request is closed": "запрос уже закрыт",
  "only author can cancel": "отменить может только автор запроса",
  "sender has not enough votes": "у автора запроса уже не хватает голосов",
};

function errorText(e) {
  const text = [e?.innerError?.message, e?.cause?.message, e?.data?.message, e?.message]
    .filter(Boolean)
    .join(" ");
  if (e?.code === 4001 || /denied|rejected/i.test(text)) return "отменено в MetaMask";
  const key = Object.keys(ERRORS).find((k) => text.includes(k));
  return key ? ERRORS[key] : text;
}

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const short = (a) => `${a.slice(0, 6)}...${a.slice(-4)}`;
const addrLink = (a) =>
  `<a class="mono" href="${cfg.explorer}/address/${a}" target="_blank" rel="noopener">${short(a)}</a>`;
const same = (a, b) => a && b && a.toLowerCase() === b.toLowerCase();
const pct = (part, total) => (total > 0n ? Number((part * 1000n) / total) / 10 : 0);
const fmtTime = (ts) =>
  new Date(ts * 1000).toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" });

function status(html, cls = "") {
  const el = $("status");
  el.className = cls;
  el.innerHTML = html;
  el.style.display = "block";
  if (cls === "ok") setTimeout(() => (el.style.display = "none"), 6000);
}

async function ensureChain() {
  const id = await ethereum.request({ method: "eth_chainId" });
  if (id.toLowerCase() === cfg.chainId) return;
  try {
    await ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: cfg.chainId }],
    });
  } catch (e) {
    if (e.code !== 4902) throw e; // 4902 - такой сети в кошельке нет
    await ethereum.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: cfg.chainId,
          chainName: cfg.chainName,
          nativeCurrency: { name: "Ephemery Ether", symbol: "ETH", decimals: 18 },
          rpcUrls: [cfg.rpcUrl],
          blockExplorerUrls: [cfg.explorer],
        },
      ],
    });
  }
}

async function connect() {
  if (!window.ethereum) {
    status("MetaMask не найден: откройте страницу в браузере с MetaMask", "err");
    return;
  }
  try {
    [account] = await ethereum.request({ method: "eth_requestAccounts" });
    await ensureChain();
    web3 = new Web3(window.ethereum);
    dao = new web3.eth.Contract(cfg.abi, cfg.address);
    $("connect").textContent = "Подключено";
    $("connect").disabled = true;
    await refresh();
  } catch (e) {
    status(`Не удалось подключиться: ${esc(errorText(e))}`, "err");
  }
}

async function send(label, method) {
  let ok = false;
  try {
    await ensureChain();
    status(`${label}: подтвердите транзакцию в MetaMask...`);
    await method
      .send({ from: account })
      .on("transactionHash", (h) =>
        status(
          `${label}: транзакция <a class="mono" href="${cfg.explorer}/tx/${h}" target="_blank" rel="noopener">${short(h)}</a> отправлена, ждем блок...`,
        ),
      );
    status(`${label}: готово`, "ok");
    ok = true;
  } catch (e) {
    status(`${label}: ${esc(errorText(e))}`, "err");
  }
  await refresh();
  return ok;
}

async function refresh() {
  try {
    const m = dao.methods;
    const [founders, total, pCount, tCount, block] = await Promise.all([
      m.getFounders().call(),
      m.totalVotes().call(),
      m.proposalsCount().call(),
      m.transfersCount().call(),
      web3.eth.getBlock("latest"),
    ]);
    const now = Number(block.timestamp);
    myVotes = account ? await m.votesOf(account).call() : 0n;

    $("me").innerHTML = !account
      ? "Не подключено, только просмотр"
      : `${addrLink(account)} · ${myVotes > 0n ? `учредитель, ${myVotes} голосов` : "не учредитель"}`;
    $("newProposal").hidden = $("newTransfer").hidden = myVotes === 0n;

    $("founders").innerHTML = founders.addrs
      .map(
        (a, i) =>
          `<tr><td>${addrLink(a)}</td>
       <td>${founders.votes[i]}</td><td>${pct(founders.votes[i], total)}%</td></tr>`,
      )
      .join("");

    const ids = [...Array(Number(pCount)).keys()]
      .filter((id) => !cfg.hiddenProposalIds?.includes(id))
      .reverse();
    const proposals = await Promise.all(
      ids.map(async (id) => {
        const [p, r, voted, weight] = await Promise.all([
          m.getProposal(id).call(),
          m.getResult(id).call(),
          account ? m.hasVoted(id, account).call() : false,
          account ? m.weightAt(id, account).call() : 0n,
        ]);
        return renderProposal(id, p, r, voted, weight, now);
      }),
    );
    $("proposals").innerHTML = proposals.join("") || "Нет голосований для просмотра";
    $("proposals").classList.toggle("muted", proposals.length === 0);

    const tIds = [...Array(Number(tCount)).keys()].reverse();
    const transfers = await Promise.all(
      tIds.map(async (id) => {
        const [t, approvals, mine] = await Promise.all([
          m.transfers(id).call(),
          m.approvalVotes(id).call(),
          account ? m.approved(id, account).call() : false,
        ]);
        return renderTransfer(id, t, approvals, mine, total);
      }),
    );
    $("transfers").innerHTML =
      transfers.join("") || '<tr><td colspan="5" class="muted">Запросов пока нет</td></tr>';
  } catch (e) {
    status(`Не удалось загрузить данные: ${esc(errorText(e))}`, "err");
  }
}

function renderProposal(id, p, r, voted, weight, now) {
  const deadline = Number(p.deadline);
  const over = p.finalized || now >= deadline;
  const chip = p.finalized
    ? '<span class="chip done">Итоги подведены</span>'
    : over
      ? '<span class="chip wait">Срок вышел</span>'
      : `<span class="chip active">Идет до ${fmtTime(deadline)}</span>`;
  const canVote = account && !over && weight > 0n && !voted;

  const options = p.options
    .map((name, k) => {
      const votes = r.tally[k];
      const share = pct(votes, p.totalWeight);
      const win = over && !r.tie && Number(r.winner) === k && votes > 0n;
      return `<div class="opt${win ? " win" : ""}">
      <span class="name">${esc(name)}</span>
      <div class="bar"><span style="width:${share}%"></span></div>
      <span class="num">${votes} гол. · ${share}% ${canVote ? `<button data-vote="${id}:${k}">Голосовать</button>` : ""}</span>
    </div>`;
    })
    .join("");

  const notes = [`Проголосовали ${p.votedCount} из ${p.votersCount}`];
  if (voted) notes.push("вы проголосовали");
  else if (account && weight === 0n) notes.push("у вас нет голосов в этом голосовании");
  if (over) notes.push(r.tie ? "ничья" : `победил вариант "${esc(p.options[Number(r.winner)])}"`);
  const finalizeBtn =
    account && over && !p.finalized
      ? ` <button class="ghost" data-finalize="${id}">Зафиксировать итоги</button>`
      : "";

  return `<div class="proposal">
    <div class="ptitle"><h3>${id + 1}. ${esc(p.title)}</h3>${chip}</div>
    ${options}
    <div class="muted">${notes.join(" · ")}${finalizeBtn}</div>
  </div>`;
}

function renderTransfer(id, t, approvals, mine, total) {
  const open = !t.executed && !t.cancelled;
  const state = t.executed
    ? '<span class="chip done">Выполнена</span>'
    : t.cancelled
      ? '<span class="chip off">Отменена</span>'
      : `<span class="chip wait">${approvals} из ${total} (${pct(approvals, total)}%)</span>`;
  let action = "";
  if (open && account && myVotes > 0n && !mine)
    action = `<button data-approve="${id}">Согласиться</button>`;
  if (open && same(t.from, account))
    action += ` <button class="ghost" data-cancel="${id}">Отменить</button>`;
  return `<tr><td>${id + 1}</td><td>${addrLink(t.from)} → ${addrLink(t.to)}</td><td>${t.amount}</td><td>${state}</td><td>${action}</td></tr>`;
}

document.addEventListener("click", (ev) => {
  const b = ev.target.closest("button");
  if (!b || !account) return;
  const m = dao.methods;
  if (b.dataset.vote) {
    const [id, opt] = b.dataset.vote.split(":").map(Number);
    send("Голос", m.vote(id, opt));
  } else if (b.dataset.finalize) send("Подведение итогов", m.finalize(Number(b.dataset.finalize)));
  else if (b.dataset.approve)
    send("Согласие на передачу", m.approveTransfer(Number(b.dataset.approve)));
  else if (b.dataset.cancel) send("Отмена запроса", m.cancelTransfer(Number(b.dataset.cancel)));
});

$("connect").onclick = connect;

function updateOptionRows() {
  const rows = [...$("pOptions").children];
  rows.forEach((row, i) => {
    row.querySelector("input").placeholder = `Вариант ${i + 1}`;
    row.querySelector("button").disabled = rows.length <= 2;
  });
}

function addOption() {
  const row = document.createElement("div");
  row.className = "option-row";
  row.innerHTML = '<input /><button type="button" class="ghost" title="Убрать вариант">×</button>';
  row.querySelector("button").onclick = () => {
    row.remove();
    updateOptionRows();
  };
  $("pOptions").append(row);
  updateOptionRows();
  return row.querySelector("input");
}

function resetProposalForm() {
  $("pTitle").value = "";
  $("pOptions").innerHTML = "";
  addOption();
  addOption();
}

$("addOption").onclick = () => addOption().focus();

$("create").onclick = async () => {
  const title = $("pTitle").value.trim();
  const options = [...$("pOptions").querySelectorAll("input")]
    .map((input) => input.value.trim())
    .filter(Boolean);
  const deadline = Math.floor(new Date($("pDeadline").value).getTime() / 1000);
  if (!title || options.length < 2 || !deadline) {
    status("Заполните вопрос, минимум два варианта и срок", "err");
    return;
  }
  if (await send("Новое голосование", dao.methods.createProposal(title, options, deadline))) {
    resetProposalForm();
  }
};

$("request").onclick = () => {
  const to = $("tTo").value.trim();
  const amount = $("tAmount").value;
  if (!web3.utils.isAddress(to) || !(Number(amount) > 0)) {
    status("Укажите адрес и количество голосов", "err");
    return;
  }
  send("Запрос на передачу", dao.methods.requestTransfer(to, amount));
};

// срок по умолчанию - через 3 дня, чтобы все учредители успели проголосовать
const inThreeDays = new Date(Date.now() + 3 * 86400000 - new Date().getTimezoneOffset() * 60000);
$("pDeadline").value = inThreeDays.toISOString().slice(0, 16);
resetProposalForm();
$("netName").textContent = `${cfg.chainName} (chain ID ${parseInt(cfg.chainId, 16)})`;
$("contractLink").textContent = short(cfg.address);
$("contractLink").href = `${cfg.explorer}/address/${cfg.address}`;

if (window.ethereum) {
  ethereum.on("accountsChanged", (a) => {
    account = a[0] || null;
    refresh();
  });
  ethereum.on("chainChanged", () => location.reload());
}
refresh();
setInterval(refresh, 12000);
