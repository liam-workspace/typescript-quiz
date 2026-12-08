/**
 * READ-ONLY scan for stored inline SVG that fails the CURRENT safety check
 * (`isSafeInlineSvg`), i.e. rows saved under an earlier, bypassable check.
 * Covers choice.image_svg and stimulus.image_svg.
 *
 * Run with `DATABASE_URL=... pnpm scan:svg [--out <file>] [--batch <n>]`.
 * See docs/runbooks/svg-scan.md before pointing it at production.
 *
 * DATABASE_URL comes from the environment only and is never printed. The
 * scan runs in BEGIN READ ONLY and never writes. It prints counts and row
 * ids with their owning quiz/version, never SVG content. Exit codes: 0 clean,
 * 1 flagged rows found, 2 usage or connection error.
 */
import { writeFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { formatOffenders, scanStoredSvg } from "@pp/db"
import pg from "pg"

function parseArgs(argv: string[]): { out?: string; batch?: number } {
  const args: { out?: string; batch?: number } = {}

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--out" && argv[i + 1]) {
      args.out = argv[(i += 1)]
    } else if (argv[i] === "--batch" && argv[i + 1]) {
      args.batch = Number(argv[(i += 1)])
    } else {
      throw new Error(`unknown or incomplete argument: ${argv[i]}`)
    }
  }

  return args
}

async function main(): Promise<number> {
  const databaseUrl = process.env.DATABASE_URL

  if (!databaseUrl) {
    console.error("DATABASE_URL is required (environment only)")

    return 2
  }

  const parsed = ((): { out?: string; batch?: number } | undefined => {
    try {
      return parseArgs(process.argv.slice(2))
    } catch (err) {
      console.error((err as Error).message)

      return undefined
    }
  })()

  if (!parsed) {
    return 2
  }

  const args = parsed

  const client = new pg.Client({
    connectionString: databaseUrl,
    application_name: "pp:svg-scan",
    statement_timeout: 60_000,
  })

  try {
    await client.connect()
  } catch {
    // The driver message can echo host details; report only the fact.
    console.error("could not connect to the database")

    return 2
  }

  try {
    const result = await scanStoredSvg(client, { batchSize: args.batch })

    for (const c of result.counts) {
      console.log(`${c.table}.${c.column}: scanned ${c.scanned}, flagged ${c.flagged}`)
    }

    if (result.offenders.length > 0) {
      console.log(`\n${formatOffenders(result.offenders)}`)
    }

    if (args.out) {
      await writeFile(args.out, `${formatOffenders(result.offenders)}\n`)
      console.log(`\nwrote ${result.offenders.length} offender(s) to ${args.out}`)
    }

    console.log(
      result.offenders.length > 0
        ? `\nFAIL: ${result.offenders.length} stored SVG value(s) fail the current check`
        : "\nOK: every stored SVG passes the current check",
    )

    return result.offenders.length > 0 ? 1 : 0
  } catch (err) {
    console.error(`scan failed: ${(err as Error).message}`)

    return 2
  } finally {
    await client.end()
  }
}

const isMainModule = import.meta.url === pathToFileURL(process.argv[1]).href

if (isMainModule) {
  process.exitCode = await main()
}
