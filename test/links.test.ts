import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hostOf, parseBoardLink } from '../src/shared/links.ts'

test('Jira board links in every shape the browser shows them', () => {
  const want = { provider: 'jira', host: 'acme.atlassian.net', boardId: '123' }
  for (const url of [
    'https://acme.atlassian.net/jira/software/c/projects/PLAT/boards/123',
    'https://acme.atlassian.net/jira/software/projects/PLAT/boards/123/backlog',
    'https://acme.atlassian.net/jira/software/c/projects/PLAT/boards/123?selectedIssue=PLAT-9&quickFilter=4',
    'https://acme.atlassian.net/jira/people/5b10ac8d82e05b22cc7d4ef5/boards/123',
    'https://ACME.atlassian.net/secure/RapidBoard.jspa?rapidView=123&projectKey=PLAT',
    '  acme.atlassian.net/jira/software/c/projects/PLAT/boards/123  '
  ]) assert.deepEqual(parseBoardLink(url), want, url)
})

test('Trello board links give the short id', () => {
  assert.deepEqual(parseBoardLink('https://trello.com/b/aBc123Xy/team-roadmap'), { provider: 'trello', boardId: 'aBc123Xy' })
  assert.deepEqual(parseBoardLink('trello.com/b/aBc123Xy'), { provider: 'trello', boardId: 'aBc123Xy' })
})

test('anything else is left alone as a plain search', () => {
  for (const text of [
    '', 'platform', 'fix the login bug', 'PLAT-12', 'boards/123',
    'https://acme.atlassian.net/browse/PLAT-12',
    'https://acme.atlassian.net/jira/software/c/projects/PLAT/boards/',
    'https://acme.atlassian.net/jira/software/c/projects/PLAT/boards/12a',
    'https://acme.atlassian.net/secure/RapidBoard.jspa?rapidView=abc',
    'https://trello.com/c/aBc123Xy/4-a-card'
  ]) assert.equal(parseBoardLink(text), null, text)
})

test('a connection site reduces to its host', () => {
  assert.equal(hostOf('https://Acme.atlassian.net/'), 'acme.atlassian.net')
  assert.equal(hostOf(undefined), '')
})
