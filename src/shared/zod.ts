import { z } from 'zod'

// Schemas must import z from here. Zod otherwise tests for eval as schemas are
// created, which the browser's content security policy blocks and reports.
z.config({ jitless: true })

export { z }
