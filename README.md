# Yo Lasso

**Talk with the agents you already have running.**

[Website](https://yolasso.app) · [Download for Mac](https://github.com/globaljake/yolasso/releases/latest) · [iPhone app](https://apps.apple.com/app/id6849991523) · [Guide](docs/guide.md) · [Privacy](https://yolasso.app/privacy/)

Wish you could reach your agents outside the terminal? Yo Lasso turns every agent running in
[Rex](https://www.superlogical.com/rex) and [Herdr](https://herdr.dev) into an assistant you can talk to. Out on a walk or deep in
an edit, there's now an easier way to chat.

Yo Lasso is a free, open-source Mac menu-bar app, with an iPhone app.

![Demo: a web page is open on a Mac, with the Yo Lasso bar at the top of the screen. You ask for a bigger headline, dark green, and an order button, and the page changes after each one.](docs/talk-and-watch-it-change.gif)

*Demo, with made-up agents. The page updates by itself when the agent saves its work.*

## What you can do

- **Talk with any open session.** Yo Lasso picks them up from Rex and Herdr by itself, on every computer they know. It's the same
  session, not a new chat and not a copy.
- **Move between them by asking.** "Switch me to calendar." "Take me to whoever needs me."
- **Know who's talking.** Give a session its own voice: "use Miles for api".
- **Keep talking while it works.** Long jobs run in the background if the agent can do that, like Claude Code, and you hear when they're done.
- **Dig in when you want.** Every step is still in the session, in Rex or Herdr, or open on your phone.

![Demo: an agent's session in Rex runs tests and fixes the code. Over it, the Yo Lasso bar shows only what you said and the agent's short answers.](docs/zoom-out-and-talk.gif)

## On your phone

The same conversation is on your iPhone, so you can step away from your desk and carry on.

- **Question cards, right away.** When an agent asks something or wants a permission, a card shows it the moment it's asked, and you answer in a tap.
- **Lock-screen notifications.** Your iPhone tells you, as Messages does, when an agent sends you a message in
  Yo Lasso or needs you, unless you have that conversation open (iPhone app). A check screen shows the permission and sends a test.
- **Commands and skills.** Stop an agent, or run `/compact`, `/clear` or one of its skills from the phone.
- **Reactions and times.** React to a message with any emoji from your keyboard, as in Messages. Times show in the chat; swipe left for each message's.
- **Smooth switching.** Move between agents from the phone, and it stays where you put it.
- **Photos, videos and files.** Send them from the phone, and your agent sees them.
- **Live updates.** The iPhone app picks up its latest fixes on its own.

![Demo: you hold a key on the Mac and ask an agent to run the tests. The same conversation is on the phone, and the result shows up on both.](docs/start-on-mac-carry-on-from-phone.gif)

## Get started

1. Download **Yo-Lasso.zip** from the [latest release](https://github.com/globaljake/yolasso/releases/latest) and open it.
2. Drag **Yo Lasso** into **Applications** and open it. Setup downloads a speech model (731 MB), asks for the microphone and
   Accessibility, and lets you pick your talk key and a voice.
3. Hold your talk key, talk, and let go. Tap it twice to talk hands-free, and tap once more to send. Tap it once to type.

**You need** an Apple silicon Mac with macOS 15 or later, and Rex or Herdr with an agent running.

**For your phone,** you also need [Tailscale](https://tailscale.com) on your phone and computer (free for personal use), and
[the iPhone app](https://apps.apple.com/app/id6849991523) or your phone's browser. Scan the code in the lasso menu, under **Open on your phone**.

**Agents only on a server?** [Host it on Linux](docs/guide.md#on-a-linux-server).

## How it works

1. You hold your talk key. On the Mac, your voice is turned into text on the Mac.
2. Yo Lasso finds the agent you're talking to through Rex or Herdr, and types your words into its session.
3. A small skill, `yolasso-converse`, asks the agent for a short answer made for listening. The full one stays in the session.
4. A voice that runs on your computer reads the answer out loud, and the convo shows it.
5. Your phone reaches the same computer over your own Tailscale network, so it shows the same conversation.

More in the [guide](docs/guide.md#how-talking-works).

## Which agents

Any agent that Rex or Herdr shows the status of, with any model.

| Agent | What you get |
|---|---|
| Claude Code, Codex, OpenCode, Gemini CLI, Pi, Oh My Pi, Qwen Code | Its steps shown, and its replies shown and read out loud. OpenCode: only on the computer Yo Lasso runs on |
| Any other agent that tells Rex or Herdr its status | It gets your words, and you hear when it's done or needs you. You read its answer in its terminal, also from your phone |

## It stays yours

- No Yo Lasso account. Your phone reaches your computers over your own Tailscale network, not through a server of ours.
- On your Mac, your voice is turned into text on the Mac, and the audio never leaves it. On the phone, the iPhone app uses Apple's
  speech recognition, and a browser uses its own, which may send the audio to Apple or Google.
- Lock-screen notifications, if you turn them on, go through a small relay of ours at push.yolasso.app
  ([`relay/`](relay/README.md)) to reach Apple. A notification holds the agent's name, the computer's name and the start of
  what the agent asked or replied (about 300 or 150 characters). The relay passes the words on without storing or logging them;
  it keeps only your iPhone's push token, its push environment and a hash of its key. Turn off "The question itself" and none of
  the agent's words leave your computer.
- The code you scan holds a secret key, so don't share it. Anyone with it who can also get on your Tailscale could talk to every agent
  on that computer, and on the others its Rex or Herdr knows.

[All the details on what goes where](docs/guide.md#what-goes-where) · [Privacy policy](https://yolasso.app/privacy/)

## More

- [**Guide**](docs/guide.md): everything it does on your Mac, your phone and your servers, and how to update or remove it
- [**Releases**](https://github.com/globaljake/yolasso/releases): what's new in each version
- [**Contributing**](CONTRIBUTING.md): how it's put together, and how to build it
- [**Help**](https://github.com/globaljake/yolasso/issues): ask a question or report a problem

Yo Lasso is an independent project, not made by or connected with Rex, Herdr or Anthropic. It's open source under the
[MIT license](LICENSE). What it's made with has [its own](Resources/THIRD-PARTY.txt).
