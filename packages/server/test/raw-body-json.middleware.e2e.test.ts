import {
  Controller,
  Module,
  Post,
  Req,
  type INestApplication,
} from "@nestjs/common"
import { Test } from "@nestjs/testing"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
  createRawBodyJsonMiddleware,
  type CapturedRequest,
} from "../src/http/raw-body-json.middleware.js"

const MAX_BYTES = 64

@Controller("probe")
class ProbeController {
  @Post()
  echo(@Req() req: CapturedRequest): {
    body: unknown
    rawBody: string
    byteCount: number | undefined
    fault: string | null
  } {
    return {
      body: req.body,
      rawBody: (req.rawBody ?? Buffer.alloc(0)).toString("utf8"),
      byteCount: req.rawBodyByteCount,
      fault: req.bodyFault?.message ?? null,
    }
  }
}

@Module({ controllers: [ProbeController] })
class ProbeModule {}

describe("raw-body JSON middleware", () => {
  let app: INestApplication | undefined = undefined
  let url = ""

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ProbeModule],
    }).compile()
    app = moduleRef.createNestApplication({ bodyParser: false })
    app.use(createRawBodyJsonMiddleware(MAX_BYTES))
    await app.listen(0, "127.0.0.1")
    url = await app.getUrl()
  })

  afterAll(async () => {
    await app?.close()
  })

  it("parses a small valid JSON body and captures its raw bytes", async () => {
    const body = JSON.stringify({ a: 1 })
    const res = await fetch(`${url}/probe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
    })

    expect(res.status).toBe(201)
    const parsed = (await res.json()) as {
      body: unknown
      rawBody: string
      byteCount: number
    }
    expect(parsed.body).toEqual({ a: 1 })
    expect(parsed.rawBody).toBe(body)
    expect(parsed.byteCount).toBe(Buffer.byteLength(body))
  })

  it("parks a fault instead of failing when JSON parsing fails", async () => {
    // The fault is raised by BodyFaultInterceptor after the guards; see
    // failed-write-preguard.e2e.test.ts for the end-to-end behaviour.
    const res = await fetch(`${url}/probe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not json",
    })

    expect(res.status).toBe(201)
    const parsed = (await res.json()) as { rawBody: string; fault: string }
    expect(parsed.fault).toBe("unparseable_body")
    expect(parsed.rawBody).toBe("{not json")
  })

  it("stops accumulating once the body exceeds maxBytes and parks a fault", async () => {
    const oversized = JSON.stringify({ a: "x".repeat(MAX_BYTES * 4) })
    const res = await fetch(`${url}/probe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: oversized,
    })

    expect(res.status).toBe(201)
    const parsed = (await res.json()) as {
      rawBody: string
      byteCount: number
      fault: string
    }
    expect(parsed.fault).toBe("payload_too_large")
    expect(parsed.rawBody.length).toBeLessThanOrEqual(MAX_BYTES)
    expect(parsed.byteCount).toBe(Buffer.byteLength(oversized))
  })
})
