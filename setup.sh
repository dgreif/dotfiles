#!/usr/bin/env zsh
# shellcheck shell=bash
setopt pipefail

DOTFILES_DIRECTORY=$(cd "${0%/*}" && pwd -P)

# Pre-requisites
# - Log in to iCloud
# - Install 1Password from App Store
# - Set up Internet Accounts
# - Install Homebrew

# git
echo -e "\033[1mSetting up Git\033[0m"
ln -fs "${DOTFILES_DIRECTORY}/.gitconfig" "${HOME}/.gitconfig"
[ -n "${CODESPACES}" ] && git config --global "credential.helper" "cache" && git update-index --skip-worktree "${DOTFILES_DIRECTORY}/.gitconfig"
echo -e "\033[1mGit setup complete\033[0m\n"

# shell
echo -e "\033[1mSetting up Zsh\033[0m"
[ -n "${CODESPACES}" ] && sudo chsh -s $(which zsh) $(whoami)
if [ ! -d "${HOME}/.oh-my-zsh" ]; then
  git clone --depth=1 https://github.com/ohmyzsh/ohmyzsh.git "${HOME}/.oh-my-zsh"
fi
if [ ! -d "${HOME}/.nvm" ]; then
  git clone --depth=1 https://github.com/nvm-sh/nvm.git "${HOME}/.nvm"
fi
ln -fs "${DOTFILES_DIRECTORY}/.zshrc" "${HOME}/.zshrc"
[ -n "${CODESPACES}" ] && ln -nfs "/workspaces" "${HOME}/Developer"
[ -n "${CODESPACES}" ] && [ ! -d "/workspaces/dotfiles" ] && ln -nfs "${DOTFILES_DIRECTORY}" "/workspaces/dotfiles"
echo -e "\033[1mZsh setup complete\033[0m\n"

# Copilot skills
echo -e "\033[1mSetting up Copilot skills\033[0m"
COPILOT_SKILLS_DIRECTORY="${HOME}/.copilot/skills"
mkdir -p "${COPILOT_SKILLS_DIRECTORY}"
for SKILL_DIRECTORY in "${DOTFILES_DIRECTORY}"/.copilot/skills/*(/N); do
  SKILL_NAME="${SKILL_DIRECTORY:t}"
  SKILL_LINK="${COPILOT_SKILLS_DIRECTORY}/${SKILL_NAME}"
  if [ -L "${SKILL_LINK}" ]; then
    LINK_TARGET=$(readlink "${SKILL_LINK}")
    if [ "${LINK_TARGET}" != "${SKILL_DIRECTORY}" ]; then
      echo "Refusing to replace ${SKILL_LINK}; it links to ${LINK_TARGET}" >&2
      exit 1
    fi
  elif [ -e "${SKILL_LINK}" ]; then
    echo "Refusing to replace existing ${SKILL_LINK}; move it out of the way first" >&2
    exit 1
  else
    ln -s "${SKILL_DIRECTORY}" "${SKILL_LINK}"
  fi
done
echo -e "\033[1mCopilot skills setup complete\033[0m\n"
