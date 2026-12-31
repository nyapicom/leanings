import assert from 'node:assert/strict'
import test from 'node:test'
import {
  parseArgs,
  replaceCargoLockVersion,
  replaceCargoTomlVersion,
  replacePackageLockVersion,
  replaceTopJsonVersion,
  resolveNextVersion,
} from '../../scripts/release.mjs'

test('parseArgs parses version target and flags', () => {
  assert.deepEqual(parseArgs(['v0.4.7']), {
    target: 'v0.4.7',
    message: null,
    edit: false,
    push: true,
    dryRun: false,
    help: false,
  })
  assert.deepEqual(parseArgs(['patch', '-m', 'Highlights', '--no-push', '--dry-run']), {
    target: 'patch',
    message: 'Highlights',
    edit: false,
    push: false,
    dryRun: true,
    help: false,
  })
  assert.throws(() => parseArgs(['v0.4.7', '--unknown']))
  assert.throws(() => parseArgs(['v0.4.7', '-m']))
})

test('resolveNextVersion handles explicit semver and bump keywords', () => {
  assert.equal(resolveNextVersion('v0.4.7', '0.4.6'), '0.4.7')
  assert.equal(resolveNextVersion('0.5.0-beta.1', '0.4.6'), '0.5.0-beta.1')
  assert.equal(resolveNextVersion('patch', '0.4.6'), '0.4.7')
  assert.equal(resolveNextVersion('minor', '0.4.6'), '0.5.0')
  assert.equal(resolveNextVersion('major', '0.4.6'), '1.0.0')
  assert.throws(() => resolveNextVersion('v0.4.6', '0.4.6'))
  assert.throws(() => resolveNextVersion('v0.4.5', '0.4.6'))
  assert.throws(() => resolveNextVersion('not-a-version', '0.4.6'))
})

test('file updaters replace only leanings-editor version preserving formatting', () => {
  const tauriConf = '{\n  "productName": "Leanings",\n  "version": "0.4.6",\n  "app": { "windows": [{ "title": "Leanings" }] }\n}\n'
  assert.equal(
    replaceTopJsonVersion(tauriConf, '0.4.7'),
    '{\n  "productName": "Leanings",\n  "version": "0.4.7",\n  "app": { "windows": [{ "title": "Leanings" }] }\n}\n',
  )

  const pkgLock =
    '{\n  "name": "leanings-editor",\n  "version": "0.4.6",\n  "packages": {\n    "": {\n      "name": "leanings-editor",\n      "version": "0.4.6"\n    },\n    "node_modules/foo": {\n      "version": "0.4.6"\n    }\n  }\n}\n'
  const pkgLockOut = replacePackageLockVersion(pkgLock, '0.4.7')
  assert.match(pkgLockOut, /"name": "leanings-editor",\n  "version": "0\.4\.7"/)
  assert.match(pkgLockOut, /"name": "leanings-editor",\n      "version": "0\.4\.7"/)
  assert.match(pkgLockOut, /"node_modules\/foo": \{\n      "version": "0\.4\.6"/)

  const cargoToml = '[package]\nname = "leanings-editor"\nversion = "0.4.6"\n\n[dependencies]\nserde = { version = "1" }\n'
  assert.equal(
    replaceCargoTomlVersion(cargoToml, '0.4.7'),
    '[package]\nname = "leanings-editor"\nversion = "0.4.7"\n\n[dependencies]\nserde = { version = "1" }\n',
  )

  const cargoLock =
    '[[package]]\nname = "other"\nversion = "0.4.6"\n\n[[package]]\nname = "leanings-editor"\nversion = "0.4.6"\ndependencies = []\n'
  const cargoLockOut = replaceCargoLockVersion(cargoLock, '0.4.7')
  assert.match(cargoLockOut, /name = "other"\nversion = "0\.4\.6"/)
  assert.match(cargoLockOut, /name = "leanings-editor"\nversion = "0\.4\.7"/)
})
