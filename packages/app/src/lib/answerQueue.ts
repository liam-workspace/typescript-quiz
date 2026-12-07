import { currentSubject } from "./attempt/owner.js"

const QUEUE_STORE = "answers"
const META_STORE = "meta"
const CLIENT_INSTANCE_KEY = "clientInstanceId"
const SEQ_COUNTER_KEY = "seqCounter"

export interface QueuedAnswer {
  attemptId: string
  sectionId: string
  questionId: string
  clientInstanceId: string
  seq: number
  selectedChoiceIds: string[]
  answeredAt: string
  timeSpentMs: number | null
  terminalRejection: boolean
  /**
   * JWT `sub` of the learner who answered. Only that learner's sign-in sends
   * the answer; another account on the same phone never sees or drops it.
   * Null (or absent, on a record written before this field) is nobody's.
   */
  ownerSub?: string | null
}

export interface SectionGroup {
  attemptId: string
  sectionId: string
  count: number
}

export interface AnswerQueueOptions {
  /** The signed-in learner's `sub`; defaults to the stored session's. */
  readonly currentSub?: () => string | null
}

function keyFor(attemptId: string, questionId: string): string {
  return `${attemptId}:${questionId}`
}

function mintClientInstanceId(): string {
  return crypto.randomUUID()
}

function requestErrorOf(request: { error: DOMException | null }): Error {
  return request.error ?? new Error("IndexedDB request failed")
}

function openDb(dbName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1)

    request.onupgradeneeded = () => {
      const db = request.result

      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        db.createObjectStore(QUEUE_STORE, { keyPath: "key" })
      }

      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "key" })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(requestErrorOf(request))
  })
}

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(requestErrorOf(request))
  })
}

/**
 * Rule 1 (durable before sent) and Ordering's clientInstanceId/seq minting,
 * spec §5 (`docs/api/openapi.yaml`):
 *
 * > Durable before sent. Every answer is written to IndexedDB on tap and
 * > cleared only on a per-item ack, never on request completion.
 * >
 * > clientInstanceId is minted once per install and stored beside the
 * > queue; seq increases within that instance across attempts as well as
 * > within one.
 *
 * clientInstanceId is minted once and stored in the SAME database's meta
 * store, beside the queue. seq is a single counter that increases across
 * attempts as well as within one -- it is never reset per attempt, because
 * the server's guard (`response_client_cursor.last_seq < EXCLUDED.last_seq`,
 * see `packages/db/src/repositories/response.repository.ts`) is per
 * (clientInstanceId, seq): a reset would make a new attempt's early writes
 * look stale forever against a high-water mark left by a previous attempt.
 *
 * recordAnswer writes to the store before any caller can attempt a network
 * call -- this class exposes no method that sends anything over the
 * network, so "durable before sent" is structural, not a matter of call
 * order at the use site.
 */
export class AnswerQueue {
  private readonly db: IDBDatabase
  private readonly instanceId: string
  private readonly currentSub: () => string | null

  private constructor(
    db: IDBDatabase,
    instanceId: string,
    currentSub: () => string | null,
  ) {
    this.db = db
    this.instanceId = instanceId
    this.currentSub = currentSub
  }

  static async open(
    dbName = "pp-answer-queue",
    options: AnswerQueueOptions = {},
  ): Promise<AnswerQueue> {
    const db = await openDb(dbName)
    const instanceId = await AnswerQueue.loadOrMintInstanceId(db)

    return new AnswerQueue(db, instanceId, options.currentSub ?? currentSubject)
  }

  private static async loadOrMintInstanceId(db: IDBDatabase): Promise<string> {
    const tx = db.transaction(META_STORE, "readwrite")
    const store = tx.objectStore(META_STORE)
    const existing = await promisify(
      store.get(CLIENT_INSTANCE_KEY) as IDBRequest<
        { key: string; value: string } | undefined
      >,
    )

    if (existing) {
      return existing.value
    }

    const minted = mintClientInstanceId()

    store.put({ key: CLIENT_INSTANCE_KEY, value: minted })

    return minted
  }

  clientInstanceId(): string {
    return this.instanceId
  }

  private async nextSeq(): Promise<number> {
    const tx = this.db.transaction(META_STORE, "readwrite")
    const store = tx.objectStore(META_STORE)
    const existing = await promisify(
      store.get(SEQ_COUNTER_KEY) as IDBRequest<
        { key: string; value: number } | undefined
      >,
    )
    const next = (existing?.value ?? 0) + 1

    store.put({ key: SEQ_COUNTER_KEY, value: next })

    return next
  }

  /**
   * Durable before sent: this write completes -- and is awaited by the
   * caller -- before any network attempt can begin, because this class has
   * no method that both records an answer and sends it in the same call.
   */
  async recordAnswer(
    input: {
      attemptId: string
      sectionId: string
      questionId: string
      selectedChoiceIds: string[]
      timeSpentMs: number | null
    },
    now: Date,
  ): Promise<QueuedAnswer> {
    const seq = await this.nextSeq()
    const record: QueuedAnswer & { key: string } = {
      key: keyFor(input.attemptId, input.questionId),
      attemptId: input.attemptId,
      sectionId: input.sectionId,
      questionId: input.questionId,
      clientInstanceId: this.instanceId,
      seq,
      selectedChoiceIds: input.selectedChoiceIds,
      answeredAt: now.toISOString(),
      timeSpentMs: input.timeSpentMs,
      terminalRejection: false,
      ownerSub: this.currentSub(),
    }

    const tx = this.db.transaction(QUEUE_STORE, "readwrite")
    tx.objectStore(QUEUE_STORE).put(record)
    await promisify(tx.objectStore(QUEUE_STORE).get(record.key))

    return record
  }

