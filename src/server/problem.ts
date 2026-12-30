import type { Aircraft } from '../shared/aircraft.ts'

/** An expected refusal, with a message for the pilot. */
export class RequestProblem extends Error {
  readonly status: number
  readonly code: string
  readonly current?: Aircraft

  constructor(status: number, code: string, message: string, current?: Aircraft) {
    super(message)
    this.status = status
    this.code = code
    this.current = current
  }
}
