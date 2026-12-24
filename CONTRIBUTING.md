# Contributing

Found a problem or have an idea? [Open an issue](https://github.com/globaljake/yolasso/issues). For a bigger change, please ask there first.

## How it's put together

- `Sources/YoLasso`: the app (start at `main.swift`).
- `Resources`: the bar (`bar.html`), the setup window (`setup.html`) and Settings (`settings.html`). Those two share `look.css` and
  `look.js`.
- `helpers`: scripts that both versions run with their own copy of Node. `agents.mjs` finds the agents, `chats.mjs` knows where each
  kind keeps its chat (add a new kind there), `bridge.mjs` sends your words and
  follows the reply, `server.mjs` and `phone.html` are the phone companion app. `terminals.mjs` is all they
  know about where agents run: `herdr.mjs` uses Herdr's `hc` command and `rex.mjs` uses Rex's `rex`. The agents' files are only read.
- `helpers/events.mjs` pushes agents' statuses and questions to the phone as they change (`/events`, server-sent events), so a
  question shows there within a second. It only runs while a phone is listening.
- `helpers/push.mjs` sends lock-screen notifications to the iPhone app through the push relay, and `relay/` is that relay: a
  Cloudflare Worker that holds Apple's push key so it never ships in the app. Its README has the routes and the threat model.
- `helpers/stream.mjs` follows an agent's terminal for **Open the session** (what it sends is at its top), and `helpers/xterm` is
  [xterm.js](https://xtermjs.org), which draws it.
- The five short sounds (start listening, sent, never mind, a reply, something went wrong): `Resources/sounds` for the Mac
  (`Sounds.swift`), `helpers/sounds` for the phone page. Turn them off in **Settings… → Talking**, or in the phone's Settings.
- `helpers/files.mjs` keeps the photos and files you send from the phone (30 days, in the app's data folder), and writes and reads the
  "(Attached: …)" line the agent gets them in.
- `helpers/prompts.mjs` reads what an agent that needs you is asking from its terminal (a question, a permission, trusting a folder),
  and turns your answer from the phone into key presses. `helpers/commands.mjs` stops an agent (Escape) or types `/compact`, `/clear`,
  `/exit` or one of its skills, and lists the skills and commands it has.
- `helpers/quick.mjs` does the same for the Mac bar opened for typing (a tap of the talk key): the `/` list, commands, and
  answering a question, also with the phone companion app off. What the talk key's presses mean is `Gesture.swift`.
- `helpers/voices.mjs` knows who speaks in which voice (and `catalog.json` the voices there are), `history.mjs` who you talked to.
- `helpers/voice.mjs` reads replies aloud with [Phonon](https://huggingface.co/gradium/phonon-31m-en), and `helpers/skill` is the
  small skill for talking with you. Claude Code is sent `/yolasso-converse` with your words; other agents can use the skill too, and get a short
  note with your words, which works in all of them.
- `helpers/computers.mjs`: your other computers, for Settings and the menu: what Rex and Herdr know, how each is, and putting the
  phone companion app on them. `server/page.mjs` is what it does there, and what `yolasso` does too.
- `install.sh` and `server`: the version that only hosts (Linux, or another Mac) and its `yolasso` command. `fetch.sh` downloads Node and the voice for both.
- On your Mac: the speech model and the phone's secret key in `~/Library/Application Support/Yo Lasso`, a log without your
  words in `~/Library/Logs/YoLasso.log`.

## Build the Mac app

`./build.sh` makes `build/Yo Lasso.app`; `./build.sh install` also puts it in `~/Applications` and starts it. Needs Xcode.
With a Developer ID Application certificate it signs for anyone's Mac (hardened runtime, entitlements in `Signing/`), and
`./build.sh --notarize` also has Apple notarize it, staples the ticket, and makes `build/Yo-Lasso.zip` for a release. That needs a
notarytool keychain profile named `yolasso` (`xcrun notarytool store-credentials yolasso`).

Checks that ask for nothing and send nothing: `build/Yo Lasso.app/Contents/MacOS/YoLasso --demo some-16khz.wav out-folder`
(the bar) and `--setup-demo out-folder` (every setup screen). The ones in `checks` each say how to run them at the top.