  async snapshotForSection(
    attemptId: string,
    sectionId: string,
  ): Promise<QueuedAnswer[]> {
    const tx = this.db.transaction(QUEUE_STORE, "readonly")
    const all = await promisify(
      tx.objectStore(QUEUE_STORE).getAll() as IDBRequest<QueuedAnswer[]>,
    )

    return all.filter(
      (record) =>
        record.attemptId === attemptId &&
        record.sectionId === sectionId &&
        !record.terminalRejection,
    )
  }

  /**
   * Every (attempt, section) with answers still waiting to be sent, terminal
   * rejections excluded. What `drainHeldAnswers` walks after a hold is lifted.
   *
   * Only the signed-in learner's answers: another account's stay queued for
   * that account (never sent under this token, never dropped). Fails closed
   * with nobody signed in, and for a record that names no owner (see
   * `orphanSections`).
   */
  pendingSections(): Promise<SectionGroup[]> {
    const me = this.currentSub()

    return this.groupSections((record) => me !== null && record.ownerSub === me)
  }

  /**
   * Answers that name no owner (queued before owners were stamped, or while no
   * token was readable), terminal rejections excluded. Only the drain reads
   * this: it attributes them from the attempt journal or sends them under the
   * current learner's token and lets the server decide. Never counted as held
   * work, and no owner is ever written onto them here.
   */
  orphanSections(): Promise<SectionGroup[]> {
    return this.groupSections(
      (record) => record.ownerSub === undefined || record.ownerSub === null,
    )
  }

  private async groupSections(
    wanted: (record: QueuedAnswer) => boolean,
  ): Promise<SectionGroup[]> {
    const tx = this.db.transaction(QUEUE_STORE, "readonly")
    const all = await promisify(
      tx.objectStore(QUEUE_STORE).getAll() as IDBRequest<QueuedAnswer[]>,
    )
    const groups = new Map<string, SectionGroup>()

    for (const record of all) {
      if (!record.terminalRejection && wanted(record)) {
        const key = `${record.attemptId}:${record.sectionId}`
        const group = groups.get(key) ?? {
          attemptId: record.attemptId,
          sectionId: record.sectionId,
          count: 0,
        }

        group.count += 1
        groups.set(key, group)
      }
    }

    return [...groups.values()].sort(
      (a, b) =>
        a.attemptId.localeCompare(b.attemptId) ||
        a.sectionId.localeCompare(b.sectionId),
    )
  }

  /**
   * Task 10's submit-remainder builder. Has no caller until Task 10; that
   * task's own test exercises it against this same class.
   */
  async snapshotForAttempt(attemptId: string): Promise<QueuedAnswer[]> {
    const tx = this.db.transaction(QUEUE_STORE, "readonly")
    const all = await promisify(
      tx.objectStore(QUEUE_STORE).getAll() as IDBRequest<QueuedAnswer[]>,
    )

    return all.filter(
      (record) => record.attemptId === attemptId && !record.terminalRejection,
    )
  }

  /**
   * B5: the questionIds `markTerminalRejection` has already flagged for
   * this attempt -- kept in the store (never deleted), just excluded from
   * every ordinary snapshot above so a terminal rejection is never resent.
   * A reload/crash between the rejection and the child seeing any UI about
   * it would otherwise lose that notice for good, since the record itself
   * is invisible to `snapshotForAttempt`/`snapshotForSection`. Read on
   * mount (`attempts.$attemptId.run.tsx`) alongside the B3 restore, so a
   * rejection from an earlier session is still surfaced honestly, not just
   * one caught live in the same session it happened.
   */
  async terminalRejectionsForAttempt(attemptId: string): Promise<string[]> {
    const tx = this.db.transaction(QUEUE_STORE, "readonly")
    const all = await promisify(
      tx.objectStore(QUEUE_STORE).getAll() as IDBRequest<QueuedAnswer[]>,
    )

    return all
      .filter(
        (record) => record.attemptId === attemptId && record.terminalRejection,
      )
      .map((record) => record.questionId)
  }

  /**
   * Cleared only on a per-item ack, never on request completion (spec §5
   * rule 1) -- and only when the ack is not stale relative to what is
   * queued right now: a newer local edit made while the ack was in flight
   * must survive it. A snapshot flush's 200 envelope carries per-item
   * results; only the items the server actually applied (or judged
   * ignored_stale, which is a settled outcome, not a pending one) are
   * acked here -- callers must never call this for the whole batch just
   * because the HTTP request came back 200.
   */
  async ackItem(
    attemptId: string,
    questionId: string,
    ackedSeq: number,
  ): Promise<void> {
    const key = keyFor(attemptId, questionId)
    const tx = this.db.transaction(QUEUE_STORE, "readwrite")
    const store = tx.objectStore(QUEUE_STORE)
    const current = await promisify(
      store.get(key) as IDBRequest<
        (QueuedAnswer & { key: string }) | undefined
      >,
    )

    if (current && current.seq <= ackedSeq) {
      store.delete(key)
    }
  }

  async markTerminalRejection(
    attemptId: string,
    questionId: string,
  ): Promise<void> {
    const key = keyFor(attemptId, questionId)
    const tx = this.db.transaction(QUEUE_STORE, "readwrite")
    const store = tx.objectStore(QUEUE_STORE)
    const current = await promisify(
      store.get(key) as IDBRequest<
        (QueuedAnswer & { key: string }) | undefined
      >,
    )

    if (current) {
      store.put({ ...current, terminalRejection: true })
    }
  }

  close(): Promise<void> {
    this.db.close()

    return Promise.resolve()
  }
}
