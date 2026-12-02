import { hasTriageAccess, loadMessage } from './automation-utils.mjs';

const STALE_LABEL = 'stale';
const DAY_MS = 24 * 60 * 60 * 1000;

// Only these review states wait on the author. A later approval leaves the next step with the maintainers.
const FEEDBACK_STATES = ['CHANGES_REQUESTED', 'COMMENTED'];
const APPROVED_STATE = 'APPROVED';

const PR_ACTIVITY_QUERY = `
    query($owner: String!, $repo: String!, $number: Int!) {
        repository(owner: $owner, name: $repo) {
            pullRequest(number: $number) {
                comments(last: 100) {
                    nodes { createdAt author { login } }
                }
                reviews(last: 50) {
                    nodes { state submittedAt author { login } }
                }
                timelineItems(itemTypes: [LABELED_EVENT], last: 50) {
                    nodes { ... on LabeledEvent { createdAt label { name } } }
                }
            }
        }
    }
`;

const latest = (times) => Math.max(0, ...times);

/**
 * Find the latest comment or review from the author of a pull request.
 *
 * A reply in a review thread counts, because GitHub records the reply as a review.
 *
 * @param data - Pull request data from `PR_ACTIVITY_QUERY`
 * @param author - Login of the pull request author
 * @returns The time in milliseconds since the epoch, or 0 when the author did not respond
 */
function latestAuthorResponse(data, author) {
    return latest([
        ...data.comments.nodes
            .filter((comment) => comment.author?.login === author)
            .map((comment) => Date.parse(comment.createdAt)),
        ...data.reviews.nodes
            .filter((review) => review.author?.login === author && review.submittedAt)
            .map((review) => Date.parse(review.submittedAt))
    ]);
}

/**
 * Mark and close pull requests that wait on the author after a maintainer review.
 *
 * A pull request waits on the author when a user with triage access or more submitted a review that requests changes or leaves comments, and neither an approval from a user with triage access or more nor a response from the author came after that review.
 * A response is a comment or a review from the author anywhere on the pull request. A reaction or a push does not count.
 * After `daysBeforeStale` days of waiting, posts the warning message and adds the `stale` label.
 * After `daysBeforeClose` more days, posts the closing message with the days since the review and closes the pull request.
 * Removes the `stale` label when the author responds, a maintainer approves, or a maintainer submits a new review.
 * Skips bots and authors with triage access or more. Makes one GraphQL request for each open pull request.
 *
 * @param github - Octokit client from `actions/github-script`
 * @param context - Workflow context from `actions/github-script`
 * @param core - Actions toolkit core module from `actions/github-script`
 * @param daysBeforeStale - Days without a response before the warning
 * @param daysBeforeClose - Days after the warning before the close
 * @param dryRun - If `true`, logs each action and changes nothing
 * @param now - Current time in milliseconds since the epoch
 */
export default async function closeStalePrs({
    github,
    context,
    core,
    daysBeforeStale,
    daysBeforeClose,
    dryRun = false,
    now = Date.now()
}) {
    const { owner, repo } = context.repo;

    const access = new Map();
    const isMaintainer = async (login) => {
        if (!login) return false;
        if (!access.has(login)) access.set(login, await hasTriageAccess(github, owner, repo, login));
        return access.get(login);
    };

    const act = async (description, action) => {
        core.info(`${dryRun ? 'Dry run: ' : ''}${description}`);
        if (!dryRun) await action();
    };

    const prs = await github.paginate(github.rest.pulls.list, { owner, repo, state: 'open', per_page: 100 });
    for (const pr of prs) {
        const author = pr.user.login;
        if (pr.user.type === 'Bot' || (await isMaintainer(author))) continue;

        const { repository } = await github.graphql(PR_ACTIVITY_QUERY, { owner, repo, number: pr.number });
        const data = repository.pullRequest;

        const reviewTimes = [];
        const approvalTimes = [];
        for (const review of data.reviews.nodes) {
            const reviewer = review.author?.login;
            if (!review.submittedAt || reviewer === author) continue;
            const isFeedback = FEEDBACK_STATES.includes(review.state);
            if (!isFeedback && review.state !== APPROVED_STATE) continue;
            if (!(await isMaintainer(reviewer))) continue;
            (isFeedback ? reviewTimes : approvalTimes).push(Date.parse(review.submittedAt));
        }
        const reviewTime = latest(reviewTimes);
        const waiting = reviewTime > latest(approvalTimes) && reviewTime > latestAuthorResponse(data, author);

        const hasStaleLabel = pr.labels.some((label) => label.name === STALE_LABEL);
        const staleTime = latest(
            data.timelineItems.nodes
                .filter((event) => event.label?.name === STALE_LABEL)
                .map((event) => Date.parse(event.createdAt))
        );

        if (hasStaleLabel && (!waiting || reviewTime > staleTime)) {
            await act(`#${pr.number}: remove the ${STALE_LABEL} label`, () =>
                github.rest.issues.removeLabel({ owner, repo, issue_number: pr.number, name: STALE_LABEL })
            );
            continue;
        }
        if (!waiting) continue;

        if (!hasStaleLabel) {
            if (now - reviewTime < daysBeforeStale * DAY_MS) continue;
            const body = await loadMessage('pr-stale-warning', { user: author, days: daysBeforeClose });
            // Post the warning first. If the run stops between the two calls, the next run warns again instead of closing without a warning.
            await act(`#${pr.number}: post the warning and add the ${STALE_LABEL} label`, async () => {
                await github.rest.issues.createComment({ owner, repo, issue_number: pr.number, body });
                await github.rest.issues.addLabels({ owner, repo, issue_number: pr.number, labels: [STALE_LABEL] });
            });
            continue;
        }

        if (now - staleTime < daysBeforeClose * DAY_MS) continue;
        const body = await loadMessage('pr-stale-close', {
            user: author,
            days: Math.floor((now - reviewTime) / DAY_MS)
        });
        await act(`#${pr.number}: post the closing message and close`, async () => {
            await github.rest.issues.createComment({ owner, repo, issue_number: pr.number, body });
            await github.rest.pulls.update({ owner, repo, pull_number: pr.number, state: 'closed' });
        });
    }
}
