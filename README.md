# WeChat for Orca

[简体中文](README.zh-CN.md) · [Access & data flow](docs/design.md) · [Verification](docs/verification.md) · [MIT](LICENSE)

![WeChat for Orca. Follow an Orca task by its number in WeChat.](assets/cover.png)

Ask your Orca Bot a question in a personal WeChat conversation. Review the request on your Mac, then follow the task from your phone. Quote a message to continue a task, or use its local number if WeChat leaves out the reference.

**Developer preview for macOS.** The native panel and offline protocol tests run on Orca 1.4.310. Live pairing, Bot delivery from an installed worker, background reception and file exchange still need a personal account test. This independent community project is maintained by A7s-AI. It has no endorsement from Tencent, WeChat or Orca.

## What you can control

- Grant individual Bot chats. Choose a default and address another authorized Bot with `@Atlas review the navigation`. Each task keeps its original chat.
- Search and filter in Orca. Send `status`, `search navigation` or `#12 what about landscape?` in WeChat. A missing or conflicting reference brings up choices.
- Review every incoming request on the computer. Choose automatic return for **that turn only**, or edit the result before sharing. Permission requests stay in Orca.
- Take an existing chat with you using **Follow on WeChat**. Write a summary, preview it and send it. Earlier chat contents stay on your computer.
- Save incoming files on demand and select outgoing images or attachments in **Pair & Files**. The plugin uses existing voice transcripts when available.

<p>
  <img src="docs/inbox-light.png" width="360" alt="Light native panel with three example tasks">
  <img src="docs/inbox-dark.png" width="320" alt="Narrow dark panel showing an uncertain delivery">
</p>

*Native Orca scenario renders using synthetic tasks. The host formats relative times in its own locale. No account was connected for these screenshots.*

## Try the preview

Use a Mac with Orca 1.4.310 in Applications, its local CLI, a working OS keyring and an idle **non-Home** chat dedicated to this plugin. Choose a Bot whose tools and permissions you understand. Use one installation and one receiver per account.

1. Review the source at a specific commit. Download the **wechat** artifact from that commit's successful **Verify plugin** workflow and extract it. Alternatively, build the folder with the commands below. Run `orca plugin inspect <folder> --json` in the folder's parent. The folder must contain `orca-plugin.json`.
2. To load a reviewed folder for local development, run `orca plugin dev load <folder> --json`. Read the approval prompt. Only proceed using the exact command Orca prints if you accept the access. A local folder is `local.wechat`. A Git install derives the publisher from the repository owner, A7s-AI. No catalog listing is required.
3. Open **WeChat**, list local Bots, select a Bot, list its chats and grant one. Repeat for other chats if needed. Make sure you have the right Bot and chat before granting access.
4. Open **Pair & Files** in the sidebar. Request a code, scan it yourself and confirm on both devices. Keep the QR and any PIN private. Do not pair an account already used by another receiver.
5. Send `ping` from the phone. Check for the reply, then confirm receipt in **WeChat**. Try a short question. Expand its row on the computer and review it before sending to the Bot.

The manifest requests **trusted-worker** and **secrets:own**. The worker runs with your OS account privileges while enabled. It can contact Tencent and invoke the local Orca CLI. An approved prompt can briefly appear in local process arguments. Keep secrets out of requests. The plugin adds no A7s account, relay, paywall, analytics or external transcription. WeChat, Orca, your Bot and model provider retain their own policies and costs.

## How to read a result

**Accepted** means Orca took a request. **Turn ended** covers the conversation turn. Work delegated beyond it may still be running. Check the original chat and use **Confirm done & send** to attest to completion yourself. **WeChat accepted** reports an API response. Read receipts are unavailable.

If delivery is unknown, check the phone. Use `result #12` or `more #12 2` to retrieve a published result. If the chat cannot be verified, open it on the computer. No other chat is searched for a substitute answer. See [limits and recovery](docs/design.md).

## Build and remove

Use Node.js 24, pnpm 10 and zip. The checked-in QR module allows a reviewed source checkout to run without installing development packages.

```sh
pnpm install --frozen-lockfile
orca plugin types . --json
pnpm typecheck
pnpm test
pnpm build
pnpm host
```

The clean distribution is `out/wechat/` or `out/wechat.zip`. Inspect the clean folder. A pnpm development checkout includes symlinks that Orca rejects during install inspection.

Pause reception in the panel. To erase plugin data, use **Settings → Unlink** and confirm **before** disabling. Unload the development folder with `orca plugin dev unload <folder> --json`, or remove a Git installation in Orca Settings. Verify with `orca plugin list --json`. Remove any upstream authorization in WeChat separately. Previously sent messages, Bot history, downloaded files and running Bot work are outside local unlink.

[Protocol references and implementation](docs/design.md) · [Dependency licenses](THIRD_PARTY.md)
