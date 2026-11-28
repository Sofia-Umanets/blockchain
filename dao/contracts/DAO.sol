// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

contract DAO {
    struct Proposal {
        string title;
        string[] options;
        uint256[] tally;       // голоса за каждый вариант с учетом веса
        uint256 deadline;
        uint256 votersCount;   // сколько учредителей было на момент создания
        uint256 votedCount;
        uint256 totalWeight;
        bool finalized;
        uint256 winner;
        bool tie;
    }

    struct TransferRequest {
        address from;
        address to;
        uint256 amount;
        bool executed;
        bool cancelled;
    }

    address[] private founders;
    mapping(address => uint256) public votesOf;
    uint256 public totalVotes;

    Proposal[] private proposals;
    // веса фиксируются при создании голосования, чтобы передача голосов не давала голосовать дважды
    mapping(uint256 => mapping(address => uint256)) public weightAt;
    mapping(uint256 => mapping(address => bool)) public hasVoted;

    TransferRequest[] public transfers;
    mapping(uint256 => mapping(address => bool)) public approved;

    event ProposalCreated(uint256 indexed id, address indexed author, string title, uint256 deadline);
    event Voted(uint256 indexed id, address indexed voter, uint256 option, uint256 weight);
    event ProposalFinalized(uint256 indexed id, uint256 winner, bool tie);
    event TransferRequested(uint256 indexed id, address indexed from, address indexed to, uint256 amount);
    event TransferApproved(uint256 indexed id, address indexed founder);
    event TransferCancelled(uint256 indexed id);
    event VotesTransferred(uint256 indexed id, address indexed from, address indexed to, uint256 amount);

    modifier onlyFounder() {
        require(votesOf[msg.sender] > 0, "not a founder");
        _;
    }

    constructor(address[] memory _founders, uint256[] memory _votes) {
        require(_founders.length > 0 && _founders.length == _votes.length, "bad founders list");
        for (uint256 i = 0; i < _founders.length; i++) {
            address f = _founders[i];
            require(f != address(0), "zero address");
            require(_votes[i] > 0, "zero votes");
            require(votesOf[f] == 0, "duplicate founder");
            founders.push(f);
            votesOf[f] = _votes[i];
            totalVotes += _votes[i];
        }
    }

    // ---------- голосования ----------

    function createProposal(string calldata title, string[] calldata options, uint256 deadline)
        external
        onlyFounder
        returns (uint256 id)
    {
        require(options.length >= 2, "need at least 2 options");
        require(deadline > block.timestamp, "deadline in the past");

        id = proposals.length;
        Proposal storage p = proposals.push();
        p.title = title;
        p.deadline = deadline;
        for (uint256 i = 0; i < options.length; i++) {
            p.options.push(options[i]);
            p.tally.push(0);
        }
        p.votersCount = founders.length;
        p.totalWeight = totalVotes;
        for (uint256 i = 0; i < founders.length; i++) {
            weightAt[id][founders[i]] = votesOf[founders[i]];
        }
        emit ProposalCreated(id, msg.sender, title, deadline);
    }

    function vote(uint256 id, uint256 option) external {
        Proposal storage p = _proposal(id);
        require(!p.finalized && block.timestamp < p.deadline, "voting is closed");
        uint256 weight = weightAt[id][msg.sender];
        require(weight > 0, "no votes in this proposal");
        require(!hasVoted[id][msg.sender], "already voted");
        require(option < p.options.length, "bad option");

        hasVoted[id][msg.sender] = true;
        p.tally[option] += weight;
        p.votedCount++;
        emit Voted(id, msg.sender, option, weight);

        if (p.votedCount == p.votersCount) {
            _finalize(id);
        }
    }

    // после срока итоги может зафиксировать кто угодно
    function finalize(uint256 id) external {
        Proposal storage p = _proposal(id);
        require(!p.finalized, "already finalized");
        require(block.timestamp >= p.deadline, "voting is not over yet");
        _finalize(id);
    }

    function _finalize(uint256 id) private {
        Proposal storage p = proposals[id];
        (uint256 winner, bool tie) = _leader(p.tally);
        p.finalized = true;
        p.winner = winner;
        p.tie = tie;
        emit ProposalFinalized(id, winner, tie);
    }

    function _leader(uint256[] memory tally) private pure returns (uint256 best, bool tie) {
        for (uint256 i = 1; i < tally.length; i++) {
            if (tally[i] > tally[best]) {
                best = i;
                tie = false;
            } else if (tally[i] == tally[best]) {
                tie = true;
            }
        }
    }

    function _proposal(uint256 id) private view returns (Proposal storage) {
        require(id < proposals.length, "no such proposal");
        return proposals[id];
    }

    // ---------- передача голосов ----------

    function requestTransfer(address to, uint256 amount) external onlyFounder returns (uint256 id) {
        require(to != address(0) && to != msg.sender, "bad recipient");
        require(amount > 0 && amount <= votesOf[msg.sender], "bad amount");
        id = transfers.length;
        transfers.push(TransferRequest(msg.sender, to, amount, false, false));
        emit TransferRequested(id, msg.sender, to, amount);
        _approve(id); // автор запроса согласен
    }

    function approveTransfer(uint256 id) external onlyFounder {
        _approve(id);
    }

    function cancelTransfer(uint256 id) external {
        require(id < transfers.length, "no such request");
        TransferRequest storage t = transfers[id];
        require(msg.sender == t.from, "only author can cancel");
        require(!t.executed && !t.cancelled, "request is closed");
        t.cancelled = true;
        emit TransferCancelled(id);
    }

    // голоса согласных считаются по текущему балансу, поэтому повторно их не учесть
    function approvalVotes(uint256 id) public view returns (uint256 sum) {
        for (uint256 i = 0; i < founders.length; i++) {
            if (approved[id][founders[i]]) sum += votesOf[founders[i]];
        }
    }

    function _approve(uint256 id) private {
        require(id < transfers.length, "no such request");
        TransferRequest storage t = transfers[id];
        require(!t.executed && !t.cancelled, "request is closed");
        require(!approved[id][msg.sender], "already approved");
        approved[id][msg.sender] = true;
        emit TransferApproved(id, msg.sender);

        if (approvalVotes(id) * 2 > totalVotes) {
            _execute(id);
        }
    }

    function _execute(uint256 id) private {
        TransferRequest storage t = transfers[id];
        require(votesOf[t.from] >= t.amount, "sender has not enough votes");
        t.executed = true;
        if (votesOf[t.to] == 0) founders.push(t.to);
        votesOf[t.from] -= t.amount;
        votesOf[t.to] += t.amount;
        if (votesOf[t.from] == 0) _removeFounder(t.from);
        emit VotesTransferred(id, t.from, t.to, t.amount);
    }

    function _removeFounder(address f) private {
        for (uint256 i = 0; i < founders.length; i++) {
            if (founders[i] == f) {
                founders[i] = founders[founders.length - 1];
                founders.pop();
                return;
            }
        }
    }

    // ---------- чтение для интерфейса ----------

    function getFounders() external view returns (address[] memory addrs, uint256[] memory votes) {
        addrs = founders;
        votes = new uint256[](founders.length);
        for (uint256 i = 0; i < founders.length; i++) votes[i] = votesOf[founders[i]];
    }

    function proposalsCount() external view returns (uint256) {
        return proposals.length;
    }

    function transfersCount() external view returns (uint256) {
        return transfers.length;
    }

    function getProposal(uint256 id)
        external
        view
        returns (
            string memory title,
            string[] memory options,
            uint256 deadline,
            uint256 votersCount,
            uint256 votedCount,
            uint256 totalWeight,
            bool finalized
        )
    {
        Proposal storage p = _proposal(id);
        return (p.title, p.options, p.deadline, p.votersCount, p.votedCount, p.totalWeight, p.finalized);
    }

    // итоги видны сразу после срока, даже если finalize еще не вызывали
    function getResult(uint256 id)
        external
        view
        returns (uint256[] memory tally, bool finished, uint256 winner, bool tie)
    {
        Proposal storage p = _proposal(id);
        tally = p.tally;
        if (p.finalized) return (tally, true, p.winner, p.tie);
        finished = block.timestamp >= p.deadline;
        (winner, tie) = _leader(tally);
    }
}
