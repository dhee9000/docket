import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromAdf, toAdf } from '../src/main/trackers/adf.ts'

test('markdown survives a trip through Jira document format', () => {
  const md = '## Why\n\nFix **the** `limiter`, see https://x.dev/a\nsecond line\n\n- one\n- two\n\n1. a\n2. b\n\n```ts\nconst a = 1\n```'
  assert.equal(fromAdf(toAdf(md)), md)
})

test('links keep their label and target', () => {
  const doc = toAdf('See [the PR](https://example.com/pr/1).')
  const link = doc.content[0].content!.find((n) => n.marks?.[0]?.type === 'link')!
  assert.equal(link.text, 'the PR')
  assert.equal(link.marks![0].attrs.href, 'https://example.com/pr/1')
})

test('an empty comment becomes an empty document, not a crash', () => {
  assert.deepEqual(toAdf('').content, [])
  assert.equal(fromAdf(null), '')
  assert.equal(fromAdf(undefined), '')
})

test('unknown Jira nodes fall back to their text', () => {
  const doc = { type: 'doc', content: [{ type: 'panel', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'heads up' }] }] }] }
  assert.equal(fromAdf(doc), 'heads up')
})

test('mentions and attachments are readable in plain text', () => {
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'mention', attrs: { text: '@Priya' } }, { type: 'text', text: ' see ' }, { type: 'media' }] }] }
  assert.equal(fromAdf(doc), '@Priya see [attachment]')
})
