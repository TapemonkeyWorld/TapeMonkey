const { subtask } = require('hardhat/config')
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require('hardhat/builtin-tasks/task-names')
require('@nomicfoundation/hardhat-ethers')
const version = require('solc/package.json').version
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async ({ solcVersion }) => {
  if (solcVersion !== version) throw Error('Pinned solc mismatch')
  return {
    version,
    longVersion: require('solc').version(),
    isSolcJs: true,
    compilerPath: require.resolve('solc/soljson.js'),
  }
})
module.exports = {
  solidity: {
    version,
    settings: { evmVersion: 'cancun', viaIR: true, optimizer: { enabled: true, runs: 200 } },
  },
  paths: { sources: './src', tests: './test' },
  networks: { hardhat: { chainId: 31337 } },
}
