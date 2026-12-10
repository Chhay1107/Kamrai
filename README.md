# Kamrai

Welcome to Kamrai! This guide covers the basic Git workflow for getting a copy of the repository, keeping it up to date, creating a branch, and sharing your changes.

## Prerequisites

- Install [Git](https://git-scm.com/downloads).
- Sign in to GitHub and configure Git authentication (for example, GitHub CLI, a credential manager, or SSH).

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
