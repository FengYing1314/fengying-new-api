/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import { usageLogSchema } from '../../data/schema'
import { DetailsDialog } from '../dialogs/details-dialog'

afterEach(() => vi.unstubAllGlobals())

test.each([
  ['api.fengying.xin', false],
  ['api.fy-meow.com', false],
  ['example.org', true],
] as const)(
  'top-up audit on %s preserves the node name with version visibility %s',
  (host, visible) => {
    vi.stubGlobal('location', new URL(`https://${host}/`))
    const client = new QueryClient()
    client.setQueryData(['status'], {}, { updatedAt: Date.now() + 60_000 })
    const log = usageLogSchema.parse({
      id: 1,
      user_id: 1,
      created_at: 1,
      type: 1,
      content: 'Top-up',
      other: JSON.stringify({
        admin_info: { node_name: 'node-a', version: 'v1.0.0-rc.35' },
      }),
    })
    render(
      <QueryClientProvider client={client}>
        <DetailsDialog
          log={log}
          isAdmin
          isRoot={false}
          open
          onOpenChange={() => undefined}
        />
      </QueryClientProvider>
    )
    expect(screen.getByText('node-a')).toBeVisible()
    expect(Boolean(screen.queryByText('System Version'))).toBe(visible)
    expect(Boolean(screen.queryByText('v1.0.0-rc.35'))).toBe(visible)
    client.clear()
  }
)
