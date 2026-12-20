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
import type { PricingModel } from '@/features/pricing/types'
import { resolveModelProvider } from '@/lib/model-provider'

type GroupAccess = {
  groups: string[]
  autoGroups: string[]
  models: string[]
  pricing: Pick<PricingModel, 'model_name' | 'enable_groups'>[]
}

type Vendor = {
  name: string
  icon?: string
  groups: Set<string>
}

const featured = [
  {
    id: 'gpt-6.3-astra',
    vendor: 'OpenAI',
    label: 'GPT-6.3 Astra (Codex Responses)',
  },
  {
    id: 'deepseek-v4.1-flash-1214',
    vendor: 'DeepSeek',
    label: 'DeepSeek V4.1 Flash 1214',
  },
]

export function featuredModels(
  models?: Set<string>,
  vendor?: string
): string[] {
  return featured
    .filter(
      (item) => models?.has(item.id) && (!vendor || vendor === item.vendor)
    )
    .map((item) => item.label)
}

function vendorPriority(name: string): number {
  const index = featured.findIndex((item) => item.vendor === name)
  if (index >= 0) return index
  return name === 'Other' ? featured.length + 1 : featured.length
}

export function buildVendorGroups(access: GroupAccess) {
  const vendors = new Map<string, Vendor>()
  const modelsByGroup = new Map<string, Set<string>>()
  const available = new Set(access.groups)
  const models = new Set(access.models)
  const auto = new Set(available.has('auto') ? access.autoGroups : [])

  for (const item of access.pricing) {
    const model = item?.model_name
    if (
      typeof model !== 'string' ||
      !model.trim() ||
      !models.has(model) ||
      !Array.isArray(item.enable_groups)
    ) {
      continue
    }
    const groups = item.enable_groups.filter(
      (group) => group !== 'auto' && available.has(group)
    )
    if (!groups.length) continue
    if (groups.some((group) => auto.has(group))) groups.push('auto')

    // 只按模型品牌分类，目录的供应商元数据可能缺失或指向代理商。
    const provider = resolveModelProvider(model)
    const name = provider?.name ?? 'Other'
    let vendor = vendors.get(name)
    if (!vendor) {
      vendor = { name, icon: provider?.icon, groups: new Set() }
      vendors.set(name, vendor)
    }
    for (const group of groups) {
      vendor.groups.add(group)
      const names = modelsByGroup.get(group) ?? new Set<string>()
      names.add(model)
      modelsByGroup.set(group, names)
    }
  }

  return {
    vendors: [...vendors.values()].sort(
      (a, b) =>
        vendorPriority(a.name) - vendorPriority(b.name) ||
        a.name.localeCompare(b.name)
    ),
    modelsByGroup,
  }
}
