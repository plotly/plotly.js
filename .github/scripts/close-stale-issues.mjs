import { loadMessage } from './automation-utils.mjs';

const NEEDS_INFO_LABEL = 'needs-info';
const DAY_MS = 24 * 60 * 60 * 1000;

const ISSUE_ACTIVITY_QUERY = `
    query($owner: String!, $repo: String!, $number: Int!) {
        repository(owner: $owner, name: $repo) {
            issue(number: $number) {
                timelineItems(itemTypes: [LABELED_EVENT, ISSUE_COMMENT], last: 100) {
                    nodes {
                        __typename
                        ... on LabeledEvent { createdAt label { name } }
                        ... on IssueComment { createdAt author { login } }
                    }
                }
            }
        }
    }
`;

/**
 * Close `needs-info` issues whose author does not reply.
 *
 * Counts from the latest time a user added the `needs-info` label. A reply is a comment from the issue author after that time. Reactions and edits do not count.
 * Removes the label from an issue whose author replied.
 * Closes an issue as not planned after `daysBeforeClose` days without a reply, and posts the closing message.
 * Skips an issue whose label event is not in the latest 100 timeline items. Makes one GraphQL request for each open `needs-info` issue.
 *
 * @param github - Octokit client from `actions/github-script`
 * @param context - Workflow context from `actions/github-script`
 * @param core - Actions toolkit core module from `actions/github-script`
 * @param daysBeforeClose - Days without a reply from the author before the close
 * @param dryRun - If `true`, logs each action and changes nothing
 * @param now - Current time in milliseconds since the epoch
 */
export default async function closeStaleIssues({
    github,
    context,
    core,
    daysBeforeClose,
    dryRun = false,
    now = Date.now()
}) {
    const { owner, repo } = context.repo;

    const act = async (description, action) => {
        core.info(`${dryRun ? 'Dry run: ' : ''}${description}`);
        if (!dryRun) await action();
    };

    const issues = await github.paginate(github.rest.issues.listForRepo, {
        owner,
        repo,
        state: 'open',
        labels: NEEDS_INFO_LABEL,
        per_page: 100
    });
    for (const issue of issues) {
        // The issues API also lists pull requests
        if (issue.pull_request) continue;

        const { repository } = await github.graphql(ISSUE_ACTIVITY_QUERY, { owner, repo, number: issue.number });
        const events = repository.issue.timelineItems.nodes;

        const labelTime = Math.max(
            0,
            ...events
                .filter((event) => event.__typename === 'LabeledEvent' && event.label?.name === NEEDS_INFO_LABEL)
                .map((event) => Date.parse(event.createdAt))
        );
        if (labelTime === 0) {
            core.info(`#${issue.number}: skip, the ${NEEDS_INFO_LABEL} label event is too old to find`);
            continue;
        }

        const author = issue.user.login;
        const replied = events.some(
            (event) =>
                event.__typename === 'IssueComment' &&
                event.author?.login === author &&
                Date.parse(event.createdAt) > labelTime
        );
        if (replied) {
            await act(`#${issue.number}: remove the ${NEEDS_INFO_LABEL} label`, () =>
                github.rest.issues.removeLabel({ owner, repo, issue_number: issue.number, name: NEEDS_INFO_LABEL })
            );
            continue;
        }

        if (now - labelTime < daysBeforeClose * DAY_MS) continue;

        const body = await loadMessage('issue-needs-info-close', { user: author, days: daysBeforeClose });
        await act(`#${issue.number}: post the closing message and close`, async () => {
            await github.rest.issues.createComment({ owner, repo, issue_number: issue.number, body });
            await github.rest.issues.update({
                owner,
                repo,
                issue_number: issue.number,
                state: 'closed',
                state_reason: 'not_planned'
            });
        });
    }
}
