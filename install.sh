#!/bin/bash
# Puts Herd Lasso on a Linux computer, then starts its setup. Safe to run again: that's also how you update it.
# Everything goes in your home folder: ~/.local/share/herdlasso, ~/.config/herdlasso and the command ~/.local/bin/herdlasso.
set -e
cd "$(dirname "$0")"
if [ "$(uname -s)" = Darwin ]; then echo "On a Mac, use the app: see \"On a Mac\" in README.md."; exit 1; fi
[ "$(id -u)" != 0 ] || { echo "Run this as yourself, the user your agents run as, without sudo."; exit 1; }
for c in curl tar xz sha256sum; do command -v $c >/dev/null || { echo "Please install $c first."; exit 1; }; done
export PATH="$HOME/.local/bin:$PATH"
command -v hc >/dev/null || { echo "Herdr isn't installed for $(whoami) on this computer. Get it at https://herdr.dev, then run this again."; exit 1; }
systemctl --user show-environment >/dev/null 2>&1 || { echo "Herd Lasso needs systemd, to keep its phone page running, and it isn't available to $(whoami) here."; exit 1; }

./fetch.sh
app=~/.local/share/herdlasso new=~/.local/share/herdlasso.new
rm -rf $new; mkdir -p $new ~/.local/bin
cp -R helpers server $new/; cp -R .build/voice $new/helpers/voice
cp .build/node-*/bin/node $new/node; cp .build/node-*/LICENSE $new/NODE-LICENSE.txt
rm -rf $app; mv $new $app
printf '#!/bin/sh\nexec "$HOME/.local/share/herdlasso/node" "$HOME/.local/share/herdlasso/server/herdlasso.mjs" "$@"\n' > ~/.local/bin/herdlasso
chmod +x ~/.local/bin/herdlasso
exec ~/.local/bin/herdlasso setup
