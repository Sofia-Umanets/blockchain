"""Работа со своей нодой Bitcoin Core через JSON-RPC.

    python3 task8_rpc.py info
    python3 task8_rpc.py balance
    python3 task8_rpc.py newaddress
    python3 task8_rpc.py send <кому> <сатоши>
    python3 task8_rpc.py broadcast <hex>
"""

import argparse
import os

import requests

URL = "http://127.0.0.1:48332"  # порт JSON-RPC для testnet4
COOKIE = os.path.expanduser("~/.bitcoin/testnet4/.cookie")


def rpc(method, params, args, wallet=False):
    """Вызов метода ноды. Запросы про кошелёк идут на /wallet/<имя>,
    потому что нода умеет держать несколько кошельков сразу."""
    if args.user:
        auth = (args.user, args.password or "")
    else:
        # Нода при запуске кладёт временный пароль в файл .cookie
        with open(args.cookie) as f:
            auth = tuple(f.read().strip().split(":", 1))

    url = args.url + (f"/wallet/{args.wallet}" if wallet else "")
    body = requests.post(url, json={"method": method, "params": params, "id": "lab"},
                         auth=auth, timeout=60).json()

    if body.get("error"):
        raise SystemExit(f"Нода вернула ошибку: {body['error']['message']}")
    return body["result"]


def main():
    parser = argparse.ArgumentParser(description="Bitcoin Core по JSON-RPC")
    parser.add_argument("command",
                        choices=["info", "balance", "newaddress", "send", "broadcast"])
    parser.add_argument("target", nargs="?")
    parser.add_argument("amount", nargs="?", type=int)
    parser.add_argument("--url", default=URL)
    parser.add_argument("--wallet", default="lab")
    parser.add_argument("--cookie", default=COOKIE)
    parser.add_argument("--user")
    parser.add_argument("--password")
    args = parser.parse_args()

    if args.command == "info":
        chain = rpc("getblockchaininfo", [], args)
        progress = chain["verificationprogress"] * 100
        print(f"Сеть:      {chain['chain']}")
        print(f"Блоков:    {chain['blocks']} из {chain['headers']}")
        print(f"Синхронно: {progress:.2f}%")
        print(f"Prunning:  {'включён' if chain.get('pruned') else 'выключен'}")
        if progress < 99.9:
            print("\nНода ещё синхронизируется, баланс будет неполным.")

    elif args.command == "balance":
        balance = rpc("getbalance", [], args, wallet=True)
        print(f"Баланс: {balance} BTC ({int(balance * 1e8)} сат)")
        for entry in rpc("listreceivedbyaddress", [0, True], args, wallet=True):
            print(f"  {entry['address']}  {entry['amount']} BTC")

    elif args.command == "newaddress":
        print("Новый адрес:", rpc("getnewaddress", ["", "bech32"], args, wallet=True))

    elif args.command == "send":
        txid = rpc("sendtoaddress", [args.target, args.amount / 1e8], args, wallet=True)
        print(f"Отправлено {args.amount} сат на {args.target}")
        print(f"TXID: {txid}\nhttps://mempool.space/testnet4/tx/{txid}")

    else:  # broadcast: рассылка транзакции, подписанной своей программой
        txid = rpc("sendrawtransaction", [args.target], args)
        print(f"Нода приняла транзакцию.")
        print(f"TXID: {txid}\nhttps://mempool.space/testnet4/tx/{txid}")


if __name__ == "__main__":
    main()
