# TapeMonkey

Turn on two switches to learn a NAND gate, then use circuits as toys inside a shared character world. This is our playable prototype for X Layer TapeOut Accelerate. Our long-term goal is a large multiplayer onchain game.

**Watch the 2 min 40 sec product demo** with Mandarin narration and burned-in Chinese and English subtitles. [Watch in your browser](https://tapemonkeyworld.github.io/TapeMonkey/) · [Download the 1080p master](https://github.com/TapemonkeyWorld/TapeMonkey/releases/download/tapeout-2026/tapemonkey-hackathon-demo.mp4)

## Signal Realm multiplayer playtest

[Play in English](https://tapemonkey.world/realm/?lang=en) · [中文试玩](https://tapemonkey.world/realm/?lang=zh) · [Game source and local setup](./signal-realm/)

Visit the same city with friends, build a three-monkey squad and extract your loot. The playtest uses guest accounts and test items. It requires no wallet or payment.

## Try the prototype

| What to try | Entry |
|---|---|
| Flip A and B on the home page and watch the NAND output | [TapeMonkey](https://tapemonkey.world/?lang=en) |
| Open the command palette and search for the circuit workshop | [App hub](https://tapemonkey.world/app/?lang=en) |
| Compare two local interpreters over 16 ticks of the same TAPNET program | [Netlist audit](https://tapemonkey.world/app/?lang=en#verify) |
| Open Laozi in the gallery with 1,048 characters across 44 collections | [Art gallery](https://tapemonkey.world/art/?lang=en) |
| Compose and share a two-character poster | [Photo studio](https://tapemonkey.world/app/?lang=en#photo-studio) |
| Explore the shared neighborhood | [3D town](https://tapemonkey.world/town/?lang=en&view=walk) · [Architecture atlas](https://tapemonkey.world/town/scene/index.html#all) |

## What uses the ecosystem

The shipped circuit code encodes and decodes the pinned TAPNET/1 draft format and runs NAND and LATCH locally. The gameplay surface defaults to X Layer (chain 196) and offers an OKX Wallet connection. The public registry exposes the TapeCode-Test1 ERC-721 record at block **73,766,503**, with contract address **0x0e91460d6823c711643e650a9a4c0cc21de41614**. The check covers runtime bytecode, collection name and contract data. Mainnet issuance and payments are disabled. The Test1 address identifies the external collection. A project-owned processor deployment, circuit ID, DeWEB hosting and PoD integration are unverified. [Public registry](https://tapemonkey.world/api/collections) · [X Layer explorer](https://web3.okx.com/explorer/x-layer/address/0x0e91460d6823c711643e650a9a4c0cc21de41614)

## Reproduce the evidence

Use Node.js 22.18 or newer. The two TypeScript files are the prototype's circuit encoder, decoder and local simulation code. The four JSON-RPC entries in the fixture were selected from the project's original verification record. All network calls in the live check are read-only.

~~~sh
npm ci
npm run review
npm run review:live
~~~

The first check runs a four-entry NAND truth table, a one-tick LATCH replay and the recorded chain evidence. The live check reruns the same reads against the X Layer archival RPC and compares the results, including the Keccak-256 runtime bytecode hash.

## Players and development

During the accelerator period we shipped the public bilingual experience, fixed-block collection evidence, an interactive NAND panel, a two-character photo studio, the character gallery and co-play activities. The December 6 release brought the X Layer default, OKX Wallet discovery and improved navigation to the public build.

We are building for toy collectors, visual creators and Web3 gaming communities. Free play introduces the circuit mechanic. Shareable posters bring in friends. Two-player activities and new creations give them reasons to return. Planned revenue comes from fees on creator sales, limited character releases and sponsored co-creation challenges.

本次提交的是仍在开发的可玩原型。玩家可以从首页的两个开关开始，在作品馆找到喜欢的角色，再到摄影棚和信号小镇与朋友相遇。长期目标是大型多人链游。参赛版本的主网发行、支付以及计划中的商业模式仍处于开发阶段。
