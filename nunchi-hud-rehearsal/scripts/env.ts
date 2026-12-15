// 스크립트가 같이 쓰는 .env 읽기. 값은 출력하지 않는다.
import { existsSync, readFileSync } from 'node:fs'

export function loadEnv(): Record<string, string> {
  const env: Record<string, string> = {}
  if (!existsSync('.env')) return env
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
  return env
}
