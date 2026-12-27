import { expect, it } from 'vitest'
import { ADMIN, allow, analyze, arn, deny, group, managed, policy, role, trustAccount, trustService, user } from './testing'

/** 100 users and 100 roles with a realistic spread of permissions. */
export function largeAccount() {
  const range = [...Array(100).keys()]
  return {
    groups: range.slice(0, 10).map((i) => group(`team-${i}`, policy(allow(['s3:*', 'lambda:*', 'logs:*']), allow('iam:PassRole', arn(`role/svc-${i}*`)), deny('s3:DeleteBucket')))),
    users: range.map((i) =>
      user(`user-${i}`, policy(allow('sts:AssumeRole', arn(`role/svc-${i}`)), allow(['s3:Get*', 's3:Put*'], `arn:aws:s3:::bucket-${i % 20}/*`), ...(i % 25 === 0 ? [allow('iam:*')] : [])), { groups: [`team-${i % 10}`], attached: [arn('policy/common')] }),
    ),
    roles: range.map((i) => role(`svc-${i}`, i % 3 ? trustService(i % 2 ? 'lambda' : 'ec2') : trustAccount, i % 20 ? policy(allow('dynamodb:*', `arn:aws:dynamodb:*:*:table/t-${i % 10}`)) : ADMIN)),
    policies: [managed('common', policy(allow(['cloudwatch:Get*', 'ec2:Describe*'])))],
  }
}

it('analyzes 100 users and 100 roles', { timeout: 120_000 }, async () => {
  const start = performance.now()
  const { nodes, edges, findings } = await analyze(largeAccount())
  console.log(`${Math.round(performance.now() - start)} ms, ${nodes.length} nodes, ${edges.length} edges, ${findings.length} findings`)
  expect(findings.length).toBeGreaterThan(100)
})
