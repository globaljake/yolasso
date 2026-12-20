#!/bin/bash
# Puts Yo Lasso on a Linux computer, then starts its setup. Safe to run again: that's also how you update it.
# Everything goes in your home folder: ~/.local/share/yolasso, ~/.config/yolasso and the command ~/.local/bin/yolasso.
set -e
cd "$(dirname "$0")"
if [ "$(uname -s)" = Darwin ]; then echo "On a Mac, use the app: see \"On a Mac\" in README.md."; exit 1; fi
[ "$(id -u)" != 0 ] || { echo "Run this as yourself, the user your agents run as, without sudo."; exit 1; }
for c in curl tar xz sha256sum; do command -v $c >/dev/null || { echo "Please install $c first."; exit 1; }; done
export PATH="$HOME/.local/bin:$PATH"
command -v hc >/dev/null || command -v rex >/dev/null || { echo "Neither Rex nor Herdr is installed for $(whoami) on this computer. Get one at https://www.superlogical.com/rex or https://herdr.dev, then run this again."; exit 1; }
systemctl --user show-environment >/dev/null 2>&1 || { echo "Yo Lasso needs systemd, to keep its phone page running, and it isn't available to $(whoami) here."; exit 1; }

./fetch.sh
.build/voice/ptts --help >/dev/null 2>&1 || { echo "The voice can't run here. It needs glibc 2.35 or later (Ubuntu 22.04, Debian 12) and, on Intel or AMD, a processor with AVX2."; exit 1; }
app=~/.local/share/yolasso new=~/.local/share/yolasso.new
rm -rf $new; mkdir -p $new ~/.local/bin
cp -R helpers server $new/; cp -R .build/voice $new/helpers/voice
cp .build/node-*/bin/node $new/node; cp .build/node-*/LICENSE $new/NODE-LICENSE.txt
rm -rf $app; mv $new $app
printf '#!/bin/sh\nexec "$HOME/.local/share/yolasso/node" "$HOME/.local/share/yolasso/server/yolasso.mjs" "$@"\n' > ~/.local/bin/yolasso
chmod +x ~/.local/bin/yolasso
exec ~/.local/bin/yolasso setup
