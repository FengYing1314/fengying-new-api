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
import { describe, expect, test } from 'vitest'

import { buildVendorGroups } from '../vendor-groups'

const catalog = [
  { model_name: 'gpt-6.3-astra', enable_groups: ['GPT', 'reserved'] },
  { model_name: 'deepseek-v4.1-flash-1214', enable_groups: ['shared', 'DS'] },
  { model_name: 'mimo-v2.6-pro', enable_groups: ['shared'] },
  { model_name: 'unknown', enable_groups: ['shared', 'new'] },
  { model_name: 'kimi-k3', enable_groups: ['reserved'] },
  { model_name: 'claude-opus-5', enable_groups: ['DS'] },
]
const access = {
  groups: ['GPT', 'DS', 'shared', 'new', 'unmapped', 'auto'],
  models: catalog.slice(0, 5).map((model) => model.model_name),
  pricing: catalog,
  autoGroups: ['GPT', 'DS', 'reserved'],
}

describe('API key vendor groups', () => {
  test('shows only brands with permitted models in selectable groups, with featured brands first', () => {
    const result = buildVendorGroups(access)
    expect(result.vendors.map((vendor) => vendor.name)).toEqual([
      'OpenAI',
      'DeepSeek',
      'MiMo',
      'Other',
    ])
    expect(result.vendors[0].groups).toEqual(new Set(['GPT', 'auto']))
    expect(result.vendors[1].groups).toEqual(new Set(['shared', 'DS', 'auto']))
    expect(result.vendors[2].groups).toEqual(new Set(['shared']))
    expect(result.vendors[3].groups).toEqual(new Set(['shared', 'new']))
  })

  test('only adds auto to brands in the effective custom order and never invents auto', () => {
    const custom = buildVendorGroups({ ...access, autoGroups: ['shared'] })
    expect(custom.vendors[0].groups.has('auto')).toBe(false)
    expect(custom.vendors[2].groups.has('auto')).toBe(true)
    const fixed = buildVendorGroups({ ...access, groups: ['GPT'] })
    expect(fixed.vendors[0].groups).toEqual(new Set(['GPT']))
  })

  test('keeps exact model names per group for search and recommendations, ignoring duplicates and vendor metadata', () => {
    const mislabeled = { ...catalog[0], vendor_name: 'private', vendor_id: 3 }
    const result = buildVendorGroups({
      ...access,
      pricing: [mislabeled, ...catalog],
    })
    expect(result.modelsByGroup.get('auto')).toEqual(
      new Set(['gpt-6.3-astra', 'deepseek-v4.1-flash-1214'])
    )
    expect(result.modelsByGroup.has('reserved')).toBe(false)
    expect(result.vendors[0].name).toBe('OpenAI')
  })

  test('omits unusable mappings when the catalog is incomplete or user models are empty', () => {
    const incomplete = [{ model_name: 'gpt-6.3-astra', enable_groups: [] }]
    expect(
      buildVendorGroups({ ...access, pricing: incomplete }).vendors
    ).toEqual([])
    expect(buildVendorGroups({ ...access, models: [] }).vendors).toEqual([])
  })
})
