// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

// Задание 2: контракт с одной переменной и методами чтения и записи.
contract HelloWorld {
    string private message = "Hello, World!";

    // Чтение: бесплатно, транзакция не создаётся.
    function getMessage() public view returns (string memory) {
        return message;
    }

    // Запись: меняет состояние блокчейна, нужна транзакция и газ.
    function setMessage(string calldata newMessage) public {
        message = newMessage;
    }
}
