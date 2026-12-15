# Verification and reproduction

This preview has separate evidence for local rendering, synthetic protocol behavior and live operation.

| Surface | Evidence | Boundary |
| --- | --- | --- |
| macOS, Orca 1.4.310 | Local types, plugin test, check, validate and inspect | No privileged load |
| Native components | [360 px light](inbox-light.png), [320 px dark](inbox-dark.png) | Orca scenario replay, synthetic tasks |
| Local CLI | A one-off worker test against the real local Bot roster returned selectable metadata. No names were logged. | Mock host. No live chat selection, send or wait |
| iLink and file transfer | Synthetic HTTP, ID parsing, local QR matrix and encrypted byte round trips | No scan, live network exchange or real media |
| Queue and routing | Fault-injected writes, timeout, offline retry, pause, restart, late reply, rebind and reverse completion tests | In-process fixtures |
| Enabled worker | Documented lifetime with a status bar item | Idle reception, actual restart, installation and unload unverified |
| Other platforms | Linux CI checks source and packaging | The CLI adapter targets macOS only |

## Local checks

Use the version-matched Orca CLI and Node.js 24. From a clean source checkout run the build commands in the [README](../README.md). No account or network service is needed by the tests once dependencies are available. Only run plugin tests and checks for code you trust. They execute local code outside the panel sandbox.

```sh
orca plugin test . --json
orca plugin check . --json
orca plugin validate out/wechat --json
orca plugin inspect out/wechat --json
unzip -l out/wechat.zip
```

The distribution contains the manifest, two artwork files, the project license, third-party notice and a fixed allowlist of runtime modules. No test fixtures, development dependencies, screenshots or local state should be in the ZIP. Inspect the output for one high-trust worker, two panels, one status item and only the plugin's secret capability.

For replay, hide or minimize Orca first. These commands render a synthetic scenario outside the active plugin. The check harness uses English panel strings. Relative dates follow the desktop locale.

```sh
orca plugin shot . --panel panel --scenario inbox --theme light --width 360 --height 690 --out .orca/light.png --json
orca plugin shot . --panel panel --scenario inbox --theme dark --width 320 --height 690 --out .orca/dark.png --json
orca plugin shot . --panel panel --scenario setup --theme dark --width 360 --height 690 --out .orca/setup.png --json
```

## Live acceptance checklist

Use an explicitly authorized, isolated personal account and two dedicated low-privilege chats. Avoid existing bindings. Record versions, elapsed times and outcomes only. Do not capture codes, message text, IDs or screen contents from a real account.

1. Review the inspected hash and grants. Load the clean directory, approve that exact version, verify the two panels and status item. Confirm local Bot selection from the enabled worker.
2. Scan privately and confirm on both devices. Check a test reply on the phone. Verify selected image and file transfers in both directions with harmless synthetic files.
3. Approve two different short prompts. Finish the second first. Quote the first, then try the task number alone. Verify ambiguous references ask for a choice. Test manual and per-turn automatic sharing.
4. Close the sidebar for at least an hour, then send a test. Repeat after a normal Orca restart and a network interruption. Check for duplicates and prompt recovery. Confirm pause, expiry and re-pair behavior.
5. For a delegated task, distinguish the initial Bot reply from the later outcome. Confirm the latter on desktop. Never count the initial response as completion evidence. Observe for 24 hours before claiming sustained operation.
6. Unlink, verify an empty panel, unload the development folder and check the plugin list and status bar. Check any upstream binding separately. Restore the original settings and remove only test artifacts.
