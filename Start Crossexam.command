#!/bin/zsh
# Double-click this on a Mac to start Crossexam. Everywhere else, use: npm start
cd "${0:A:h}" || exit 1

# Finder does not know about every way to install Node, so look in the usual places too.
path+=(/opt/homebrew/bin /usr/local/bin)
if ! command -v node >/dev/null && [[ -s "$HOME/.nvm/nvm.sh" ]]; then source "$HOME/.nvm/nvm.sh"; fi

if ! command -v node >/dev/null; then
  echo "Crossexam needs Node, a free program that runs it. Its website opens now."
  echo "Download the installer for macOS, open it, and then start Crossexam again."
  open "https://nodejs.org/en/download"
  exit 1
fi

node scripts/start.mjs
