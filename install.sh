#!/bin/bash
# Puts Yo Lasso on a Linux computer, then starts its setup. Safe to run again: that's also how you update it. If the new one
# doesn't start, the one you had is put back.
# Everything goes in your home folder: ~/.local/share/yolasso, ~/.config/yolasso and the command ~/.local/bin/yolasso.
#   ./install.sh                        for you
#   ./install.sh --json setup|update    for the Mac app: what happens as JSON lines. An update leaves a page that's off as it is.
set -e
cd "$(dirname "$0")"
json=; [ "$1" != --json ] || json=${2:-setup}
step() { [ -z "$json" ] || printf '{"ev":"step","step":"%s"}\n' "$1"; }
no() { if [ -n "$json" ]; then printf '{"ev":"error","code":"%s","detail":"%s"}\n' "$1" "$3"; else echo "$2"; fi; exit 1; }
[ "$(uname -s)" != Darwin ] || no mac 'On a Mac, use the app: see "On a Mac" in README.md.'
[ "$(id -u)" != 0 ] || no root "Run this as yourself, the user your agents run as, without sudo."
for c in curl tar xz sha256sum; do command -v $c >/dev/null || no tools "Please install $c first." $c; done
export PATH="$HOME/.local/bin:$PATH"
command -v hc >/dev/null || command -v rex >/dev/null || no app "Neither Rex nor Herdr is installed for $(whoami) on this computer. Get one at https://www.superlogical.com/rex or https://herdr.dev, then run this again."
systemctl --user show-environment >/dev/null 2>&1 || no systemd "Yo Lasso needs systemd, to keep its phone companion app running, and it isn't available to $(whoami) here."

app=$HOME/.local/share/yolasso; new=$app.new old=$app.old service=$HOME/.config/systemd/user/yolasso.service
[ -e "$app" ] || [ ! -e "$old" ] || mv "$old" "$app"      # the power went out halfway, last time
# What it would download is in the one that's there already, when that came from the same fetch.sh.
node=.build/node-$(sed -n 's/^NODE=//p' fetch.sh)
if [ ! -e .build ] && cmp -s fetch.sh "$app/fetch.sh"; then
  { mkdir -p "$node/bin" && cp "$app/node" "$node/bin/node" && cp "$app/NODE-LICENSE.txt" "$node/LICENSE" && cp -R "$app/helpers/voice" .build/voice; } || rm -rf .build
fi
step download
if [ -n "$json" ]; then ./fetch.sh >&2 || no download; else ./fetch.sh; fi
.build/voice/ptts --help >/dev/null 2>&1 || no voice "The voice can't run here. It needs glibc 2.35 or later (Ubuntu 22.04, Debian 12) and, on Intel or AMD, a processor with AVX2."
rm -rf "$new"; mkdir -p "$new" ~/.local/bin
cp -R helpers server fetch.sh "$new/"; rm -rf "$new/helpers/voice"; cp -R .build/voice "$new/helpers/voice"
cp "$node/bin/node" "$new/node"; cp "$node/LICENSE" "$new/NODE-LICENSE.txt"
sed -n '/CFBundleShortVersionString/{n;s/.*<string>\(.*\)<\/string>.*/\1/p;}' Resources/Info.plist > "$new/version"

on=; ! systemctl --user is-active --quiet yolasso || on=1
rm -rf "$old"; if [ -e "$app" ]; then mv "$app" "$old"; [ ! -e "$service" ] || cp "$service" "$old/"; fi
mv "$new" "$app"
printf '#!/bin/sh\nexec "$HOME/.local/share/yolasso/node" "$HOME/.local/share/yolasso/server/yolasso.mjs" "$@"\n' > ~/.local/bin/yolasso
chmod +x ~/.local/bin/yolasso
code=0; ~/.local/bin/yolasso ${json:-setup} ${json:+--json} || code=$?
# 2: the page runs, and Tailscale needs something.
if [ $code != 0 ] && [ $code != 2 ] && [ -e "$old" ]; then
  rm -rf "$app"; mv "$old" "$app"; [ ! -e "$app/yolasso.service" ] || mv "$app/yolasso.service" "$service"
  systemctl --user daemon-reload || true; [ -z "$on" ] || systemctl --user restart yolasso || true
  if [ -n "$json" ]; then echo '{"ev":"back"}'; else echo; echo "The new version didn't start, so the one you had is back."; fi
elif [ $code != 0 ] && [ $code != 2 ]; then
  systemctl --user disable --now yolasso 2>/dev/null || true      # a first setup that didn't work doesn't stay half on
fi
rm -rf "$old"; exit $code
