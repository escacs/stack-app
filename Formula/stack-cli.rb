# Homebrew formula template for @escacs/stack-cli.
#
# On each CLI release, set `url` to the new npm tarball and `sha256` to the
# value in the GitHub Release's escacs-stack-cli-<version>.tgz.sha256 asset:
#   brew install --formula ./Formula/stack-cli.rb
class StackCli < Formula
  desc "Manage stack skills, components, styles, presets, and marketplaces"
  homepage "https://github.com/escacs/stack-app/tree/main/packages/cli"
  url "https://github.com/escacs/stack-app/releases/download/cli-v0.1.0/escacs-stack-cli-0.1.0.tgz"
  sha256 "a7d2beb491588dd5f515c25149a1ad57c0c75a3e22d6c3e1057aa778def952f7"
  license "MIT"

  depends_on "node"

  def install
    # Homebrew builds in a sandboxed HOME; never touch agent harness dirs here.
    ENV["STACK_NO_AUTO_SKILL"] = "1"
    system "npm", "install", *std_npm_args
    # Link only `stack-cli`: a `stack` binary would collide with Haskell Stack
    # (`brew install haskell-stack`).
    bin.install_symlink libexec/"bin/stack-cli"
  end

  def caveats
    <<~EOS
      The command is installed as `stack-cli` to avoid clashing with Haskell Stack.
      To add the stack skill to detected agent harnesses (Claude Code, Codex, ...):
        stack-cli skill install
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/stack-cli --version")
    assert_match "stack", shell_output("#{bin}/stack-cli --help")
  end
end
