"""Задание 7. Кошелёк с мультиподписью 2 из 2: создание и трата.

    python3 task7_multisig.py create
    python3 task7_multisig.py show
    python3 task7_multisig.py send <кому> <сатоши> [--send]
"""

import argparse
import json
import os

from bitcoinutils.setup import setup
from bitcoinutils.keys import PrivateKey, P2shAddress, P2pkhAddress, P2wpkhAddress
from bitcoinutils.script import Script
from bitcoinutils.transactions import Transaction, TxInput, TxOutput

import api

setup("testnet")

WALLET = "multisig.json"
DUST = 546


def redeem_script(pubkeys):
    """OP_2 <ключ1> <ключ2> OP_2 OP_CHECKMULTISIG — «нужны 2 подписи из 2»."""
    return Script(["OP_2"] + [k.to_hex() for k in pubkeys] + ["OP_2", "OP_CHECKMULTISIG"])


def to_script(address):
    if address.startswith("tb1"):
        return P2wpkhAddress.from_address(address).to_script_pub_key()
    if address.startswith("2"):
        return P2shAddress.from_address(address).to_script_pub_key()
    return P2pkhAddress.from_address(address).to_script_pub_key()


def create():
    if os.path.exists(WALLET):
        raise SystemExit(f"{WALLET} уже существует")

    # В реальном кошельке ключи у разных людей, здесь оба свои.
    keys = [PrivateKey(), PrivateKey()]
    script = redeem_script([k.get_public_key() for k in keys])
    address = P2shAddress.from_script(script)

    with open(WALLET, "w") as f:
        json.dump({"address": address.to_string(),
                   "keys": [k.to_wif() for k in keys],
                   "redeem_script": script.to_hex()}, f, indent=2)
    os.chmod(WALLET, 0o600)

    print(f"Кошелёк 2 из 2 создан: {WALLET}\n")
    print(f"Адрес:  {address.to_string()}")
    print(f"Скрипт: {script.to_hex()}")


def load():
    with open(WALLET) as f:
        data = json.load(f)
    keys = [PrivateKey.from_wif(w) for w in data["keys"]]
    return data["address"], keys, redeem_script([k.get_public_key() for k in keys])


def show():
    address, _, script = load()
    balance = api.get_balance(address)

    print(f"Адрес:  {address}")
    print(f"Скрипт: {script.to_hex()}")
    print(f"Баланс: {balance['total']} сат, транзакций {balance['tx_count']}")

    for utxo in api.get_utxos(address, confirmed_only=False):
        state = "подтверждён" if utxo["status"]["confirmed"] else "в мемпуле"
        print(f"  {utxo['value']:>8} сат  {utxo['txid']}:{utxo['vout']}  ({state})")


def send(to_address, amount, fee_rate, really_send):
    address, keys, script = load()

    print(f"Отправитель: {address} (2 из 2)")
    print(f"Получатель:  {to_address}")
    print(f"Сумма:       {amount} сат\n")

    fee_rate = fee_rate or api.get_fee_rate()
    chosen, total = [], 0
    for utxo in api.get_utxos(address):
        chosen.append(utxo)
        total += utxo["value"]
        # Вход 2-из-2 тяжёлый: две подписи плюс сам скрипт, около 300 байт.
        fee = (10 + 300 * len(chosen) + 34 * 2) * fee_rate
        if total >= amount + fee:
            break
    else:
        raise SystemExit(f"Не хватает монет: есть {total} сат")

    change = total - amount - fee
    if change < DUST:
        fee, change = fee + change, 0

    print(f"Входов: {len(chosen)} на {total} сат")
    print(f"Комиссия: {fee} сат при {fee_rate} сат/вбайт")
    print(f"Сдача: {change} сат\n")

    inputs = [TxInput(u["txid"], u["vout"]) for u in chosen]
    outputs = [TxOutput(amount, to_script(to_address))]
    if change:
        outputs.append(TxOutput(change, to_script(address)))

    tx = Transaction(inputs, outputs)

    for i, txin in enumerate(inputs):
        signatures = [k.sign_input(tx, i, script) for k in keys]
        # OP_0 в начале — обход ошибки OP_CHECKMULTISIG: команда снимает со
        # стека на один элемент больше, чем нужно. Порядок подписей должен
        # совпадать с порядком ключей в скрипте.
        txin.script_sig = Script(["OP_0"] + signatures + [script.to_hex()])

    raw = tx.serialize()
    print(f"TXID:   {tx.get_txid()}")
    print(f"Размер: {len(raw) // 2} байт\n{raw}\n")

    assert total == amount + change + fee

    if not really_send:
        print("Пробный прогон. --send, чтобы отправить.")
        return

    txid = api.broadcast(raw)
    print(f"Отправлено: {txid}\n{api.link(txid)}")


def main():
    parser = argparse.ArgumentParser(description="Мультиподпись 2 из 2")
    parser.add_argument("command", choices=["create", "show", "send"])
    parser.add_argument("to_address", nargs="?")
    parser.add_argument("amount", nargs="?", type=int)
    parser.add_argument("--fee-rate", type=int)
    parser.add_argument("--send", action="store_true")
    args = parser.parse_args()

    if args.command == "create":
        create()
    elif args.command == "show":
        show()
    else:
        if not args.to_address or args.amount is None:
            raise SystemExit("Нужны адрес получателя и сумма")
        send(args.to_address, args.amount, args.fee_rate, args.send)


if __name__ == "__main__":
    main()
