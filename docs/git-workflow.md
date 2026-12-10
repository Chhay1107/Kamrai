# Kamrai

Welcome to Kamrai! This guide covers the basic Git workflow for getting a copy of the repository, keeping it up to date, creating a branch, and sharing your changes.

## Sign in or sign up for GitHub

You need a GitHub account to create issues or pull requests and to push changes to a repository.

1. **Create an account:** Open [GitHub Sign Up](https://github.com/signup), enter your email address, choose a password and username, and complete the verification steps.
2. **Verify your email:** GitHub will send a verification link to the email address you provided. Open the link before using GitHub features that require email verification.
3. **Sign in:** If you already have an account, open [GitHub Sign In](https://github.com/login) and enter your username or email address and password.
4. **Enable two-factor authentication (recommended):** Open **Settings → Password and authentication**, then enable two-factor authentication and save your recovery codes in a secure place.

## Prerequisites

- Install [Git](https://git-scm.com/downloads).
- Sign in to GitHub and configure Git authentication (for example, GitHub CLI, a credential manager, or SSH).

### Configure Git authentication

#### GitHub CLI

Install [GitHub CLI](https://cli.github.com/), then authenticate from a terminal:

```bash
gh auth login
```

Choose **GitHub.com**, select **HTTPS** or **SSH**, and follow the browser prompts to sign in and authorize GitHub CLI.

#### SSH

Alternatively, create an SSH key and add it to your GitHub account:

```bash
ssh-keygen -t ed25519 -C "your_email@example.com"
```

Start the SSH agent, add the key, and copy its public key:

```bash
eval "$(ssh-agent -s)"
ssh-add ~/.ssh/id_ed25519
cat ~/.ssh/id_ed25519.pub
```

On GitHub, open **Settings → SSH and GPG keys → New SSH key**, paste the copied public key, and save it. Then verify the connection:

```bash
ssh -T git@github.com
```

## Clone the repository

Open a terminal and run:

```bash
git clone https://github.com/Chhay1107/Kamrai.git
cd Kamrai
```

Cloning creates a local copy of the repository and configures the remote named `origin`.

## Get the latest changes

Before starting work, update your local `main` branch:

```bash
git switch main
git pull origin main
```

`git pull` downloads changes from GitHub and integrates them into the branch you currently have checked out. If you have local changes, commit or save them before pulling.

## Create a branch

Create a separate branch for your work rather than making changes directly on `main`:

```bash
git switch -c my-change
```

Replace `my-change` with a descriptive name, such as `docs/getting-started` or `fix/login-error`.

To switch back to `main` later:

```bash
git switch main
```

## Commit and push your changes

After editing files, check what changed and commit your work:

```bash
git status
git add .
git commit -m "Describe your change"
```

Push your branch to GitHub and set its upstream tracking branch:

```bash
git push -u origin my-change
```

Use your actual branch name in place of `my-change`. The `-u` option is needed for the first push of that branch; subsequent pushes can use:

```bash
git push
```

You need write access to push directly to this repository. If you do not have write access, fork the repository on GitHub, clone your fork, and push your branch to your fork instead.

## Share your work

Once your branch is pushed, open the repository on GitHub and create a pull request from your branch into `main`. A pull request lets others review your changes before they are merged.

## Keep your branch up to date

To update your local `main` branch with the latest repository changes:

```bash
git switch main
git pull origin main
```

To bring those updates into your working branch:

```bash
git switch my-change
git merge main
```

Resolve any merge conflicts if Git reports them, then commit the resolution and push your branch again.

## Quick reference

| Command | What it does |
| --- | --- |
| `git clone <url>` | Copies a repository to your computer |
| `git pull origin main` | Gets and integrates updates for `main` |
| `git switch -c <branch>` | Creates and switches to a new branch |
| `git status` | Shows your current branch and changes |
| `git add .` | Stages changes for a commit |
| `git commit -m "message"` | Saves staged changes in a commit |
| `git push -u origin <branch>` | Publishes a branch to GitHub the first time |
| `git push` | Pushes later commits to the tracked remote branch |
