import { defineConfig } from "hardhat/config";
import hardhatToolboxMochaEthers from "@nomicfoundation/hardhat-toolbox-mocha-ethers";

export default defineConfig({
  plugins: [hardhatToolboxMochaEthers],
  solidity: {
    version: "0.8.34",
    // минимальный размер кода: в Ephemery каждый байт кода контракта дорогой (EIP-8037)
    settings: { optimizer: { enabled: true, runs: 1 }, viaIR: true },
  },
});
