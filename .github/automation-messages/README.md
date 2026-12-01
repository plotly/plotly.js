# Automation messages

The workflows in `.github/workflows/` post these messages as comments. Each message explains an automated action: a close, a stale warning, or the removal of an assignee or a label. Edit a file here to change the text. You do not need to edit the workflow.

| File | Workflow | Posted when |
|---|---|---|
| `issue-needs-info-close.md` | `close-stale-issues.yml` | A `needs-info` issue gets no comment from its author for the needs-info period |
| `issue-no-template.md` | `check-issue-template.yml` | An issue opens without a label from an issue template |
| `issue-ready-removed.md` | `close-stale-issues.yml` | A `ready-for-pr` issue has no assignee and no new pull request for the unready period |
| `issue-unassigned.md` | `close-stale-issues.yml` | An assignee opens no pull request for a `ready-for-pr` issue in the unassign period |
| `pr-issue-assigned-to-other.md` | `check-pr-linked-issue.yml` | Every linked issue with `ready-for-pr` is assigned only to other users |
| `pr-issue-closed.md` | `check-pr-linked-issue.yml` | Every linked issue is closed |
| `pr-issue-not-ready.md` | `check-pr-linked-issue.yml` | No open linked issue has the `ready-for-pr` label |
| `pr-no-linked-issue.md` | `check-pr-linked-issue.yml` | A pull request links no issue |
| `pr-stale-close.md` | `close-stale-prs.yml` | The author does not respond for the close period after the warning |
| `pr-stale-warning.md` | `close-stale-prs.yml` | The author does not respond to a maintainer review for the stale period |

## Placeholders

- `{issue}`: the workflow replaces this with the number of the linked issue
- `{user}`: the workflow replaces this with the login of the user that the message addresses
- `{days}`: the workflow replaces this with the number of days in the rule that the message describes
