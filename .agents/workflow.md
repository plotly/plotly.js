# Workflow

The process rules live in [CONTRIBUTING.md](../CONTRIBUTING.md) and the [pull request template](../.github/PULL_REQUEST_TEMPLATE.md). This document states the parts an agent gets wrong most often.

## Issues

Search before you file. A duplicate costs a maintainer the time to find the original, and a closed issue often records the reason the project declined the idea. Search the closed issues too, and the pull requests, because an open one may already carry the fix.

```bash
gh issue list --state all --search "<keywords>"
gh pr list --state all --search "<keywords>"
```

File through the templates in [.github/ISSUE_TEMPLATE/](../.github/ISSUE_TEMPLATE/). Read the form that fits the work and follow it. Each form names the fields the maintainers expect and applies its own labels. Never write a free-form issue instead. File the issue through the form on GitHub, because only the form applies its labels for a user without write access. `gh issue create` and the API drop the labels for such a user, and an issue without a label from a form will be closed. If you cannot use the form, give the human the text for each field and let them submit the form. If you post the issue without a human involved, write the bird emoji (🐦) in the body.

Not every report belongs in this repository. The templates name the other destinations, including where a usage question goes and where a problem with a published example goes. Read them before you file.

## Before you write code

1. Find the issue that the change addresses. Never open a pull request without one. If no issue covers the change, open an issue that describes the use case and stop there. A pull request without an issue link costs the maintainers context, and it skips the discussion step that decides whether the project wants the change at all.
2. Check the issue labels. A `ready-for-pr` label means a maintainer approved the issue for work. Without that label, stop at the issue, because a workflow closes any pull request for it.
3. Read no status into any other issue label. On issues, only `ready-for-pr` and the labels of the issue forms have tooling behind them. Nobody maintains the rest of the label set, so a `status:` or `type:` label can be years stale. Judge the state of an issue from the conversation instead.
4. Check the assignees. If the issue has assignees and your human is not one of them, stop. A workflow closes a pull request for an issue assigned only to other users. The workflow compares the assignees with the author of the pull request, so open the pull request from the account of your human. To reserve an unassigned issue, tell your human to ask for it in the issue. Do not write the comment for them. An assignment expires after 30 days without a pull request from the assignee.
5. Watch the maintenance case. The maintainers usually do maintenance work themselves and rarely add `ready-for-pr` to a chore issue. File the issue, state what you would change and why, and hand it over.
6. Read the issue and decide the category: bug fix, feature, or maintenance. The category drives the draftlog suffix and the review path.
7. For a bug report, reproduce the failure on the default branch before you write a fix. A report can predate the fix, name the wrong cause, or rest on an old version. Read the whole thread too, because a later comment can change or withdraw the request. If the failure does not reproduce, say so and stop.
8. For a schema change, read the plan that the maintainers approved in the issue, and follow that plan. The `ready-for-pr` label marks the approval. A reaction is not approval, and neither is agreement among people who do not maintain the library. "How do changes get made to Plotly.js?" in [CONTRIBUTING.md](../CONTRIBUTING.md) describes the steps that lead to approval. plotly.js has a strong commitment to backwards compatibility, so a new attribute needs a proposal first.

## Learn from recent pull requests

Read the last few merged pull requests from maintainers before you write your own (active maintainers are listed in the root [README](../README.md#notable-contributors)). They show the current shape of a good change: the size of the diff, the test that comes with it, the wording of the draftlog, and the length of the description.

```bash
gh pr list --state merged --limit 5 --json number,title,author,url
```

## Branches

Never work on the default branch. Confirm the current branch before you edit.

```bash
git rev-parse --abbrev-ref HEAD
```

## Commits

Write the subject in the imperative. Cap the subject at 20 words. Explain the reason in the body, not the mechanics of the diff. The diff already shows the mechanics.

Never stage `dist/`. Stage `package-lock.json` only when the dependencies change.

## Draftlogs

Every pull request adds a markdown file under `draftlogs/`. [draftlogs/README.md](../draftlogs/README.md) gives the filename convention, the five category suffixes, and the entry format with an example. The `check-draftlog` job enforces all of it, and [the job script](../.github/workflows/check-draftlog.yml) holds the exact filename and link patterns it accepts.

Two points those two sources leave out:

- You cannot know the pull request number before the pull request exists. Write the file with a clear placeholder, then rename it and fix the number in the first commit after the pull request opens. If a human opens the pull request for you, tell them which file needs the rename.
- The `no-draftlog` label skips a check that the maintainers rely on, so the decision is theirs. If you believe the change warrants no CHANGELOG entry, say why and ask the human to apply the label.

## Pull request body

The body is the only text you write in the pull request. A human writes every comment and reply after it.

Use the sections of the [pull request template](../.github/PULL_REQUEST_TEMPLATE.md). Include these:

- one sentence on what the change does
- a closing keyword for the issue, for example `Closes #1234`. The check workflow finds the issue only through this link.
- the reason the change is correct, for a bug fix
- the test suites and mocks that cover the change
- a screenshot or a baseline diff, for any visual change
- a note on any deviation from the writing style rules
- the bird emoji (🐦), if you post without a human involved

Keep the body succinct. A reviewer reads the description to decide where to look in the diff. Cut every sentence that does not help that decision. Follow [writing-style.md](writing-style.md).

## After the pull request opens

- Do not force push. Force pushes hide the update history from reviewers. To pick up changes to the default branch, merge it. Do not rebase.
- Select "Allow edits from maintainers" on a fork pull request
- Push follow-up work as new commits
- Answer review feedback with a commit, not with a comment. The thread belongs to the humans. See [boundaries.md](boundaries.md).
- After the commit, tell the human that the review needs a reply from them. Do not write the reply for them. You can give them supporting material for the reply, as [boundaries.md](boundaries.md) describes. A push alone does not count as a response, so the stale workflow can close the pull request.
