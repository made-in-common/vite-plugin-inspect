import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import Inspect from '../src/node'
import { createEnvOrderHooks } from '../src/node/build'

describe('build metadata (#156)', () => {
  let tmpDir: string | undefined

  afterEach(() => {
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true })
      tmpDir = undefined
    }
  })

  it('emits metadata.json for SPA build with unused ssr fallback environment', async () => {
    tmpDir = fs.mkdtempSync(join(tmpdir(), 'vpi-156-'))
    const rootDir = tmpDir
    const outputDir = join(rootDir, '.vite-inspect')

    fs.writeFileSync(
      join(rootDir, 'index.html'),
      '<!doctype html>\n<html><head><title>test</title></head><body><script type="module" src="/main.js"></script></body></html>\n',
    )
    fs.writeFileSync(join(rootDir, 'main.js'), 'console.log(\'hello\')\n')

    await build({
      configFile: false,
      root: rootDir,
      logLevel: 'silent',
      plugins: [
        {
          name: 'ssr-fallback',
          config: () => ({ ssr: { noExternal: ['some-pkg'] } }),
        },
        Inspect({ build: true, outputDir }),
      ],
      build: { write: true },
    })

    const metadataPath = join(outputDir, 'reports', 'metadata.json')
    expect(fs.existsSync(metadataPath)).toBe(true)

    const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf-8'))
    expect(metadata.instances[0].environments).toContain('client')
    expect(fs.existsSync(join(outputDir, 'reports', 'vite1-client', 'modules.json'))).toBe(true)
  })

  it('serializes createEnvOrderHooks calls across environments', async () => {
    const events: string[] = []

    const run = createEnvOrderHooks<[envName: string]>(['client', 'ssr'], {
      async onFirst() {
        events.push('first:start')
        await Promise.resolve()
        events.push('first:end')
      },
      async onEach(envName) {
        events.push(`each:start:${envName}`)
        await Promise.resolve()
        events.push(`each:end:${envName}`)
      },
      async onLast() {
        events.push('last')
      },
    })

    await Promise.all([run('client', 'client'), run('ssr', 'ssr')])

    expect(events).toEqual([
      'first:start',
      'first:end',
      'each:start:client',
      'each:end:client',
      'each:start:ssr',
      'each:end:ssr',
      'last',
    ])
    expect(events.filter(event => event === 'last')).toHaveLength(1)
    expect(events.indexOf('first:end')).toBeLessThan(events.indexOf('each:start:client'))
    expect(events.indexOf('first:end')).toBeLessThan(events.indexOf('each:start:ssr'))
    expect(events.indexOf('each:end:client')).toBeLessThan(events.indexOf('each:start:ssr'))
  })
})
