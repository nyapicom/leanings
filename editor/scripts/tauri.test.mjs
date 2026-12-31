import assert from 'node:assert/strict'
import test from 'node:test'
import { pickAppVersion, withVersionConfig } from './tauri.mjs'

test('pickAppVersion chooses the newest semver across config, env, and git tags', () => {
  assert.equal(
    pickAppVersion({ configVersion: '0.3.0', gitTags: ['v0.4.5', 'v0.4.10', 'v0.4.6', 'nightly'] }),
    '0.4.10',
  )
  assert.equal(
    pickAppVersion({ configVersion: '0.5.0', gitTags: ['v0.4.6'] }),
    '0.5.0',
  )
  assert.equal(
    pickAppVersion({ configVersion: '0.4.6', gitTags: ['v0.4.7-beta.1'], envTag: 'v0.4.7' }),
    '0.4.7',
  )
  assert.equal(
    pickAppVersion({ configVersion: '0.4.6', gitTags: [] }),
    '0.4.6',
  )
})

test('withVersionConfig injects --config right after build/dev/bundle only when version differs', () => {
  assert.deepEqual(
    withVersionConfig(['build', '--target', 'universal-apple-darwin'], '0.4.7', '0.4.6'),
    ['build', '--config', '{"version":"0.4.7"}', '--target', 'universal-apple-darwin'],
  )
  assert.deepEqual(
    withVersionConfig(['-v', 'dev', '--', '--locked'], '0.4.7', '0.4.6'),
    ['-v', 'dev', '--config', '{"version":"0.4.7"}', '--', '--locked'],
  )
  assert.deepEqual(
    withVersionConfig(['build', '--target', 'universal-apple-darwin'], '0.4.6', '0.4.6'),
    ['build', '--target', 'universal-apple-darwin'],
  )
  assert.deepEqual(
    withVersionConfig(['info'], '0.4.7', '0.4.6'),
    ['info'],
  )
  assert.deepEqual(
    withVersionConfig(['build', '--help'], '0.4.7', '0.4.6'),
    ['build', '--help'],
  )
})
