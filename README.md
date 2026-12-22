# Yo Lasso

**Zoom out and just talk with the agent sessions you have open.**

[Website](https://yolasso.app) · [Download for Mac](https://github.com/globaljake/yolasso/releases/latest) · [Privacy](https://yolasso.app/privacy/)

Stay in the app you're looking at. Hold a key, say what you want, and watch it change. Yo Lasso listens on your Mac, passes your words
to an agent session you have open in [Rex](https://www.superlogical.com/rex) and/or [Herdr](https://herdr.dev), and reads you a short answer.
They're apps for running coding agents, like Claude Code, in terminals. It's free.

![Demo: a web page is open on a Mac, with the small Yo Lasso bar over its corner. You ask for a bigger headline, dark green, and an order button, and the page changes after each one.](docs/talk-and-watch-it-change.gif)

*Demo, with made-up agents, like the ones below. The page updates by itself when the agent saves its work.*

**Sometimes you're working. Sometimes you're messaging.** It's the same session either way. Dig into every step in Rex and/or Herdr, or
keep it to what you said and a short answer.

![Demo: an agent's session in Rex runs tests and fixes the code. Over it, the Yo Lasso bar shows only what you said and the agent's short answers.](docs/zoom-out-and-talk.gif)

**Need less screen? Switch to your phone.** The same conversation is there, so you can carry on where you left off and chat on the go.

![Demo: you hold a key on the Mac and ask an agent to run the tests. The same conversation is on the phone, and the result shows up on both.](docs/start-on-mac-carry-on-from-phone.gif)

## What you can do

- **Talk with any open session.** Yo Lasso picks them up from Rex and/or Herdr by itself, on every computer they know. It's the same
  session, not a new chat and not a copy.
- **Move between them by asking.** "Switch me to calendar." "Take me to whoever needs me."
- **Know who's talking.** Give a session its own voice: "use Miles for api".
- **Keep talking while it works.** Long jobs run in the background if the agent can do that, like Claude Code, and you hear when they're done.
- **Dig in when you want.** Every step is still in the session, in Rex and/or Herdr, or open on your phone.

## Get started on a Mac

1. Download **Yo-Lasso.zip** from the [latest release](https://github.com/globaljake/yolasso/releases/latest) and open it.
2. Drag **Yo Lasso** into **Applications** and open it. Setup downloads a speech model (731 MB), asks for
   the microphone and Accessibility, and lets you pick your talk key and a voice.
3. Hold your talk key, talk, and let go.

You need an Apple silicon Mac with macOS 15 or later, and Rex or Herdr with an agent running. For your phone, you also need
[Tailscale](https://tailscale.com), which is free for personal use, and [the iPhone app](https://apps.apple.com/app/id6849991523) or your phone's browser. Agents only on a server? [Host it on Linux](docs/guide.md#on-a-linux-server).

## Which agents

Any agent that Rex or Herdr shows the status of, with any model.

| Agent | What you get |
|---|---|
| Claude Code, Codex, OpenCode, Gemini CLI, Pi, Oh My Pi, Qwen Code | Its steps shown, and its replies shown and read out loud. OpenCode: only on the computer Yo Lasso runs on |
| Any other agent that tells Rex or Herdr its status | It gets your words, and you hear when it's done or needs you. You read its answer in its terminal, also from your phone |

## It stays yours

- No Yo Lasso account, and no server of ours. Your phone reaches your computers over your own Tailscale network.
- On your Mac, your voice is turned into text on the Mac, and the audio never leaves it. In your phone's browser, the browser does that,
  and may send the audio to Apple or Google.
- The code you scan holds a secret key, so don't share it. Anyone with it who can also get on your Tailscale could talk to every agent
  on that computer, and on the others its Rex and/or Herdr knows.

[All the details on what goes where](docs/guide.md#what-goes-where)

## More

- [**Guide**](docs/guide.md): everything it does on your Mac, your phone and your servers, and how to update or remove it
- [**Contributing**](CONTRIBUTING.md): how it's put together, and how to build it
- [**Help**](https://github.com/globaljake/yolasso/issues): ask a question or report a problem

Yo Lasso is an independent project, not made by or connected with Rex, Herdr or Anthropic. It's open source under the
[MIT license](LICENSE). What it's made with has [its own](Resources/THIRD-PARTY.txt).
