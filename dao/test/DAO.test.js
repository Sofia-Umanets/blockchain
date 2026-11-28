import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();
const { time, loadFixture } = networkHelpers;

const DAY = 24 * 60 * 60;

// учредители: a = 50 голосов, b = 30, c = 20; d и e пока не учредители
async function deployDao() {
  const [a, b, c, d, e] = await ethers.getSigners();
  const dao = await ethers.deployContract("DAO", [
    [a.address, b.address, c.address],
    [50, 30, 20],
  ]);
  return { dao, a, b, c, d, e };
}

async function deployWithProposal() {
  const f = await deployDao();
  const deadline = (await time.latest()) + DAY;
  await f.dao.createProposal("Куда тратим бюджет", ["Сервер", "Реклама", "Обучение"], deadline);
  return { ...f, deadline };
}

const tallyOf = async (dao, id) => [...(await dao.getResult(id))[0]];

describe("DAO", function () {
  describe("Деплой", function () {
    it("раздает голоса учредителям", async function () {
      const { dao, a, b, c } = await loadFixture(deployDao);
      const [addrs, votes] = await dao.getFounders();
      expect([...addrs]).to.deep.equal([a.address, b.address, c.address]);
      expect([...votes]).to.deep.equal([50n, 30n, 20n]);
      expect(await dao.totalVotes()).to.equal(100);
    });

    it("проверяет список учредителей", async function () {
      const [a, b] = await ethers.getSigners();
      await expect(ethers.deployContract("DAO", [[a.address], [10, 20]])).to.be.revertedWith(
        "bad founders list",
      );
      await expect(
        ethers.deployContract("DAO", [
          [a.address, b.address],
          [10, 0],
        ]),
      ).to.be.revertedWith("zero votes");
      await expect(
        ethers.deployContract("DAO", [
          [a.address, a.address],
          [10, 20],
        ]),
      ).to.be.revertedWith("duplicate founder");
      await expect(ethers.deployContract("DAO", [[ethers.ZeroAddress], [10]])).to.be.revertedWith(
        "zero address",
      );
    });
  });

  describe("Голосования", function () {
    it("создать голосование может только учредитель", async function () {
      const { dao, d } = await loadFixture(deployDao);
      const deadline = (await time.latest()) + DAY;
      await expect(
        dao.connect(d).createProposal("Вопрос", ["Да", "Нет"], deadline),
      ).to.be.revertedWith("not a founder");
    });

    it("нужно минимум два варианта и срок в будущем", async function () {
      const { dao } = await loadFixture(deployDao);
      const now = await time.latest();
      await expect(dao.createProposal("Вопрос", ["Да"], now + DAY)).to.be.revertedWith(
        "need at least 2 options",
      );
      await expect(dao.createProposal("Вопрос", ["Да", "Нет"], now)).to.be.revertedWith(
        "deadline in the past",
      );
    });

    it("возвращает данные голосования", async function () {
      const { dao, deadline } = await loadFixture(deployWithProposal);
      expect(await dao.proposalsCount()).to.equal(1);
      expect(await dao.transfersCount()).to.equal(0);
      const [title, options, dl, votersCount, votedCount, totalWeight, finalized] =
        await dao.getProposal(0);
      expect(title).to.equal("Куда тратим бюджет");
      expect([...options]).to.deep.equal(["Сервер", "Реклама", "Обучение"]);
      expect(dl).to.equal(deadline);
      expect([votersCount, votedCount, totalWeight]).to.deep.equal([3n, 0n, 100n]);
      expect(finalized).to.equal(false);
      await expect(dao.getProposal(1)).to.be.revertedWith("no such proposal");
    });

    it("голос учитывается с весом учредителя", async function () {
      const { dao, a, b } = await loadFixture(deployWithProposal);
      await expect(dao.connect(a).vote(0, 0)).to.emit(dao, "Voted").withArgs(0, a.address, 0, 50);
      await dao.connect(b).vote(0, 2);
      expect(await tallyOf(dao, 0)).to.deep.equal([50n, 0n, 30n]);
    });

    it("нельзя голосовать дважды, без голосов и за несуществующий вариант", async function () {
      const { dao, a, b, d } = await loadFixture(deployWithProposal);
      await dao.connect(a).vote(0, 1);
      await expect(dao.connect(a).vote(0, 0)).to.be.revertedWith("already voted");
      await expect(dao.connect(d).vote(0, 0)).to.be.revertedWith("no votes in this proposal");
      await expect(dao.connect(b).vote(0, 3)).to.be.revertedWith("bad option");
    });

    it("итоги подводятся автоматически, когда проголосовали все учредители", async function () {
      const { dao, a, b, c } = await loadFixture(deployWithProposal);
      await dao.connect(a).vote(0, 0); // 50
      await dao.connect(b).vote(0, 1); // 30
      await expect(dao.connect(c).vote(0, 0)) // 20
        .to.emit(dao, "ProposalFinalized")
        .withArgs(0, 0, false);
      const [tally, finished, winner, tie] = await dao.getResult(0);
      expect([...tally]).to.deep.equal([70n, 30n, 0n]);
      expect(finished).to.equal(true);
      expect(winner).to.equal(0);
      expect(tie).to.equal(false);
    });

    it("после срока итоги видны без транзакции и фиксируются через finalize", async function () {
      const { dao, a, b, c, deadline } = await loadFixture(deployWithProposal);
      await dao.connect(a).vote(0, 1);
      await dao.connect(b).vote(0, 2);

      let [, finished] = await dao.getResult(0);
      expect(finished).to.equal(false);
      await expect(dao.finalize(0)).to.be.revertedWith("voting is not over yet");

      await time.increaseTo(deadline);
      let winner;
      [, finished, winner] = await dao.getResult(0);
      expect(finished).to.equal(true);
      expect(winner).to.equal(1);

      await expect(dao.connect(c).vote(0, 2)).to.be.revertedWith("voting is closed");
      await expect(dao.finalize(0)).to.emit(dao, "ProposalFinalized").withArgs(0, 1, false);
      await expect(dao.finalize(0)).to.be.revertedWith("already finalized");
    });

    it("определяет ничью", async function () {
      const { dao, a, b, c } = await loadFixture(deployWithProposal);
      await dao.connect(a).vote(0, 0); // 50
      await dao.connect(b).vote(0, 1); // 30
      await dao.connect(c).vote(0, 1); // 20
      const [tally, , , tie] = await dao.getResult(0);
      expect([...tally]).to.deep.equal([50n, 50n, 0n]);
      expect(tie).to.equal(true);
    });
  });

  describe("Передача голосов", function () {
    it("выполняется только при согласии больше 50% голосов", async function () {
      const { dao, a, b, c, d } = await loadFixture(deployDao);
      await dao.connect(b).requestTransfer(d.address, 10); // согласны 30 из 100
      expect(await dao.approvalVotes(0)).to.equal(30);

      await dao.connect(c).approveTransfer(0); // 50 из 100 - ровно половина, мало
      expect((await dao.transfers(0)).executed).to.equal(false);

      await expect(dao.connect(a).approveTransfer(0))
        .to.emit(dao, "VotesTransferred")
        .withArgs(0, b.address, d.address, 10);
      expect(await dao.votesOf(b.address)).to.equal(20);
      expect(await dao.votesOf(d.address)).to.equal(10);
      const [addrs] = await dao.getFounders();
      expect([...addrs]).to.include(d.address);
      expect(await dao.totalVotes()).to.equal(100);
    });

    it("при передаче всех голосов учредитель выбывает", async function () {
      const { dao, a, b, c, d } = await loadFixture(deployDao);
      await dao.connect(c).requestTransfer(d.address, 20);
      await dao.connect(a).approveTransfer(0); // 20 + 50 = 70
      const [addrs] = await dao.getFounders();
      expect([...addrs]).to.have.members([a.address, b.address, d.address]);
      expect(await dao.votesOf(c.address)).to.equal(0);
      const deadline = (await time.latest()) + DAY;
      await expect(
        dao.connect(c).createProposal("Вопрос", ["Да", "Нет"], deadline),
      ).to.be.revertedWith("not a founder");
    });

    it("переданные голоса не дают проголосовать дважды в начатом голосовании", async function () {
      const { dao, a, b, d } = await loadFixture(deployWithProposal);
      await dao.connect(b).requestTransfer(d.address, 30);
      await dao.connect(a).approveTransfer(0);
      expect(await dao.votesOf(d.address)).to.equal(30);

      await expect(dao.connect(d).vote(0, 0)).to.be.revertedWith("no votes in this proposal");
      await dao.connect(b).vote(0, 1); // b голосует с весом на момент создания
      expect(await tallyOf(dao, 0)).to.deep.equal([0n, 30n, 0n]);

      const deadline = (await time.latest()) + DAY;
      await dao.connect(a).createProposal("Новый вопрос", ["Да", "Нет"], deadline);
      expect(await dao.weightAt(1, d.address)).to.equal(30);
      expect(await dao.weightAt(1, b.address)).to.equal(0);
    });

    it("голоса согласных считаются по текущему балансу", async function () {
      const { dao, a, b, c, d, e } = await loadFixture(deployDao);
      await dao.connect(b).requestTransfer(e.address, 5); // запрос 0: согласен b (30)
      await dao.connect(c).requestTransfer(d.address, 20); // запрос 1: согласен c (20)
      await dao.connect(a).approveTransfer(1); // c -> d выполнен
      await dao.connect(d).approveTransfer(0); // d получил голоса c: те же 20 голосов
      expect(await dao.approvalVotes(0)).to.equal(50);
      expect((await dao.transfers(0)).executed).to.equal(false);
    });

    it("запрашивать и одобрять может только учредитель, одобрить можно один раз", async function () {
      const { dao, a, b, d } = await loadFixture(deployDao);
      await expect(dao.connect(d).requestTransfer(d.address, 1)).to.be.revertedWith(
        "not a founder",
      );
      await expect(dao.connect(b).requestTransfer(b.address, 1)).to.be.revertedWith(
        "bad recipient",
      );
      await expect(dao.connect(b).requestTransfer(d.address, 31)).to.be.revertedWith("bad amount");
      await dao.connect(b).requestTransfer(d.address, 10);
      await expect(dao.connect(d).approveTransfer(0)).to.be.revertedWith("not a founder");
      await expect(dao.connect(b).approveTransfer(0)).to.be.revertedWith("already approved");
      await expect(dao.connect(a).approveTransfer(1)).to.be.revertedWith("no such request");
    });

    it("автор может отменить запрос", async function () {
      const { dao, a, b, d } = await loadFixture(deployDao);
      await dao.connect(b).requestTransfer(d.address, 10);
      await expect(dao.connect(a).cancelTransfer(0)).to.be.revertedWith("only author can cancel");
      await expect(dao.connect(b).cancelTransfer(0)).to.emit(dao, "TransferCancelled").withArgs(0);
      await expect(dao.connect(a).approveTransfer(0)).to.be.revertedWith("request is closed");
    });
  });
});
