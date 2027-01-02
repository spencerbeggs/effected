// What each document `GraphQLWire.test.ts` drives puts on the wire: the whole body, in the order its keys are sent.

const CHANGELOG_COMMIT = `query {
  repo__0: repository(
    owner: "acme",
    name: "widget"
  ) {
    commit__abcd: object(expression: "abcd") {
      ... on Commit {
        ...CommitFragment
      }
    }
  }
}
fragment CommitFragment on Commit {
  commitUrl
  associatedPullRequests(first: 50) {
    nodes {
      number
      url
      mergedAt
      author {
        login
        url
      }
    }
    pageInfo {
      hasNextPage
    }
  }
  author {
    user {
      login
      url
    }
  }
}
`;

const CHANGELOG_PULLS = `query ($owner: String!, $repo: String!, $sha: String!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    object(expression: $sha) {
      ... on Commit {
        associatedPullRequests(first: $first, after: $after) {
          nodes { number url mergedAt author { login url } }
          pageInfo { hasNextPage endCursor }
        }
      }
    }
  }
}`;

const CHANGELOG_PULL = `query {
  repo__0: repository(
    owner: "acme",
    name: "widget"
  ) {
    pull__7: pullRequest(number: 7) {
      ...PullFragment
    }
  }
}
fragment PullFragment on PullRequest {
  url
  author {
    login
    url
  }
  mergeCommit {
    commitUrl
    abbreviatedOid
  }
}
`;

const CREATE_LINKED_BRANCH = `mutation ($issueId: ID!, $name: String!, $oid: GitObjectID!, $repositoryId: ID!) {
  createLinkedBranch(input: { issueId: $issueId, name: $name, oid: $oid, repositoryId: $repositoryId }) {
    linkedBranch { id }
  }
}`;

const LINKED_ISSUES = `query ($owner: String!, $repo: String!, $prNumber: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $prNumber) {
      allLinked: closingIssuesReferences(first: 100) { nodes { id number title state url } pageInfo { hasNextPage } }
      manuallyLinked: closingIssuesReferences(first: 100, userLinkedOnly: true) { nodes { id number title state url } pageInfo { hasNextPage } }
    }
  }
}`;

const LINKED_ISSUES_PAGES = `query ($owner: String!, $repo: String!, $prNumber: Int!, $userLinkedOnly: Boolean!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $prNumber) {
      linked: closingIssuesReferences(first: $first, after: $after, userLinkedOnly: $userLinkedOnly) {
        nodes { id number title state url }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

const CROSS_REFERENCES = `query ($owner: String!, $repo: String!, $issueNumber: Int!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    nameWithOwner
    issue(number: $issueNumber) {
      timelineItems(first: $first, after: $after, itemTypes: CROSS_REFERENCED_EVENT) {
        nodes {
          __typename
          ... on CrossReferencedEvent { source { __typename ... on PullRequest { number repository { nameWithOwner } } } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

const UPDATE_REPOSITORY = `mutation UpdateRepository($input: UpdateRepositoryInput!) {
	updateRepository(input: $input) {
		repository { id }
	}
}`;

const ENABLE_AUTO_MERGE = `mutation ($pullRequestId: ID!, $mergeMethod: PullRequestMergeMethod!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId, mergeMethod: $mergeMethod }) {
    clientMutationId
  }
}`;

const DISABLE_AUTO_MERGE = `mutation ($pullRequestId: ID!) {
  disablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId }) { clientMutationId }
}`;

const MERGE_COMMITS = `query PullRequestMergeCommits($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest { mergeCommit { oid } }
  }
}`;

const MERGE_STATE = `query PullRequestMergeState($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
    number
    reviewDecision
    mergeStateStatus
    autoMergeRequest { mergeMethod enabledAt }
    mergeQueueEntry { state position enqueuedAt }
    }
  }
}`;

const MERGE_STATES = `query PullRequestMergeStates($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on PullRequest {
    number
    reviewDecision
    mergeStateStatus
    autoMergeRequest { mergeMethod enabledAt }
    mergeQueueEntry { state position enqueuedAt }
    }
  }
}`;

export const graphqlBodies = {
	"ChangelogInfo.commit: the batch, then two pages": [
		{ query: CHANGELOG_COMMIT },
		{ query: CHANGELOG_PULLS, variables: { owner: "acme", repo: "widget", sha: "abcd", first: 100, after: null } },
		{ query: CHANGELOG_PULLS, variables: { owner: "acme", repo: "widget", sha: "abcd", first: 100, after: "b" } },
	],
	"ChangelogInfo.pullRequest": [{ query: CHANGELOG_PULL }],
	"GitBranch.createLinked": [
		{ query: CREATE_LINKED_BRANCH, variables: { issueId: "I_1", repositoryId: "R_1", name: "fix/it", oid: "abc" } },
	],
	"GitHubIssue.linkedIssues: the first read, then two pages of each list": [
		{ query: LINKED_ISSUES, variables: { owner: "acme", repo: "widget", prNumber: 7 } },
		{
			query: LINKED_ISSUES_PAGES,
			variables: { owner: "acme", repo: "widget", prNumber: 7, userLinkedOnly: false, first: 100, after: null },
		},
		{
			query: LINKED_ISSUES_PAGES,
			variables: { owner: "acme", repo: "widget", prNumber: 7, userLinkedOnly: false, first: 100, after: "a" },
		},
		{
			query: LINKED_ISSUES_PAGES,
			variables: { owner: "acme", repo: "widget", prNumber: 7, userLinkedOnly: true, first: 100, after: null },
		},
		{
			query: LINKED_ISSUES_PAGES,
			variables: { owner: "acme", repo: "widget", prNumber: 7, userLinkedOnly: true, first: 100, after: "m" },
		},
	],
	"GitHubIssue.isCrossReferencedBy: two pages": [
		{ query: CROSS_REFERENCES, variables: { owner: "acme", repo: "widget", issueNumber: 1, first: 100, after: null } },
		{ query: CROSS_REFERENCES, variables: { owner: "acme", repo: "widget", issueNumber: 1, first: 100, after: "a" } },
	],
	"GitHubRepository.applySettings: an open input": [
		{
			query: UPDATE_REPOSITORY,
			variables: {
				input: {
					repositoryId: "R_1",
					hasSponsorshipsEnabled: true,
					hasPullRequestsEnabled: { nested: [1, null, { deep: "yes" }] },
				},
			},
		},
	],
	"PullRequest.setAutoMerge: on": [
		{ query: ENABLE_AUTO_MERGE, variables: { pullRequestId: "PR_3", mergeMethod: "SQUASH" } },
	],
	"PullRequest.setAutoMerge: off": [{ query: DISABLE_AUTO_MERGE, variables: { pullRequestId: "PR_3" } }],
	"PullRequest.get: merge commits": [{ query: MERGE_COMMITS, variables: { ids: ["PR_4"] } }],
	"PullRequest.mergeState": [{ query: MERGE_STATE, variables: { owner: "acme", repo: "widget", number: 42 } }],
	"PullRequest.listMergeStates": [{ query: MERGE_STATES, variables: { ids: ["PR_1", "PR_2"] } }],
} as const satisfies Record<string, ReadonlyArray<{ readonly query: string; readonly variables?: object }>>;
